"""
Real-Time ECG Arrhythmia Clinical Telemetry — FastAPI Backend
=============================================================
Loads a pre-trained Keras 1D-CNN model and streams ECG heartbeat data
from the MIT-BIH test set with real-time deep-learning inference.
"""

import os

os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"          # suppress TF logging
os.environ["TF_ENABLE_ONEDNN_OPTS"] = "0"

import io
import time
import random
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from typing import Optional

import numpy as np
import pandas as pd
import tensorflow as tf
from fastapi import FastAPI, Query, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ─── Constants ────────────────────────────────────────────────────────────────

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(BASE_DIR, "..", "ecg_arrhythmia_model_2.keras")
CSV_PATH = os.path.join(BASE_DIR, "..", "mitbih_test.csv")

CLASS_LABELS = {
    0: "Normal Beat (N)",
    1: "Supraventricular Ectopic Beat (SVEB)",
    2: "Ventricular Ectopic Beat (VEB)",
    3: "Fusion Beat (F)",
    4: "Unknown / Paced Beat (Q)",
}

CLASS_COLORS = {
    0: "#10B981",
    1: "#F59E0B",
    2: "#EF4444",
    3: "#F97316",
    4: "#A855F7",
}

BPM_RANGES = {
    0: (68, 82),
    1: (95, 130),
    2: (40, 65),
    3: (85, 110),
    4: (70, 90),
}

# ─── Global State ─────────────────────────────────────────────────────────────

model: tf.keras.Model = None                       # type: ignore[assignment]
dataset: np.ndarray = None                          # type: ignore[assignment]
labels: np.ndarray = None                           # type: ignore[assignment]
class_indices: dict[int, list[int]] = {}            # class_id -> row indices
beat_counter: int = 0


# ─── Lifespan ─────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    global model, dataset, labels, class_indices

    print("[*] Loading Keras model...")
    model = tf.keras.models.load_model(MODEL_PATH)
    print(f"[+] Model loaded successfully: {MODEL_PATH}")

    # warm-up prediction
    dummy = np.zeros((1, 187, 1), dtype=np.float32)
    model.predict(dummy, verbose=0)
    print("[+] Model warm-up complete")

    print("[*] Loading MIT-BIH test dataset...")
    df = pd.read_csv(CSV_PATH, header=None)
    dataset = df.iloc[:, :187].values.astype(np.float32)
    labels = df.iloc[:, 187].values.astype(int)

    for cls_id in range(5):
        class_indices[cls_id] = [int(i) for i in np.where(labels == cls_id)[0]]

    print(f"[+] Dataset loaded: {len(dataset)} beats")
    for cid, idxs in class_indices.items():
        print(f"    Class {cid} ({CLASS_LABELS[cid]}): {len(idxs)} samples")

    yield  # application runs here

    print("[-] Shutting down...")


# ─── FastAPI App ──────────────────────────────────────────────────────────────

app = FastAPI(
    title="ECG Arrhythmia Telemetry API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Schemas ──────────────────────────────────────────────────────────────────

class CustomWaveformRequest(BaseModel):
    waveform: list[float]


# ─── Helpers ──────────────────────────────────────────────────────────────────

def _run_inference(waveform: np.ndarray) -> tuple[np.ndarray, float]:
    """Run model inference and return (probabilities, latency_ms)."""
    x = waveform.reshape(1, 187, 1).astype(np.float32)
    t0 = time.perf_counter()
    probs = model.predict(x, verbose=0)[0]
    latency = (time.perf_counter() - t0) * 1000.0
    return probs, latency


def _sanitize_numpy(obj):
    """Recursively convert NumPy scalars/arrays to native Python types."""
    if isinstance(obj, dict):
        return {_sanitize_numpy(k): _sanitize_numpy(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_sanitize_numpy(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    return obj


def _build_response(
    waveform: np.ndarray,
    actual_class: Optional[int],
    beat_idx: int,
) -> dict:
    probs, latency = _run_inference(waveform)
    predicted_id = int(np.argmax(probs))

    # BPM based on predicted class
    lo, hi = BPM_RANGES.get(predicted_id, (70, 80))
    bpm = random.randint(lo, hi)

    resp = {
        "beat_index": int(beat_idx),
        "waveform": waveform.tolist(),
        "predicted_class_id": int(predicted_id),
        "predicted_label": str(CLASS_LABELS[predicted_id]),
        "probabilities": {
            str(CLASS_LABELS[i]): round(float(probs[i]) * 100, 2)
            for i in range(5)
        },
        "inference_latency_ms": round(float(latency), 2),
        "estimated_bpm": int(bpm),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    if actual_class is not None:
        resp["actual_class_id"] = int(actual_class)
        resp["actual_label"] = str(CLASS_LABELS[int(actual_class)])
    else:
        resp["actual_class_id"] = None
        resp["actual_label"] = None

    return _sanitize_numpy(resp)


# ─── Endpoints ────────────────────────────────────────────────────────────────

@app.get("/api/health")
async def health():
    return {
        "status": "online",
        "model_loaded": model is not None,
        "dataset_loaded": dataset is not None,
        "total_samples": int(len(dataset)) if dataset is not None else 0,
    }


@app.get("/api/next-beat")
def get_next_beat(
    force_class: Optional[int] = None,
    class_id: Optional[int] = None,
    target_class: Optional[int] = None,
):
    requested_class = None
    for candidate in (force_class, class_id, target_class):
        if isinstance(candidate, int):
            requested_class = candidate
            break
        elif isinstance(candidate, str) and candidate.strip().isdigit():
            requested_class = int(candidate.strip())
            break

    global beat_counter

    if requested_class is not None:
        idxs = class_indices.get(requested_class, [])
        if not idxs:
            raise HTTPException(404, f"No samples for class {requested_class}")
        row_idx = random.choice(idxs)
    else:
        row_idx = beat_counter % len(dataset)
        beat_counter += 1

    waveform = dataset[row_idx]
    actual = int(labels[row_idx])

    return _build_response(waveform, actual, row_idx)


@app.post("/api/predict-custom")
async def predict_custom(body: CustomWaveformRequest):
    if len(body.waveform) != 187:
        raise HTTPException(
            400,
            f"Expected 187 values, got {len(body.waveform)}",
        )
    waveform = np.array(body.waveform, dtype=np.float32)
    return _build_response(waveform, actual_class=None, beat_idx=-1)


@app.get("/api/model-info")
async def model_info():
    # Capture summary text
    buf = io.StringIO()
    model.summary(print_fn=lambda line: buf.write(line + "\n"))
    summary_text = buf.getvalue()

    layers_info = []
    for layer in model.layers:
        cfg = layer.get_config()
        layers_info.append({
            "name": layer.name,
            "type": layer.__class__.__name__,
            "output_shape": str(layer.output_shape) if hasattr(layer, "output_shape") else "N/A",
            "param_count": int(layer.count_params()),
        })

    return _sanitize_numpy({
        "name": model.name,
        "total_params": int(model.count_params()),
        "layers": layers_info,
        "summary_text": summary_text,
    })


@app.get("/api/dataset-info")
async def dataset_info():
    return {
        "total_samples": int(len(dataset)),
        "sample_length": 187,
        "class_distribution": {
            int(k): len(v)
            for k, v in class_indices.items()
        },
        "class_labels": CLASS_LABELS,
    }

