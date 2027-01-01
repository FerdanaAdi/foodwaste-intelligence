@echo off
rem FWI LOCAL_OPERATOR launcher (ADR-005). Usage: fwi-local.cmd start^|stop^|restart^|status [-NoBrowser]
powershell.exe -NoProfile -File "%~dp0fwi-local.ps1" %*
exit /b %ERRORLEVEL%
