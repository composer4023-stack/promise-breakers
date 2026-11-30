"""장소·주소 검색과 좌표 변환.

- KAKAO_REST_API_KEY 가 있으면: 카카오 로컬 '주소 검색' + '키워드 검색'을 함께 쓴다.
  (도로명·지번 주소와 '강남역' 같은 장소 이름을 모두 받는다)
- 키가 없으면(실제 모드): 내장 목록 + OpenStreetMap Nominatim 주소 검색으로 대체한다.
- 데모 모드: 내장 장소 목록만 쓴다. 내장 목록의 좌표는 실제 좌표다.
"""

from . import ApiError, env, http_json

KAKAO_KEYWORD_URL = "https://dapi.kakao.com/v2/local/search/keyword.json"
KAKAO_ADDRESS_URL = "https://dapi.kakao.com/v2/local/search/address.json"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"

# (이름, 주소, 경도 x, 위도 y)
BUILTIN_PLACES = [
    ("서울역", "서울 용산구 한강대로 405", 126.9707, 37.5547),
    ("강남역", "서울 강남구 강남대로 396", 127.0276, 37.4979),
    ("홍대입구역", "서울 마포구 양화로 160", 126.9246, 37.5572),
    ("신촌역", "서울 서대문구 신촌로 90", 126.9368, 37.5552),
    ("건대입구역", "서울 광진구 아차산로 243", 127.0702, 37.5404),
    ("잠실역", "서울 송파구 올림픽로 265", 127.1000, 37.5133),
    ("성수역", "서울 성동구 아차산로 100", 127.0557, 37.5446),
    ("여의도역", "서울 영등포구 여의나루로 40", 126.9243, 37.5216),
    ("이태원역", "서울 용산구 이태원로 177", 126.9946, 37.5345),
    ("종로3가역", "서울 종로구 돈화문로 30", 126.9917, 37.5714),
    ("혜화역", "서울 종로구 대학로 120", 127.0019, 37.5822),
    ("노원역", "서울 노원구 상계로 69", 127.0617, 37.6550),
    ("신림역", "서울 관악구 남부순환로 1614", 126.9296, 37.4842),
    ("사당역", "서울 동작구 남부순환로 2089", 126.9816, 37.4766),
    ("김포공항", "서울 강서구 하늘길 112", 126.8013, 37.5587),
    ("인천국제공항", "인천 중구 공항로 272", 126.4407, 37.4602),
    ("판교역", "경기 성남시 분당구 판교역로 160", 127.1112, 37.3948),
    ("수원역", "경기 수원시 팔달구 덕영대로 924", 127.0001, 37.2659),
    ("인천터미널역", "인천 미추홀구 연남로 35", 126.7016, 37.4425),
    ("인천항 연안여객터미널", "인천 중구 연안부두로 70", 126.6005, 37.4527),
    ("일산 정발산역", "경기 고양시 일산동구 중앙로 1305", 126.7733, 37.6597),
    ("부산역", "부산 동구 중앙대로 206", 129.0399, 35.1151),
    ("김해국제공항", "부산 강서구 공항진입로 108", 128.9480, 35.1731),
    ("부산항 국제여객터미널", "부산 동구 충장대로 206", 129.0485, 35.1170),
    ("대전역", "대전 동구 중앙로 215", 127.4342, 36.3324),
    ("대구 동대구역", "대구 동구 동대구로 550", 128.6283, 35.8794),
    ("광주 송정역", "광주 광산구 상무대로 201", 126.7930, 35.1374),
    ("목포항 연안여객터미널", "전남 목포시 해안로 185", 126.3848, 34.7838),
    ("강릉역", "강원 강릉시 용지로 176", 128.8986, 37.7640),
    ("제주국제공항", "제주 제주시 공항로 2", 126.4930, 33.5070),
    ("제주항 연안여객터미널", "제주 제주시 임항로 111", 126.5428, 33.5199),
    ("우리 집", "내 방 침대 위 (데모)", 126.9780, 37.5665),
]


def _norm(s):
    return (s or "").replace(" ", "")


def _builtin(q, limit=10):
    q = _norm(q)
    hits = [p for p in BUILTIN_PLACES if not q or q in _norm(p[0]) or q in _norm(p[1])]
    return [{"name": n, "address": a, "x": x, "y": y, "source": "내장 장소 목록", "kind": "장소"}
            for n, a, x, y in hits[:limit]]


def _kakao(q, key):
    headers = {"Authorization": f"KakaoAK {key}"}
    out = []
    # 1) 주소 검색 (도로명·지번)
    try:
        data = http_json(KAKAO_ADDRESS_URL, {"query": q, "size": 5}, headers)
        for d in data.get("documents", []):
            road = (d.get("road_address") or {}).get("address_name")
            jibun = (d.get("address") or {}).get("address_name")
            name = road or jibun or d.get("address_name")
            out.append({"name": name, "address": jibun if road and jibun else (d.get("address_name") or ""),
                        "x": float(d["x"]), "y": float(d["y"]), "source": "카카오 주소 검색", "kind": "주소"})
    except ApiError:
        pass
    # 2) 키워드(장소 이름) 검색
    data = http_json(KAKAO_KEYWORD_URL, {"query": q, "size": 10}, headers)
    for d in data.get("documents", []):
        out.append({"name": d.get("place_name"), "address": d.get("road_address_name") or d.get("address_name"),
                    "x": float(d["x"]), "y": float(d["y"]), "source": "카카오 로컬", "kind": "장소"})
    return out[:12]


def _nominatim(q):
    data = http_json(NOMINATIM_URL, {"q": q, "format": "jsonv2", "countrycodes": "kr", "limit": 6,
                                     "accept-language": "ko"})
    out = []
    for d in data if isinstance(data, list) else []:
        label = d.get("display_name") or ""
        parts = [p.strip() for p in label.split(",")]
        out.append({"name": d.get("name") or parts[0], "address": " ".join(reversed(parts[1:-1]))[:80],
                    "x": float(d["lon"]), "y": float(d["lat"]), "source": "OpenStreetMap 주소 검색", "kind": "주소"})
    return out


def search(q, demo=False):
    q = (q or "").strip()
    key = env("KAKAO_REST_API_KEY")
    if demo:
        return {"places": _builtin(q), "source": "내장 장소 목록", "kakao": False}
    if key:
        try:
            return {"places": _kakao(q, key), "source": "카카오 로컬", "kakao": True}
        except ApiError:
            pass  # 카카오 실패 시 아래 대체 검색으로
    places = _builtin(q, 5)
    if len(q) >= 2:
        try:
            places += _nominatim(q)
        except ApiError:
            pass
    return {"places": places, "source": "내장 목록 + OpenStreetMap", "kakao": False}
