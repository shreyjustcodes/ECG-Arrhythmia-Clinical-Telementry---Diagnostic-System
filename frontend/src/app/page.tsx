"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import {
  Heart,
  Activity,
  AlertTriangle,
  Zap,
  HelpCircle,
  Play,
  Pause,
  SkipForward,
  Wifi,
  WifiOff,
  X,
  Syringe,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceArea,
} from "recharts";

// ─── Constants ───────────────────────────────────────────────────────────────

const API_BASE = "http://localhost:8000";

const CLASS_LABELS: Record<number, string> = {
  0: "Normal Beat (N)",
  1: "Supraventricular Ectopic Beat (SVEB)",
  2: "Ventricular Ectopic Beat (VEB)",
  3: "Fusion Beat (F)",
  4: "Unknown / Paced Beat (Q)",
};

const CLASS_SHORT: Record<number, string> = {
  0: "NORMAL SINUS",
  1: "SVEB ALERT",
  2: "VENTRICULAR ECTOPIC ALERT",
  3: "FUSION BEAT ALERT",
  4: "UNKNOWN / PACED ALERT",
};

const CLASS_COLORS: Record<number, string> = {
  0: "#10B981",
  1: "#F59E0B",
  2: "#EF4444",
  3: "#F97316",
  4: "#A855F7",
};

const CLASS_STATUS: Record<number, string> = {
  0: "Normal",
  1: "Warning",
  2: "Critical",
  3: "Warning",
  4: "High Alert",
};

const CLASS_ICONS: Record<number, React.ReactNode> = {
  0: <Heart className="w-6 h-6" />,
  1: <AlertTriangle className="w-6 h-6" />,
  2: <Zap className="w-6 h-6" />,
  3: <Activity className="w-6 h-6" />,
  4: <HelpCircle className="w-6 h-6" />,
};

// ─── Types ───────────────────────────────────────────────────────────────────

interface BeatData {
  beat_index: number;
  waveform: number[];
  predicted_class_id: number;
  predicted_label: string;
  actual_class_id: number | null;
  actual_label: string | null;
  probabilities: Record<string, number>;
  inference_latency_ms: number;
  estimated_bpm: number;
  timestamp: string;
}

// ─── Main Page Component ─────────────────────────────────────────────────────

export default function ECGDashboard() {
  // Beat state
  const [currentBeat, setCurrentBeat] = useState<BeatData | null>(null);
  const [anomalyLog, setAnomalyLog] = useState<BeatData[]>([]);
  const [inspectedBeat, setInspectedBeat] = useState<BeatData | null>(null);

  // Counters
  const [totalBeats, setTotalBeats] = useState(0);
  const [normalBeats, setNormalBeats] = useState(0);

  // Controls
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);

  // Connection
  const [isOnline, setIsOnline] = useState(false);
  const [latency, setLatency] = useState(0);

  // Clock
  const [clock, setClock] = useState("");

  // SpO2 (simulated)
  const [spo2, setSpo2] = useState(98);

  // Canvas ref
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasStateRef = useRef({
    drawX: 0,
    currentColor: CLASS_COLORS[0],
    points: [] as { x: number; y: number; color: string }[],
  });

  // ─── Clock ────────────────────────────────────────────────────────────────

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClock(now.toLocaleTimeString("en-US", { hour12: false }));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // ─── Health Check ─────────────────────────────────────────────────────────

  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/health`);
        if (res.ok) setIsOnline(true);
        else setIsOnline(false);
      } catch {
        setIsOnline(false);
      }
    };
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, []);

  // ─── Fetch Beat ───────────────────────────────────────────────────────────

  const fetchBeat = useCallback(
    async (forceClass?: number) => {
      try {
        const url =
          forceClass !== undefined
            ? `${API_BASE}/api/next-beat?force_class=${forceClass}`
            : `${API_BASE}/api/next-beat`;
        const res = await fetch(url);
        if (!res.ok) return;
        const data: BeatData = await res.json();

        setCurrentBeat(data);
        setLatency(data.inference_latency_ms);
        setIsOnline(true);
        setTotalBeats((prev) => prev + 1);
        setSpo2(Math.floor(Math.random() * 3) + 97);
        if (data.predicted_class_id === 0) {
          setNormalBeats((prev) => prev + 1);
        }
        if (data.predicted_class_id !== 0) {
          setAnomalyLog((prev) => [data, ...prev].slice(0, 200));
        }

        // Draw to canvas
        drawBeatOnCanvas(data.waveform, data.predicted_class_id);
      } catch {
        setIsOnline(false);
      }
    },
    []
  );

  // ─── Auto-play Interval ───────────────────────────────────────────────────

  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = 800 / speed;
    const id = setInterval(() => fetchBeat(), intervalMs);
    return () => clearInterval(id);
  }, [isPlaying, speed, fetchBeat]);

  // ─── Canvas Drawing ───────────────────────────────────────────────────────

  const drawBeatOnCanvas = useCallback(
    (waveform: number[], classId: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      const color = CLASS_COLORS[classId] || "#10B981";
      const state = canvasStateRef.current;

      // Number of pixels per waveform sample
      const pxPerSample = W / 500; // ~500 samples fit on screen
      const clearWidth = 30; // clear ahead

      for (let i = 0; i < waveform.length; i++) {
        const x = state.drawX;
        // Map voltage 0..1 to canvas Y (inverted, with padding)
        const yPad = H * 0.1;
        const yRange = H * 0.8;
        const y = H - yPad - waveform[i] * yRange;

        // Clear ahead
        ctx.clearRect(x, 0, clearWidth, H);

        // Draw grid in cleared region
        drawGridRegion(ctx, x, clearWidth, W, H);

        // Draw sweep bar
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        ctx.fillRect(x + clearWidth - 2, 0, 2, H);

        // Draw point
        if (i > 0) {
          const prevX = x - pxPerSample;
          const prevIdx = i - 1;
          const prevY =
            H - yPad - waveform[prevIdx] * yRange;

          ctx.beginPath();
          ctx.moveTo(prevX, prevY);
          ctx.lineTo(x, y);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.shadowColor = color;
          ctx.shadowBlur = 8;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }

        state.drawX = (x + pxPerSample) % W;
      }

      state.currentColor = color;
    },
    []
  );

  const drawGridRegion = (
    ctx: CanvasRenderingContext2D,
    startX: number,
    width: number,
    canvasW: number,
    canvasH: number
  ) => {
    // Minor grid
    ctx.strokeStyle = "rgba(55, 65, 81, 0.25)";
    ctx.lineWidth = 0.5;
    for (let gx = 0; gx < canvasW; gx += 5) {
      if (gx >= startX && gx <= startX + width) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvasH);
        ctx.stroke();
      }
    }
    for (let gy = 0; gy < canvasH; gy += 5) {
      ctx.beginPath();
      ctx.moveTo(startX, gy);
      ctx.lineTo(startX + width, gy);
      ctx.stroke();
    }
    // Major grid
    ctx.strokeStyle = "rgba(55, 65, 81, 0.5)";
    ctx.lineWidth = 0.5;
    for (let gx = 0; gx < canvasW; gx += 25) {
      if (gx >= startX && gx <= startX + width) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvasH);
        ctx.stroke();
      }
    }
    for (let gy = 0; gy < canvasH; gy += 25) {
      ctx.beginPath();
      ctx.moveTo(startX, gy);
      ctx.lineTo(startX + width, gy);
      ctx.stroke();
    }
  };

  // ─── Initialize Canvas ────────────────────────────────────────────────────

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Set canvas size
    const container = canvas.parentElement;
    if (container) {
      canvas.width = container.clientWidth;
      canvas.height = container.clientHeight;
    }

    // Draw full grid
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = "#090D16";
    ctx.fillRect(0, 0, W, H);
    drawGridRegion(ctx, 0, W, W, H);

    canvasStateRef.current.drawX = 0;
  }, []);

  // ─── Arrhythmia Burden ────────────────────────────────────────────────────

  const arrhythmiaBurden = useMemo(() => {
    if (totalBeats === 0) return 0;
    return (((totalBeats - normalBeats) / totalBeats) * 100);
  }, [totalBeats, normalBeats]);

  // ─── Beat Morphology Data ─────────────────────────────────────────────────

  const morphologyData = useMemo(() => {
    if (!currentBeat) return [];
    return currentBeat.waveform.map((v, i) => ({
      step: i,
      mV: v,
    }));
  }, [currentBeat]);

  // ─── Probability Bars (sorted desc) ───────────────────────────────────────

  const probBars = useMemo(() => {
    if (!currentBeat) return [];
    return Object.entries(currentBeat.probabilities)
      .map(([label, pct]) => {
        const classId = Object.entries(CLASS_LABELS).find(
          ([, v]) => v === label
        )?.[0];
        return {
          label,
          pct,
          classId: classId ? parseInt(classId) : 0,
        };
      })
      .sort((a, b) => a.classId - b.classId);
  }, [currentBeat]);

  // ─── Render ───────────────────────────────────────────────────────────────

  const predColor = currentBeat
    ? CLASS_COLORS[currentBeat.predicted_class_id]
    : "#10B981";

  const matchesGT =
    currentBeat &&
    currentBeat.actual_class_id !== null &&
    currentBeat.predicted_class_id === currentBeat.actual_class_id;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden" style={{ background: "#090D16" }}>
      {/* ── TOP STATUS BAR ── */}
      <header
        className="flex items-center justify-between px-4 py-2 border-b"
        style={{ background: "#111827", borderColor: "rgba(55,65,81,0.5)" }}
      >
        {/* Left: Patient info */}
        <div className="flex items-center gap-3">
          <span
            className="w-2.5 h-2.5 rounded-full animate-pulse"
            style={{ background: isOnline ? "#10B981" : "#EF4444" }}
          />
          <span className="text-sm text-gray-300 font-semibold">
            🏥 ICU Bedside Monitor #04 — Lead II ECG
          </span>
        </div>

        {/* Center: Clock */}
        <div className="text-xl font-bold text-white tracking-widest">
          {clock}
        </div>

        {/* Right: Vitals */}
        <div className="flex items-center gap-4">
          {/* Connection */}
          <div
            className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold"
            style={{
              background: isOnline
                ? "rgba(16,185,129,0.15)"
                : "rgba(239,68,68,0.15)",
              color: isOnline ? "#10B981" : "#EF4444",
              border: `1px solid ${isOnline ? "rgba(16,185,129,0.3)" : "rgba(239,68,68,0.3)"}`,
            }}
          >
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5" />
            ) : (
              <WifiOff className="w-3.5 h-3.5" />
            )}
            {isOnline ? "MODEL ONLINE" : "OFFLINE"}
            {isOnline && (
              <span className="ml-1 opacity-70">{latency.toFixed(0)}ms</span>
            )}
          </div>

          {/* BPM */}
          <div className="flex items-center gap-1.5 text-red-400">
            <Heart className="w-5 h-5 animate-pulse" fill="#f87171" />
            <span className="text-xl font-bold">
              {currentBeat ? currentBeat.estimated_bpm : "--"}
            </span>
            <span className="text-xs opacity-70">BPM</span>
          </div>

          {/* SpO2 */}
          <div className="flex items-center gap-1.5 text-cyan-400">
            <Activity className="w-4 h-4" />
            <span className="text-lg font-bold">{spo2}%</span>
            <span className="text-xs opacity-70">SpO₂</span>
          </div>

          {/* Arrhythmia Burden */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-gray-400">Arr. Burden</span>
            <span
              className="text-lg font-bold"
              style={{
                color: arrhythmiaBurden > 10 ? "#EF4444" : arrhythmiaBurden > 5 ? "#F59E0B" : "#10B981",
              }}
            >
              {arrhythmiaBurden.toFixed(1)}%
            </span>
          </div>
        </div>
      </header>

      {/* ── MAIN CONTENT ── */}
      <div className="flex-1 flex flex-col overflow-hidden p-2 gap-2">
        {/* Row 1: ECG Canvas + Beat Morphology */}
        <div className="flex gap-2" style={{ height: "40%" }}>
          {/* ECG Oscilloscope */}
          <div
            className="flex-1 rounded-lg overflow-hidden relative"
            style={{
              background: "#0B1120",
              border: "1px solid rgba(55,65,81,0.5)",
            }}
          >
            <div className="absolute top-2 left-3 text-xs text-gray-500 z-10">
              LEAD II — 25mm/s — 10mm/mV
            </div>
            <canvas ref={canvasRef} className="w-full h-full" />
          </div>

          {/* Beat Morphology Inspector */}
          <div
            className="rounded-lg p-3 flex flex-col"
            style={{
              width: "320px",
              background: "#111827",
              border: "1px solid rgba(55,65,81,0.5)",
            }}
          >
            <div className="text-xs text-gray-400 mb-1 flex justify-between">
              <span>Beat Morphology</span>
              <span className="text-gray-500">
                Beat #{currentBeat?.beat_index ?? "--"}
              </span>
            </div>
            <div className="flex-1">
              {morphologyData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={morphologyData}
                    margin={{ top: 5, right: 10, left: -15, bottom: 5 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(55,65,81,0.4)"
                    />
                    <ReferenceArea
                      x1={0}
                      x2={40}
                      fill="rgba(59,130,246,0.06)"
                      label={{ value: "P", fill: "#60a5fa", fontSize: 10, position: "insideTop" }}
                    />
                    <ReferenceArea
                      x1={40}
                      x2={100}
                      fill="rgba(16,185,129,0.06)"
                      label={{ value: "QRS", fill: "#34d399", fontSize: 10, position: "insideTop" }}
                    />
                    <ReferenceArea
                      x1={100}
                      x2={160}
                      fill="rgba(251,191,36,0.06)"
                      label={{ value: "T", fill: "#fbbf24", fontSize: 10, position: "insideTop" }}
                    />
                    <XAxis
                      dataKey="step"
                      tick={{ fontSize: 9, fill: "#6b7280" }}
                      stroke="#374151"
                      tickCount={5}
                    />
                    <YAxis
                      domain={[0, 1]}
                      tick={{ fontSize: 9, fill: "#6b7280" }}
                      stroke="#374151"
                      tickCount={5}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#1f2937",
                        border: "1px solid #374151",
                        borderRadius: "6px",
                        fontSize: 11,
                        color: "#e5e7eb",
                      }}
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    formatter={(v: any) => [Number(v).toFixed(4), "mV"]}
                      labelFormatter={(l) => `Step ${l}`}
                    />
                    <Line
                      type="monotone"
                      dataKey="mV"
                      stroke={predColor}
                      strokeWidth={1.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex items-center justify-center h-full text-gray-600 text-sm">
                  Awaiting heartbeat…
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: AI Verdict + Probabilities + Controls */}
        <div className="flex gap-2" style={{ height: "28%" }}>
          {/* AI Verdict Banner */}
          <div
            className="rounded-lg p-4 flex flex-col justify-center items-center"
            style={{
              width: "280px",
              background: currentBeat
                ? `linear-gradient(135deg, ${predColor}15, ${predColor}08)`
                : "#111827",
              border: `1px solid ${currentBeat ? predColor + "40" : "rgba(55,65,81,0.5)"}`,
            }}
          >
            {currentBeat ? (
              <>
                <div
                  className="flex items-center gap-2 mb-2"
                  style={{ color: predColor }}
                >
                  {CLASS_ICONS[currentBeat.predicted_class_id]}
                  <span
                    className="px-2 py-0.5 rounded text-xs font-bold"
                    style={{
                      background: predColor + "25",
                      border: `1px solid ${predColor}50`,
                    }}
                  >
                    {CLASS_STATUS[currentBeat.predicted_class_id]}
                  </span>
                </div>
                <div
                  className="text-center font-bold text-sm mb-1 leading-tight"
                  style={{ color: predColor }}
                >
                  {CLASS_SHORT[currentBeat.predicted_class_id]}
                </div>
                <div className="text-3xl font-bold text-white mb-2">
                  {Math.max(
                    ...Object.values(currentBeat.probabilities)
                  ).toFixed(1)}
                  <span className="text-lg text-gray-400">%</span>
                </div>

                {/* Ground Truth comparison */}
                <div className="text-xs text-center">
                  <span className="text-gray-400">Predicted: </span>
                  <span style={{ color: predColor }}>
                    {currentBeat.predicted_label}
                  </span>
                </div>
                {currentBeat.actual_label && (
                  <div className="text-xs text-center mt-0.5">
                    <span className="text-gray-400">Actual: </span>
                    <span
                      style={{
                        color:
                          CLASS_COLORS[currentBeat.actual_class_id ?? 0],
                      }}
                    >
                      {currentBeat.actual_label}
                    </span>
                    <span className="ml-1.5">
                      {matchesGT ? (
                        <span className="text-green-400">✓</span>
                      ) : (
                        <span className="text-red-400">✗</span>
                      )}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="text-gray-600 text-sm">
                Awaiting classification…
              </div>
            )}
          </div>

          {/* Probability Bars */}
          <div
            className="flex-1 rounded-lg p-3 flex flex-col justify-center"
            style={{
              background: "#111827",
              border: "1px solid rgba(55,65,81,0.5)",
            }}
          >
            <div className="text-xs text-gray-400 mb-2 font-semibold">
              5-CLASS SOFTMAX DISTRIBUTION
            </div>
            <div className="space-y-1.5">
              {probBars.map(({ label, pct, classId }) => (
                <div key={classId} className="flex items-center gap-2">
                  <span
                    className="text-xs w-8 text-right font-bold"
                    style={{ color: CLASS_COLORS[classId] }}
                  >
                    C{classId}
                  </span>
                  <div
                    className="flex-1 h-5 rounded-sm overflow-hidden relative"
                    style={{ background: "rgba(31,41,55,0.8)" }}
                  >
                    <div
                      className="h-full rounded-sm transition-all duration-300 ease-out"
                      style={{
                        width: `${Math.max(pct, 0.5)}%`,
                        background: `linear-gradient(90deg, ${CLASS_COLORS[classId]}cc, ${CLASS_COLORS[classId]})`,
                        boxShadow:
                          pct ===
                          Math.max(
                            ...probBars.map((b) => b.pct)
                          )
                            ? `0 0 10px ${CLASS_COLORS[classId]}80`
                            : "none",
                      }}
                    />
                    <span className="absolute inset-0 flex items-center px-2 text-[10px] text-gray-300 truncate">
                      {label}
                    </span>
                  </div>
                  <span className="text-xs w-14 text-right text-gray-300 font-mono">
                    {pct.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Controls Panel */}
          <div
            className="rounded-lg p-3 flex flex-col gap-2"
            style={{
              width: "240px",
              background: "#111827",
              border: "1px solid rgba(55,65,81,0.5)",
            }}
          >
            {/* Stream Controls */}
            <div className="text-xs text-gray-400 font-semibold mb-1">
              STREAM CONTROLS
            </div>
            <div className="flex gap-1.5">
              <button
                onClick={() => setIsPlaying(!isPlaying)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded text-sm font-bold transition-all"
                style={{
                  background: isPlaying
                    ? "rgba(239,68,68,0.2)"
                    : "rgba(16,185,129,0.2)",
                  color: isPlaying ? "#EF4444" : "#10B981",
                  border: `1px solid ${isPlaying ? "rgba(239,68,68,0.4)" : "rgba(16,185,129,0.4)"}`,
                }}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                {isPlaying ? "Pause" : "Play"}
              </button>
              <button
                onClick={() => fetchBeat()}
                className="px-3 py-2 rounded text-sm font-bold transition-all"
                style={{
                  background: "rgba(59,130,246,0.15)",
                  color: "#60a5fa",
                  border: "1px solid rgba(59,130,246,0.3)",
                }}
              >
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            {/* Speed selector */}
            <div className="flex gap-1">
              {[0.5, 1, 2].map((s) => (
                <button
                  key={s}
                  onClick={() => setSpeed(s)}
                  className="flex-1 py-1 rounded text-xs font-bold transition-all"
                  style={{
                    background:
                      speed === s
                        ? "rgba(99,102,241,0.3)"
                        : "rgba(31,41,55,0.5)",
                    color: speed === s ? "#a5b4fc" : "#6b7280",
                    border: `1px solid ${speed === s ? "rgba(99,102,241,0.5)" : "transparent"}`,
                  }}
                >
                  {s}x
                </button>
              ))}
            </div>

            {/* Inject Arrhythmia */}
            <div className="text-xs text-gray-400 font-semibold mt-1">
              <Syringe className="w-3 h-3 inline mr-1" />
              INJECT ARRHYTHMIA
            </div>
            <div className="flex flex-col gap-1">
              {[0, 1, 2, 3, 4].map((cls) => (
                <button
                  key={cls}
                  onClick={() => fetchBeat(cls)}
                  className="w-full py-1 rounded text-xs font-bold transition-all text-left px-2"
                  style={{
                    background: CLASS_COLORS[cls] + "15",
                    color: CLASS_COLORS[cls],
                    border: `1px solid ${CLASS_COLORS[cls]}30`,
                  }}
                >
                  [{cls}] {CLASS_LABELS[cls].split(" (")[0]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Row 3: Anomaly Event Log */}
        <div
          className="rounded-lg flex flex-col overflow-hidden"
          style={{
            flex: 1,
            minHeight: 0,
            background: "#111827",
            border: "1px solid rgba(55,65,81,0.5)",
          }}
        >
          <div className="flex items-center justify-between px-3 py-1.5 border-b" style={{ borderColor: "rgba(55,65,81,0.4)" }}>
            <span className="text-xs text-gray-400 font-semibold">
              ⚡ ANOMALY EVENT LOG
            </span>
            <span className="text-xs text-gray-500">
              {anomalyLog.length} events • Total beats: {totalBeats}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto min-h-0">
            <table className="w-full text-xs">
              <thead className="sticky top-0" style={{ background: "#1a2332" }}>
                <tr className="text-gray-400">
                  <th className="py-1.5 px-2 text-left w-8">#</th>
                  <th className="py-1.5 px-2 text-left">Time</th>
                  <th className="py-1.5 px-2 text-left">Beat #</th>
                  <th className="py-1.5 px-2 text-left">Predicted</th>
                  <th className="py-1.5 px-2 text-right">Confidence</th>
                  <th className="py-1.5 px-2 text-left">Actual</th>
                  <th className="py-1.5 px-2 text-center">Match</th>
                </tr>
              </thead>
              <tbody>
                {anomalyLog.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-6 text-center text-gray-600"
                    >
                      No anomalies detected yet. Start the stream or inject an arrhythmia.
                    </td>
                  </tr>
                ) : (
                  anomalyLog.map((beat, idx) => {
                    const c = CLASS_COLORS[beat.predicted_class_id];
                    const isMatch =
                      beat.actual_class_id !== null &&
                      beat.predicted_class_id === beat.actual_class_id;
                    return (
                      <tr
                        key={`${beat.beat_index}-${idx}`}
                        className="cursor-pointer transition-colors"
                        style={{
                          borderLeft: `3px solid ${c}`,
                          background:
                            idx % 2 === 0
                              ? "rgba(17,24,39,0.5)"
                              : "transparent",
                        }}
                        onClick={() => setInspectedBeat(beat)}
                        onMouseEnter={(e) =>
                          (e.currentTarget.style.background = c + "10")
                        }
                        onMouseLeave={(e) =>
                          (e.currentTarget.style.background =
                            idx % 2 === 0
                              ? "rgba(17,24,39,0.5)"
                              : "transparent")
                        }
                      >
                        <td className="py-1 px-2 text-gray-500">
                          {anomalyLog.length - idx}
                        </td>
                        <td className="py-1 px-2 text-gray-400">
                          {new Date(beat.timestamp).toLocaleTimeString(
                            "en-US",
                            { hour12: false }
                          )}
                        </td>
                        <td className="py-1 px-2 text-gray-300">
                          {beat.beat_index}
                        </td>
                        <td
                          className="py-1 px-2 font-bold"
                          style={{ color: c }}
                        >
                          {beat.predicted_label}
                        </td>
                        <td className="py-1 px-2 text-right text-gray-300">
                          {Math.max(
                            ...Object.values(beat.probabilities)
                          ).toFixed(1)}
                          %
                        </td>
                        <td className="py-1 px-2 text-gray-400">
                          {beat.actual_label ?? "N/A"}
                        </td>
                        <td className="py-1 px-2 text-center">
                          {beat.actual_class_id !== null ? (
                            isMatch ? (
                              <span className="text-green-400">✓</span>
                            ) : (
                              <span className="text-red-400">✗</span>
                            )
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ── BEAT INSPECTOR MODAL ── */}
      {inspectedBeat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.75)" }}
          onClick={() => setInspectedBeat(null)}
        >
          <div
            className="rounded-xl p-5 max-w-2xl w-full mx-4"
            style={{
              background: "#111827",
              border: `1px solid ${CLASS_COLORS[inspectedBeat.predicted_class_id]}40`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span
                  style={{
                    color:
                      CLASS_COLORS[inspectedBeat.predicted_class_id],
                  }}
                >
                  {CLASS_ICONS[inspectedBeat.predicted_class_id]}
                </span>
                <span className="text-lg font-bold text-white">
                  Pinned Beat Inspector — Beat #{inspectedBeat.beat_index}
                </span>
              </div>
              <button
                onClick={() => setInspectedBeat(null)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Waveform chart */}
            <div className="h-48 mb-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={inspectedBeat.waveform.map((v, i) => ({
                    step: i,
                    mV: v,
                  }))}
                  margin={{ top: 5, right: 10, left: -15, bottom: 5 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(55,65,81,0.4)"
                  />
                  <ReferenceArea x1={0} x2={40} fill="rgba(59,130,246,0.06)" />
                  <ReferenceArea
                    x1={40}
                    x2={100}
                    fill="rgba(16,185,129,0.06)"
                  />
                  <ReferenceArea
                    x1={100}
                    x2={160}
                    fill="rgba(251,191,36,0.06)"
                  />
                  <XAxis
                    dataKey="step"
                    tick={{ fontSize: 10, fill: "#6b7280" }}
                    stroke="#374151"
                  />
                  <YAxis
                    domain={[0, 1]}
                    tick={{ fontSize: 10, fill: "#6b7280" }}
                    stroke="#374151"
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#1f2937",
                      border: "1px solid #374151",
                      borderRadius: "6px",
                      fontSize: 11,
                      color: "#e5e7eb",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="mV"
                    stroke={
                      CLASS_COLORS[inspectedBeat.predicted_class_id]
                    }
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Metadata grid */}
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-gray-400">Predicted: </span>
                <span
                  className="font-bold"
                  style={{
                    color:
                      CLASS_COLORS[inspectedBeat.predicted_class_id],
                  }}
                >
                  {inspectedBeat.predicted_label}
                </span>
              </div>
              <div>
                <span className="text-gray-400">Actual: </span>
                <span
                  className="font-bold"
                  style={{
                    color:
                      CLASS_COLORS[
                        inspectedBeat.actual_class_id ?? 0
                      ],
                  }}
                >
                  {inspectedBeat.actual_label ?? "N/A"}
                </span>
              </div>
              <div>
                <span className="text-gray-400">Confidence: </span>
                <span className="font-bold text-white">
                  {Math.max(
                    ...Object.values(inspectedBeat.probabilities)
                  ).toFixed(2)}
                  %
                </span>
              </div>
              <div>
                <span className="text-gray-400">Latency: </span>
                <span className="font-bold text-white">
                  {inspectedBeat.inference_latency_ms.toFixed(1)}ms
                </span>
              </div>
              <div>
                <span className="text-gray-400">BPM: </span>
                <span className="font-bold text-red-400">
                  {inspectedBeat.estimated_bpm}
                </span>
              </div>
              <div>
                <span className="text-gray-400">Time: </span>
                <span className="font-bold text-white">
                  {new Date(inspectedBeat.timestamp).toLocaleString()}
                </span>
              </div>
            </div>

            {/* Probability bars in modal */}
            <div className="mt-4 space-y-1">
              {Object.entries(inspectedBeat.probabilities).map(
                ([label, pct]) => {
                  const cid = Object.entries(CLASS_LABELS).find(
                    ([, v]) => v === label
                  )?.[0];
                  const colorKey = cid ? parseInt(cid) : 0;
                  return (
                    <div
                      key={label}
                      className="flex items-center gap-2"
                    >
                      <span
                        className="text-xs w-40 truncate"
                        style={{ color: CLASS_COLORS[colorKey] }}
                      >
                        {label}
                      </span>
                      <div
                        className="flex-1 h-4 rounded-sm overflow-hidden"
                        style={{
                          background: "rgba(31,41,55,0.8)",
                        }}
                      >
                        <div
                          className="h-full rounded-sm"
                          style={{
                            width: `${Math.max(pct, 0.3)}%`,
                            background: CLASS_COLORS[colorKey],
                          }}
                        />
                      </div>
                      <span className="text-xs w-12 text-right text-gray-300">
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                  );
                }
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
