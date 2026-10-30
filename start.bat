@echo off
title ECG Arrhythmia Telemetry System
echo.
echo ============================================================
echo   Real-Time ECG Arrhythmia Clinical Telemetry System
echo   Starting Backend (port 8000) and Frontend (port 3000)...
echo ============================================================
echo.

:: Start backend
echo [1/2] Starting FastAPI Backend on http://localhost:8000 ...
cd /d "%~dp0backend"
start "ECG-Backend" cmd /k "python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload"

:: Wait for backend to initialize
echo      Waiting 5 seconds for model to load...
timeout /t 5 /nobreak >nul

:: Start frontend
echo [2/2] Starting Next.js Frontend on http://localhost:3000 ...
cd /d "%~dp0frontend"
start "ECG-Frontend" cmd /k "npm run dev"

echo.
echo ============================================================
echo   System is starting up!
echo   Backend API:  http://localhost:8000/docs
echo   Frontend UI:  http://localhost:3000
echo   Both servers have been launched in separate terminal windows.
echo ============================================================
pause
