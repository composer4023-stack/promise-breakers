"""외부 API 호출과 판단을 기능별로 한 파일에 둔다 (services/ 계층 없음)."""

import json
import os
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT = 8


class ApiError(Exception):
    """외부 API 조회 실패. 메시지에는 사용자 입력 원문이나 키를 넣지 않는다."""


def env(name):
    value = os.environ.get(name, "").strip()
    return value or None


def http_json(url, params=None, headers=None, body=None, timeout=TIMEOUT):
    if params:
        url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    data = None
    hdrs = {"User-Agent": "promise-breakers-mvp/0.1"}
    if headers:
        hdrs.update(headers)
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return json.loads(res.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise ApiError(f"HTTP {e.code}") from None
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise ApiError(f"연결 실패: {type(e).__name__}") from None
    except json.JSONDecodeError:
        raise ApiError("응답 형식 오류") from None
