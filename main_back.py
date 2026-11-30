"""백엔드 실행 진입점.

파이썬 표준 라이브러리 HTTP 서버로 화면(static/)과 내부 API를 함께 제공한다.
외부 API 키는 서버 환경 변수(.env)에서만 읽고 브라우저로 보내지 않는다.

    python main_back.py                       # http://localhost:8000
    python main_back.py --port 8080
    python main_back.py --open --auto-port    # 빈 포트를 찾아 켜고 브라우저까지 연다 (실행.bat 이 사용)
"""

import argparse
import json
import os
import sys
import traceback
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"


def load_dotenv(path=ROOT / ".env"):
    """python-dotenv 없이 .env 를 읽는다. 이미 설정된 환경 변수는 덮어쓰지 않는다."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


load_dotenv()
sys.path.insert(0, str(ROOT))

import workflow  # noqa: E402
from agents import env, places, records  # noqa: E402

SHARE_BASE = None  # --share 로 켜면 같은 와이파이의 다른 기기에서 열 수 있는 주소

MAX_BODY = 20_000


def key_status():
    return {
        "kakao": bool(env("KAKAO_REST_API_KEY")),
        "odsay": bool(env("ODSAY_API_KEY")),
        "openai": bool(env("OPENAI_API_KEY")),
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    # 요청 로그에 쿼리스트링(장소 검색어)을 남기지 않는다.
    def log_message(self, fmt, *args):
        path = urlparse(self.path).path
        sys.stderr.write(f"[{self.log_date_time_string()}] {self.command} {path} {args[1] if len(args) > 1 else ''}\n")

    def end_headers(self):
        if self.path.endswith((".js", ".css", ".html")) or self.path == "/":
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, status, payload):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise ValueError("too large")
        return json.loads(self.rfile.read(length).decode("utf-8") or "{}")

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/config":
            keys = key_status()
            return self._json(200, {
                "keys": keys,
                # 실제 조회에 필요한 키가 하나도 없으면 데모 모드를 기본으로 켠다.
                "demo_default": not any(keys.values()),
                "scenarios": workflow.scenarios(),
                "share_base": SHARE_BASE,
            })
        if url.path == "/api/places":
            q = (parse_qs(url.query).get("q") or [""])[0][:50]
            demo = (parse_qs(url.query).get("demo") or ["false"])[0] == "true"
            return self._json(200, places.search(q, demo=demo))
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if url.path == "/api/ledger":
                return self._json(200, records.ledger(q.get("owner")))
            if url.path == "/api/group":
                if q.get("id"):
                    return self._json(200, records.proposal_status(q.get("owner"), q["id"]))
                return self._json(200, {"proposals": records.list_proposals(q.get("owner"))})
            if url.path == "/api/vote":
                return self._json(200, records.vote_view(q.get("t")))
        except records.StoreError as e:
            return self._json(e.status, {"error": "store", "message": str(e)})
        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        try:
            body = self._body()
        except (ValueError, json.JSONDecodeError):
            return self._json(400, {"error": "bad_request", "message": "요청 형식이 올바르지 않습니다."})
        try:
            if url.path == "/api/judge":
                return self._json(200, workflow.judge(body))
            if url.path == "/api/message":
                return self._json(200, workflow.regenerate_message(body))
            if url.path == "/api/owner":
                return self._json(200, {"owner": records.new_owner()})
            o = body.get("owner")
            routes = {
                "/api/contacts": lambda: records.create_contact(o, body.get("alias")),
                "/api/records/confirm": lambda: records.confirm_cancel(
                    o, body.get("appointment_id"), body.get("contacts"),
                    "self_leave" if body.get("kind") == "self_leave" else "cancel",
                    body.get("appt_label", ""), body.get("appt_datetime", "")),
                "/api/penalty": lambda: records.set_penalty_status(o, body.get("penalty_id"), body.get("status")),
                "/api/alerts/seen": lambda: records.mark_alerts_seen(o),
                "/api/group/create": lambda: records.create_proposal(
                    o, body.get("appointment_id"), body.get("participants"), body.get("public_reason"),
                    body.get("proposal_type"), body.get("new_schedule"), body.get("deadline_hours"),
                    body.get("appt_label", ""), body.get("appt_datetime", "")),
                "/api/group/withdraw": lambda: records.withdraw(o, body.get("id")),
                "/api/group/reissue": lambda: records.reissue(o, body.get("id"), body.get("participant_id")),
                "/api/group/finalize": lambda: records.finalize(o, body.get("id"), body.get("kind"), body.get("contacts")),
                "/api/vote": lambda: records.vote(body.get("t"), body.get("choice")),
            }
            if url.path in routes:
                return self._json(200, routes[url.path]())
            return self._json(404, {"error": "not_found"})
        except records.StoreError as e:
            return self._json(e.status, {"error": "store", "message": str(e)})
        except workflow.InputError as e:
            return self._json(400, {"error": "invalid_input", "errors": e.errors})
        except workflow.AiError as e:
            return self._json(502, {"error": "ai_failed", "message": str(e), "retry": True})
        except Exception:  # noqa: BLE001
            # 취소 사유 원문이 로그에 남지 않도록 스택만 출력한다.
            traceback.print_exc(limit=3)
            return self._json(500, {"error": "server_error", "message": "서버 오류가 발생했습니다. 다시 시도해 주세요."})


class Server(ThreadingHTTPServer):
    # Windows 에서 SO_REUSEADDR 를 켜면 이미 쓰는 포트에 두 번째 서버가 조용히 겹쳐 붙어
    # 요청이 멈춘다. 포트를 독점하게 해서 겹치면 바로 오류가 나도록 한다.
    allow_reuse_address = os.name != "nt"
    daemon_threads = True

    def server_bind(self):
        import socket
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def lan_ip():
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # 실제로 패킷을 보내지 않고 내 사설 IP만 알아낸다
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8000)))
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--open", action="store_true", help="서버가 켜지면 브라우저를 연다")
    parser.add_argument("--auto-port", action="store_true", help="포트가 사용 중이면 다음 빈 포트를 쓴다")
    parser.add_argument("--share", action="store_true",
                        help="같은 와이파이의 다른 기기에서도 접속 가능하게 연다 (그룹 동의 링크 공유용)")
    args = parser.parse_args()
    if args.share:
        args.host = "0.0.0.0"
    keys = key_status()
    mode = "실제 API 일부 사용 가능" if any(keys.values()) else "API 키 없음 → 데모 모드 기본"
    server = None
    tries = range(args.port, args.port + 20) if args.auto_port else [args.port]
    for port in tries:
        try:
            server = Server((args.host, port), Handler)
            break
        except OSError:
            if args.auto_port:
                print(f"{port} 포트는 사용 중이라 다음 포트를 찾습니다...")
    if server is None:
        print(f"[오류] {args.port} 포트를 이미 다른 프로그램(또는 이미 켜 둔 서버)이 쓰고 있습니다.")
        print(f"       이미 켜 둔 창을 닫거나, 다른 포트로 실행하세요: python main_back.py --port {args.port + 80}")
        sys.exit(1)
    url = f"http://localhost:{port}"
    print(f"약속 파괴자 협회 개점: {url}  ({mode}: {keys})", flush=True)
    if args.share:
        global SHARE_BASE
        SHARE_BASE = f"http://{lan_ip()}:{port}"
        print(f"공유 모드: 같은 와이파이의 다른 기기는 {SHARE_BASE} 로 접속합니다.", flush=True)
    if args.open:
        import threading
        import webbrowser
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n서버를 종료합니다.")


if __name__ == "__main__":
    main()
