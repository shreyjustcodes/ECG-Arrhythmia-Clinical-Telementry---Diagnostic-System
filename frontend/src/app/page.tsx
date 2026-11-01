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
  ShieldCheck,
  ShieldAlert,
  Clock,
  MonitorDot,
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
import Balatro from "./Balatro";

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
  0: "NORMAL SINUS RHYTHM",
  1: "SVEB DETECTED",
  2: "VENTRICULAR ECTOPIC",
  3: "FUSION BEAT",
  4: "UNKNOWN / PACED",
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
  const [currentBeat, setCurrentBeat] = useState<BeatData | null>(null);
  const [anomalyLog, setAnomalyLog] = useState<BeatData[]>([]);
  const [inspectedBeat, setInspectedBeat] = useState<BeatData | null>(null);
  const [totalBeats, setTotalBeats] = useState(0);
  const [normalBeats, setNormalBeats] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [isOnline, setIsOnline] = useState(false);
  const [latency, setLatency] = useState(0);
  const [clock, setClock] = useState("");
  const [spo2, setSpo2] = useState(98);

  // Injected button state for immediate visual feedback
  const [activeInjectId, setActiveInjectId] = useState<number | null>(null);
  const [injectedBadge, setInjectedBadge] = useState<{ id: number; label: string } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const canvasStateRef = useRef({ drawX: 0 });

  // Stream refs to prevent race conditions
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const speedRef = useRef(speed);
  speedRef.current = speed;

  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const pauseUntilRef = useRef<number>(0);
  const activeInjectTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // ─── Clock ────────────────────────────────────────────────────────────────

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString("en-US", { hour12: false }));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // ─── Health Check ─────────────────────────────────────────────────────────

  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/health`);
        setIsOnline(res.ok);
      } catch {
        setIsOnline(false);
      }
    };
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, []);

  // ─── Canvas Drawing ───────────────────────────────────────────────────────

  const drawBeatOnCanvas = useCallback((waveform: number[], classId: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const color = CLASS_COLORS[classId] || "#10B981";
    const state = canvasStateRef.current;
    const pxPerSample = W / 500;
    const clearWidth = 35;

    for (let i = 0; i < waveform.length; i++) {
      const x = state.drawX;
      const yPad = H * 0.08;
      const yRange = H * 0.84;
      const y = H - yPad - waveform[i] * yRange;

      // Clear ahead with dark transparent fill
      ctx.fillStyle = "rgba(5, 0, 4, 0.92)";
      ctx.fillRect(x, 0, clearWidth, H);

      // Draw grid in cleared region
      drawGridRegion(ctx, x, clearWidth, W, H);

      // Sweep bar
      const grad = ctx.createLinearGradient(x + clearWidth - 6, 0, x + clearWidth, 0);
      grad.addColorStop(0, "transparent");
      grad.addColorStop(1, "rgba(255,255,255,0.5)");
      ctx.fillStyle = grad;
      ctx.fillRect(x + clearWidth - 6, 0, 6, H);

      // Waveform line with glow
      if (i > 0) {
        const prevX = x - pxPerSample;
        const prevY = H - yPad - waveform[i - 1] * yRange;

        // Outer glow
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineTo(x, y);
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.globalAlpha = 0.25;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.shadowBlur = 0;

        // Inner bright line
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineTo(x, y);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      state.drawX = (x + pxPerSample) % W;
    }
  }, []);

  const drawGridRegion = (
    ctx: CanvasRenderingContext2D,
    startX: number,
    width: number,
    W: number,
    H: number
  ) => {
    // Minor grid
    ctx.strokeStyle = "rgba(220, 38, 38, 0.06)";
    ctx.lineWidth = 0.5;
    for (let gx = Math.ceil(startX / 5) * 5; gx <= startX + width; gx += 5) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    for (let gy = 0; gy < H; gy += 5) {
      ctx.beginPath();
      ctx.moveTo(startX, gy);
      ctx.lineTo(startX + width, gy);
      ctx.stroke();
    }
    // Major grid
    ctx.strokeStyle = "rgba(220, 38, 38, 0.12)";
    ctx.lineWidth = 0.5;
    for (let gx = Math.ceil(startX / 25) * 25; gx <= startX + width; gx += 25) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    for (let gy = 0; gy < H; gy += 25) {
      ctx.beginPath();
      ctx.moveTo(startX, gy);
      ctx.lineTo(startX + width, gy);
      ctx.stroke();
    }
  };

  // ─── Initialize Canvas ────────────────────────────────────────────────────

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvasContainerRef.current;
    if (!canvas || !container) return;

    const observer = new ResizeObserver(() => {
      canvas.width = container.clientWidth;
      canvas.height = container.clientHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "rgba(5, 0, 4, 0.92)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawGridRegion(ctx, 0, canvas.width, canvas.width, canvas.height);
      canvasStateRef.current.drawX = 0;
    });
    observer.observe(container);

    // Initial draw
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "rgba(5, 0, 4, 0.92)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawGridRegion(ctx, 0, canvas.width, canvas.width, canvas.height);
    }

    return () => observer.disconnect();
  }, []);

  // ─── Stream Loops & Injection ─────────────────────────────────────────────

  // Fetch sequential normal beat
  const fetchSequentialBeat = useCallback(async () => {
    // If paused due to active injection, do not overwrite
    if (Date.now() < pauseUntilRef.current) return;

    try {
      const res = await fetch(`${API_BASE}/api/next-beat`);
      if (!res.ok) return;
      const data: BeatData = await res.json();

      // Guard check again if injection arrived during network in-flight
      if (Date.now() < pauseUntilRef.current) return;

      setCurrentBeat(data);
      setLatency(data.inference_latency_ms);
      setIsOnline(true);
      setTotalBeats((p) => p + 1);
      setSpo2(Math.floor(Math.random() * 3) + 97);
      if (data.predicted_class_id === 0) setNormalBeats((p) => p + 1);
      if (data.predicted_class_id !== 0) {
        setAnomalyLog((prev) => [data, ...prev].slice(0, 200));
      }
      drawBeatOnCanvas(data.waveform, data.predicted_class_id);
    } catch {
      setIsOnline(false);
    }
  }, [drawBeatOnCanvas]);

  const runStreamTick = useCallback(() => {
    if (!isPlayingRef.current) return;
    const intervalMs = 800 / speedRef.current;

    fetchSequentialBeat().finally(() => {
      if (isPlayingRef.current) {
        const remainingPause = Math.max(0, pauseUntilRef.current - Date.now());
        const delay = remainingPause > 0 ? remainingPause : intervalMs;
        timerRef.current = setTimeout(runStreamTick, delay);
      }
    });
  }, [fetchSequentialBeat]);

  useEffect(() => {
    if (isPlaying) {
      runStreamTick();
    } else {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isPlaying, speed, runStreamTick]);

  // ─── Force Inject Arrhythmia (Immediate & Race-Condition Safe) ─────────────

  const injectArrhythmia = useCallback(
    async (classId: number) => {
      // 1. Instant visual feedback on button & badge
      setActiveInjectId(classId);
      setInjectedBadge({ id: classId, label: CLASS_SHORT[classId] });

      if (activeInjectTimeoutRef.current) {
        clearTimeout(activeInjectTimeoutRef.current);
      }
      activeInjectTimeoutRef.current = setTimeout(() => {
        setActiveInjectId(null);
        setInjectedBadge(null);
      }, 2500);

      // 2. Pause the stream timer for 2.5s so the injected arrhythmia stays on screen!
      pauseUntilRef.current = Date.now() + 2500;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      try {
        // 3. Bulletproof query param matching backend route
        const url = `${API_BASE}/api/next-beat?force_class=${classId}&class_id=${classId}&target_class=${classId}`;
        const res = await fetch(url);
        if (!res.ok) return;
        const data: BeatData = await res.json();

        // 4. Immediate Canvas & UI Injection
        setCurrentBeat(data);
        setLatency(data.inference_latency_ms);
        setIsOnline(true);
        setTotalBeats((p) => p + 1);
        setSpo2(Math.floor(Math.random() * 3) + 97);
        if (data.predicted_class_id === 0) setNormalBeats((p) => p + 1);
        if (data.predicted_class_id !== 0 || classId > 0) {
          setAnomalyLog((prev) => [data, ...prev].slice(0, 200));
        }

        drawBeatOnCanvas(data.waveform, data.predicted_class_id);
      } catch {
        setIsOnline(false);
      } finally {
        // 5. Schedule resumption of stream loop if stream was actively playing
        if (isPlayingRef.current) {
          timerRef.current = setTimeout(runStreamTick, 2500);
        }
      }
    },
    [drawBeatOnCanvas, runStreamTick]
  );

  const stepForward = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    fetchSequentialBeat();
  }, [fetchSequentialBeat]);

  // ─── Computed Values ──────────────────────────────────────────────────────

  const arrhythmiaBurden = useMemo(() => {
    if (totalBeats === 0) return 0;
    return ((totalBeats - normalBeats) / totalBeats) * 100;
  }, [totalBeats, normalBeats]);

  const morphologyData = useMemo(() => {
    if (!currentBeat) return [];
    return currentBeat.waveform.map((v, i) => ({ step: i, mV: v }));
  }, [currentBeat]);

  const probBars = useMemo(() => {
    if (!currentBeat) return [];
    return Object.entries(currentBeat.probabilities)
      .map(([label, pct]) => {
        const cid = Object.entries(CLASS_LABELS).find(([, v]) => v === label)?.[0];
        return { label, pct, classId: cid ? parseInt(cid) : 0 };
      })
      .sort((a, b) => a.classId - b.classId);
  }, [currentBeat]);

  const predColor = currentBeat ? CLASS_COLORS[currentBeat.predicted_class_id] : "#10B981";
  const matchesGT =
    currentBeat &&
    currentBeat.actual_class_id !== null &&
    currentBeat.predicted_class_id === currentBeat.actual_class_id;
  const isCritical = currentBeat && currentBeat.predicted_class_id >= 2;
  const confidence = currentBeat
    ? Math.max(...Object.values(currentBeat.probabilities))
    : 0;

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="h-screen w-screen overflow-hidden relative">
      {/* ═══ BALATRO WEBGL BACKGROUND (STRICTLY POINTER-EVENTS NONE) ═══ */}
      <div
        style={{
          position: "fixed",
          inset: 0,
          width: "100vw",
          height: "100vh",
          zIndex: 0,
          pointerEvents: "none",
        }}
      >
        {/* @ts-expect-error Balatro is a JSX component with non-TS prop types */}
        <Balatro
          color1="#ff0000"
          color2="#00adff"
          color3="#ffffff"
          mouseInteraction
          pixelSize={1.5}
          swirl={0.25}
        />
      </div>

      {/* ═══ UI OVERLAY (Z-20 & POINTER-EVENTS AUTO) ═══ */}
      <main className="relative z-20 h-full w-full flex flex-col pointer-events-auto overflow-hidden">

        {/* ── TOP HEADER BAR ── */}
        <header className="glass-header px-4 py-2 flex items-center justify-between shrink-0 relative z-20 pointer-events-auto">
          {/* Left: Branding */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div
                className="w-2.5 h-2.5 rounded-full"
                style={{
                  background: isOnline ? "#10B981" : "#EF4444",
                  boxShadow: isOnline ? "0 0 8px #10B981" : "0 0 8px #EF4444",
                  animation: "pulse-glow 1.5s ease-in-out infinite",
                }}
              />
              <MonitorDot className="w-4 h-4 text-red-400" />
            </div>
            <div>
              <span className="text-sm font-bold text-white tracking-wide">
                ICU BEDSIDE MONITOR #04
              </span>
              <span className="text-xs text-white/40 ml-2">Lead II ECG</span>
            </div>
          </div>

          {/* Center: Clock */}
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-white/40" />
            <span className="text-xl font-bold text-white tracking-[0.2em] tabular-nums">
              {clock}
            </span>
          </div>

          {/* Right: Vitals Strip */}
          <div className="flex items-center gap-3">
            {/* Connection */}
            <div
              className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold"
              style={{
                background: isOnline ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)",
                color: isOnline ? "#10B981" : "#EF4444",
                border: `1px solid ${isOnline ? "rgba(16,185,129,0.25)" : "rgba(239,68,68,0.25)"}`,
              }}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {isOnline ? "AI ONLINE" : "OFFLINE"}
              {isOnline && <span className="opacity-60 ml-1">{latency.toFixed(0)}ms</span>}
            </div>

            {/* Divider */}
            <div className="w-px h-6" style={{ background: "rgba(255,255,255,0.1)" }} />

            {/* BPM */}
            <div className="flex items-center gap-1.5">
              <Heart
                className="w-5 h-5 animate-heartbeat"
                style={{ color: "#dc2626" }}
                fill="#dc2626"
              />
              <span className="text-2xl font-black text-red-500 tabular-nums">
                {currentBeat ? currentBeat.estimated_bpm : "--"}
              </span>
              <span className="text-[10px] text-red-400/60 font-bold">BPM</span>
            </div>

            {/* SpO2 */}
            <div className="flex items-center gap-1">
              <Activity className="w-4 h-4" style={{ color: "#00adff" }} />
              <span className="text-lg font-bold" style={{ color: "#00adff" }}>
                {spo2}%
              </span>
              <span className="text-[10px] font-bold" style={{ color: "rgba(0,173,255,0.5)" }}>
                SpO₂
              </span>
            </div>

            {/* Arrhythmia Burden */}
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-white/30 font-bold">ARR%</span>
              <span
                className="text-lg font-bold tabular-nums"
                style={{
                  color:
                    arrhythmiaBurden > 10
                      ? "#EF4444"
                      : arrhythmiaBurden > 5
                        ? "#F59E0B"
                        : "#10B981",
                }}
              >
                {arrhythmiaBurden.toFixed(1)}
              </span>
            </div>
          </div>
        </header>

        {/* ── MAIN BODY ── */}
        <div className="flex-1 flex flex-col p-2 gap-2 min-h-0 overflow-hidden relative z-20 pointer-events-auto">
          {/* Row 1: Canvas + Morphology */}
          <div className="flex gap-2 min-h-0" style={{ flex: "4.5 1 0%" }}>
            {/* ── ECG Oscilloscope ── */}
            <div
              ref={canvasContainerRef}
              className="flex-1 glass-panel relative overflow-hidden"
              style={{ minWidth: 0, minHeight: 0 }}
            >
              <div className="absolute top-2 left-3 z-10 flex items-center gap-2">
                <span
                  className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider"
                  style={{
                    background: "rgba(220,38,38,0.15)",
                    color: "#f87171",
                    border: "1px solid rgba(220,38,38,0.25)",
                  }}
                >
                  LEAD II
                </span>
                <span className="text-[10px] text-white/25 font-medium">25mm/s · 10mm/mV</span>
              </div>
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full"
                style={{ borderRadius: "12px" }}
              />
            </div>

            {/* ── Beat Morphology ── */}
            <div
              className="glass-panel p-3 flex flex-col shrink-0"
              style={{ width: "290px", minHeight: 0 }}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold text-white/40 tracking-wider">
                  BEAT MORPHOLOGY
                </span>
                <span
                  className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                  style={{
                    background: "rgba(0,173,255,0.1)",
                    color: "#00adff",
                    border: "1px solid rgba(0,173,255,0.2)",
                  }}
                >
                  #{currentBeat?.beat_index ?? "--"}
                </span>
              </div>
              <div className="flex-1 min-h-0">
                {morphologyData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={morphologyData}
                      margin={{ top: 5, right: 8, left: -20, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <ReferenceArea
                        x1={0} x2={40}
                        fill="rgba(0,173,255,0.04)"
                        label={{ value: "P", fill: "rgba(0,173,255,0.5)", fontSize: 9, position: "insideTop" }}
                      />
                      <ReferenceArea
                        x1={40} x2={100}
                        fill="rgba(220,38,38,0.04)"
                        label={{ value: "QRS", fill: "rgba(220,38,38,0.5)", fontSize: 9, position: "insideTop" }}
                      />
                      <ReferenceArea
                        x1={100} x2={160}
                        fill="rgba(255,255,255,0.02)"
                        label={{ value: "T", fill: "rgba(255,255,255,0.3)", fontSize: 9, position: "insideTop" }}
                      />
                      <XAxis
                        dataKey="step"
                        tick={{ fontSize: 8, fill: "rgba(255,255,255,0.25)" }}
                        stroke="rgba(255,255,255,0.08)"
                        tickCount={5}
                      />
                      <YAxis
                        domain={[0, 1]}
                        tick={{ fontSize: 8, fill: "rgba(255,255,255,0.25)" }}
                        stroke="rgba(255,255,255,0.08)"
                        tickCount={5}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "rgba(10,0,8,0.9)",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: "8px",
                          fontSize: 10,
                          color: "#f8f8fa",
                          backdropFilter: "blur(12px)",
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
                  <div className="flex items-center justify-center h-full text-white/20 text-xs">
                    Awaiting heartbeat...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Row 2: Verdict + Probability + Controls */}
          <div className="flex gap-2 min-h-0" style={{ flex: "3.5 1 0%" }}>
            {/* ── AI VERDICT ── */}
            <div
              className="glass-panel-strong p-3 flex flex-col justify-center items-center shrink-0 relative overflow-hidden"
              style={{ width: "250px", minHeight: 0 }}
            >
              {/* Accent border glow */}
              {currentBeat && (
                <div
                  className="absolute inset-0 rounded-xl pointer-events-none"
                  style={{
                    boxShadow: `inset 0 0 30px ${predColor}15, 0 0 20px ${predColor}10`,
                    borderLeft: `3px solid ${predColor}`,
                  }}
                />
              )}

              {currentBeat ? (
                <div className="relative z-10 flex flex-col items-center w-full">
                  {/* Status icon + badge */}
                  <div className="flex items-center gap-2 mb-1.5">
                    <span style={{ color: predColor }}>
                      {currentBeat.predicted_class_id === 0 && <ShieldCheck className="w-5 h-5" />}
                      {currentBeat.predicted_class_id === 1 && <AlertTriangle className="w-5 h-5" />}
                      {currentBeat.predicted_class_id === 2 && <Zap className={`w-5 h-5 ${isCritical ? "animate-critical-flash" : ""}`} />}
                      {currentBeat.predicted_class_id === 3 && <Activity className="w-5 h-5" />}
                      {currentBeat.predicted_class_id === 4 && <HelpCircle className="w-5 h-5" />}
                    </span>
                    <span
                      className="px-2 py-0.5 rounded text-[10px] font-black tracking-wider"
                      style={{
                        background: predColor + "20",
                        color: predColor,
                        border: `1px solid ${predColor}40`,
                      }}
                    >
                      {CLASS_STATUS[currentBeat.predicted_class_id].toUpperCase()}
                    </span>
                  </div>

                  {/* Classification */}
                  <div
                    className="text-center font-black text-xs mb-1 tracking-wide leading-tight truncate w-full"
                    style={{ color: predColor }}
                  >
                    {CLASS_SHORT[currentBeat.predicted_class_id]}
                  </div>

                  {/* Confidence */}
                  <div className="text-3xl font-black text-white mb-1.5 tabular-nums">
                    {confidence.toFixed(1)}
                    <span className="text-sm text-white/40 font-bold">%</span>
                  </div>

                  {/* Ground Truth */}
                  <div
                    className="w-full rounded-lg p-1.5 text-center"
                    style={{ background: "rgba(255,255,255,0.03)" }}
                  >
                    <div className="text-[9px] text-white/30 mb-0.5">GROUND TRUTH</div>
                    <div className="flex items-center justify-center gap-1.5 text-[11px]">
                      <span className="truncate max-w-[90px]" style={{ color: predColor }}>
                        {currentBeat.predicted_label.split(" (")[0]}
                      </span>
                      {currentBeat.actual_label && (
                        <>
                          <span className="text-white/20">vs</span>
                          <span
                            className="truncate max-w-[90px]"
                            style={{ color: CLASS_COLORS[currentBeat.actual_class_id ?? 0] }}
                          >
                            {currentBeat.actual_label.split(" (")[0]}
                          </span>
                          {matchesGT ? (
                            <span className="text-emerald-400 font-black text-xs">✓</span>
                          ) : (
                            <span className="text-red-400 font-black text-xs">✗</span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-white/20 text-xs text-center">
                  <ShieldAlert className="w-7 h-7 mx-auto mb-1.5 text-white/10" />
                  Awaiting classification...
                </div>
              )}
            </div>

            {/* ── PROBABILITY BARS ── */}
            <div className="flex-1 glass-panel p-3 flex flex-col justify-center min-h-0 min-w-0">
              <div className="text-[10px] font-bold text-white/30 tracking-wider mb-2">
                5-CLASS SOFTMAX DISTRIBUTION
              </div>
              <div className="space-y-1.5">
                {probBars.map(({ label, pct, classId }) => {
                  const isTop = pct === Math.max(...probBars.map((b) => b.pct));
                  return (
                    <div key={classId} className="flex items-center gap-2">
                      <span
                        className="text-[10px] w-7 text-right font-black tabular-nums"
                        style={{ color: CLASS_COLORS[classId] }}
                      >
                        C{classId}
                      </span>
                      <div
                        className="flex-1 h-5 rounded overflow-hidden relative"
                        style={{ background: "rgba(255,255,255,0.04)" }}
                      >
                        <div
                          className="h-full rounded transition-all duration-300 ease-out"
                          style={{
                            width: `${Math.max(pct, 0.5)}%`,
                            background: `linear-gradient(90deg, ${CLASS_COLORS[classId]}99, ${CLASS_COLORS[classId]})`,
                            boxShadow: isTop ? `0 0 12px ${CLASS_COLORS[classId]}60` : "none",
                          }}
                        />
                        <span className="absolute inset-0 flex items-center px-2 text-[9px] text-white/50 truncate font-medium">
                          {label}
                        </span>
                      </div>
                      <span className="text-[10px] w-12 text-right text-white/60 font-bold tabular-nums">
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ── CONTROLS PANEL (FIXED CLIPPING & INSTANT INJECTION) ── */}
            <div
              className="glass-panel p-2.5 flex flex-col justify-between shrink-0 relative z-20 pointer-events-auto w-[240px] min-h-0 overflow-y-auto"
            >
              {/* Top Controls Section */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-white/40 tracking-wider">
                  <span>STREAM CONTROLS</span>
                  {injectedBadge && (
                    <span
                      className="text-[9px] px-1.5 py-0.2 rounded font-black animate-pulse"
                      style={{
                        background: CLASS_COLORS[injectedBadge.id] + "25",
                        color: CLASS_COLORS[injectedBadge.id],
                        border: `1px solid ${CLASS_COLORS[injectedBadge.id]}50`,
                      }}
                    >
                      INJECTED: C{injectedBadge.id}
                    </span>
                  )}
                </div>

                {/* Play / Step */}
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setIsPlaying(!isPlaying)}
                    className="glass-button flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-bold transition-all cursor-pointer"
                    style={{
                      borderColor: isPlaying ? "rgba(239,68,68,0.4)" : "rgba(16,185,129,0.4)",
                      color: isPlaying ? "#f87171" : "#10B981",
                      background: isPlaying ? "rgba(239,68,68,0.15)" : "rgba(16,185,129,0.15)",
                    }}
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {isPlaying ? "Pause" : "Play"}
                  </button>
                  <button
                    onClick={stepForward}
                    title="Step 1 Beat Forward"
                    className="glass-button px-2.5 py-1.5 text-xs font-bold text-[#00adff] border-[#00adff]/30 hover:bg-[#00adff]/20 transition-all cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Speed */}
                <div className="flex gap-1">
                  {[0.5, 1, 2].map((s) => (
                    <button
                      key={s}
                      onClick={() => setSpeed(s)}
                      className="flex-1 py-0.5 rounded text-[9px] font-bold transition-all cursor-pointer"
                      style={{
                        background: speed === s ? "rgba(0,173,255,0.2)" : "rgba(255,255,255,0.04)",
                        color: speed === s ? "#00adff" : "rgba(255,255,255,0.35)",
                        border: `1px solid ${speed === s ? "rgba(0,173,255,0.4)" : "rgba(255,255,255,0.05)"}`,
                      }}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Inject Section */}
              <div className="space-y-1 mt-1">
                <div className="text-[10px] font-bold text-white/40 tracking-wider flex items-center gap-1">
                  <Syringe className="w-3 h-3 text-red-400" />
                  <span>INJECT ARRHYTHMIA</span>
                </div>

                <div className="flex flex-col gap-1">
                  {[0, 1, 2, 3, 4].map((cls) => {
                    const isSelected = activeInjectId === cls;
                    return (
                      <button
                        key={cls}
                        onClick={() => injectArrhythmia(cls)}
                        className={`glass-button w-full py-1 text-[10px] font-bold text-left px-2 flex items-center justify-between cursor-pointer transition-all duration-150 ${
                          isSelected ? "ring-2 ring-white scale-[1.02]" : "hover:scale-[1.01]"
                        }`}
                        style={{
                          borderColor: isSelected ? "#ffffff" : CLASS_COLORS[cls] + "35",
                          color: isSelected ? "#ffffff" : CLASS_COLORS[cls],
                          background: isSelected
                            ? CLASS_COLORS[cls] + "40"
                            : CLASS_COLORS[cls] + "10",
                          boxShadow: isSelected ? `0 0 14px ${CLASS_COLORS[cls]}90` : "none",
                        }}
                      >
                        <span className="truncate">[{cls}] {CLASS_LABELS[cls].split(" (")[0]}</span>
                        {isSelected && (
                          <span className="text-[8px] font-black uppercase tracking-wider px-1 py-0.2 rounded bg-white text-black">
                            ACTIVE
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Row 3: Anomaly Log */}
          <div
            className="glass-panel flex flex-col overflow-hidden min-h-0"
            style={{ flex: "2.5 1 0%" }}
          >
            <div
              className="flex items-center justify-between px-3 py-1.5 shrink-0"
              style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
            >
              <div className="flex items-center gap-2">
                <Zap className="w-3 h-3 text-red-400" />
                <span className="text-[10px] font-bold text-white/40 tracking-wider">
                  ANOMALY EVENT LOG
                </span>
              </div>
              <span className="text-[10px] text-white/20">
                {anomalyLog.length} events · {totalBeats} total beats
              </span>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0">
              <table className="w-full text-[10px]">
                <thead className="sticky top-0 z-10" style={{ background: "rgba(10,0,8,0.85)", backdropFilter: "blur(8px)" }}>
                  <tr className="text-white/30 font-bold">
                    <th className="py-1.5 px-2 text-left w-8">#</th>
                    <th className="py-1.5 px-2 text-left">Time</th>
                    <th className="py-1.5 px-2 text-left">Beat</th>
                    <th className="py-1.5 px-2 text-left">Predicted</th>
                    <th className="py-1.5 px-2 text-right">Conf.</th>
                    <th className="py-1.5 px-2 text-left">Actual</th>
                    <th className="py-1.5 px-2 text-center">Match</th>
                  </tr>
                </thead>
                <tbody>
                  {anomalyLog.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-5 text-center text-white/15">
                        No anomalies detected. Start the stream or inject an arrhythmia.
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
                          className="cursor-pointer transition-all duration-150"
                          style={{
                            borderLeft: `2px solid ${c}`,
                            background: idx % 2 === 0 ? "rgba(255,255,255,0.015)" : "transparent",
                          }}
                          onClick={() => setInspectedBeat(beat)}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = c + "0d";
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background =
                              idx % 2 === 0 ? "rgba(255,255,255,0.015)" : "transparent";
                          }}
                        >
                          <td className="py-1 px-2 text-white/20 tabular-nums">
                            {anomalyLog.length - idx}
                          </td>
                          <td className="py-1 px-2 text-white/30 tabular-nums">
                            {new Date(beat.timestamp).toLocaleTimeString("en-US", { hour12: false })}
                          </td>
                          <td className="py-1 px-2 text-white/40 tabular-nums">{beat.beat_index}</td>
                          <td className="py-1 px-2 font-bold" style={{ color: c }}>
                            {beat.predicted_label}
                          </td>
                          <td className="py-1 px-2 text-right text-white/40 tabular-nums">
                            {Math.max(...Object.values(beat.probabilities)).toFixed(1)}%
                          </td>
                          <td className="py-1 px-2 text-white/30">{beat.actual_label ?? "N/A"}</td>
                          <td className="py-1 px-2 text-center">
                            {beat.actual_class_id !== null ? (
                              isMatch ? (
                                <span className="text-emerald-400">✓</span>
                              ) : (
                                <span className="text-red-400">✗</span>
                              )
                            ) : (
                              <span className="text-white/10">—</span>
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
      </main>

      {/* ═══ BEAT INSPECTOR MODAL ═══ */}
      {inspectedBeat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: "rgba(0,0,0,0.7)", backdropFilter: "blur(8px)" }}
          onClick={() => setInspectedBeat(null)}
        >
          <div
            className="glass-panel-strong p-6 max-w-2xl w-full mx-4"
            style={{
              borderColor: CLASS_COLORS[inspectedBeat.predicted_class_id] + "30",
              borderLeft: `3px solid ${CLASS_COLORS[inspectedBeat.predicted_class_id]}`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <span style={{ color: CLASS_COLORS[inspectedBeat.predicted_class_id] }}>
                  {inspectedBeat.predicted_class_id === 0 && <ShieldCheck className="w-6 h-6" />}
                  {inspectedBeat.predicted_class_id === 1 && <AlertTriangle className="w-6 h-6" />}
                  {inspectedBeat.predicted_class_id === 2 && <Zap className="w-6 h-6" />}
                  {inspectedBeat.predicted_class_id === 3 && <Activity className="w-6 h-6" />}
                  {inspectedBeat.predicted_class_id === 4 && <HelpCircle className="w-6 h-6" />}
                </span>
                <span className="text-base font-bold text-white">
                  Pinned Beat Inspector — #{inspectedBeat.beat_index}
                </span>
              </div>
              <button
                onClick={() => setInspectedBeat(null)}
                className="glass-button p-1.5 cursor-pointer"
              >
                <X className="w-4 h-4 text-white/50" />
              </button>
            </div>

            {/* Waveform */}
            <div className="h-44 mb-4">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={inspectedBeat.waveform.map((v, i) => ({ step: i, mV: v }))}
                  margin={{ top: 5, right: 10, left: -15, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <ReferenceArea x1={0} x2={40} fill="rgba(0,173,255,0.04)" />
                  <ReferenceArea x1={40} x2={100} fill="rgba(220,38,38,0.04)" />
                  <ReferenceArea x1={100} x2={160} fill="rgba(255,255,255,0.02)" />
                  <XAxis dataKey="step" tick={{ fontSize: 9, fill: "rgba(255,255,255,0.3)" }} stroke="rgba(255,255,255,0.08)" />
                  <YAxis domain={[0, 1]} tick={{ fontSize: 9, fill: "rgba(255,255,255,0.3)" }} stroke="rgba(255,255,255,0.08)" />
                  <Tooltip
                    contentStyle={{
                      background: "rgba(10,0,8,0.9)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "8px",
                      fontSize: 10,
                      color: "#f8f8fa",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="mV"
                    stroke={CLASS_COLORS[inspectedBeat.predicted_class_id]}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-3 gap-3 text-xs mb-4">
              {[
                { k: "Predicted", v: inspectedBeat.predicted_label, c: CLASS_COLORS[inspectedBeat.predicted_class_id] },
                { k: "Actual", v: inspectedBeat.actual_label ?? "N/A", c: CLASS_COLORS[inspectedBeat.actual_class_id ?? 0] },
                { k: "Confidence", v: `${Math.max(...Object.values(inspectedBeat.probabilities)).toFixed(2)}%`, c: "#fff" },
                { k: "Latency", v: `${inspectedBeat.inference_latency_ms.toFixed(1)}ms`, c: "#00adff" },
                { k: "BPM", v: `${inspectedBeat.estimated_bpm}`, c: "#dc2626" },
                { k: "Time", v: new Date(inspectedBeat.timestamp).toLocaleTimeString("en-US", { hour12: false }), c: "#fff" },
              ].map(({ k, v, c }) => (
                <div key={k} className="rounded-lg p-2" style={{ background: "rgba(255,255,255,0.03)" }}>
                  <div className="text-[9px] text-white/25 font-bold mb-0.5">{k}</div>
                  <div className="font-bold truncate" style={{ color: c }}>{v}</div>
                </div>
              ))}
            </div>

            {/* Probability bars */}
            <div className="space-y-1">
              {Object.entries(inspectedBeat.probabilities).map(([label, pct]) => {
                const cid = Object.entries(CLASS_LABELS).find(([, v]) => v === label)?.[0];
                const ck = cid ? parseInt(cid) : 0;
                return (
                  <div key={label} className="flex items-center gap-2">
                    <span className="text-[10px] w-36 truncate font-medium" style={{ color: CLASS_COLORS[ck] }}>
                      {label}
                    </span>
                    <div className="flex-1 h-3.5 rounded overflow-hidden" style={{ background: "rgba(255,255,255,0.04)" }}>
                      <div className="h-full rounded" style={{ width: `${Math.max(pct, 0.3)}%`, background: CLASS_COLORS[ck] }} />
                    </div>
                    <span className="text-[10px] w-10 text-right text-white/40 tabular-nums font-bold">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
