@echo off
title MapMind — Startup
echo.
echo  MapMind — Agentic Map Validation
echo  ===================================
echo.

REM Check Python
python --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python not found. Install from https://python.org
    pause & exit /b 1
)

REM Check Node
node --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js not found. Install from https://nodejs.org
    pause & exit /b 1
)

REM Install backend deps if needed
echo [1/4] Checking backend dependencies...
cd backend
pip install -r requirements.txt -q
cd ..

REM Install frontend deps if needed
echo [2/4] Checking frontend dependencies...
cd frontend
if not exist node_modules (
    echo Installing frontend packages...
    npm install
)
cd ..

REM Optional: prompt for API key
echo.
echo [Optional] Enter your OPENAI_API_KEY or GROQ_API_KEY for AI analysis
echo (Press Enter to skip — demo mode will work without it)
set /p API_KEY="API Key: "
if not "%API_KEY%"=="" (
    set OPENAI_API_KEY=%API_KEY%
)

REM Launch backend
echo.
echo [3/4] Starting backend (http://localhost:8000)...
start "MapMind Backend" cmd /k "cd backend && python api/main.py"
timeout /t 3 /nobreak >nul

REM Launch frontend
echo [4/4] Starting frontend (http://localhost:5173)...
start "MapMind Frontend" cmd /k "cd frontend && npm run dev"
timeout /t 4 /nobreak >nul

REM Open browser
echo.
echo  Opening MapMind in your browser...
start http://localhost:5173
echo.
echo  Both servers are running. Close the terminal windows to stop.
pause
