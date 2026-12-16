@echo off
rem Start the stock register. Open http://localhost:5000 in the browser.
cd /d "%~dp0"
python -m pip install -q -r requirements.txt
python -m inventory.app
pause
