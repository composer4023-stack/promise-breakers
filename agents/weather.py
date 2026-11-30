"""날씨·대기질 조회 (Open-Meteo, API 키 불필요).

약속 장소(목적지) 좌표와 약속 시각의 시간대 값을 쓴다.
조회 범위를 벗어나거나 실패하면 해당 값은 None(미조회)으로 둔다.
"""

from datetime import datetime

from . import ApiError, http_json

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
TZ = "Asia/Seoul"


def _pick_hour(hourly, when, keys):
    times = hourly.get("time") or []
    target = when.strftime("%Y-%m-%dT%H:00")
    if target not in times:
        raise ApiError("해당 시각 데이터 없음")
    i = times.index(target)
    return {k: (hourly.get(k) or [None] * len(times))[i] for k in keys}


def fetch_weather(lat, lon, when: datetime, now: datetime):
    day = when.strftime("%Y-%m-%d")
    keys = ["precipitation", "precipitation_probability", "apparent_temperature", "wind_speed_10m"]
    data = http_json(FORECAST_URL, {
        "latitude": lat, "longitude": lon, "timezone": TZ,
        "hourly": ",".join(keys), "wind_speed_unit": "ms",
        "start_date": day, "end_date": day,
    })
    v = _pick_hour(data.get("hourly", {}), when, keys)
    return {
        "precipitation": v["precipitation"],
        "precipitation_probability": v["precipitation_probability"],
        "apparent_temperature": v["apparent_temperature"],
        "wind_speed": v["wind_speed_10m"],
        "kind": "관측·분석값" if when <= now else "예보",
        "source": "Open-Meteo Weather API",
        "base_time": when.strftime("%Y-%m-%d %H:00"),
        "fetched_at": now.strftime("%Y-%m-%d %H:%M"),
    }


def fetch_air(lat, lon, when: datetime, now: datetime):
    day = when.strftime("%Y-%m-%d")
    data = http_json(AIR_URL, {
        "latitude": lat, "longitude": lon, "timezone": TZ,
        "hourly": "pm10,pm2_5", "start_date": day, "end_date": day,
    })
    v = _pick_hour(data.get("hourly", {}), when, ["pm10", "pm2_5"])
    if v["pm10"] is None and v["pm2_5"] is None:
        raise ApiError("대기질 값 없음")
    return {
        "pm10": v["pm10"],
        "pm2_5": v["pm2_5"],
        "kind": "관측·분석값" if when <= now else "예보",
        "source": "Open-Meteo Air Quality API",
        "base_time": when.strftime("%Y-%m-%d %H:00"),
        "fetched_at": now.strftime("%Y-%m-%d %H:%M"),
    }
