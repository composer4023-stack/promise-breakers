"""심사평·권고 사항·취소 메시지 작성 (OpenAI).

OPENAI_API_KEY 가 없거나 데모 모드이면 템플릿 문구를 쓴다.
"""

import json
import re
from datetime import datetime
from pathlib import Path

from . import ApiError, env
from .personal import call_openai
from .scoring import type_label

PROMPT = (Path(__file__).resolve().parent.parent / "prompts" / "writer.md").read_text(encoding="utf-8")

TONES = {"polite": "정중", "friendly": "친근", "humor": "유머"}

MESSAGE_STYLE = {
    "polite": "사유와 불참 통보, 사과를 격식체(-습니다/-ㅂ니다)로 쓰고 정중하게 대체 일정을 묻습니다.",
    "friendly_respectful": "업무 연락처럼 부드러운 해요체로 씁니다. 불참 통보와 사과는 ‘못 갈 것 같아요’와 ‘죄송해요’처럼 각각 -요로 끝내고 대체 일정도 -요로 묻습니다.",
    "friendly_casual": "친구에게 바로 보낼 반말(-아/-어/-할까?)로 씁니다. 첫 문장에는 실제 사유와 ‘모임은 못 갈 것 같아’ 같은 명시적인 불참 통보를 함께 넣고, 이어서 사과하고 대체 일정을 묻습니다.",
    "humor_respectful": "‘못 갈 것 같아요’와 ‘죄송해요’처럼 불참 통보와 사과를 각각 -요로 끝냅니다. 그 사이에 자기 상황에 관한 짧고 건조한 농담 한 문장만 넣습니다.",
    "humor_casual": "친구 채팅의 반말로 씁니다. 문두에 본인의 불참을 소재로 한 장난스러운 한 줄을 넣고, 이어서 실제 사유와 사과, 일정 질문을 씁니다.",
}

INSPECTOR_LINES = {
    "S": "이 정도면 약속을 잡은 사람이 잘못했습니다.",
    "A": "납득할 만한 사유입니다. 귀가하십시오.",
    "B": "승인합니다. 양심은 챙기십시오.",
    "C": "서류는 확인했습니다. 이제 나가십시오.",
    "F": "이런 사유를 제출하시려고 여기까지 오셨습니까?",
    "긴급 승인": "심사를 종료합니다. 본인의 상황을 먼저 돌보십시오.",
}

COMMENTS = {
    "S": ("기상, 교통, 개인 사정 모두 신청인의 편입니다. 본 심사관도 오늘은 나가기 싫습니다.",
          "지체 없이 취소를 통보하고 휴식을 취하십시오."),
    "A": ("제출된 사유와 조사 자료가 대체로 취소를 뒷받침합니다. 상대방도 이해할 가능성이 높습니다.",
          "가능한 빨리 정중하게 취소를 알리고, 다음 일정을 먼저 제안하십시오."),
    "B": ("사유는 인정되나 결정적이지는 않습니다. 협회는 조건을 붙여 승인합니다.",
          "취소하되 다음 약속에서 커피를 구매하십시오. 일정 변경을 먼저 제안하면 더 좋습니다."),
    "C": ("서류를 검토했으나 취소할 만큼의 사정은 확인되지 않았습니다. 이불은 증거로 채택되지 않습니다.",
          "외출 준비를 시작하십시오. 정 어렵다면 시간이나 장소 조정을 요청하십시오."),
    "F": ("심사관은 이 서류를 세 번 읽었습니다. 세 번 모두 같은 결론이었습니다.",
          "약속 장소로 출발하십시오. 이미 늦었다면 사과부터 하십시오."),
}

# 취소 사유 문구: (격식체 연결형, 일상체 연결형, 반말 종결형). 입력 사유의 분류만 반영하고 새 사유를 지어내지 않는다.
REASONS = {
    "illness":   ("몸 상태가 좋지 않아", "몸이 안 좋아서", "몸이 안 좋아"),
    "work":      ("업무 사정으로", "일 때문에", "일 때문에 시간이 안 돼"),
    "exam":      ("학업 일정 때문에", "공부 일정 때문에", "공부 일정 때문에 시간이 안 돼"),
    "fatigue":   ("컨디션이 많이 좋지 않아", "컨디션이 너무 안 좋아서", "컨디션이 너무 안 좋아"),
    "lazy":      ("이번에는 개인적으로 휴식이 필요해", "솔직히 좀 쉬고 싶어서", "솔직히 좀 쉬고 싶어"),
    "env":       ("이동이 많이 어려운 상황이라", "이동이 너무 힘들 것 같아서", "이동이 너무 힘들 것 같아"),
    "emergency": ("급한 사정이 생겨", "급한 일이 생겨서", "급한 일이 생겼어"),
}
DEFAULT_REASON = ("사정이 생겨", "사정이 생겨서", "사정이 생겼어")

# 유머 톤의 '자기 상황' 농담 (상대를 놀리거나 보상을 약속하지 않는다)
JOKES_FORMAL = {
    "work": "참고로 이 일정 변경에 저도 반대 한 표입니다.",
    "illness": "제 몸이 저보다 먼저 결석계를 냈네요.",
    "fatigue": "제 체력이 먼저 휴업 공지를 붙였네요.",
    "exam": "제 시험 범위가 저를 놓아주질 않네요.",
    "lazy": "제 이불이 생각보다 설득력이 강하네요.",
    "env": "제 이동 경로가 저보다 먼저 포기했네요.",
}
JOKE_FORMAL_DEFAULT = "이 상황이 제일 아쉬운 사람은 아마 저일 겁니다."

# 약속 유형별 부르는 말
EVENT_NOUN = {
    "friend": "모임", "date": "약속", "blind_date": "소개팅", "family": "가족 모임", "club": "모임",
    "hobby": "수업", "school": "약속", "work": "회식", "interview": "면접", "reservation": "예약", "etc": "약속",
}
# 반말 대화체를 쓰는 사이 (친근·유머 톤)
CASUAL_TYPES = {"friend", "date", "family", "club"}
KST_OFFSET_H = 9
WEEKDAYS = "월화수목금토일"


def _has_batchim(word):
    ch = (word or " ")[-1]
    if "가" <= ch <= "힣":
        return (ord(ch) - 0xAC00) % 28 != 0
    return False


def _josa(word, pair):
    """pair: '은/는', '을/를', '이/가', '과/와' (받침 있으면 앞)"""
    a, b = pair.split("/")
    return word + (a if _has_batchim(word) else b)


def _day_ref(req):
    """약속 날짜가 오늘이면 '오늘', 내일이면 '내일', 아니면 'M월 D일'. ('오늘'·'당일'은 실제로 오늘일 때만)"""
    from datetime import timedelta, timezone
    try:
        d = datetime.strptime(req.get("datetime", ""), "%Y-%m-%dT%H:%M").date()
    except ValueError:
        return "", False
    today = datetime.now(timezone(timedelta(hours=KST_OFFSET_H))).date()
    if d == today:
        return "오늘", True
    if d == today + timedelta(days=1):
        return "내일", False
    return f"{d.month}월 {d.day}일", False


def _event(req):
    if req.get("appointment_type") == "custom" and req.get("custom_type"):
        return req["custom_type"]
    return EVENT_NOUN.get(req.get("appointment_type"), "약속")


def schedule_phrase(req):
    """새로운 일정 제안. 자유 입력 문구가 있으면 그것을, 없으면 달력 값을 자연어로 바꾼다. 둘 다 없으면 None."""
    text = re.sub(r"\s+", " ", str(req.get("new_schedule_text") or "")).strip()
    if text:
        return re.sub(r"(에|에는|쯤에|쯤)$", lambda m: "쯤" if m.group(1).startswith("쯤") else "", text).strip() or None
    at = req.get("new_schedule_at")
    if at:
        try:
            d = datetime.strptime(at, "%Y-%m-%dT%H:%M")
        except ValueError:
            return None
        ampm = "오전" if d.hour < 12 else "오후"
        h = d.hour % 12 or 12
        mm = f" {d.minute}분" if d.minute else ""
        return f"{d.month}월 {d.day}일({WEEKDAYS[d.weekday()]}) {ampm} {h}시{mm}"
    return None


def schedule_sentence(req, casual, emergency=False):
    """긴급 승인용 차분한 일정 문장 (기존 방식 유지)"""
    x = schedule_phrase(req)
    lead = ("상황이 괜찮아지면 " if x else "상황이 정리되면 ") if emergency else ""
    if casual:
        return f"{lead}혹시 {x}에 다시 만나는 건 어때?" if x else f"{lead}다른 날로 옮겨도 괜찮을까?"
    return f"{lead}혹시 {x}에 다시 만나는 건 어떨까요?" if x else f"{lead}다른 날로 옮겨도 괜찮을까요?"


def _emergency_message(req, personal):
    """긴급 승인: 기존의 차분한 작성 방식 유지 (유머 없음, 민감한 사정은 필요한 만큼만)"""
    casual = req["appointment_type"] in CASUAL_TYPES
    day, _ = _day_ref(req)
    when = f"{day} " if day else ""
    if casual:
        return f"미안해, 갑자기 급한 일이 생겨서 {when}못 갈 것 같아. {schedule_sentence(req, True, True)}"
    return f"죄송합니다. 급한 사정이 생겨 {when}약속에 참석하기 어렵게 되었습니다. {schedule_sentence(req, False, True)}"


def _template_message(req, personal, tone, emergency):
    """데모용 취소 메시지. 같은 사유·일정이라도 톤마다 어휘와 끝맺음이 분명히 다르다.

    정중: 격식 존댓말 · 친근: 업무·학교 등은 일상 존댓말, 친구 사이는 반말 대화체
    유머: 업무·학교 등은 존댓말 + 자기 상황 농담 한 줄, 친구 사이는 반말 + 장난스러운 시작"""
    if emergency:
        return _emergency_message(req, personal)
    cat = personal.get("category")
    r_formal, r_casual, r_final = REASONS.get(cat, DEFAULT_REASON)
    day, is_today = _day_ref(req)
    when = f"{day} " if day else ""
    event = _event(req)
    sched = schedule_phrase(req)
    casual = req["appointment_type"] in CASUAL_TYPES

    if tone == "polite":
        # 하루 전 연락은 '당일'은 아니지만 급한 연락이므로 그에 맞게 사과한다
        sorry = ("갑작스럽게 말씀드려 죄송합니다." if is_today
                 else "급하게 말씀드리게 되어 죄송합니다." if day == "내일"
                 else "일정을 맞추지 못해 죄송합니다.")
        ask = f"가능하시다면 {sched}에 다시 뵐 수 있을까요?" if sched else "괜찮으시다면 다른 날로 다시 일정을 잡을 수 있을까요?"
        return f"{r_formal} {when}{event}에 참석하기 어렵습니다. {sorry} {ask}"

    if tone == "humor":
        if casual:
            opener = ("오늘 참석 못 하는 사람 손 들어. 🙋 … 내 손이네." if is_today
                      else f"{when}{event}에 못 가는 사람 손 들어. 🙋 … 내 손이네.")
            sorry = "당일에 빠져서 미안해." if is_today else "같이 못 가서 미안해."
            ask = f"{sched}에 다시 볼까?" if sched else "다른 날 시간 돼?"
            return f"{opener} {r_final}. {sorry} {ask}"
        joke = JOKES_FORMAL.get(cat, JOKE_FORMAL_DEFAULT)
        sorry = "당일에 빠져서 죄송해요." if is_today else "함께 못 가서 죄송해요."
        ask = f"혹시 {_josa(sched, '은/는')} 괜찮으세요?" if sched else "혹시 다른 날은 괜찮으세요?"
        return f"{r_formal} {when}{event}에 못 갈 것 같아요. {joke} {sorry} {ask}"

    # friendly
    if casual:
        sorry = "당일에 말해서 미안해." if is_today else "일정 못 맞춰서 미안해."
        ask = f"{sched}에 다시 보는 거 어때?" if sched else "다른 날 시간 괜찮아?"
        return f"{r_casual} {when}{_josa(event, '은/는')} 못 갈 것 같아. {sorry} {ask}"
    sorry = "당일에 말씀드려서 죄송해요." if is_today else "일정에 맞추지 못해서 죄송해요."
    ask = f"혹시 {_josa(sched, '은/는')} 괜찮으세요?" if sched else "혹시 다른 날은 괜찮으세요?"
    return f"{r_casual} {when}{_josa(event, '은/는')} 못 갈 것 같아요. {sorry} {ask}"


def write_demo(req, personal, grade_key, tone):
    emergency = grade_key == "긴급 승인"
    if emergency:
        comment = "제출된 진술에 따라 일반 심사를 생략했습니다. 지금은 약속보다 본인과 가족의 상황이 우선입니다."
        recommendation = "필요한 조치를 먼저 취하시고, 상대방에게는 가능한 범위에서만 짧게 알리십시오."
    else:
        comment, recommendation = COMMENTS[grade_key]
    return {
        "comment": comment,
        "recommendation": recommendation,
        "inspector_line": INSPECTOR_LINES[grade_key],
        "message": _template_message(req, personal, tone, emergency),
        "source": "데모 문구",
    }


def write(req, personal, grade_key, total, tone, demo=False):
    """심사평과 메시지. (결과, 경고 또는 None). 실패 시 ApiError."""
    if demo:
        return write_demo(req, personal, grade_key, tone), None
    if not env("OPENAI_API_KEY"):
        return write_demo(req, personal, grade_key, tone), "OPENAI_API_KEY 가 없어 심사평과 메시지는 데모 문구로 작성했습니다."
    emergency = grade_key == "긴급 승인"
    if emergency and tone == "humor":
        tone = "polite"
    info = {
        "appointment_type": type_label(req),
        "grade": grade_key,
        "score": None if emergency else total,
        "emergency": emergency,
        "personal_rationale": personal.get("rationale"),
        "tone": TONES.get(tone, "정중"),
        "new_schedule": schedule_phrase(req),
        "appointment_noun": _event(req),
        "relationship": "친구·연인·가족처럼 편한 사이" if req["appointment_type"] in CASUAL_TYPES else "업무·학교·기관 등 예의를 갖춰야 하는 사이",
        "day_reference": _day_ref(req)[0],
        "is_today": _day_ref(req)[1],
        "reason_category_hint": personal.get("category"),
        "demo_example_same_tone": _template_message(req, personal, tone, emergency),
    }
    user = json.dumps(info, ensure_ascii=False) + f"\n<reason>\n{req['reason']}\n</reason>"
    instructions = PROMPT
    if not emergency:
        style = tone if tone in TONES else "polite"
        if style != "polite":
            style += "_casual" if req["appointment_type"] in CASUAL_TYPES else "_respectful"
        instructions += (
            "\n\n이번 응답에서 message에만 적용할 작성 방식: "
            + MESSAGE_STYLE[style]
            + " demo_example_same_tone을 문장별 초안으로 삼아 실제 사유와 약속에 맞게 어휘를 고치되, 초안의 문장 끝맺음과 농담의 강도는 유지하십시오. 취소 사실이 한 번에 읽혀야 합니다."
        )
    raw = call_openai(instructions, user, temperature=0.7)
    out = {k: str(raw.get(k) or "").strip() for k in ("comment", "recommendation", "message")}
    if not all(out.values()):
        raise ApiError("AI 문구 누락")
    out["inspector_line"] = INSPECTOR_LINES[grade_key]
    out["source"] = "OpenAI"
    return out, None
