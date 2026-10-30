#!/usr/bin/env bash
echo ""
echo "============================================================"
echo "  Real-Time ECG Arrhythmia Clinical Telemetry System"
echo "  Starting Backend (port 8000) and Frontend (port 3000)..."
echo "============================================================"
echo ""

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Start backend
echo "[1/2] Starting FastAPI Backend on http://localhost:8000 ..."
cd "$SCRIPT_DIR/backend"
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload &
BACKEND_PID=$!

# Wait for model load
echo "     Waiting 5 seconds for model to load..."
sleep 5

# Start frontend
echo "[2/2] Starting Next.js Frontend on http://localhost:3000 ..."
cd "$SCRIPT_DIR/frontend"
npm run dev &
FRONTEND_PID=$!

echo ""
echo "============================================================"
echo "  System is running!"
echo "  Backend API:  http://localhost:8000/docs"
echo "  Frontend UI:  http://localhost:3000"
echo "  Press Ctrl+C to stop both servers."
echo "============================================================"

trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit" SIGINT SIGTERM
wait
