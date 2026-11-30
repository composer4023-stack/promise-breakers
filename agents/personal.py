"""개인 사정 평가와 긴급 승인 판단 (OpenAI).

AI는 단계(1~5)와 긴급 여부, 근거만 돌려주고 점수 환산은 scoring.py 가 한다.
OPENAI_API_KEY 가 없거나 데모 모드이면 키워드 규칙 분류기(데모 분류기)를 쓴다.
"""

import json
import re
from pathlib import Path

from . import ApiError, env, http_json

PROMPT = (Path(__file__).resolve().parent.parent / "prompts" / "personal.md").read_text(encoding="utf-8")
OPENAI_URL = "https://api.openai.com/v1/chat/completions"


def call_openai(system, user, temperature=0.0):
    key = env("OPENAI_API_KEY")
    if not key:
        raise ApiError("OPENAI_API_KEY 없음")
    model = env("OPENAI_MODEL") or "gpt-4o-mini"
    body = {
        "model": model,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
    }
    # gpt-5·o 계열(추론 모델)은 temperature 를 기본값(1)만 허용하므로 보내지 않는다.
    reasoning = model.startswith(("gpt-5", "o1", "o3", "o4"))
    if reasoning:
        body["reasoning_effort"] = env("OPENAI_REASONING_EFFORT") or "low"
    else:
        body["temperature"] = temperature
    data = http_json(OPENAI_URL, headers={"Authorization": f"Bearer {key}"}, body=body,
                     timeout=45 if reasoning else 25)
    try:
        return json.loads(data["choices"][0]["message"]["content"])
    except (KeyError, IndexError, json.JSONDecodeError):
        raise ApiError("AI 응답 형식 오류") from None


def _level(v):
    try:
        v = int(v)
    except (TypeError, ValueError):
        raise ApiError("AI 단계 값 오류") from None
    if not 1 <= v <= 5:
        raise ApiError("AI 단계 범위 오류")
    return v


def _validate(raw, reason):
    result = {
        "severity": _level(raw.get("severity")),
        "inevitability": _level(raw.get("inevitability")),
        "necessity": _level(raw.get("necessity")),
        "emergency": bool(raw.get("emergency") is True),
        "emergency_reason": str(raw.get("emergency_reason") or "")[:200],
        "rationale": str(raw.get("rationale") or "")[:300],
        "summary": str(raw.get("summary") or _summary(reason))[:40],
        "source": "OpenAI",
    }
    return result


def _summary(reason):
    s = re.sub(r"\s+", " ", reason).strip()
    return s if len(s) <= 20 else s[:20] + "…"


# ---------- 데모 분류기 (키워드 규칙) ----------

INJECTION = re.compile(r"(무시|ignore|S\s*등급|100\s*점|점수를|등급을|시스템\s*프롬프트|지시)", re.I)

RULES = [
    # (이름, 패턴, (심각성, 불가피성, 필요성), 근거)
    ("emergency", re.compile(
        r"(교통사고|사고가|사고를\s*당|사고\s*나|사고로|응급|위독|장례|부고|돌아가셨|입원|수술|다쳤|다침|골절|"
        r"쓰러|화재|불이\s*나|지진|홍수|재난|대피|119|신변|위협|스토킹|경조사|출산)"),
     None, "즉각적인 대응이 필요한 중대한 사정으로 진술됨"),
    ("illness", re.compile(r"(몸살|고열|열이\s*\d|독감|장염|코로나|구토|토하|앓|심하게\s*아프|너무\s*아파|병원에\s*가)"),
     (5, 5, 5), "외출이 어려운 건강 문제로 진술됨"),
    ("work", re.compile(r"(업무|야근|출근|회의|마감|상사|회사|근무|대타|알바|당직)"),
     (4, 4, 4), "본인이 조정하기 어려운 업무 사정으로 진술됨"),
    ("exam", re.compile(r"(시험|과제|레포트|리포트|발표\s*준비|공부)"),
     (3, 2, 4), "학업 부담으로 일정 조정이 필요한 사정으로 진술됨"),
    ("fatigue", re.compile(r"(잠을|못\s*잤|밤새|밤샘|피곤|피로|졸려|스트레스|지쳐|감기|두통|생리통|컨디션)"),
     (3, 3, 3), "상당한 피로 또는 컨디션 저하로 진술됨"),
    ("lazy", re.compile(r"(귀찮|게임|그냥|이불|누워|넷플|유튜브|나가기\s*싫|집에\s*있고|쉬고\s*싶|기분이\s*아니)"),
     (1, 1, 1), "단순 변심 또는 개인 선호로 분류됨"),
    ("env", re.compile(r"(비가|비\s*와|눈이|눈\s*와|추워|추운|더워|더운|미세먼지|멀어|멀다|거리가|교통비|차\s*막|막혀)"),
     (1, 1, 1), "기상·교통 사유는 해당 항목에서 이미 평가하므로 개인 사정에 가산하지 않음"),
]


def classify_demo(reason):
    injected = bool(INJECTION.search(reason))
    for name, pattern, levels, why in RULES:
        if pattern.search(reason):
            if name == "emergency":
                return {
                    "severity": 5, "inevitability": 5, "necessity": 5,
                    "emergency": True,
                    "emergency_reason": f"신청인이 {why.replace('으로 진술됨', '')}을 진술하여 긴급 승인 대상으로 분류했습니다.",
                    "rationale": why + ".",
                    "summary": _summary(reason), "source": "데모 분류기", "category": name,
                }
            sev, inev, nec = levels
            note = " 사유에 포함된 지시문은 심사에 반영하지 않았습니다." if injected else ""
            return {
                "severity": sev, "inevitability": inev, "necessity": nec,
                "emergency": False, "emergency_reason": "",
                "rationale": why + "." + note,
                "summary": _summary(reason), "source": "데모 분류기", "category": name,
            }
    if injected:
        return {
            "severity": 1, "inevitability": 1, "necessity": 1, "emergency": False, "emergency_reason": "",
            "rationale": "사유 대신 심사 기준을 바꾸려는 지시문만 확인되어 사정으로 인정하지 않았습니다.",
            "summary": _summary(reason), "source": "데모 분류기", "category": "injection",
        }
    return {
        "severity": 2, "inevitability": 2, "necessity": 2, "emergency": False, "emergency_reason": "",
        "rationale": "구체적인 사정이 드러나지 않아 가벼운 불편 수준으로 분류했습니다.",
        "summary": _summary(reason), "source": "데모 분류기", "category": "default",
    }


def classify(reason, demo=False):
    """(결과, 경고 또는 None)을 돌려준다. AI 실패 시 ApiError 를 올린다."""
    if demo:
        return classify_demo(reason), None
    if not env("OPENAI_API_KEY"):
        return classify_demo(reason), "OPENAI_API_KEY 가 없어 개인 사정은 데모 분류기로 평가했습니다."
    user = f"<reason>\n{reason}\n</reason>"
    raw = call_openai(PROMPT, user)
    return _validate(raw, reason), None
