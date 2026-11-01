"""
Automated Self-Test: NumPy Serialization Safety Verification
=============================================================
Tests that every API response from the ECG backend contains only
JSON-serializable native Python types (no numpy.int64, numpy.float32, etc.).

Run:  python test_serialization.py
"""

import json
import sys
import os

# Ensure backend is importable
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
os.environ["TF_ENABLE_ONEDNN_OPTS"] = "0"

import numpy as np

# ── Test 1: _sanitize_numpy unit tests ────────────────────────────────────────

print("=" * 70)
print("  ECG Backend — NumPy Serialization Self-Test Suite")
print("=" * 70)

from main import _sanitize_numpy

passed = 0
failed = 0


def check(label, value, expected_type):
    global passed, failed
    result = _sanitize_numpy(value)
    # Verify the type
    if not isinstance(result, expected_type):
        print(f"  [FAIL] {label}: expected {expected_type.__name__}, got {type(result).__name__}")
        failed += 1
        return
    # Verify it's JSON-serializable
    try:
        json.dumps(result)
    except TypeError as e:
        print(f"  [FAIL] {label}: JSON serialization failed — {e}")
        failed += 1
        return
    print(f"  [PASS] {label}")
    passed += 1


print("\n-- Test 1: _sanitize_numpy unit tests --")
check("np.int64 → int",      np.int64(42),       int)
check("np.int32 → int",      np.int32(7),        int)
check("np.float64 → float",  np.float64(3.14),   float)
check("np.float32 → float",  np.float32(2.71),   float)
check("np.bool_ → bool",     np.bool_(True),     bool)
check("np.ndarray → list",   np.array([1, 2, 3], dtype=np.float32), list)

# Nested dict with mixed numpy types
nested = {
    "a": np.int64(1),
    "b": [np.float32(0.5), np.int32(10)],
    "c": {"d": np.array([1.0, 2.0])},
}
result = _sanitize_numpy(nested)
try:
    json.dumps(result)
    print("  [PASS] Nested dict with mixed numpy types")
    passed += 1
except TypeError as e:
    print(f"  [FAIL] Nested dict with mixed numpy types — {e}")
    failed += 1


# ── Test 2: _build_response output is fully JSON-safe ────────────────────────

print("\n-- Test 2: _build_response full output check --")

from main import _build_response

# Create a fake waveform
fake_waveform = np.random.rand(187).astype(np.float32)

# We can't call _build_response without the model loaded, so we test via
# the FastAPI TestClient which triggers the lifespan.

try:
    from fastapi.testclient import TestClient
    from main import app

    with TestClient(app) as client:
        # Test /api/next-beat (no forced class)
        r = client.get("/api/next-beat")
        assert r.status_code == 200, f"HTTP {r.status_code}: {r.text}"
        data = r.json()

        # Walk every value and confirm no numpy types leaked
        def assert_no_numpy(obj, path="root"):
            if isinstance(obj, dict):
                for k, v in obj.items():
                    assert_no_numpy(k, f"{path}.key({k})")
                    assert_no_numpy(v, f"{path}.{k}")
            elif isinstance(obj, (list, tuple)):
                for i, v in enumerate(obj):
                    assert_no_numpy(v, f"{path}[{i}]")
            else:
                assert not isinstance(obj, (np.generic, np.ndarray)), \
                    f"NumPy type leaked at {path}: {type(obj).__name__}"

        assert_no_numpy(data)
        # Also verify round-trip JSON
        json.dumps(data)
        print("  [PASS] /api/next-beat (sequential) — all values native Python")
        passed += 1

        # Test /api/next-beat?force_class=0..4
        for cls in range(5):
            r = client.get(f"/api/next-beat?force_class={cls}")
            assert r.status_code == 200, f"HTTP {r.status_code} for class {cls}"
            data = r.json()
            assert_no_numpy(data)
            json.dumps(data)
            print(f"  [PASS] /api/next-beat?force_class={cls} — all values native Python")
            passed += 1

        # Test /api/health
        r = client.get("/api/health")
        assert r.status_code == 200
        assert_no_numpy(r.json())
        json.dumps(r.json())
        print("  [PASS] /api/health — all values native Python")
        passed += 1

        # Test /api/dataset-info
        r = client.get("/api/dataset-info")
        assert r.status_code == 200
        assert_no_numpy(r.json())
        json.dumps(r.json())
        print("  [PASS] /api/dataset-info — all values native Python")
        passed += 1

        # Test /api/model-info
        r = client.get("/api/model-info")
        assert r.status_code == 200
        assert_no_numpy(r.json())
        json.dumps(r.json())
        print("  [PASS] /api/model-info — all values native Python")
        passed += 1

        # Test /api/predict-custom
        custom_waveform = [float(v) for v in np.random.rand(187)]
        r = client.post("/api/predict-custom", json={"waveform": custom_waveform})
        assert r.status_code == 200
        assert_no_numpy(r.json())
        json.dumps(r.json())
        print("  [PASS] /api/predict-custom — all values native Python")
        passed += 1

except Exception as e:
    print(f"  [FAIL] Integration test error: {e}")
    failed += 1


# -- Summary --

print("\n" + "=" * 70)
print(f"  RESULTS:  {passed} passed, {failed} failed")
print("=" * 70)

if failed > 0:
    print("  ❌ SOME TESTS FAILED — see above for details")
    sys.exit(1)
else:
    print("  ✅ ALL TESTS PASSED — NumPy serialization is safe")
    sys.exit(0)
