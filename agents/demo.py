"""데모 모드 데이터.

API 키 없이 전체 흐름을 시연하기 위한 가짜 기상·교통 값이다.
응답에는 항상 '데모 데이터'로 표시한다. 같은 입력이면 같은 값이 나오도록 입력으로 시드를 만든다.
"""

import hashlib
import math
import random
from datetime import datetime, timedelta

from . import traffic as traffic_agent

# 발표용 시나리오 3종 (기획서 20장 제안). 신청서 입력값 + 고정 환경값.
SCENARIOS = {
    "s": {
        "title": "S 등급 · 태풍 속 원정 모임",
        "form": {
            "appointment_type": "friend", "hours_from_now": 50,
            "origin": "우리 집", "destination": "부산역", "transport": "transit",
            "penalty": 0, "importance": 1, "partner_state": "not_ready",
            "reason": "어제부터 심한 몸살에 열이 나서 외출이 어려워요.",
        },
        "env": {
            "weather": {"precipitation": 18.4, "precipitation_probability": 95,
                        "apparent_temperature": 38.6, "wind_speed": 15.2},
            "air": {"pm10": 96, "pm2_5": 41},
            "traffic": {"one_way_minutes": 165, "one_way_fare": 11800, "distance_km": 325.4},
        },
    },
    "f": {
        "title": "F 등급 · 집 앞 회식 노쇼",
        "form": {
            "appointment_type": "work", "hours_from_now": 0.5,
            "origin": "강남역", "destination": "강남역", "transport": "transit",
            "penalty": 15000, "importance": 5, "partner_state": "moving",
            "reason": "그냥 나가기 귀찮음. 집에서 게임하고 싶어요.",
        },
        "env": {
            "weather": {"precipitation": 0.0, "precipitation_probability": 5,
                        "apparent_temperature": 21.3, "wind_speed": 1.8},
            "air": {"pm10": 18, "pm2_5": 8},
            "traffic": {"one_way_minutes": 9, "one_way_fare": 1400, "distance_km": 0.0},
        },
    },
    "emergency": {
        "title": "긴급 승인 · 가족의 사고",
        "form": {
            "appointment_type": "date", "hours_from_now": 3,
            "origin": "홍대입구역", "destination": "잠실역", "transport": "transit",
            "penalty": 30000, "importance": 4, "partner_state": "ready",
            "reason": "가족이 교통사고를 당해서 지금 병원으로 가야 해요.",
        },
        "env": {
            "weather": {"precipitation": 0.4, "precipitation_probability": 40,
                        "apparent_temperature": 3.1, "wind_speed": 4.2},
            "air": {"pm10": 44, "pm2_5": 22},
            "traffic": {"one_way_minutes": 52, "one_way_fare": 1550, "distance_km": 19.8},
        },
    },
}


def scenario_list(now: datetime):
    out = []
    for key, sc in SCENARIOS.items():
        form = dict(sc["form"])
        when = now + timedelta(hours=form.pop("hours_from_now"))
        form["datetime"] = when.strftime("%Y-%m-%dT%H:%M")
        out.append({"key": key, "title": sc["title"], "form": form})
    return out


def _haversine_km(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, (a["y"], a["x"], b["y"], b["x"]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def _seed(*parts):
    return int(hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()[:12], 16)




def _demo_route(origin, dest, mode):
    """API가 필요한 수단(대중교통·자차·택시)의 데모 값."""
    km = _haversine_km(origin, dest) * 1.3  # 실제 경로는 직선보다 김
    if mode == "taxi":
        minutes = 5 + km / 30 * 60
        fare = 4800 + max(0, km - 1.6) * 1000 * 100 / 131 if km > 0 else 4800
    elif mode == "car":
        minutes = 5 + km / 35 * 60
        fare = km * 140 + (int(km / 50) * 2000 if km > 30 else 0)
    else:
        minutes = 10 + km / 25 * 60
        fare = 1400 + max(0, int((km - 10) / 5)) * 100 if km < 60 else 1400 + km * 80
    return {"one_way_minutes": round(minutes), "one_way_fare": int(round(fare, -2)), "distance_km": round(km, 1)}


def generate(origin, dest, when: datetime, mode, now: datetime, scenario=None, manual_minutes=None, manual_fare=None):
    """데모 기상·대기질·교통 값."""
    meta = {"source": "데모 데이터", "kind": "데모", "base_time": when.strftime("%Y-%m-%d %H:00"),
            "fetched_at": now.strftime("%Y-%m-%d %H:%M")}
    if scenario in SCENARIOS:
        e = SCENARIOS[scenario]["env"]
        weather, air, t = dict(e["weather"]), dict(e["air"]), dict(e["traffic"])
    else:
        rng = random.Random(_seed(dest["name"], when.strftime("%Y-%m-%d %H")))
        month = when.month
        # 계절별 대략적인 체감온도 범위
        base = {12: -4, 1: -7, 2: -3, 3: 6, 4: 13, 5: 19, 6: 24, 7: 29, 8: 30, 9: 24, 10: 15, 11: 6}[month]
        rain_chance = 0.45 if month in (6, 7, 8) else 0.2
        rainy = rng.random() < rain_chance
        weather = {
            "precipitation": round(rng.choice([0.3, 1.5, 4.2, 8.0, 16.5]), 1) if rainy else 0.0,
            "precipitation_probability": rng.randint(60, 95) if rainy else rng.randint(0, 30),
            "apparent_temperature": round(base + rng.uniform(-5, 5), 1),
            "wind_speed": round(rng.uniform(0.5, 10.0), 1),
        }
        spring = month in (3, 4, 5, 12, 1, 2)
        pm10 = rng.randint(20, 140 if spring else 70)
        air = {"pm10": pm10, "pm2_5": max(5, int(pm10 * rng.uniform(0.4, 0.6)))}
        t = None

    if t is None and mode in ("walk", "kickboard", "plane", "ship"):
        # API 없이 계산하는 수단은 실제 모드와 같은 계산을 쓴다.
        traffic = traffic_agent.estimate(origin, dest, mode, now, manual_minutes, manual_fare)
        traffic["note"] = "데모 모드 · " + traffic["note"]
        return {"weather": {**weather, **meta}, "air": {**air, **meta}, "traffic": traffic}

    if t is None:
        t = _demo_route(origin, dest, mode)
    traffic = {
        "mode": traffic_agent.MODES.get(mode, "대중교통"),
        "mode_key": mode,
        "one_way_minutes": t["one_way_minutes"],
        "one_way_fare": t["one_way_fare"],
        "distance_km": t["distance_km"],
        "round_trip_minutes": t["one_way_minutes"] * 2,
        "round_trip_fare": t["one_way_fare"] * 2,
        "estimated_round_trip": True,
        "note": "데모 데이터입니다. 실제 경로 조회 결과가 아닙니다.",
        **meta,
    }
    return {"weather": {**weather, **meta}, "air": {**air, **meta}, "traffic": traffic}
