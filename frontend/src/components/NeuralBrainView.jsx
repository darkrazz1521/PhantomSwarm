import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  Bell,
  Cpu,
  Maximize2,
  Minimize2,
  Play,
  Power,
  Radar,
  RotateCcw,
  ShieldCheck,
  Square,
  Telescope,
  X,
} from "lucide-react";
import {
  EmptyState,
  SkeletonLoader,
  StatusBadge,
  formatAgentTitle,
  formatDurationMs,
  formatTimestamp,
} from "./ui";

const WING_META = {
  squad_1: {
    id: "squad_1",
    index: "01",
    label: "Discovery",
    shortLabel: "S1",
    fullLabel: "Squad 1 · Discovery",
    hub: { x: 425, y: 200 },
    nodes: [
      { x: 235, y: 76 },
      { x: 155, y: 160 },
      { x: 155, y: 250 },
      { x: 270, y: 304 },
    ],
    color: "#C2416B",
    glow: "rgba(194, 65, 107, 0.22)",
    pillClass: "border-[#F5C6D6] bg-[#FCECF1] text-[#C2416B]",
    dotClass: "bg-[#C2416B]",
    borderActive: "border-[#C2416B]/45",
  },
  squad_2: {
    id: "squad_2",
    index: "02",
    label: "Surface Intel",
    shortLabel: "S2",
    fullLabel: "Squad 2 · Surface Intel",
    hub: { x: 425, y: 480 },
    nodes: [
      { x: 270, y: 396 },
      { x: 155, y: 456 },
      { x: 165, y: 548 },
      { x: 285, y: 608 },
    ],
    color: "#2668A8",
    glow: "rgba(38, 104, 168, 0.2)",
    pillClass: "border-[#C7DDF6] bg-[#EBF3FC] text-[#2668A8]",
    dotClass: "bg-[#2668A8]",
    borderActive: "border-[#2668A8]/45",
  },
  squad_3: {
    id: "squad_3",
    index: "03",
    label: "Advisory & Triage",
    shortLabel: "S3",
    fullLabel: "Squad 3 · Advisory & Triage",
    hub: { x: 775, y: 200 },
    nodes: [
      { x: 965, y: 76 },
      { x: 1045, y: 160 },
      { x: 1045, y: 250 },
      { x: 930, y: 304 },
    ],
    color: "#7B4EC9",
    glow: "rgba(123, 78, 201, 0.22)",
    pillClass: "border-[#DACDF8] bg-[#F3EEFD] text-[#7B4EC9]",
    dotClass: "bg-[#7B4EC9]",
    borderActive: "border-[#7B4EC9]/45",
  },
  squad_4: {
    id: "squad_4",
    index: "04",
    label: "Reporting & Alerts",
    shortLabel: "S4",
    fullLabel: "Squad 4 · Reporting & Alerts",
    hub: { x: 775, y: 480 },
    nodes: [
      { x: 930, y: 396 },
      { x: 1045, y: 456 },
      { x: 1035, y: 548 },
      { x: 915, y: 608 },
    ],
    color: "#A86416",
    glow: "rgba(168, 100, 22, 0.2)",
    pillClass: "border-[#F3D8AC] bg-[#FDF3E3] text-[#A86416]",
    dotClass: "bg-[#A86416]",
    borderActive: "border-[#A86416]/45",
  },
};

const SQUAD_ORDER = ["squad_1", "squad_2", "squad_3", "squad_4"];
const CORE = { x: 600, y: 340 };

function makeBezier(a, b, arch = 0) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const cx1 = (a.x + mx) / 2;
  const cy1 = a.y + arch;
  const cx2 = (mx + b.x) / 2;
  const cy2 = my - arch * 0.5;
  return `M ${a.x} ${a.y} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${b.x} ${b.y}`;
}

function makeQuadHop(a, b) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  // Pull control point slightly toward core center for graceful arched hops
  const cx = mx * 0.72 + CORE.x * 0.28;
  const cy = my * 0.72 + CORE.y * 0.28;
  const midX = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
  const midY = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;
  return {
    d: `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`,
    midX,
    midY,
  };
}

function formatRelativeTime(iso) {
  if (!iso) return "No completed run yet";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "Recorded";
  const diffSec = Math.max(0, Math.round((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function LiveElapsedTimer({ active }) {
  const [ms, setMs] = useState(0);

  useEffect(() => {
    if (!active) {
      setMs(0);
      return undefined;
    }
    const start = performance.now();
    const id = setInterval(() => {
      setMs(Math.round(performance.now() - start));
    }, 90);
    return () => clearInterval(id);
  }, [active]);

  if (!active) return null;
  return <span className="tabular-nums">{ms}ms</span>;
}

function AgentInspectorBody({
  agent,
  nodeState,
  logs,
  togglingAgent,
  onToggleAgent,
  onClose,
  isMobileSheet = false,
}) {
  return (
    <div className="space-y-4">
      {isMobileSheet && (
        <div className="w-10 h-1 rounded-full bg-[#9D2E57]/20 mx-auto -mt-1" />
      )}

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-mono mb-1.5 ${agent.meta.pillClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${agent.meta.dotClass}`} />
            {agent.meta.fullLabel}
          </span>
          <h3 className="font-display text-base font-bold text-[#24141D] truncate">
            {formatAgentTitle(agent.name)}
          </h3>
          <p className="text-[11px] font-mono text-[#886F7E] truncate">{agent.name}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close node inspector"
          className="p-2 rounded-xl text-[#886F7E] hover:text-[#24141D] hover:bg-[#F8ECF0] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="p-2.5 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/[0.12]">
          <span className="block text-[9px] font-mono uppercase text-[#886F7E]">Status</span>
          <div className="mt-1">
            <StatusBadge
              value={
                nodeState?.state && nodeState.state !== "dormant"
                  ? nodeState.state
                  : agent.last_status || "idle"
              }
            />
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/[0.12]">
          <span className="block text-[9px] font-mono uppercase text-[#886F7E]">Duration</span>
          <span className="block mt-1 text-xs font-mono font-semibold text-[#24141D] tabular-nums">
            {formatDurationMs(nodeState?.durationMs ?? agent.last_duration_ms)}
          </span>
        </div>
        <div className="p-2.5 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/[0.12] flex flex-col justify-between">
          <span className="block text-[9px] font-mono uppercase text-[#886F7E]">Power</span>
          <button
            type="button"
            disabled={togglingAgent === agent.name}
            onClick={() => onToggleAgent(agent.name, !agent.enabled)}
            className={`mt-1 min-h-[28px] inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-semibold border transition-all cursor-pointer ${
              agent.enabled
                ? "bg-[#E6F6EF] border-[#BBE6D4] text-[#197B58]"
                : "bg-[#FFFAFB] border-[#9D2E57]/[0.12] text-[#886F7E]"
            }`}
          >
            <Power className="w-2.5 h-2.5" />
            {togglingAgent === agent.name ? "..." : agent.enabled ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/[0.12] space-y-1">
        <div className="flex items-center justify-between text-[10px] font-mono text-[#886F7E]">
          <span>{nodeState?.metricLabel ? `SIGNAL: ${nodeState.metricLabel}` : "LAST RUN"}</span>
          <span>{formatTimestamp(agent.last_run_at)}</span>
        </div>
        <p className="text-xs text-[#4F3B47] leading-relaxed">
          {nodeState?.summary || agent.last_summary || "Awaiting next real swarm execution."}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#886F7E]">
          <Activity className="w-3.5 h-3.5 text-[#C84B70]" />
          Recent Telemetry Logs
        </div>
        {logs.length === 0 ? (
          <p className="text-[11px] font-mono text-[#886F7E] py-1">
            No recent log bursts recorded for {agent.name}.
          </p>
        ) : (
          <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
            {logs.map((log, i) => (
              <div
                key={`${log.created_at || i}-${i}`}
                className="px-2.5 py-2 rounded-lg bg-[#F5E7EC] border border-[#9D2E57]/[0.12] text-[11px] font-mono"
              >
                <div className="flex items-center justify-between gap-2 text-[#886F7E]">
                  <StatusBadge value={log.status || "ok"} />
                  <span className="tabular-nums">{formatDurationMs(log.duration_ms)}</span>
                </div>
                <p className="text-[#4F3B47] mt-1 break-words">
                  {log.summary || "Completed execution."}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function NeuralBrainView({
  agentsData,
  overview,
  telemetry,
  loading,
  togglingAgent,
  cinemaMode,
  onToggleCinemaMode,
  onRunTick,
  onToggleAgent,
  selectedAgentName,
  onSelectAgent,
}) {
  const prefersReduced = useReducedMotion();
  const [hoveredId, setHoveredId] = useState(null);
  const mobileNodeRefs = useRef({});
  const userScrolledRef = useRef(false);
  const [autoFollowPaused, setAutoFollowPaused] = useState(false);

  const squads = agentsData?.squads || {};

  const graph = useMemo(() => {
    const items = [];
    SQUAD_ORDER.forEach((sqKey) => {
      const meta = WING_META[sqKey];
      const list = Array.isArray(squads[sqKey]) ? squads[sqKey] : [];
      list.forEach((agent, idx) => {
        const pos = meta.nodes[idx % meta.nodes.length];
        items.push({
          ...agent,
          stepIndex: items.length + 1,
          squadKey: sqKey,
          meta,
          pos,
          hubCurve: makeBezier(CORE, meta.hub, sqKey.endsWith("1") || sqKey.endsWith("3") ? -18 : 18),
          agentCurve: makeBezier(meta.hub, pos, idx % 2 === 0 ? -14 : 14),
        });
      });
    });
    return items;
  }, [squads]);

  const nodeMap = useMemo(
    () => Object.fromEntries(graph.map((n) => [n.name, n])),
    [graph],
  );

  const selectedAgent = useMemo(() => {
    if (!selectedAgentName) return null;
    return nodeMap[selectedAgentName] || null;
  }, [nodeMap, selectedAgentName]);

  const activeLogsForSelected = useMemo(() => {
    if (!selectedAgent || !Array.isArray(overview?.agent_logs)) return [];
    return overview.agent_logs
      .filter((log) => log.agent === selectedAgent.name || log.agent_name === selectedAgent.name)
      .slice(0, 6);
  }, [selectedAgent, overview]);

  const mode = telemetry?.mode || "idle";
  const isFiring = mode === "live" || mode === "replaying";
  const activeAgent = telemetry?.activeAgent || null;
  const activeEdge = telemetry?.activeEdge || null;
  const nodeStates = telemetry?.nodeStates || {};
  const progressPct = telemetry?.progressPct ?? 0;
  const completedCount = telemetry?.completedCount ?? 0;
  const hasReplay = Boolean(telemetry?.hasReplayTrace);
  const activeTraceText = telemetry?.activeTraceText || "Standby · Awaiting execution";

  // Fallback lastRunAt from telemetry OR latest agent log
  const lastRunAt =
    telemetry?.lastRunAt ||
    (Array.isArray(overview?.agent_logs) && overview.agent_logs[0]?.timestamp) ||
    null;

  // Reset user scroll override when a fresh live/replay execution starts
  useEffect(() => {
    if (isFiring) {
      userScrolledRef.current = false;
      setAutoFollowPaused(false);
    }
  }, [mode, isFiring]);

  // Mobile manual scroll listener to pause auto-follow cleanly
  useEffect(() => {
    if (!isFiring) return undefined;
    const onUserScroll = () => {
      userScrolledRef.current = true;
      setAutoFollowPaused(true);
    };
    window.addEventListener("touchstart", onUserScroll, { passive: true });
    window.addEventListener("wheel", onUserScroll, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onUserScroll);
      window.removeEventListener("wheel", onUserScroll);
    };
  }, [isFiring]);

  // Auto-scroll active neuron into center on mobile (< lg) during live/replay ticks
  useEffect(() => {
    if (!isFiring || !activeAgent || userScrolledRef.current) return;
    if (typeof window !== "undefined" && window.innerWidth >= 1024) return;
    const el = mobileNodeRefs.current[activeAgent];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "center" });
    }
  }, [activeAgent, isFiring, prefersReduced]);

  // Compute exact curved edge for activeEdge (real handoff beam!)
  const activeBeam = useMemo(() => {
    if (!activeEdge || !isFiring) return null;
    const fromPos =
      activeEdge.from === "__core__" ? CORE : nodeMap[activeEdge.from]?.pos || CORE;
    const toPos =
      activeEdge.to === "__core__" ? CORE : nodeMap[activeEdge.to]?.pos || CORE;
    const toColor =
      nodeMap[activeEdge.to]?.meta?.color ||
      nodeMap[activeEdge.from]?.meta?.color ||
      "#C84B70";
    const { d, midX, midY } = makeQuadHop(fromPos, toPos);
    return {
      d,
      midX,
      midY,
      color: toColor,
      label: activeEdge.label || "",
      key: `${activeEdge.from}->${activeEdge.to}`,
    };
  }, [activeEdge, isFiring, nodeMap]);

  if (loading && !agentsData) {
    return <SkeletonLoader variant="brain" />;
  }

  if (!agentsData) {
    return (
      <EmptyState
        title="Neural Telemetry Unavailable"
        description="Swarm graph data could not be loaded yet. Trigger a refresh or swarm tick."
        icon={Cpu}
      />
    );
  }

  const activeAgentsCount = agentsData.active_agents ?? graph.filter((a) => a.enabled).length;
  const totalAgentsCount = agentsData.total_agents ?? (graph.length || 16);

  return (
    <div
      className={
        cinemaMode
          ? "fixed inset-0 z-50 bg-[#FDF7F8]/98 backdrop-blur-3xl flex flex-col justify-between overflow-y-auto px-3 sm:px-6 py-4"
          : "relative"
      }
    >
      {/* DESKTOP (lg+): Borderless, Box-Free Living Constellation directly on Sakura Pearl Canvas */}
      <div className="hidden lg:flex flex-col relative min-h-[calc(100dvh-7.5rem)] justify-between">
        {/* Top Floating Minimal Action Cluster (Zero Box Clutter, Zero Duplicate Run Button) */}
        <div className="flex items-center justify-between gap-4 z-10 pointer-events-auto">
          <div className="inline-flex items-center gap-3 text-xs font-mono">
            <span className="relative flex h-2 w-2">
              {isFiring && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#C84B70] opacity-75" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  mode === "live"
                    ? "bg-[#C84B70]"
                    : mode === "replaying"
                    ? "bg-[#7B4EC9]"
                    : "bg-[#197B58]"
                }`}
              />
            </span>
            <span className="text-[#4F3B47]">
              {mode === "live"
                ? `LIVE STREAM · ${telemetry?.currentStep || 0}/16 ACTIVE`
                : mode === "replaying"
                ? `REPLAYING REAL RUN · ${telemetry?.currentStep || 0}/16`
                : `Standby · Last run ${formatRelativeTime(lastRunAt)}`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {mode === "replaying" ? (
              <button
                type="button"
                onClick={() => telemetry?.stopReplay?.()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#F3C4CF] bg-[#FCEBEF] text-xs font-mono text-[#B8324F] hover:bg-[#F9DDE4] transition-colors cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop Replay</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={mode === "live" || !hasReplay}
                onClick={() => telemetry?.startReplay?.()}
                title={
                  hasReplay
                    ? "Replay last real recorded execution run"
                    : "Run a Swarm Tick first to capture a replayable trace"
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#9D2E57]/15 bg-white/80 hover:bg-[#F6E6EC] disabled:opacity-45 text-xs font-mono text-[#3E2735] hover:text-[#24141D] transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#7B4EC9]" />
                <span>Replay Last Run</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleCinemaMode}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#9D2E57]/15 bg-white/80 hover:bg-[#F6E6EC] text-xs font-mono text-[#3E2735] hover:text-[#24141D] transition-colors cursor-pointer"
            >
              {cinemaMode ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-[#C84B70]" />
                  <span>Exit Cinema</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-[#C84B70]" />
                  <span>Cinema Mode</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Full-Bleed Borderless SVG Neural Network */}
        <div className="relative flex-1 flex items-center justify-center my-2">
          <div className="relative w-full aspect-[1200/660] max-h-[73dvh] mx-auto">
            <svg viewBox="0 0 1200 660" className="w-full h-full select-none overflow-visible">
              <defs>
                <radialGradient id="liveCoreAura" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#C84B70" stopOpacity={isFiring ? "0.24" : "0.12"} />
                  <stop offset="50%" stopColor="#7B4EC9" stopOpacity={isFiring ? "0.12" : "0.05"} />
                  <stop offset="100%" stopColor="#FDF7F8" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="liveCoreStroke" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#C84B70" />
                  <stop offset="50%" stopColor="#A84D8C" />
                  <stop offset="100%" stopColor="#7B4EC9" />
                </linearGradient>
                <filter id="liveSynapseGlow" x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="2.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Faint structural wing filigree */}
              <g opacity="0.16" fill="none" stroke="rgba(157,46,87,0.28)">
                <path d="M600 340 C470 110, 120 45, 115 245 C112 340, 385 335, 600 340 Z" strokeWidth="1" />
                <path d="M600 340 C480 390, 130 430, 165 590 C220 650, 480 550, 600 340 Z" strokeWidth="1" />
                <path d="M600 340 C730 110, 1080 45, 1085 245 C1088 340, 815 335, 600 340 Z" strokeWidth="1" />
                <path d="M600 340 C720 390, 1070 430, 1035 590 C980 650, 720 550, 600 340 Z" strokeWidth="1" />
              </g>

              {/* Static Hairline Core -> Hub Connections */}
              {SQUAD_ORDER.map((sqKey) => {
                const meta = WING_META[sqKey];
                const d = makeBezier(CORE, meta.hub, sqKey.endsWith("1") || sqKey.endsWith("3") ? -18 : 18);
                const squadActive = nodeMap[activeAgent]?.squadKey === sqKey;
                return (
                  <path
                    key={`static-hub-${sqKey}`}
                    d={d}
                    fill="none"
                    stroke={squadActive ? meta.color : "rgba(157, 46, 87, 0.16)"}
                    strokeOpacity={squadActive ? 0.65 : 1}
                    strokeWidth={squadActive ? 2 : 1.25}
                    style={{ transition: "stroke 240ms ease, stroke-opacity 240ms ease, stroke-width 240ms ease" }}
                  />
                );
              })}

              {/* Static Hairline Hub -> Agent Wires */}
              {graph.map((node) => {
                const st = nodeStates[node.name]?.state || "dormant";
                const isRunning = st === "running";
                const isDone = st === "success";
                const isErr = st === "error";
                const isHover = hoveredId === node.name;
                const wireActive = isRunning || isDone || isHover;
                return (
                  <path
                    key={`wire-${node.name}`}
                    d={node.agentCurve}
                    fill="none"
                    stroke={isErr ? "#B8324F" : wireActive ? node.meta.color : "rgba(157, 46, 87, 0.16)"}
                    strokeOpacity={isRunning ? 0.85 : isDone ? 0.6 : isHover ? 0.55 : 1}
                    strokeWidth={isRunning ? 2.2 : isHover ? 1.8 : 1.15}
                    strokeDasharray={node.enabled && st !== "skipped" ? undefined : "4 5"}
                    style={{ transition: "stroke 220ms ease, stroke-opacity 220ms ease" }}
                  />
                );
              })}

              {/* REAL EVENT-DRIVEN SYNAPTIC ENERGY BEAM + PACKET PILL (Only while edge fires!) */}
              {activeBeam && (
                <g key={activeBeam.key}>
                  <path
                    id="activeHandoffWire"
                    d={activeBeam.d}
                    fill="none"
                    stroke={activeBeam.color}
                    strokeWidth="2.8"
                    strokeOpacity="0.88"
                    filter="url(#liveSynapseGlow)"
                  />
                  {!prefersReduced && (
                    <circle r="4.5" fill={activeBeam.color} filter="url(#liveSynapseGlow)">
                      <animateMotion dur="0.55s" repeatCount="indefinite">
                        <mpath href="#activeHandoffWire" />
                      </animateMotion>
                    </circle>
                  )}

                  {/* Floating Frosted Pearl Data Packet Pill right on active wire midpoint */}
                  {activeBeam.label && (
                    <g transform={`translate(${activeBeam.midX}, ${activeBeam.midY})`}>
                      <rect
                        x="-58"
                        y="-13"
                        width="116"
                        height="24"
                        rx="12"
                        fill="rgba(255, 255, 255, 0.95)"
                        stroke="rgba(200, 75, 112, 0.35)"
                        strokeWidth="1.2"
                      />
                      <text
                        x="0"
                        y="2.5"
                        textAnchor="middle"
                        fill="#24141D"
                        fontSize="10"
                        fontWeight="600"
                        fontFamily="var(--font-mono)"
                      >
                        {activeBeam.label}
                      </text>
                    </g>
                  )}
                </g>
              )}

              {/* Squad Hubs */}
              {SQUAD_ORDER.map((sqKey) => {
                const meta = WING_META[sqKey];
                const list = Array.isArray(squads[sqKey]) ? squads[sqKey] : [];
                const activeCount = list.filter((a) => a.enabled).length;
                const sqActive = nodeMap[activeAgent]?.squadKey === sqKey;

                return (
                  <g key={`hub-${sqKey}`}>
                    <circle
                      cx={meta.hub.x}
                      cy={meta.hub.y}
                      r={sqActive ? 29 : 24}
                      fill="#FFF9FB"
                      stroke={meta.color}
                      strokeOpacity={sqActive ? 0.92 : 0.4}
                      strokeWidth={sqActive ? 2.2 : 1.25}
                      filter={sqActive ? "url(#liveSynapseGlow)" : undefined}
                      style={{ transition: "all 220ms ease" }}
                    />
                    <text
                      x={meta.hub.x}
                      y={meta.hub.y - 2}
                      textAnchor="middle"
                      fill="#24141D"
                      fontSize="10.5"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                    >
                      S{sqKey.slice(-1)}
                    </text>
                    <text
                      x={meta.hub.x}
                      y={meta.hub.y + 11}
                      textAnchor="middle"
                      fill={meta.color}
                      fontSize="9"
                      fontWeight="600"
                      fontFamily="var(--font-mono)"
                    >
                      {activeCount}/{list.length || 4}
                    </text>
                    <text
                      x={meta.hub.x}
                      y={meta.hub.y + (sqKey.endsWith("1") || sqKey.endsWith("3") ? -33 : 40)}
                      textAnchor="middle"
                      fill={sqActive ? "#24141D" : "#886F7E"}
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="var(--font-display)"
                    >
                      {meta.label}
                    </text>
                  </g>
                );
              })}

              {/* Central Frosted Pearl Swarm Core */}
              <g>
                <circle cx={CORE.x} cy={CORE.y} r="96" fill="url(#liveCoreAura)" />
                {isFiring && !prefersReduced && (
                  <circle
                    cx={CORE.x}
                    cy={CORE.y}
                    r="66"
                    fill="none"
                    stroke="url(#liveCoreStroke)"
                    strokeWidth="1.4"
                    strokeDasharray="10 10"
                    opacity="0.7"
                  >
                    <animateTransform
                      attributeName="transform"
                      type="rotate"
                      from={`0 ${CORE.x} ${CORE.y}`}
                      to={`360 ${CORE.x} ${CORE.y}`}
                      dur="8s"
                      repeatCount="indefinite"
                    />
                  </circle>
                )}

                <circle
                  cx={CORE.x}
                  cy={CORE.y}
                  r="48"
                  fill="rgba(255, 255, 255, 0.9)"
                  stroke="url(#liveCoreStroke)"
                  strokeOpacity={isFiring ? 0.92 : 0.45}
                  strokeWidth={isFiring ? 2.2 : 1.4}
                  filter={isFiring ? "url(#liveSynapseGlow)" : undefined}
                />
                <text
                  x={CORE.x}
                  y={CORE.y - 10}
                  textAnchor="middle"
                  fill="#886F7E"
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                  letterSpacing="1.6"
                >
                  SWARM CORE
                </text>
                <text
                  x={CORE.x}
                  y={CORE.y + 11}
                  textAnchor="middle"
                  fill="#24141D"
                  fontSize="19"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  {isFiring ? `${completedCount}/16` : `${activeAgentsCount}/${totalAgentsCount}`}
                </text>
                <text
                  x={CORE.x}
                  y={CORE.y + 25}
                  textAnchor="middle"
                  fill={
                    mode === "live"
                      ? "#C84B70"
                      : mode === "replaying"
                      ? "#7B4EC9"
                      : "#886F7E"
                  }
                  fontSize="8"
                  fontWeight="600"
                  fontFamily="var(--font-mono)"
                >
                  {mode === "live"
                    ? "LIVE EXECUTION"
                    : mode === "replaying"
                    ? "REAL REPLAY"
                    : "STANDBY"}
                </text>
              </g>

              {/* 16 Interactive Event-Driven Neuron Nodes */}
              {graph.map((node) => {
                const st = nodeStates[node.name] || { state: "dormant" };
                const isRunning = st.state === "running";
                const isSuccess = st.state === "success";
                const isSkipped = st.state === "skipped" || !node.enabled;
                const isError = st.state === "error";
                const isSelected = selectedAgent?.name === node.name;
                const isHovered = hoveredId === node.name;

                const groupOpacity =
                  isRunning || isSuccess || isError || isSelected || isHovered
                    ? 1
                    : isSkipped
                    ? 0.48
                    : 0.84;

                const strokeColor = isError
                  ? "#B8324F"
                  : isSuccess
                  ? "#197B58"
                  : isRunning || isSelected
                  ? node.meta.color
                  : "rgba(157, 46, 87, 0.25)";

                return (
                  <g
                    key={`node-${node.name}`}
                    onMouseEnter={() => setHoveredId(node.name)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => onSelectAgent?.(isSelected ? null : node.name)}
                    style={{ opacity: groupOpacity, transition: "opacity 200ms ease" }}
                    className="cursor-pointer"
                  >
                    {/* Active Expanding Concentric Radar Pulse Ring when running */}
                    {isRunning && !prefersReduced && (
                      <circle
                        cx={node.pos.x}
                        cy={node.pos.y}
                        r="22"
                        fill="none"
                        stroke={node.meta.color}
                        strokeWidth="1.8"
                      >
                        <animate
                          attributeName="r"
                          values="20;36;20"
                          dur="1.2s"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          values="0.75;0.1;0.75"
                          dur="1.2s"
                          repeatCount="indefinite"
                        />
                      </circle>
                    )}

                    {/* Outer Neuron Ring */}
                    <circle
                      cx={node.pos.x}
                      cy={node.pos.y}
                      r={isRunning || isSelected ? 20 : 16.5}
                      fill="#FFF9FB"
                      stroke={strokeColor}
                      strokeWidth={isRunning || isSuccess || isSelected ? 2 : 1.25}
                      strokeDasharray={isSkipped ? "4 4" : undefined}
                      filter={isRunning ? "url(#liveSynapseGlow)" : undefined}
                      style={{ transition: "all 180ms ease" }}
                    />

                    {/* Inner Nucleus */}
                    <circle
                      cx={node.pos.x}
                      cy={node.pos.y}
                      r={isRunning ? 7 : 5}
                      fill={
                        isError
                          ? "#B8324F"
                          : isSkipped
                          ? "#B9A5B1"
                          : isSuccess
                          ? "#197B58"
                          : isRunning
                          ? node.meta.color
                          : "rgba(157, 46, 87, 0.35)"
                      }
                    />

                    {/* Agent Label + Real Output Chip Below Node */}
                    <text
                      x={node.pos.x}
                      y={node.pos.y + 33}
                      textAnchor="middle"
                      fill={isRunning || isSuccess || isSelected ? "#24141D" : "#3A2431"}
                      fontSize="10.2"
                      fontWeight={isRunning || isSelected ? "700" : "500"}
                      fontFamily="var(--font-mono)"
                    >
                      {formatAgentTitle(node.name)}
                    </text>

                    {/* Real Output Metric Chip / Live Elapsed ms */}
                    {isRunning && (
                      <text
                        x={node.pos.x}
                        y={node.pos.y - 25}
                        textAnchor="middle"
                        fill={node.meta.color}
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="var(--font-mono)"
                      >
                        RUNNING
                      </text>
                    )}
                    {!isRunning && (isSuccess || isSkipped || isError) && st.metricLabel && (
                      <text
                        x={node.pos.x}
                        y={node.pos.y + 46}
                        textAnchor="middle"
                        fill={isError ? "#B8324F" : isSuccess ? "#197B58" : node.meta.color}
                        fontSize="9"
                        fontWeight="600"
                        fontFamily="var(--font-mono)"
                      >
                        {st.metricLabel}
                        {st.durationMs !== null && st.durationMs > 0
                          ? ` · ${Math.round(st.durationMs)}ms`
                          : ""}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Floating Porcelain Node Inspector */}
          <AnimatePresence>
            {selectedAgent && (
              <motion.div
                initial={{ opacity: 0, x: 20, scale: 0.97 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 20, scale: 0.97 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="absolute top-2 right-2 w-96 z-20 rounded-2xl bg-[#FFFAFB]/95 backdrop-blur-2xl border border-[#9D2E57]/[0.14] shadow-[0_20px_50px_-12px_rgba(36,20,29,0.16)] p-4"
              >
                <AgentInspectorBody
                  agent={selectedAgent}
                  nodeState={nodeStates[selectedAgent.name]}
                  logs={activeLogsForSelected}
                  togglingAgent={togglingAgent}
                  onToggleAgent={onToggleAgent}
                  onClose={() => onSelectAgent?.(null)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom Borderless Hairline Live Telemetry Trace Strip */}
        <div className="border-t border-[#9D2E57]/[0.12] pt-3 pb-1 space-y-2 z-10">
          <div className="flex items-center justify-between gap-4 text-xs font-mono">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  mode === "live"
                    ? "bg-[#C84B70] animate-pulse"
                    : mode === "replaying"
                    ? "bg-[#7B4EC9] animate-pulse"
                    : "bg-[#886F7E]"
                }`}
              />
              <span className="text-[#24141D] truncate">{activeTraceText}</span>
              {activeAgent && (
                <span className="text-[#C84B70] shrink-0">
                  (<LiveElapsedTimer active={Boolean(activeAgent)} />)
                </span>
              )}
            </div>

            <span className="text-[#886F7E] tabular-nums shrink-0">{progressPct}%</span>
          </div>

          {/* 0 -> 100% Sleek Hairline Progress Bar */}
          <div className="h-[2px] w-full bg-[#9D2E57]/[0.10] overflow-hidden rounded-full">
            <motion.div
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="h-full bg-gradient-to-r from-[#C84B70] via-[#A84D8C] to-[#7B4EC9]"
            />
          </div>
        </div>
      </div>

      {/* MOBILE / TABLET (< lg): Live Vertical Neural Spine */}
      <div className="lg:hidden space-y-4 pb-6">
        {/* Sticky Compact Swarm Core Pulse Strip */}
        <div
          className={`sticky ${
            cinemaMode ? "top-0" : "top-14"
          } z-20 -mx-3.5 px-3.5 py-3 bg-[#FFFAFB]/92 backdrop-blur-2xl border-b border-[#9D2E57]/[0.12] space-y-2.5`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                {isFiring && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#C84B70] opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                    mode === "live"
                      ? "bg-[#C84B70]"
                      : mode === "replaying"
                      ? "bg-[#7B4EC9]"
                      : "bg-[#197B58]"
                  }`}
                />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-mono font-semibold text-[#24141D] truncate">
                  {mode === "live"
                    ? `Step ${String(telemetry?.currentStep || 0).padStart(2, "0")}/16 · Live`
                    : mode === "replaying"
                    ? `Replay ${String(telemetry?.currentStep || 0).padStart(2, "0")}/16`
                    : `Standby · ${formatRelativeTime(lastRunAt)}`}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  {SQUAD_ORDER.map((sqKey) => {
                    const meta = WING_META[sqKey];
                    const sqNodes = graph.filter((g) => g.squadKey === sqKey);
                    const sqRunning = sqNodes.some((n) => nodeStates[n.name]?.state === "running");
                    const sqDone =
                      sqNodes.length > 0 &&
                      sqNodes.every((n) => {
                        const s = nodeStates[n.name]?.state;
                        return s === "success" || s === "skipped" || s === "error";
                      });
                    return (
                      <span
                        key={sqKey}
                        className="inline-flex items-center gap-1 text-[10px] font-mono text-[#886F7E]"
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            sqRunning
                              ? `${meta.dotClass} animate-ping`
                              : sqDone
                              ? meta.dotClass
                              : "bg-[#DEC3CD]"
                          }`}
                        />
                        {meta.shortLabel}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {mode === "replaying" ? (
                <button
                  type="button"
                  onClick={() => telemetry?.stopReplay?.()}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[#F3C4CF] bg-[#FCEBEF] text-[11px] font-mono text-[#B8324F] cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={mode === "live" || !hasReplay}
                  onClick={() => telemetry?.startReplay?.()}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[#9D2E57]/15 bg-white/80 hover:bg-[#F6E6EC] disabled:opacity-45 text-[11px] font-mono text-[#3E2735] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 text-[#7B4EC9]" />
                  <span>Replay</span>
                </button>
              )}

              <button
                type="button"
                disabled={mode === "live"}
                onClick={onRunTick}
                className="min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-gradient-to-r from-[#C84B70] to-[#A63D6E] hover:from-[#B83E63] hover:to-[#953160] disabled:opacity-75 text-[11px] font-semibold text-[#FFFDFD] shadow-[0_4px_14px_-4px_rgba(200,75,112,0.4)] cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{mode === "live" ? "Live..." : "Run"}</span>
              </button>
            </div>
          </div>

          <div className="h-[2px] w-full bg-[#9D2E57]/[0.10] overflow-hidden rounded-full">
            <motion.div
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.25 }}
              className="h-full bg-gradient-to-r from-[#C84B70] via-[#A84D8C] to-[#7B4EC9]"
            />
          </div>

          {autoFollowPaused && isFiring && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  userScrolledRef.current = false;
                  setAutoFollowPaused(false);
                }}
                className="text-[10px] font-mono text-[#C84B70] underline cursor-pointer"
              >
                Resume follow active neuron
              </button>
            </div>
          )}
        </div>

        {/* Borderless Vertical Synaptic Nerve Spine (Squads 1 -> 4, Agents 1 -> 16) */}
        <div className="space-y-6 pt-1">
          {SQUAD_ORDER.map((sqKey) => {
            const meta = WING_META[sqKey];
            const sqAgents = graph.filter((g) => g.squadKey === sqKey);

            return (
              <div key={`spine-${sqKey}`} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#4F3B47] font-semibold">
                    {meta.index} · {meta.label}
                  </span>
                  <span className="text-[10px] font-mono text-[#886F7E]">4 Neurons</span>
                </div>

                <div className="relative pl-7 space-y-2.5">
                  {sqAgents.map((agent, idx) => {
                    const st = nodeStates[agent.name] || { state: "dormant" };
                    const isRunning = st.state === "running";
                    const isSuccess = st.state === "success";
                    const isSkipped = st.state === "skipped" || !agent.enabled;
                    const isError = st.state === "error";
                    const isSelected = selectedAgent?.name === agent.name;
                    const packetMovingOut =
                      isFiring && activeEdge && activeEdge.from === agent.name;

                    const segmentLit = isRunning || isSuccess || isError;

                    return (
                      <div
                        key={agent.name}
                        ref={(el) => {
                          if (el) mobileNodeRefs.current[agent.name] = el;
                        }}
                        className="relative"
                      >
                        {/* Vertical Synaptic Segment connecting neuron to next */}
                        {idx < sqAgents.length - 1 && (
                          <div
                            className="absolute -left-[18px] top-6 bottom-[-14px] w-[2px] transition-colors duration-300"
                            style={{
                              backgroundColor: isError
                                ? "#B8324F"
                                : segmentLit
                                ? meta.color
                                : "rgba(157, 46, 87, 0.14)",
                            }}
                          />
                        )}

                        {/* Live Downward Travelling Data Packet Pill when exiting this neuron */}
                        {packetMovingOut && (
                          <motion.div
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 12 }}
                            transition={{ duration: 0.45, ease: "easeOut" }}
                            className="absolute -left-1 top-[86%] z-10 pointer-events-none"
                          >
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/95 border text-[10px] font-mono text-[#24141D] shadow-sm"
                              style={{ borderColor: meta.color }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full animate-pulse"
                                style={{ backgroundColor: meta.color }}
                              />
                              {activeEdge.label}
                            </span>
                          </motion.div>
                        )}

                        {/* Neuron Pulse Dot on Spine */}
                        <span
                          className={`absolute -left-[22px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-[#FDF7F8] transition-all ${
                            isRunning ? "scale-125" : ""
                          }`}
                          style={{
                            backgroundColor: isError
                              ? "#B8324F"
                              : isSkipped
                              ? "#B9A5B1"
                              : isSuccess
                              ? "#197B58"
                              : isRunning
                              ? meta.color
                              : "rgba(157, 46, 87, 0.28)",
                          }}
                        />

                        {/* Tappable Neuron Row */}
                        <button
                          type="button"
                          onClick={() => onSelectAgent?.(agent.name)}
                          className={`w-full text-left p-3.5 rounded-2xl border backdrop-blur-xl transition-all cursor-pointer ${
                            isRunning
                              ? `bg-[#FFFAFB] ${meta.borderActive} shadow-sm`
                              : isSelected
                              ? "bg-[#FCECF1]/80 border-[#C84B70]/45"
                              : isSuccess
                              ? "bg-[#E6F6EF]/60 border-[#BBE6D4]"
                              : "bg-[#FFFAFB]/85 border-[#9D2E57]/[0.12]"
                          } ${isSkipped ? "opacity-55" : ""}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-mono text-[#886F7E] tabular-nums">
                                  {String(agent.stepIndex).padStart(2, "0")}
                                </span>
                                <p className="font-display text-sm font-semibold text-[#24141D] truncate">
                                  {formatAgentTitle(agent.name)}
                                </p>
                              </div>
                              <p className="text-[11px] font-mono text-[#4F3B47] truncate mt-0.5">
                                {st.summary || agent.last_summary || agent.name}
                              </p>
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              {isRunning ? (
                                <span
                                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono border bg-[#C84B70]/10 text-[#24141D]"
                                  style={{ borderColor: meta.color }}
                                >
                                  <span className="w-2 h-2 rounded-full tick-conic-spinner" />
                                  <LiveElapsedTimer active />
                                </span>
                              ) : (
                                <StatusBadge
                                  value={
                                    st.state !== "dormant"
                                      ? st.state
                                      : agent.enabled
                                      ? agent.last_status || "idle"
                                      : "idle"
                                  }
                                />
                              )}
                              {!isRunning && (st.metricLabel || agent.last_duration_ms !== null) && (
                                <span className="text-[10px] font-mono text-[#886F7E] tabular-nums">
                                  {st.metricLabel ? `${st.metricLabel} · ` : ""}
                                  {formatDurationMs(st.durationMs ?? agent.last_duration_ms)}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Mobile Bottom Sheet Neuron Inspector */}
        <AnimatePresence>
          {selectedAgent && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => onSelectAgent?.(null)}
              className="fixed inset-0 z-50 lg:hidden flex items-end bg-[#24141D]/25 backdrop-blur-sm"
            >
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", stiffness: 360, damping: 34 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full rounded-t-3xl bg-[#FFFAFB]/95 backdrop-blur-2xl border-t border-[#9D2E57]/[0.14] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-h-[85dvh] overflow-y-auto shadow-2xl"
              >
                <AgentInspectorBody
                  agent={selectedAgent}
                  nodeState={nodeStates[selectedAgent.name]}
                  logs={activeLogsForSelected}
                  togglingAgent={togglingAgent}
                  onToggleAgent={onToggleAgent}
                  onClose={() => onSelectAgent?.(null)}
                  isMobileSheet
                />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
