@echo off
setlocal
set "url=https://story-bank.story-bank.workers.dev/mcp"
set "dest=%USERPROFILE%\.agents\skills\story-bank"
where codex >nul 2>&1
if errorlevel 1 (
  echo Install Codex CLI first, then run this installer in your Codex terminal.
  goto :failed
)
call codex mcp get story-bank >nul 2>&1
if errorlevel 1 (
  set "action=add"
) else (
  set "action=login"
  call codex mcp get story-bank --json | powershell -NoProfile -Command "$c = ($input | Out-String | ConvertFrom-Json); if (-not $c.enabled -or $c.transport.url -cne $env:url) {exit 1}"
  if errorlevel 1 (
    echo Existing story-bank configuration differs. Check: codex mcp get story-bank
    goto :failed
  )
)
if not exist "%dest%" mkdir "%dest%"
copy /y "%~dp0SKILL.md" "%dest%\SKILL.md" >nul
if errorlevel 1 goto :failed
echo Authorize Story Bank in your browser. If needed, open the URL printed by Codex.
if "%action%"=="add" (
  call codex mcp add story-bank --url "%url%"
) else (
  call codex mcp login story-bank
)
if errorlevel 1 goto :failed
node "%~dp0setup-schedule.mjs"
if errorlevel 1 goto :failed
echo Ready. Start a new interactive Codex session in your project.
pause
exit /b 0
:failed
echo Installation incomplete.
pause
exit /b 1
