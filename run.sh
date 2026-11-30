#!/bin/sh
# macOS / Linux 실행 스크립트:  sh run.sh
cd "$(dirname "$0")" || exit 1
PY=python3
command -v python3 >/dev/null 2>&1 || PY=python
if ! command -v "$PY" >/dev/null 2>&1; then
  echo "[오류] Python 3.10 이상을 설치하세요: https://www.python.org/downloads/"
  exit 1
fi
echo "약속 파괴자 협회 서버를 켭니다. (끝내려면 Ctrl+C)"
"$PY" main_back.py --port 8000 --auto-port --open
