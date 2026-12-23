@echo off
rem Starts the General Relativity Simulator on this PC and opens it in its own window.
rem Leave this window open while you use it; close it to stop.
rem   "Start GR Simulator.bat" --lan   also lets a phone on the same Wi-Fi open it.
rem It uses port 5191, or the next free one up to 5199 if another program has it.
rem Started twice, it just opens the copy that is already running.
title GR Simulator
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo The simulator needs Node.js to run on this PC.
  echo Install the LTS version from https://nodejs.org and then start this again.
  echo.
  echo Opening the online version instead: https://rdonegan5.github.io/GeneralRelativitySim/
  start "" "https://rdonegan5.github.io/GeneralRelativitySim/"
  pause
  exit /b 1
)
echo Starting the GR Simulator. Close this window to stop it.
echo.
node scripts\serve.mjs --open %*
if errorlevel 1 pause
