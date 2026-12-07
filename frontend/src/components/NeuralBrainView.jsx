import React, { useEffect, useMemo, useState } from "react";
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
  ShieldCheck,
  Sparkles,
  Telescope,
  X,
} from "lucide-react";
import {
  EmptyState,
  MirrorGlassCard,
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
    shortLabel: "Squad 1",
    fullLabel: "Squad 1 · Discovery",
    hub: { x: 425, y: 200 },
    nodes: [
      { x: 235, y: 76 },
      { x: 155, y: 160 },
      { x: 155, y: 250 },
      { x: 270, y: 304 },
    ],
    color: "#FB7185",
    glow: "rgba(251, 113, 133, 0.45)",
    pillClass: "border-rose-400/45 bg-rose-500/15 text-rose-200",
    dotClass: "bg-rose-400",
    lineGrad: "from-rose-400/75 via-rose-400/40 to-rose-400/75",
    icon: Radar,
  },
  squad_2: {
    id: "squad_2",
    index: "02",
    label: "Surface Intel",
    shortLabel: "Squad 2",
    fullLabel: "Squad 2 · Surface Intel",
    hub: { x: 425, y: 480 },
    nodes: [
      { x: 270, y: 396 },
      { x: 155, y: 456 },
      { x: 165, y: 548 },
      { x: 285, y: 608 },
    ],
    color: "#38BDF8",
    glow: "rgba(56, 189, 248, 0.45)",
    pillClass: "border-sky-400/45 bg-sky-400/15 text-sky-200",
    dotClass: "bg-sky-400",
    lineGrad: "from-sky-400/75 via-sky-400/40 to-sky-400/75",
    icon: Telescope,
  },
  squad_3: {
    id: "squad_3",
    index: "03",
    label: "Advisory & Triage",
    shortLabel: "Squad 3",
    fullLabel: "Squad 3 · Advisory & Triage",
    hub: { x: 775, y: 200 },
    nodes: [
      { x: 965, y: 76 },
      { x: 1045, y: 160 },
      { x: 1045, y: 250 },
      { x: 930, y: 304 },
    ],
    color: "#C084FC",
    glow: "rgba(192, 132, 252, 0.45)",
    pillClass: "border-purple-400/45 bg-purple-500/15 text-purple-200",
    dotClass: "bg-purple-400",
    lineGrad: "from-purple-400/75 via-purple-400/40 to-purple-400/75",
    icon: ShieldCheck,
  },
  squad_4: {
    id: "squad_4",
    index: "04",
    label: "Reporting & Alerts",
    shortLabel: "Squad 4",
    fullLabel: "Squad 4 · Reporting & Alerts",
    hub: { x: 775, y: 480 },
    nodes: [
      { x: 930, y: 396 },
      { x: 1045, y: 456 },
      { x: 1035, y: 548 },
      { x: 915, y: 608 },
    ],
    color: "#FDA4AF",
    glow: "rgba(253, 164, 175, 0.45)",
    pillClass: "border-amber-400/45 bg-amber-400/15 text-amber-200",
    dotClass: "bg-amber-400",
    lineGrad: "from-amber-400/75 via-rose-300/40 to-amber-400/75",
    icon: Bell,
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

function AgentInspectorBody({
  agent,
  logs,
  togglingAgent,
  onToggleAgent,
  onClose,
  isMobileSheet = false,
}) {
  return (
    <div className="space-y-4">
      {isMobileSheet && (
        <div className="w-10 h-1 rounded-full bg-rose-200/25 mx-auto -mt-1" />
      )}

      {/* Inspector Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-mono mb-1.5 ${agent.meta.pillClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${agent.meta.dotClass}`} />
            {agent.meta.fullLabel}
          </span>
          <h3 className="font-display text-base font-bold text-rose-50 truncate">
            {formatAgentTitle(agent.name)}
          </h3>
          <p className="text-[11px] font-mono text-rose-200/55 truncate">
            {agent.name}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close node inspector"
          className="p-2 rounded-xl text-rose-200/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Node Telemetry Stats + Toggle */}
      <div className="grid grid-cols-3 gap-2">
        <div className="p-2.5 rounded-xl bg-[#120B1C]/85 border border-rose-200/12">
          <span className="block text-[9px] font-mono uppercase text-rose-200/50">
            Status
          </span>
          <div className="mt-1">
            <StatusBadge value={agent.last_status || "idle"} />
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-[#120B1C]/85 border border-rose-200/12">
          <span className="block text-[9px] font-mono uppercase text-rose-200/50">
            Duration
          </span>
          <span className="block mt-1 text-xs font-mono font-semibold text-rose-100 tabular-nums">
            {formatDurationMs(agent.last_duration_ms)}
          </span>
        </div>
        <div className="p-2.5 rounded-xl bg-[#120B1C]/85 border border-rose-200/12 flex flex-col justify-between">
          <span className="block text-[9px] font-mono uppercase text-rose-200/50">
            Power
          </span>
          <button
            type="button"
            disabled={togglingAgent === agent.name}
            onClick={() => onToggleAgent(agent.name, !agent.enabled)}
            className={`mt-1 min-h-[28px] inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-semibold border transition-all cursor-pointer ${
              agent.enabled
                ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                : "bg-slate-800/70 border-rose-200/15 text-slate-400"
            }`}
          >
            <Power className="w-2.5 h-2.5" />
            {togglingAgent === agent.name ? "..." : agent.enabled ? "ON" : "OFF"}
          </button>
        </div>
      </div>

      {/* Last Summary */}
      <div className="p-3 rounded-xl bg-[#07040C]/85 border border-rose-200/12 space-y-1">
        <div className="flex items-center justify-between text-[10px] font-mono text-rose-200/55">
          <span>LAST EXECUTION</span>
          <span>{formatTimestamp(agent.last_run_at)}</span>
        </div>
        <p className="text-xs text-rose-100/85 leading-relaxed">
          {agent.last_summary || "No recent execution summary recorded yet."}
        </p>
      </div>

      {/* Recent Logs */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-rose-200/60">
          <Activity className="w-3.5 h-3.5 text-rose-300" />
          Recent Telemetry Logs
        </div>
        {logs.length === 0 ? (
          <p className="text-[11px] font-mono text-rose-200/45 py-1">
            No recent log bursts recorded for {agent.name}.
          </p>
        ) : (
          <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
            {logs.map((log, i) => (
              <div
                key={`${log.created_at || i}-${i}`}
                className="px-2.5 py-2 rounded-lg bg-[#07040C]/85 border border-rose-200/10 text-[11px] font-mono"
              >
                <div className="flex items-center justify-between gap-2 text-rose-200/60">
                  <StatusBadge value={log.status || "ok"} />
                  <span className="tabular-nums">{formatDurationMs(log.duration_ms)}</span>
                </div>
                <p className="text-rose-100/80 mt-1 break-words">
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
  loading,
  tickRunning,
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
  const [hoveredSquad, setHoveredSquad] = useState(null);
  const [mobileSquadKey, setMobileSquadKey] = useState("squad_1");
  const [cascadeIndex, setCascadeIndex] = useState(-1);

  const squads = agentsData?.squads || {};

  const graph = useMemo(() => {
    const items = [];
    SQUAD_ORDER.forEach((sqKey) => {
      const meta = WING_META[sqKey];
      const list = Array.isArray(squads[sqKey]) ? squads[sqKey] : [];
      list.forEach((agent, idx) => {
        const fallbackPos = meta.nodes[idx % meta.nodes.length];
        items.push({
          ...agent,
          squadKey: sqKey,
          meta,
          pos: fallbackPos,
          hubCurve: makeBezier(CORE, meta.hub, sqKey.endsWith("1") || sqKey.endsWith("3") ? -18 : 18),
          agentCurve: makeBezier(meta.hub, fallbackPos, idx % 2 === 0 ? -14 : 14),
          hubPathId: `syn-hub-${sqKey}`,
          agentPathId: `syn-agent-${agent.name}`,
          photonDuration: 2.6 + (idx % 4) * 0.45,
        });
      });
    });
    return items;
  }, [squads]);

  useEffect(() => {
    if (!tickRunning || prefersReduced) {
      setCascadeIndex(-1);
      return undefined;
    }
    setCascadeIndex(0);
    const id = setInterval(() => {
      setCascadeIndex((prev) => (prev + 1) % 4);
    }, 650);
    return () => clearInterval(id);
  }, [tickRunning, prefersReduced]);

  const selectedAgent = useMemo(() => {
    if (!selectedAgentName) return null;
    return graph.find((a) => a.name === selectedAgentName) || null;
  }, [graph, selectedAgentName]);

  // Keep mobile squad selector synced when agent is selected externally (e.g. via CommandPalette)
  useEffect(() => {
    if (selectedAgent?.squadKey) {
      setMobileSquadKey(selectedAgent.squadKey);
    }
  }, [selectedAgent]);

  const hoveredItem = useMemo(() => {
    if (!hoveredId) return null;
    return graph.find((a) => a.name === hoveredId) || null;
  }, [graph, hoveredId]);

  const activeLogsForSelected = useMemo(() => {
    if (!selectedAgent || !Array.isArray(overview?.agent_logs)) return [];
    return overview.agent_logs
      .filter((log) => log.agent === selectedAgent.name || log.agent_name === selectedAgent.name)
      .slice(0, 6);
  }, [selectedAgent, overview]);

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

  const activeAgents = agentsData.active_agents ?? graph.filter((a) => a.enabled).length;
  const totalAgents = agentsData.total_agents ?? (graph.length || 16);
  const activeCascadeSquad = cascadeIndex >= 0 ? SQUAD_ORDER[cascadeIndex] : null;
  const hasFocus = Boolean(hoveredItem || hoveredSquad || activeCascadeSquad);

  const mobileSquadMeta = WING_META[mobileSquadKey] || WING_META.squad_1;
  const mobileSquadAgents = graph.filter((n) => n.squadKey === mobileSquadKey);

  return (
    <div
      className={
        cinemaMode
          ? "fixed inset-0 z-50 bg-[#07040C]/95 backdrop-blur-3xl p-3 sm:p-5 flex flex-col overflow-y-auto"
          : "space-y-4"
      }
    >
      {/* Desktop Top Toolbar */}
      <div className="hidden lg:flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#120B1C]/75 backdrop-blur-2xl border border-rose-200/15">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500/20 via-purple-500/20 to-sky-400/20 border border-rose-200/20 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-rose-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-rose-50">
                Chrysalis Neural Swarm Brain
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-rose-500/12 border border-rose-400/35 text-rose-200 tabular-nums">
                {activeAgents}/{totalAgents} LIVE
              </span>
            </div>
            <p className="text-[11px] text-rose-100/55">
              Hover synapses to trace execution lineage · Click any wing node to inspect &amp; toggle
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden xl:flex items-center gap-1.5 mr-1">
            {SQUAD_ORDER.map((sqKey) => {
              const meta = WING_META[sqKey];
              const isLit = hoveredSquad === sqKey || activeCascadeSquad === sqKey;
              return (
                <button
                  key={sqKey}
                  type="button"
                  onMouseEnter={() => setHoveredSquad(sqKey)}
                  onMouseLeave={() => setHoveredSquad(null)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-mono transition-all cursor-pointer ${
                    meta.pillClass
                  } ${isLit ? "ring-1 ring-white/40 scale-105" : "opacity-80 hover:opacity-100"}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onRunTick}
            disabled={tickRunning}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-rose-500 via-pink-500 to-purple-500 hover:brightness-110 disabled:opacity-75 text-white text-xs font-semibold shadow-[0_0_20px_rgba(244,63,94,0.3)] transition-all cursor-pointer"
          >
            {tickRunning ? (
              <>
                <span className="w-3.5 h-3.5 rounded-full tick-conic-spinner shrink-0" />
                <span>Cascading...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Tick</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleCinemaMode}
            title={cinemaMode ? "Exit Cinema Mode" : "Enter Zen Cinema Mode"}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#07040C]/85 hover:bg-[#191026] border border-rose-200/20 text-xs font-medium text-rose-100 transition-colors cursor-pointer"
          >
            {cinemaMode ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-rose-300" />
                <span>Exit Cinema</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-rose-300" />
                <span>Cinema Mode</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* DESKTOP (lg+): Full 16-Agent Interactive Butterfly Constellation SVG */}
      <div className={`hidden lg:block relative ${cinemaMode ? "flex-1 min-h-0 flex flex-col justify-center" : ""}`}>
        <MirrorGlassCard
          disableTilt
          className="relative overflow-hidden p-5 border-rose-200/20 shadow-[0_18px_70px_rgba(7,4,12,0.75)]"
        >
          <div className="relative w-full aspect-[1200/680] max-h-[76dvh] mx-auto">
            <svg viewBox="0 0 1200 680" className="w-full h-full select-none overflow-visible">
              <defs>
                <radialGradient id="brainCoreAura" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FB7185" stopOpacity="0.48" />
                  <stop offset="45%" stopColor="#C084FC" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="coreRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FB7185" />
                  <stop offset="50%" stopColor="#C084FC" />
                  <stop offset="100%" stopColor="#38BDF8" />
                </linearGradient>
                <filter id="synapseGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="3.2" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <g opacity="0.13" fill="none" stroke="rgba(251,113,133,0.4)">
                <path d="M600 340 C470 110, 120 45, 115 245 C112 340, 385 335, 600 340 Z" strokeWidth="1" />
                <path d="M600 340 C480 390, 130 430, 165 590 C220 650, 480 550, 600 340 Z" strokeWidth="1" />
                <path d="M600 340 C730 110, 1080 45, 1085 245 C1088 340, 815 335, 600 340 Z" strokeWidth="1" />
                <path d="M600 340 C720 390, 1070 430, 1035 590 C980 650, 720 550, 600 340 Z" strokeWidth="1" />
              </g>

              {SQUAD_ORDER.map((sqKey) => {
                const meta = WING_META[sqKey];
                const d = makeBezier(CORE, meta.hub, sqKey.endsWith("1") || sqKey.endsWith("3") ? -18 : 18);
                const pathId = `hub-curve-${sqKey}`;
                const list = Array.isArray(squads[sqKey]) ? squads[sqKey] : [];
                const anyEnabled = list.some((a) => a.enabled);
                const isLit =
                  hoveredSquad === sqKey ||
                  hoveredItem?.squadKey === sqKey ||
                  activeCascadeSquad === sqKey ||
                  selectedAgent?.squadKey === sqKey;

                const opacity = hasFocus ? (isLit ? 0.95 : 0.16) : anyEnabled ? 0.65 : 0.2;

                return (
                  <g key={sqKey} style={{ opacity, transition: "opacity 220ms ease" }}>
                    <path
                      id={pathId}
                      d={d}
                      fill="none"
                      stroke={meta.color}
                      strokeWidth={isLit ? 2.8 : 1.7}
                      strokeDasharray={anyEnabled ? undefined : "5 6"}
                      filter={isLit ? "url(#synapseGlow)" : undefined}
                    />
                    {anyEnabled && !prefersReduced && (
                      <circle r={isLit ? 4.2 : 3} fill="#FDF2F8" filter="url(#synapseGlow)">
                        <animateMotion dur={tickRunning ? "1.1s" : "2.8s"} repeatCount="indefinite">
                          <mpath href={`#${pathId}`} />
                        </animateMotion>
                      </circle>
                    )}
                  </g>
                );
              })}

              {graph.map((node, idx) => {
                const isSelected = selectedAgent?.name === node.name;
                const isDirectHover = hoveredItem?.name === node.name;
                const isSquadLit =
                  hoveredSquad === node.squadKey ||
                  activeCascadeSquad === node.squadKey ||
                  hoveredItem?.squadKey === node.squadKey;
                const isLit = isDirectHover || isSelected || isSquadLit;
                const opacity = hasFocus ? (isLit ? 1 : 0.14) : node.enabled ? 0.72 : 0.18;
                const isError = node.last_status === "error";

                return (
                  <g key={node.name} style={{ opacity, transition: "opacity 220ms ease" }}>
                    <path
                      id={node.agentPathId}
                      d={node.agentCurve}
                      fill="none"
                      stroke={isError ? "#F43F5E" : node.meta.color}
                      strokeWidth={isDirectHover || isSelected ? 2.6 : 1.4}
                      strokeDasharray={node.enabled ? undefined : "4 5"}
                      filter={isLit ? "url(#synapseGlow)" : undefined}
                    />
                    {node.enabled && !prefersReduced && (
                      <circle
                        r={isDirectHover || isSelected ? 3.5 : 2.3}
                        fill={node.meta.color}
                        filter="url(#synapseGlow)"
                      >
                        <animateMotion
                          dur={tickRunning ? "1.2s" : `${node.photonDuration}s`}
                          begin={`${(idx % 4) * 0.35}s`}
                          repeatCount="indefinite"
                        >
                          <mpath href={`#${node.agentPathId}`} />
                        </animateMotion>
                      </circle>
                    )}
                  </g>
                );
              })}

              {SQUAD_ORDER.map((sqKey) => {
                const meta = WING_META[sqKey];
                const list = Array.isArray(squads[sqKey]) ? squads[sqKey] : [];
                const activeCount = list.filter((a) => a.enabled).length;
                const isLit =
                  hoveredSquad === sqKey ||
                  hoveredItem?.squadKey === sqKey ||
                  activeCascadeSquad === sqKey;

                return (
                  <g
                    key={`hub-${sqKey}`}
                    onMouseEnter={() => setHoveredSquad(sqKey)}
                    onMouseLeave={() => setHoveredSquad(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={meta.hub.x}
                      cy={meta.hub.y}
                      r={isLit ? 32 : 26}
                      fill="#120B1C"
                      stroke={meta.color}
                      strokeWidth={isLit ? 2.4 : 1.5}
                      filter={isLit ? "url(#synapseGlow)" : undefined}
                      style={{ transition: "all 200ms ease" }}
                    />
                    <text
                      x={meta.hub.x}
                      y={meta.hub.y - 2}
                      textAnchor="middle"
                      fill="#FDF2F8"
                      fontSize="11"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                    >
                      S{sqKey.slice(-1)}
                    </text>
                    <text
                      x={meta.hub.x}
                      y={meta.hub.y + 12}
                      textAnchor="middle"
                      fill={meta.color}
                      fontSize="9.5"
                      fontFamily="var(--font-mono)"
                    >
                      {activeCount}/{list.length || 4}
                    </text>
                    <text
                      x={meta.hub.x}
                      y={meta.hub.y + (sqKey.endsWith("1") || sqKey.endsWith("3") ? -36 : 44)}
                      textAnchor="middle"
                      fill="rgba(253,242,248,0.75)"
                      fontSize="10"
                      fontWeight="600"
                      fontFamily="var(--font-display)"
                    >
                      {meta.label}
                    </text>
                  </g>
                );
              })}

              <g>
                <circle cx={CORE.x} cy={CORE.y} r="96" fill="url(#brainCoreAura)" />

                <g
                  style={{
                    transformOrigin: `${CORE.x}px ${CORE.y}px`,
                    animation: prefersReduced ? "none" : "spin 26s linear infinite",
                  }}
                >
                  <circle
                    cx={CORE.x}
                    cy={CORE.y}
                    r="72"
                    fill="none"
                    stroke="url(#coreRingGrad)"
                    strokeWidth="1.5"
                    strokeDasharray="10 12"
                    opacity="0.7"
                  />
                </g>
                <g
                  style={{
                    transformOrigin: `${CORE.x}px ${CORE.y}px`,
                    animation: prefersReduced ? "none" : "spin 18s linear infinite reverse",
                  }}
                >
                  <circle
                    cx={CORE.x}
                    cy={CORE.y}
                    r="58"
                    fill="none"
                    stroke="rgba(244, 114, 182, 0.45)"
                    strokeWidth="1"
                    strokeDasharray="3 8"
                  />
                </g>

                <circle
                  cx={CORE.x}
                  cy={CORE.y}
                  r="48"
                  fill="#120B1C"
                  stroke="url(#coreRingGrad)"
                  strokeWidth={tickRunning ? 3 : 2}
                  filter="url(#synapseGlow)"
                />

                <text
                  x={CORE.x}
                  y={CORE.y - 10}
                  textAnchor="middle"
                  fill="#FBCFE8"
                  fontSize="9"
                  fontFamily="var(--font-mono)"
                  letterSpacing="1.8"
                >
                  SWARM CORE
                </text>
                <text
                  x={CORE.x}
                  y={CORE.y + 11}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="20"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  {activeAgents}/{totalAgents}
                </text>
                <text
                  x={CORE.x}
                  y={CORE.y + 26}
                  textAnchor="middle"
                  fill={tickRunning ? "#FB7185" : "#34D399"}
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                >
                  {tickRunning ? "TICK CASCADE" : "ONLINE"}
                </text>
              </g>

              {graph.map((node) => {
                const isSelected = selectedAgent?.name === node.name;
                const isHovered = hoveredItem?.name === node.name;
                const isSquadLit =
                  hoveredSquad === node.squadKey ||
                  activeCascadeSquad === node.squadKey ||
                  hoveredItem?.squadKey === node.squadKey;
                const dimmed = hasFocus && !isHovered && !isSelected && !isSquadLit;
                const isError = node.last_status === "error";
                const strokeColor = !node.enabled
                  ? "rgba(251, 113, 133, 0.25)"
                  : isError
                  ? "#F43F5E"
                  : node.meta.color;

                return (
                  <g
                    key={`node-${node.name}`}
                    onMouseEnter={() => setHoveredId(node.name)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => onSelectAgent?.(isSelected ? null : node.name)}
                    style={{
                      opacity: dimmed ? 0.25 : 1,
                      transition: "opacity 200ms ease",
                    }}
                    className="cursor-pointer group"
                  >
                    {(isSelected || isHovered || (tickRunning && activeCascadeSquad === node.squadKey)) && (
                      <circle
                        cx={node.pos.x}
                        cy={node.pos.y}
                        r="26"
                        fill="none"
                        stroke={node.meta.color}
                        strokeWidth="1.5"
                        opacity="0.7"
                      />
                    )}

                    <circle
                      cx={node.pos.x}
                      cy={node.pos.y}
                      r={isSelected || isHovered ? 20 : 17}
                      fill="#120B1C"
                      stroke={strokeColor}
                      strokeWidth={isSelected || isHovered ? 2.5 : 1.6}
                      filter={node.enabled ? "url(#synapseGlow)" : undefined}
                      style={{ transition: "all 180ms ease" }}
                    />

                    <circle
                      cx={node.pos.x}
                      cy={node.pos.y}
                      r="5.5"
                      fill={
                        !node.enabled
                          ? "#475569"
                          : isError
                          ? "#F43F5E"
                          : node.last_status === "skipped"
                          ? "#FBBF24"
                          : node.meta.color
                      }
                    />

                    <rect
                      x={node.pos.x - 66}
                      y={node.pos.y + 23}
                      width="132"
                      height="21"
                      rx="7"
                      fill={isSelected ? "rgba(244,63,94,0.2)" : "rgba(18,11,28,0.9)"}
                      stroke={isSelected ? "#FB7185" : "rgba(253,242,248,0.16)"}
                      strokeWidth="1"
                    />
                    <text
                      x={node.pos.x}
                      y={node.pos.y + 36.5}
                      textAnchor="middle"
                      fill={node.enabled ? "#FDF2F8" : "rgba(253,242,248,0.45)"}
                      fontSize="9.8"
                      fontWeight={isSelected ? "700" : "500"}
                      fontFamily="var(--font-mono)"
                    >
                      {formatAgentTitle(node.name)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Desktop Floating Glass Node Inspector Drawer */}
          <AnimatePresence>
            {selectedAgent && (
              <motion.div
                initial={{ opacity: 0, x: 20, scale: 0.97 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 20, scale: 0.97 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="absolute top-4 right-4 w-96 z-20 rounded-2xl bg-[#0C0714]/94 backdrop-blur-2xl border border-rose-300/30 shadow-[0_20px_60px_rgba(7,4,12,0.9)] p-4"
              >
                <AgentInspectorBody
                  agent={selectedAgent}
                  logs={activeLogsForSelected}
                  togglingAgent={togglingAgent}
                  onToggleAgent={onToggleAgent}
                  onClose={() => onSelectAgent?.(null)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </MirrorGlassCard>
      </div>

      {/* MOBILE / TABLET (< lg): Dedicated Touch-First Neural Brain Hub */}
      <div className="lg:hidden space-y-5">
        {/* Breathing Central Swarm Core Orb + Run Tick */}
        <MirrorGlassCard disableTilt className="p-5">
          <div className="flex flex-col items-center text-center space-y-4">
            <div className="relative w-32 h-32 flex items-center justify-center">
              {/* Outer Breathing Halo */}
              <motion.div
                animate={
                  prefersReduced
                    ? undefined
                    : {
                        scale: tickRunning ? [1, 1.18, 1] : [1, 1.07, 1],
                        opacity: tickRunning ? [0.4, 0.85, 0.4] : [0.28, 0.55, 0.28],
                      }
                }
                transition={{
                  duration: tickRunning ? 1.1 : 3.4,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
                className="absolute inset-0 rounded-full blur-xl pointer-events-none"
                style={{
                  background:
                    "radial-gradient(circle, rgba(251,113,133,0.45), rgba(192,132,252,0.28) 55%, transparent 75%)",
                }}
              />

              {/* Rotating Conic Specular Ring */}
              <div
                className="orbital-mirror-spin absolute inset-1 rounded-full pointer-events-none opacity-80"
                style={{
                  padding: "1.5px",
                  background:
                    "conic-gradient(from 0deg, #FB7185, #C084FC 110deg, #38BDF8 210deg, transparent 300deg, #FB7185)",
                  WebkitMask:
                    "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
                  WebkitMaskComposite: "xor",
                  maskComposite: "exclude",
                }}
              />

              <div className="relative z-10 w-24 h-24 rounded-full bg-[#07040C]/90 border border-rose-200/20 flex flex-col items-center justify-center shadow-[inset_0_0_24px_rgba(244,63,94,0.2)]">
                <span className="text-[9px] font-mono uppercase tracking-[0.2em] text-rose-200/65">
                  CORE
                </span>
                <span className="font-mono text-xl font-bold text-rose-50 tabular-nums mt-0.5">
                  {activeAgents}/{totalAgents}
                </span>
                <span
                  className={`text-[9px] font-mono mt-0.5 ${
                    tickRunning ? "text-rose-300" : "text-emerald-300"
                  }`}
                >
                  {tickRunning ? "CASCADING" : "ACTIVE"}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onRunTick}
              disabled={tickRunning}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-500 via-fuchsia-500 to-purple-500 hover:brightness-110 disabled:opacity-75 text-white text-sm font-semibold shadow-[0_6px_24px_rgba(244,63,94,0.32)] transition-all cursor-pointer"
            >
              {tickRunning ? (
                <>
                  <span className="w-4 h-4 rounded-full tick-conic-spinner shrink-0" />
                  <span>Cascading Swarm Signals...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Run Swarm Tick</span>
                </>
              )}
            </button>
          </div>
        </MirrorGlassCard>

        {/* Horizontal 4-Squad Selector Pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {SQUAD_ORDER.map((sqKey) => {
            const meta = WING_META[sqKey];
            const active = mobileSquadKey === sqKey;
            const sqList = Array.isArray(squads[sqKey]) ? squads[sqKey] : [];
            const enabledCount = sqList.filter((a) => a.enabled).length;
            return (
              <button
                key={sqKey}
                type="button"
                onClick={() => setMobileSquadKey(sqKey)}
                className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-2xl border text-xs font-mono transition-all cursor-pointer ${
                  active
                    ? meta.pillClass
                    : "border-rose-200/12 bg-[#120B1C]/65 text-rose-200/60"
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                <span>{meta.shortLabel}</span>
                <span className="opacity-70 tabular-nums">
                  {enabledCount}/{sqList.length || 4}
                </span>
              </button>
            );
          })}
        </div>

        {/* Connected Vertical Synaptic Nodes for Selected Squad */}
        <div className="relative pl-6 space-y-3">
          {/* Glowing Vertical Synaptic Backbone Thread */}
          <div
            className={`absolute left-2.5 top-4 bottom-4 w-[2px] rounded-full bg-gradient-to-b ${mobileSquadMeta.lineGrad}`}
            style={{ boxShadow: `0 0 12px ${mobileSquadMeta.glow}` }}
          />

          <div className="text-[11px] font-mono uppercase tracking-wider text-rose-200/65 pb-1">
            {mobileSquadMeta.fullLabel} — Tap a node to inspect
          </div>

          {mobileSquadAgents.map((agent) => {
            const isSel = selectedAgent?.name === agent.name;
            const isError = agent.last_status === "error";
            return (
              <div key={agent.name} className="relative">
                {/* Horizontal synaptic connector branch + node pulse */}
                <span
                  className="absolute -left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-[2px]"
                  style={{ backgroundColor: mobileSquadMeta.color, opacity: 0.65 }}
                />
                <span
                  className="absolute -left-[18px] top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-[#07040C]"
                  style={{
                    backgroundColor: !agent.enabled
                      ? "#475569"
                      : isError
                      ? "#F43F5E"
                      : mobileSquadMeta.color,
                  }}
                />

                <button
                  type="button"
                  onClick={() => onSelectAgent?.(agent.name)}
                  className={`w-full text-left p-4 rounded-2xl border backdrop-blur-xl transition-all cursor-pointer ${
                    isSel
                      ? "bg-rose-500/15 border-rose-400/50"
                      : "bg-[#120B1C]/75 border-rose-200/15 active:scale-[0.99]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-rose-50 truncate">
                        {formatAgentTitle(agent.name)}
                      </p>
                      <p className="text-[11px] font-mono text-rose-200/55 truncate mt-0.5">
                        {agent.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono text-rose-200/60 tabular-nums">
                        {formatDurationMs(agent.last_duration_ms)}
                      </span>
                      <StatusBadge value={agent.enabled ? agent.last_status || "idle" : "off"} />
                    </div>
                  </div>
                  <p className="text-xs text-rose-100/65 mt-2 line-clamp-2">
                    {agent.last_summary || "Awaiting next swarm execution cycle."}
                  </p>
                </button>
              </div>
            );
          })}
        </div>

        {/* Mobile Bottom Sheet Node Inspector */}
        <AnimatePresence>
          {selectedAgent && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => onSelectAgent?.(null)}
              className="fixed inset-0 z-50 lg:hidden flex items-end bg-[#07040C]/80 backdrop-blur-sm"
            >
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", stiffness: 360, damping: 34 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full rounded-t-3xl bg-[#120B1C]/98 border-t border-rose-300/30 p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-h-[85dvh] overflow-y-auto shadow-2xl"
              >
                <AgentInspectorBody
                  agent={selectedAgent}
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
