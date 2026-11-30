@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 약속 파괴자 협회 서버 (공유 모드)

set "PY="
python --version >nul 2>nul && set "PY=python"
if not defined PY py -3 --version >nul 2>nul && set "PY=py -3"
if not defined PY (
  echo.
  echo [오류] Python 을 찾을 수 없습니다.
  echo https://www.python.org/downloads/ 에서 Python 3.10 이상을 설치하고,
  echo 설치 첫 화면에서 "Add python.exe to PATH" 를 꼭 체크하세요.
  echo.
  pause
  exit /b 1
)

echo.
echo  약속 파괴자 협회 서버를 [공유 모드]로 켭니다. 같은 와이파이의 다른 기기에서도 접속할 수 있습니다.
echo  Windows 방화벽 창이 뜨면 '개인 네트워크' 허용을 눌러 주세요.
echo  잠시 후 브라우저가 열립니다. 안 열리면 아래에 표시되는 주소로 직접 접속하세요.
echo  이 창을 닫으면 사이트도 꺼집니다. 끝낼 때는 Ctrl+C 를 누르거나 창을 닫으세요.
echo.

%PY% main_back.py --port 8000 --auto-port --open --share

echo.
echo 서버가 종료되었습니다. 문제가 있으면 실행방법.md 의 '문제 해결'을 보세요.
pause
