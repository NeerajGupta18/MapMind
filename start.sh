#!/bin/bash
echo ""
echo "  MapMind — Agentic Map Validation"
echo "  ==================================="
echo ""

# Install backend deps
echo "[1/3] Installing backend dependencies..."
cd backend && pip install -r requirements.txt -q && cd ..

# Install frontend deps
echo "[2/3] Installing frontend dependencies..."
cd frontend && [ ! -d node_modules ] && npm install; cd ..

# Start backend in background
echo "[3/3] Starting servers..."
cd backend && python api/main.py &
BACKEND_PID=$!
cd ..

# Start frontend
cd frontend && npm run dev &
FRONTEND_PID=$!
cd ..

echo ""
echo "  Backend: http://localhost:8000"
echo "  Frontend: http://localhost:5173"
echo ""
echo "  Press Ctrl+C to stop both servers"

# Wait and cleanup
trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; echo 'Stopped.'; exit" INT
wait
