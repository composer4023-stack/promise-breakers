"""교통 부담 조회.

| 이동 수단 | 출처 |
| --- | --- |
| 대중교통 | ODsay LAB 대중교통 길찾기 API (ODSAY_API_KEY) |
| 자차 | 카카오모빌리티 길찾기 API (KAKAO_REST_API_KEY) · 유류비는 거리로 추정 |
| 택시 | 카카오모빌리티 길찾기 API 예상 택시요금 |
| 도보 · 전동 킥보드 | 좌표 거리 계산 (API 없음, 추정) |
| 비행기 · 배 | 신청인 직접 입력, 없으면 거리 기반 추정 |

모든 결과는 편도 기준이라 왕복은 편도×2로 환산하고 추정값임을 표시한다.
현재 경로 정보 기준이며 미래 교통 상황을 확정하지 않는다.
"""

import math

from . import ApiError, env, http_json

ODSAY_URL = "https://api.odsay.com/v1/api/searchPubTransPathT"
KAKAO_NAVI_URL = "https://apis-navi.kakaomobility.com/v1/directions"

MODES = {
    "transit": "대중교통",
    "car": "자차",
    "taxi": "택시",
    "walk": "도보",
    "kickboard": "전동 킥보드",
    "plane": "비행기",
    "ship": "배",
}
MANUAL_MODES = {"plane", "ship"}
FUEL_WON_PER_KM = 140  # 휘발유 약 1,650원/L ÷ 연비 약 12km/L


def haversine_km(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, (a["y"], a["x"], b["y"], b["x"]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def _result(one_way_min, one_way_fare, distance_km, mode, source, now, note, estimated_values=False):
    return {
        "mode": MODES[mode],
        "mode_key": mode,
        "one_way_minutes": round(one_way_min),
        "one_way_fare": int(round(one_way_fare, -2)) if one_way_fare is not None else None,
        "distance_km": round(distance_km, 1) if distance_km is not None else None,
        "round_trip_minutes": round(one_way_min) * 2,
        "round_trip_fare": int(round(one_way_fare, -2)) * 2 if one_way_fare is not None else None,
        "estimated_round_trip": True,
        "estimated_values": estimated_values,
        "source": source,
        "fetched_at": now.strftime("%Y-%m-%d %H:%M"),
        "note": note,
    }


def estimate(origin, dest, mode, now, manual_minutes=None, manual_fare=None):
    """API 없이 계산하는 이동 수단 (도보, 킥보드, 비행기, 배)."""
    km = haversine_km(origin, dest)
    if mode == "walk":
        d = km * 1.25
        return _result(d / 4.5 * 60, 0, d, mode, "좌표 거리 계산", now,
                       "직선거리×1.25, 시속 4.5km로 계산한 추정값입니다.", True)
    if mode == "kickboard":
        d = km * 1.3
        minutes = d / 15 * 60 + 3
        return _result(minutes, 1000 + 150 * minutes, d, mode, "좌표 거리 계산", now,
                       "직선거리×1.3, 시속 15km, 기본요금 1,000원+분당 150원으로 가정한 추정값입니다.", True)
    if mode in MANUAL_MODES and manual_minutes is not None:
        fare = manual_fare if manual_fare is not None else None
        return _result(manual_minutes, fare, km, mode, "신청인 직접 입력", now,
                       "신청인이 입력한 편도 소요 시간·요금입니다. 거리는 직선거리입니다."
                       + ("" if fare is not None else " 요금은 입력하지 않아 미조회입니다."))
    if mode == "plane":
        minutes = km / 600 * 60 + 90
        return _result(minutes, 50000 + km * 80, km, mode, "거리 기반 추정", now,
                       "비행 시속 600km에 공항 이동·수속 90분, 운임 5만 원+km당 80원을 가정한 추정값입니다.", True)
    if mode == "ship":
        d = km * 1.2
        return _result(d / 30 * 60 + 40, 10000 + d * 150, d, mode, "거리 기반 추정", now,
                       "항로 거리(직선×1.2), 시속 30km, 승선 수속 40분, 운임 1만 원+km당 150원을 가정한 추정값입니다.", True)
    raise ApiError("추정할 수 없는 이동 수단")


def _kakao_route(origin, dest, key):
    data = http_json(KAKAO_NAVI_URL, {
        "origin": f"{origin['x']},{origin['y']}", "destination": f"{dest['x']},{dest['y']}",
    }, {"Authorization": f"KakaoAK {key}"})
    routes = data.get("routes") or []
    if not routes or routes[0].get("result_code") != 0:
        raise ApiError("자동차 경로 없음")
    return routes[0]["summary"]


def fetch_traffic(origin, dest, mode, now, manual_minutes=None, manual_fare=None):
    if mode in ("walk", "kickboard", "plane", "ship"):
        return estimate(origin, dest, mode, now, manual_minutes, manual_fare)

    if mode == "transit":
        key = env("ODSAY_API_KEY")
        if not key:
            raise ApiError("ODSAY_API_KEY 없음")
        data = http_json(ODSAY_URL, {
            "SX": origin["x"], "SY": origin["y"], "EX": dest["x"], "EY": dest["y"], "apiKey": key,
        })
        paths = (data.get("result") or {}).get("path") or []
        if not paths:
            raise ApiError("대중교통 경로 없음")
        info = paths[0]["info"]
        dist = info.get("totalDistance")
        return _result(info["totalTime"], info.get("payment"), dist / 1000 if dist is not None else None, mode,
                       "ODsay 대중교통 길찾기", now, "현재 경로 정보 기준이며 약속 시각의 실제 교통 상황과 다를 수 있습니다.")

    key = env("KAKAO_REST_API_KEY")
    if not key:
        raise ApiError("KAKAO_REST_API_KEY 없음")
    s = _kakao_route(origin, dest, key)
    fare = s.get("fare") or {}
    km = (s.get("distance") or 0) / 1000
    toll = fare.get("toll") or 0
    if mode == "taxi":
        return _result(s["duration"] / 60, (fare.get("taxi") or 0) + toll, km, mode, "카카오모빌리티 길찾기", now,
                       "예상 택시요금과 통행료입니다. 현재 경로 정보 기준입니다.")
    return _result(s["duration"] / 60, toll + km * FUEL_WON_PER_KM, km, mode, "카카오모빌리티 길찾기", now,
                   f"소요 시간·거리·통행료는 길찾기 결과이고, 유류비는 km당 {FUEL_WON_PER_KM}원으로 추정했습니다.")
