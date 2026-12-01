@echo off
rem ------------------------------------------------------------------
rem  Promise Breakers Association - Windows launcher
rem  This file is ASCII-only on purpose: Windows cmd misreads batch files
rem  that contain Korean text when the file is downloaded with LF line
rem  endings (for example via GitHub 'Download ZIP').
rem  Korean guidance is printed by Python (main_back.py) instead.
rem ------------------------------------------------------------------
cd /d "%~dp0"
title Promise Breakers server (share mode)

if not exist "%~dp0main_back.py" goto :nozip

set "PY="
python --version >nul 2>nul && set "PY=python"
if not defined PY py -3 --version >nul 2>nul && set "PY=py -3"
if not defined PY goto :nopython

echo.
echo  Starting in SHARE mode: other devices on the same Wi-Fi can open the links.
echo  If a Windows Firewall window appears, allow 'Private networks'.
echo  Keep this window open while using the site. Close it (or press Ctrl+C) to stop.
echo.
%PY% main_back.py --port 8000 --auto-port --open --share
echo.
echo  Server stopped. If something went wrong, see the troubleshooting section in the guide file.
pause
exit /b 0

:nozip
echo.
echo  [ERROR] main_back.py was not found next to this file.
echo  You are probably running this file directly inside the ZIP.
echo  Right-click the ZIP file - 'Extract All', then run this file
echo  from the extracted folder.
echo.
pause
exit /b 1

:nopython
echo.
echo  [ERROR] Python was not found.
echo  Install Python 3.10 or newer from https://www.python.org/downloads/
echo  On the first install screen, CHECK 'Add python.exe to PATH'.
echo  Then close this window and run this file again.
echo.
start "" https://www.python.org/downloads/
pause
exit /b 1
