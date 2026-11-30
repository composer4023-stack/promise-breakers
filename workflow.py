"""심사 처리 순서 관리.

입력 검증 → 기상·대기질·교통 조회(동시) → 개인 사정 분류 → 점수 계산 → 심사평·메시지 → JudgmentResponse

외부 API 하나가 실패해도 전체를 멈추지 않고 해당 항목만 '미조회'로 둔다.
사용자 입력과 심사 결과는 저장하지 않는다.
"""

import random
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from agents import ApiError, demo, personal, places, scoring, traffic, weather, writer

KST = timezone(timedelta(hours=9))


class InputError(Exception):
    def __init__(self, errors):
        super().__init__("입력 오류")
        self.errors = errors


class AiError(Exception):
    pass


def now_kst():
    return datetime.now(KST).replace(tzinfo=None, second=0, microsecond=0)


def _place(raw, field, errors):
    try:
        p = {"name": str(raw["name"])[:60], "address": str(raw.get("address") or "")[:120],
             "x": float(raw["x"]), "y": float(raw["y"])}
        if not (-180 <= p["x"] <= 180 and -90 <= p["y"] <= 90):
            raise ValueError
        return p
    except (KeyError, TypeError, ValueError):
        errors[field] = "장소를 검색해서 목록에서 선택해 주세요."
        return None


def validate(body):
    errors = {}
    req = {}

    t = body.get("appointment_type")
    if t not in scoring.APPOINTMENT_TYPES:
        errors["appointment_type"] = "약속 유형을 선택해 주세요."
    req["appointment_type"] = t
    custom = str(body.get("custom_type") or "").strip()[:20]
    if t == "custom" and not custom:
        errors["appointment_type"] = "약속 유형을 직접 적어 주세요. (20자 이내)"
    req["custom_type"] = custom if t == "custom" else ""

    try:
        when = datetime.strptime(str(body.get("datetime")), "%Y-%m-%dT%H:%M")
        req["datetime"] = when.strftime("%Y-%m-%dT%H:%M")
    except ValueError:
        errors["datetime"] = "약속 일시를 선택해 주세요."
        when = None

    req["origin"] = _place(body.get("origin"), "origin", errors)
    req["destination"] = _place(body.get("destination"), "destination", errors)

    mode = body.get("transport", "transit")
    req["transport"] = mode if mode in traffic.MODES else "transit"

    # 비행기·배: 편도 소요 시간(분)과 요금(원)을 직접 입력할 수 있다. 비우면 거리로 추정한다.
    req["manual_minutes"] = req["manual_fare"] = None
    if req["transport"] in traffic.MANUAL_MODES:
        for key, lo, hi, msg in (("manual_minutes", 1, 3000, "편도 소요 시간은 1~3000분 사이 숫자로 입력해 주세요."),
                                 ("manual_fare", 0, 10_000_000, "편도 요금은 0원 이상 숫자로 입력해 주세요.")):
            raw = body.get(key)
            if raw in (None, ""):
                continue
            try:
                v = int(float(raw))
                if not lo <= v <= hi:
                    raise ValueError
                req[key] = v
            except (TypeError, ValueError):
                errors["transport"] = msg
        if req["manual_minutes"] is None and req["manual_fare"] is not None:
            errors["transport"] = "요금을 적었다면 편도 소요 시간도 함께 적어 주세요."

    try:
        penalty = int(body.get("penalty", 0) or 0)
        if penalty < 0 or penalty > 100_000_000:
            raise ValueError
        req["penalty"] = penalty
    except (TypeError, ValueError):
        errors["penalty"] = "위약금은 0원 이상 숫자로 입력해 주세요."

    try:
        imp = int(body.get("importance"))
        if imp not in range(1, 6):
            raise ValueError
        req["importance"] = imp
    except (TypeError, ValueError):
        errors["importance"] = "중요도를 1~5 중에서 골라 주세요."

    ps = body.get("partner_state")
    if ps not in scoring.PARTNER_STATES:
        errors["partner_state"] = "상대방 준비 상황을 선택해 주세요."
    req["partner_state"] = ps

    reason = str(body.get("reason") or "").strip()
    if not reason:
        errors["reason"] = "취소 희망 사유를 입력해 주세요."
    elif len(reason) > 500:
        errors["reason"] = "취소 사유는 500자 이내로 입력해 주세요."
    req["reason"] = reason

    # 참석 인원 (본인 포함). 3명 이상이면 결과 화면에서 그룹 취소 제안을 쓸 수 있다.
    try:
        party = int(body.get("party_size") or 2)
        if not 2 <= party <= 31:
            raise ValueError
        req["party_size"] = party
    except (TypeError, ValueError):
        errors["party_size"] = "참석 인원은 본인 포함 2~31명으로 입력해 주세요."

    # 새로운 일정 제안 (선택): 달력 값과 자유 입력 한 줄. 둘 다 비워도 된다.
    at = str(body.get("new_schedule_at") or "").strip()
    req["new_schedule_at"] = ""
    if at:
        try:
            req["new_schedule_at"] = datetime.strptime(at, "%Y-%m-%dT%H:%M").strftime("%Y-%m-%dT%H:%M")
        except ValueError:
            errors["new_schedule"] = "새로운 일정의 날짜·시간 형식이 올바르지 않습니다."
    req["new_schedule_text"] = " ".join(str(body.get("new_schedule_text") or "").split())[:40]

    tone = body.get("tone", "polite")
    req["tone"] = tone if tone in writer.TONES else "polite"

    if errors:
        raise InputError(errors)
    return req, when


def _collect_env(req, when, now, use_demo, scenario):
    if use_demo:
        return demo.generate(req["origin"], req["destination"], when, req["transport"], now, scenario,
                             req["manual_minutes"], req["manual_fare"]), []

    o, d = req["origin"], req["destination"]
    jobs = {
        "weather": lambda: weather.fetch_weather(d["y"], d["x"], when, now),
        "air": lambda: weather.fetch_air(d["y"], d["x"], when, now),
        "traffic": lambda: traffic.fetch_traffic(o, d, req["transport"], now,
                                                 req["manual_minutes"], req["manual_fare"]),
    }
    labels = {"weather": "날씨", "air": "대기질", "traffic": "교통"}
    env, warnings = {}, []
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {k: pool.submit(fn) for k, fn in jobs.items()}
        for k, f in futures.items():
            try:
                env[k] = f.result()
            except ApiError as e:
                env[k] = None
                warnings.append(f"{labels[k]} 정보를 조회하지 못했습니다 ({e}). 해당 배점을 제외하고 환산했습니다.")
    return env, warnings


def judge(body):
    use_demo = bool(body.get("demo"))
    scenario = body.get("scenario") if use_demo else None
    req, when = validate(body)
    now = now_kst()
    hours_left = (when - now).total_seconds() / 3600

    stages = [{"key": "receipt", "label": "심사 신청서 접수", "status": "done"}]

    env, warnings = _collect_env(req, when, now, use_demo, scenario)
    stages.append({"key": "weather", "label": "기상 및 대기질 조사",
                   "status": "done" if env.get("weather") or env.get("air") else "missing",
                   "detail": {"weather": bool(env.get("weather")), "air": bool(env.get("air"))}})
    stages.append({"key": "traffic", "label": "교통 부담 분석",
                   "status": "done" if env.get("traffic") else "missing"})

    try:
        pers, warn = personal.classify(req["reason"], demo=use_demo)
    except ApiError as e:
        raise AiError(f"개인 사정 검토에 실패했습니다 ({e}). 입력은 그대로 두었으니 다시 시도해 주세요.") from None
    if warn:
        warnings.append(warn)
    stages.append({"key": "personal", "label": "개인 사정 검토", "status": "done"})

    emergency = pers["emergency"]
    if emergency:
        scores = None
        grade = dict(scoring.EMERGENCY_GRADE, score=None, rescaled=False)
        grade_key = "긴급 승인"
        total = None
    else:
        scores = scoring.compute_scores(req, env, pers, hours_left)
        grade = dict(scores["grade"], score=scores["total"], rescaled=scores["rescaled"])
        grade_key = grade["grade"]
        total = scores["total"]
        if scores["rescaled"]:
            warnings.append(
                f"미조회 항목({', '.join(scores['missing'])})을 제외한 {scores['available_max']}점 만점 기준 "
                f"{scores['raw_points']}점을 100점으로 환산했습니다. 제한된 정보에 따른 결과입니다.")
    stages.append({"key": "total", "label": "종합 심사 진행", "status": "skipped" if emergency else "done"})

    message_failed = False
    try:
        words, warn = writer.write(req, pers, grade_key, total, req["tone"], demo=use_demo)
        if warn:
            warnings.append(warn)
    except ApiError:
        words = writer.write_demo(req, pers, grade_key, req["tone"])
        words["message"] = None
        message_failed = True
        warnings.append("AI 심사평 생성에 실패해 기본 문구를 표시했습니다. 취소 메시지는 다시 생성해 주세요.")
    stages.append({"key": "final", "label": "최종 판정 완료", "status": "done"})

    if use_demo:
        warnings.insert(0, "데모 모드: 기상·교통·AI 결과는 실제 조회가 아닌 데모 데이터입니다.")

    doc_no = f"PBA-{now.strftime('%Y%m%d')}-{random.randint(0, 9999):04d}"
    type_label = scoring.type_label(req)

    return {
        "appointment_id": "a_" + secrets.token_urlsafe(9),
        "schedule_phrase": writer.schedule_phrase(req),
        "demo": use_demo,
        "request": {**req, "appointment_type_label": type_label,
                    "partner_state_label": scoring.PARTNER_STATES[req["partner_state"]][0],
                    "transport_label": traffic.MODES[req["transport"]],
                    "hours_left": round(hours_left, 1)},
        "stages": stages,
        "environment": env,
        "scores": scores,
        "personal": {k: pers[k] for k in ("severity", "inevitability", "necessity", "rationale", "summary", "source")
                     } | {"category": pers.get("category")},
        "emergency": {"is_emergency": emergency, "reason": pers["emergency_reason"]},
        "grade": grade,
        "comment": {"text": words["comment"], "recommendation": words["recommendation"],
                    "inspector_line": words["inspector_line"], "source": words["source"]},
        "certificate": {
            "doc_no": doc_no,
            "issued_at": now.strftime("%Y. %m. %d."),
            "title": "긴급 승인 결정서" if emergency else "약속 취소 심사 결정서",
        },
        "message": {"text": words["message"], "tone": req["tone"], "failed": message_failed},
        "warnings": warnings,
    }


def regenerate_message(body):
    """취소 메시지만 다시 만든다. 심사 결과는 클라이언트가 가진 값을 그대로 쓴다."""
    req, _ = validate(body.get("request") or {})
    tone = body.get("tone") if body.get("tone") in writer.TONES else "polite"
    pers = body.get("personal") or {}
    pers.setdefault("category", None)
    grade_key = (body.get("grade") or {}).get("grade")
    if grade_key not in writer.INSPECTOR_LINES:
        raise InputError({"grade": "심사 결과가 올바르지 않습니다."})
    total = (body.get("grade") or {}).get("score")
    try:
        words, _ = writer.write(req, pers, grade_key, total, tone, demo=bool(body.get("demo")))
    except ApiError as e:
        raise AiError(f"메시지 생성에 실패했습니다 ({e}). 다시 시도해 주세요.") from None
    return {"message": {"text": words["message"], "tone": tone, "failed": False}}


def scenarios():
    now = now_kst()
    out = []
    for sc in demo.scenario_list(now):
        form = sc["form"]
        form["origin"] = places.search(form["origin"], demo=True)["places"][0]
        form["destination"] = places.search(form["destination"], demo=True)["places"][0]
        out.append(sc)
    return out
