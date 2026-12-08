@echo off
setlocal
cd /d "%~dp0.."
set HYBRIDTURTLE_SKIP_STARTUP_PRECACHE=true
echo. >> advisor-autopilot.log
echo [%date% %time%] Starting AI Portfolio Autopilot cycle... >> advisor-autopilot.log
call npm run advisor:autopilot >> advisor-autopilot.log 2>&1
set EXIT_CODE=%errorlevel%
echo [%date% %time%] Finished with exit code %EXIT_CODE% >> advisor-autopilot.log
exit /b %EXIT_CODE%
