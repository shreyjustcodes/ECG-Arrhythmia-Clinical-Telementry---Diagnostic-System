# Real-Time ECG Arrhythmia Clinical Telemetry & Diagnostic System

A production-grade, ICU-style bedside telemetry workstation powered by deep learning. The system simulates real-time patient electrocardiogram monitoring by streaming beats from the MIT-BIH Arrhythmia test dataset and classifying each beat dynamically with a pre-trained Keras 1D-CNN model.

---

## 1. System Overview

- **Backend:** Python FastAPI (`d:\ECG\backend\`)
  - Loads `ecg_arrhythmia_model_2.keras` once during startup.
  - In-memory indexed MIT-BIH dataset (`mitbih_test.csv`, 21,892 test heartbeats).
  - High-throughput inference loop with latency tracking (~15-45ms per beat).
  - Realistic physiological heart rate generation (65–130 BPM correlated to arrhythmia state).
- **Frontend:** Next.js 16 (React 19), Tailwind CSS v4, Recharts, Lucide Icons (`d:\ECG\frontend\`)
  - Dark ICU aesthetic (`#090D16` palette, Philips IntelliVue / GE CARESCAPE inspired).
  - Dual-mode visualization: Real-time HTML5 Canvas oscilloscope with medical millimeter grid + Recharts morphology inspector.
  - Interactive arrhythmia injection buttons to demonstrate rare cardiac events on demand.
  - Pinned anomaly audit log and beat inspector.

---

## 2. AAMI EC57 Arrhythmia Classification

| Class | Category Name | Clinical Alert Level | Glow Color |
|---|---|---|---|
| **0** | Normal Beat (N) | Normal | Emerald Green (`#10B981`) |
| **1** | Supraventricular Ectopic Beat (SVEB) | Warning | Amber (`#F59E0B`) |
| **2** | Ventricular Ectopic Beat (VEB) | Critical Alert | Crimson Red (`#EF4444`) |
| **3** | Fusion Beat (F) | Warning | Orange (`#F97316`) |
| **4** | Unknown / Paced Beat (Q) | High Alert | Purple (`#A855F7`) |

---

## 3. Quick Start

### Windows (Single Click)
Double click `start.bat` or run:
```cmd
d:\ECG\start.bat
```

### Linux / macOS
```bash
chmod +x start.sh
./start.sh
```

---

## 4. Manual Two-Step Startup

### Step 1: Start Backend (FastAPI)
```cmd
cd d:\ECG\backend
pip install -r requirements.txt
python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```
* Interactive Swagger Docs: `http://localhost:8000/docs`
* Health Check: `http://localhost:8000/api/health`

### Step 2: Start Frontend (Next.js)
```cmd
cd d:\ECG\frontend
npm run dev
```
* Workstation UI: `http://localhost:3000`

---

## 5. API Endpoints

- `GET /api/health` — Service readiness & loaded status.
- `GET /api/next-beat` — Sequential stream or targeted beat via `?force_class={0-4}`.
- `POST /api/predict-custom` — Custom 187-float sample evaluation.
- `GET /api/model-info` — 1D-CNN topology, layer configurations, and parameter counts.
- `GET /api/dataset-info` — Total sample counts and class distributions.

