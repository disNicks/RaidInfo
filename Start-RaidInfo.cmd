@echo off
setlocal
set "RAIDINFO_NODE=%~dp0runtime\node.exe"
if not exist "%RAIDINFO_NODE%" (
  where /q node.exe
  if errorlevel 1 (
    echo Download the Windows release from https://github.com/disNicks/RaidInfo/releases/latest
    echo Running from source requires Node.js 22 or later.
    pause
    exit /b 1
  )
  set "RAIDINFO_NODE=node.exe"
)
"%RAIDINFO_NODE%" "%~dp0launcher\local.mjs" %*
if errorlevel 1 (
  pause
  exit /b 1
)
