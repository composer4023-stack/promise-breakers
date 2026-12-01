"""기획서 11장 기준표에 따른 점수 계산.

AI는 점수를 만들지 않는다. 이 파일만 점수를 계산한다.
조회하지 못한 값(None)은 0점이 아니라 '미조회'로 두고 배점에서 뺀 뒤 100점으로 환산한다.
"""

# 기획서 11.6 표 + 추가 유형. 추가 유형의 점수는 가장 가까운 기존 유형에 맞췄다.
APPOINTMENT_TYPES = {
    "friend": ("친구 모임", 5),
    "date": ("데이트", 4),
    "blind_date": ("소개팅", 4),       # 데이트 기준
    "family": ("가족 약속", 4),
    "club": ("동아리·동호회", 4),       # 친구와 학교 사이
    "hobby": ("운동·취미 수업", 4),
    "etc": ("기타", 3),
    "custom": ("직접 입력", 3),         # 기타 기준
    "reservation": ("병원·관공서 예약", 2),  # 업무 기준
    "school": ("학교", 2),
    "work": ("업무·회식", 2),
    "interview": ("면접·시험", 2),       # 업무 기준
}


def type_label(req):
    if req.get("appointment_type") == "custom" and req.get("custom_type"):
        return req["custom_type"]
    return APPOINTMENT_TYPES[req["appointment_type"]][0]

PARTNER_STATES = {
    "not_ready": ("준비 전", 3),
    "ready": ("준비 완료", 1),
    "moving": ("결제 또는 이동 중", 0),
}

IMPORTANCE_POINTS = {1: 5, 2: 4, 3: 3, 4: 1, 5: 0}

# 개인 사정 단계 → 점수 (11.4)
SEVERITY_POINTS = {1: 0, 2: 3, 3: 6, 4: 10, 5: 15}
INEVITABILITY_POINTS = {1: 0, 2: 3, 3: 6, 4: 10, 5: 15}
NECESSITY_POINTS = {1: 0, 2: 1, 3: 2, 4: 4, 5: 5}
SEVERITY_DESC = {1: "단순 변심·귀찮음", 2: "가벼운 피로·불편", 3: "상당한 피로·스트레스",
                 4: "일상생활에 영향", 5: "참석이 어려운 중대한 사정"}
INEVITABILITY_DESC = {1: "단순 변심·개인 선호", 2: "쉽게 조정 가능", 3: "어느 정도 조정 가능",
                      4: "조정하기 어려움", 5: "본인이 통제하기 어려움"}
NECESSITY_DESC = {1: "취소 필요성 낮음", 2: "참석 가능하나 부담", 3: "시간·장소 변경이 적절",
                  4: "연기·취소가 적절", 5: "참석이 사실상 어려움"}

GRADES = [
    (90, "S", "즉시 승인", "협회에서 적극적으로 파토를 권장합니다."),
    (75, "A", "취소 승인", "충분히 납득할 만한 사유입니다."),
    (50, "B", "조건부 승인", "다음 약속에서 커피를 구매하십시오."),
    (25, "C", "취소 반려", "외출 준비를 시작하십시오."),
    (0, "F", "악성 약속 파괴범", "협회에서도 보호해 드릴 수 없습니다."),
]
EMERGENCY_GRADE = {
    "grade": "긴급 승인",
    "verdict": "특별 승인",
    "phrase": "일반 심사를 생략하고 약속 취소를 승인합니다.",
}


def _item(label, max_points, points, basis):
    return {
        "label": label,
        "max": max_points,
        "points": points,
        "basis": basis,
        "available": points is not None,
    }


# ---------- 11.2 기상 및 대기질 (25) ----------

def precipitation_points(mm, probability):
    if mm is None:
        return None
    if mm <= 0:
        p = 0
    elif mm < 1:
        p = 1
    elif mm < 5:
        p = 3
    elif mm < 15:
        p = 5
    else:
        p = 7
    if probability is not None and probability >= 70:
        p += 1
    return min(p, 7)


def apparent_temp_points(t):
    if t is None:
        return None
    if t >= 30:
        if t >= 38:
            return 8
        if t >= 35:
            return 6
        if t >= 33:
            return 4
        return 2
    if t > 5:
        return 0
    if t > 0:
        return 2
    if t > -5:
        return 4
    if t > -10:
        return 6
    return 8


def wind_points(ms):
    if ms is None:
        return None
    if ms < 5:
        return 0
    if ms < 9:
        return 1
    if ms < 14:
        return 2
    return 4


def _pm_level(pm10, pm25):
    """미세먼지·초미세먼지 중 더 나쁜 등급 (0=좋음 ~ 3=매우 나쁨)."""
    levels = []
    if pm10 is not None:
        levels.append(0 if pm10 <= 30 else 1 if pm10 <= 80 else 2 if pm10 <= 150 else 3)
    if pm25 is not None:
        levels.append(0 if pm25 <= 15 else 1 if pm25 <= 35 else 2 if pm25 <= 75 else 3)
    return max(levels) if levels else None


PM_NAMES = ["좋음", "보통", "나쁨", "매우 나쁨"]


def dust_points(pm10, pm25):
    level = _pm_level(pm10, pm25)
    if level is None:
        return None, None
    return [0, 1, 3, 6][level], PM_NAMES[level]


# ---------- 11.3 교통 (20) ----------

def travel_time_points(minutes):
    """왕복 이동 시간(분) → 0~15점. 오래 걸릴수록 취소 명분이 커진다. 조회 실패(None)는 채점하지 않는다."""
    if minutes is None:
        return None
    for limit, p in ((30, 0), (60, 3), (90, 6), (120, 9), (180, 12)):
        if minutes < limit:
            return p
    return 15


def fare_points(won):
    """왕복 교통비(원) → 0~5점. 조회 실패(None)는 채점하지 않는다."""
    if won is None:
        return None
    for limit, p in ((3000, 0), (5000, 1), (10000, 2), (20000, 3)):
        if won < limit:
            return p
    return 5


# ---------- 11.5 적절성 (10) ----------

def notice_points(hours_left):
    """약속까지 남은 시간 → 0~5점. 미리 알릴수록 높고, 이미 지난 약속은 0점."""
    if hours_left < 0:
        return 0
    if hours_left >= 24:
        return 5
    if hours_left >= 6:
        return 4
    if hours_left >= 3:
        return 3
    if hours_left >= 1:
        return 2
    return 1


def penalty_points(won):
    """위약금 → 0~2점. 위약금이 없을수록 취소 부담이 적어 점수가 높다."""
    if won <= 0:
        return 2
    if won < 10000:
        return 1
    return 0


# ---------- 등급 ----------

def grade_for(score):
    for floor, grade, verdict, phrase in GRADES:
        if score >= floor:
            return {"grade": grade, "verdict": verdict, "phrase": phrase}
    return {"grade": "F", "verdict": GRADES[-1][2], "phrase": GRADES[-1][3]}


def _fmt(v, unit, digits=1):
    if v is None:
        return "미조회"
    if isinstance(v, float):
        v = round(v, digits)
    return f"{v}{unit}"


def compute_scores(req, env, personal, hours_left):
    """항목별 점수와 근거, 환산 총점, 등급을 계산한다.

    req: 정규화된 입력 dict, env: {"weather":..., "air":..., "traffic":...},
    personal: {"severity","inevitability","necessity"} 단계(1~5).
    """
    w = env.get("weather") or {}
    a = env.get("air") or {}
    t = env.get("traffic") or {}

    precip = precipitation_points(w.get("precipitation"), w.get("precipitation_probability"))
    temp = apparent_temp_points(w.get("apparent_temperature"))
    wind = wind_points(w.get("wind_speed"))
    dust, dust_name = dust_points(a.get("pm10"), a.get("pm2_5"))

    weather_items = [
        _item("강수량·강수확률", 7, precip,
              f"시간당 {_fmt(w.get('precipitation'), 'mm')}, 강수확률 {_fmt(w.get('precipitation_probability'), '%', 0)}"),
        _item("체감온도", 8, temp, f"체감 {_fmt(w.get('apparent_temperature'), '℃')}"),
        _item("풍속", 4, wind, f"풍속 {_fmt(w.get('wind_speed'), 'm/s')}"),
        _item("미세먼지", 6, dust,
              f"PM10 {_fmt(a.get('pm10'), '㎍/㎥', 0)}, PM2.5 {_fmt(a.get('pm2_5'), '㎍/㎥', 0)}"
              + (f" → {dust_name}" if dust_name else "")),
    ]

    rt_min = t.get("round_trip_minutes")
    rt_fare = t.get("round_trip_fare")
    est = " (편도×2" + (", 추정값" if t.get("estimated_values") else "") + ")" if t.get("estimated_round_trip") else ""
    mode = f"{t['mode']} · " if t.get("mode") else ""
    ow_min, ow_fare = t.get("one_way_minutes"), t.get("one_way_fare")
    traffic_items = [
        _item("왕복 이동 시간", 15, travel_time_points(rt_min),
              f"{mode}편도 {_fmt(ow_min, '분', 0)} → 왕복 {_fmt(rt_min, '분', 0)}{est}"),
        _item("왕복 교통비", 5, fare_points(rt_fare),
              f"{mode}편도 {'미조회' if ow_fare is None else format(int(ow_fare), ',') + '원'} → "
              f"왕복 {'미조회' if rt_fare is None else format(int(rt_fare), ',') + '원'}{est}"),
    ]

    sev = int(personal["severity"])
    inev = int(personal["inevitability"])
    nec = int(personal["necessity"])
    personal_items = [
        _item("심각성", 15, SEVERITY_POINTS[sev], f"{sev}단계 · {SEVERITY_DESC[sev]}"),
        _item("불가피성", 15, INEVITABILITY_POINTS[inev], f"{inev}단계 · {INEVITABILITY_DESC[inev]}"),
        _item("취소의 필요성", 5, NECESSITY_POINTS[nec], f"{nec}단계 · {NECESSITY_DESC[nec]}"),
    ]

    partner_label, partner_pts = PARTNER_STATES[req["partner_state"]]
    if hours_left < 0:
        notice_basis = "약속 시간 이후"
    else:
        notice_basis = f"약속까지 {hours_left:.1f}시간"
    appropriateness_items = [
        _item("통보 시점", 5, notice_points(hours_left), notice_basis),
        _item("상대방 준비 상황", 3, partner_pts, partner_label),
        _item("취소 위약금", 2, penalty_points(req["penalty"]), f"{req['penalty']:,}원"),
    ]

    _, type_pts = APPOINTMENT_TYPES[req["appointment_type"]]
    t_basis = type_label(req)
    if req["appointment_type"] == "custom":
        t_basis += " (직접 입력 → 기타 기준)"
    importance_items = [
        _item("약속 유형", 5, type_pts, t_basis),
        _item("설정 중요도", 5, IMPORTANCE_POINTS[req["importance"]], "★" * req["importance"] + "☆" * (5 - req["importance"])),
    ]

    categories = [
        {"key": "weather", "label": "기상 및 대기질 부담", "max": 25, "items": weather_items},
        {"key": "traffic", "label": "교통 부담", "max": 20, "items": traffic_items},
        {"key": "personal", "label": "개인 사정", "max": 35, "items": personal_items},
        {"key": "appropriateness", "label": "약속 취소의 적절성", "max": 10, "items": appropriateness_items},
        {"key": "importance", "label": "약속 중요도", "max": 10, "items": importance_items},
    ]

    earned = 0
    available_max = 0
    missing = []
    for cat in categories:
        cat_points = 0
        cat_avail = 0
        for it in cat["items"]:
            if it["available"]:
                cat_points += it["points"]
                cat_avail += it["max"]
            else:
                missing.append(f"{cat['label']} · {it['label']}")
        cat["points"] = cat_points
        cat["available_max"] = cat_avail
        earned += cat_points
        available_max += cat_avail

    raw_total = earned
    # 사사오입(half-up) 반올림. 파이썬 round()는 24.5 → 24 로 내려가므로 쓰지 않는다.
    total = int(earned / available_max * 100 + 0.5) if available_max else 0
    rescaled = available_max < 100
    return {
        "categories": categories,
        "raw_points": raw_total,
        "available_max": available_max,
        "total": int(total),
        "rescaled": rescaled,
        "missing": missing,
        "grade": grade_for(int(total)),
    }
