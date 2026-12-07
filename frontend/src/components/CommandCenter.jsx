import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Globe,
  Layers,
  Radar,
  ShieldAlert,
  Terminal,
  Zap,
} from "lucide-react";
import {
  CopyButton,
  CountUpNumber,
  EmptyState,
  ErrorBanner,
  SkeletonLoader,
  SpotlightCard,
  StatusBadge,
  formatAgentTitle,
  formatDurationMs,
  formatTimestamp,
} from "./ui";

const SQUAD_META = [
  {
    key: "squad_1",
    shortLabel: "Discovery",
    label: "Squad 1: Discovery",
    badge: "SQ1",
    accent: "text-cyan-300 border-cyan-500/35 bg-cyan-500/10",
    barColor: "bg-cyan-400",
    glowClass: "shadow-[0_0_24px_rgba(6,182,212,0.22)] border-cyan-400/50",
  },
  {
    key: "squad_2",
    shortLabel: "Surface Intel",
    label: "Squad 2: Surface Intel",
    badge: "SQ2",
    accent: "text-emerald-300 border-emerald-500/35 bg-emerald-500/10",
    barColor: "bg-emerald-400",
    glowClass: "shadow-[0_0_24px_rgba(16,185,129,0.22)] border-emerald-400/50",
  },
  {
    key: "squad_3",
    shortLabel: "Advisory",
    label: "Squad 3: Advisory & Triage",
    badge: "SQ3",
    accent: "text-amber-300 border-amber-500/35 bg-amber-500/10",
    barColor: "bg-amber-400",
    glowClass: "shadow-[0_0_24px_rgba(245,158,11,0.22)] border-amber-400/50",
  },
  {
    key: "squad_4",
    shortLabel: "Reporting",
    label: "Squad 4: Reporting & Alerts",
    badge: "SQ4",
    accent: "text-rose-300 border-rose-500/35 bg-rose-500/10",
    barColor: "bg-rose-400",
    glowClass: "shadow-[0_0_24px_rgba(244,63,94,0.22)] border-rose-400/50",
  },
];

const SQUAD_BADGE_MAP = Object.fromEntries(SQUAD_META.map((s) => [s.key, s]));

const matrixVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04 },
  },
};

const cardVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
  },
};

function PipelineVisualizer({ squads, tickRunning }) {
  const [pulseStage, setPulseStage] = useState(0);

  useEffect(() => {
    if (!tickRunning) {
      setPulseStage(0);
      return undefined;
    }
    const id = setInterval(() => {
      setPulseStage((prev) => (prev + 1) % 4);
    }, 800);
    return () => clearInterval(id);
  }, [tickRunning]);

  return (
    <SpotlightCard className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Zap className={`w-4 h-4 ${tickRunning ? "text-cyan-300 animate-pulse" : "text-cyan-400"}`} />
          <h2 className="text-xs font-mono font-semibold uppercase tracking-widest text-slate-200">
            Sequential 4-Squad OSINT Pipeline
          </h2>
        </div>
        <span className="text-[11px] font-mono text-slate-400">
          {tickRunning ? (
            <span className="text-cyan-300">EXECUTION ACTIVE · STAGE {pulseStage + 1}/4</span>
          ) : (
            "STANDBY · SEQUENTIAL PASSIVE TOPOLOGY"
          )}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-7 items-center gap-2">
        {SQUAD_META.map((sq, idx) => {
          const members = squads[sq.key] || [];
          const activeCount = members.filter((m) => m.enabled).length;
          const isHighlighted = tickRunning && pulseStage === idx;

          return (
            <React.Fragment key={sq.key}>
              <motion.div
                animate={
                  isHighlighted
                    ? { scale: 1.025, y: -1 }
                    : { scale: 1, y: 0 }
                }
                transition={{ type: "spring", stiffness: 360, damping: 24 }}
                className={`relative rounded-xl border p-3 bg-[#04060A]/80 transition-all ${
                  isHighlighted
                    ? sq.glowClass
                    : "border-white/[0.07] hover:border-white/[0.14]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold ${sq.accent}`}
                  >
                    {sq.badge}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                    {activeCount}/{members.length || 4}
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {sq.shortLabel}
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-slate-900 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{
                      width: `${members.length ? (activeCount / members.length) * 100 : 100}%`,
                    }}
                    transition={{ duration: 0.45, ease: "easeOut" }}
                    className={`h-full rounded-full ${sq.barColor}`}
                  />
                </div>
              </motion.div>

              {idx < SQUAD_META.length - 1 && (
                <div className="hidden md:flex items-center justify-center px-1">
                  <svg viewBox="0 0 80 20" className="w-full h-5 overflow-visible">
                    <motion.line
                      x1="2"
                      y1="10"
                      x2="70"
                      y2="10"
                      stroke={
                        tickRunning && pulseStage === idx
                          ? "#06B6D4"
                          : "rgba(148, 163, 184, 0.28)"
                      }
                      strokeWidth="1.5"
                      strokeDasharray="5 5"
                      animate={{ strokeDashoffset: tickRunning ? [0, -20] : [0, -10] }}
                      transition={{
                        duration: tickRunning ? 0.6 : 2.8,
                        repeat: Infinity,
                        ease: "linear",
                      }}
                    />
                    <polygon
                      points="68,6 77,10 68,14"
                      fill={
                        tickRunning && pulseStage === idx
                          ? "#10B981"
                          : "rgba(148, 163, 184, 0.45)"
                      }
                    />
                    {tickRunning && pulseStage === idx && (
                      <motion.circle
                        r="3"
                        cy="10"
                        fill="#06B6D4"
                        initial={{ cx: 4, opacity: 0.2 }}
                        animate={{ cx: 70, opacity: [0.3, 1, 0.3] }}
                        transition={{ duration: 0.75, repeat: Infinity, ease: "easeInOut" }}
                      />
                    )}
                  </svg>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </SpotlightCard>
  );
}

export default function CommandCenter({
  overview,
  agentsData,
  loading,
  error,
  togglingAgent,
  tickRunning,
  onToggleAgent,
  onRetry,
}) {
  const [expandedLogIds, setExpandedLogIds] = useState({});

  if (loading && !overview && !agentsData) {
    return <SkeletonLoader variant="command-center" />;
  }

  const toggleLogExpand = (logKey) => {
    setExpandedLogIds((prev) => ({ ...prev, [logKey]: !prev[logKey] }));
  };

  const totalAssets = overview?.total_assets ?? 0;
  const newAssets = overview?.new_assets ?? 0;
  const triagedCount = overview?.triaged_findings_count ?? 0;
  const rawCount = overview?.raw_findings_count ?? 0;
  const totalFindings = triagedCount + rawCount;
  const activeAgents = overview?.active_agents_count ?? agentsData?.active_agents ?? 16;
  const totalAgents = overview?.total_agents_count ?? agentsData?.total_agents ?? 16;

  const kpis = [
    {
      label: "Programs",
      value: overview?.programs_count ?? 0,
      sub: "HackerOne / Bugcrowd",
      icon: Layers,
      accent: "text-cyan-400",
      cornerGlow: "bg-cyan-500/20",
      barPct: Math.min(100, (overview?.programs_count ?? 0) * 5),
      barClass: "bg-cyan-400",
    },
    {
      label: "In-Scope Domains",
      value: overview?.in_scope_domains_count ?? 0,
      sub: "Active root watch targets",
      icon: Globe,
      accent: "text-emerald-400",
      cornerGlow: "bg-emerald-500/20",
      barPct: Math.min(100, (overview?.in_scope_domains_count ?? 0) * 4),
      barClass: "bg-emerald-400",
    },
    {
      label: "Total Assets",
      value: totalAssets,
      sub: `${newAssets} newly discovered`,
      icon: Radar,
      accent: "text-cyan-400",
      cornerGlow: "bg-cyan-500/20",
      barPct: totalAssets > 0 ? Math.max(12, Math.round((newAssets / totalAssets) * 100)) : 0,
      barClass: "bg-gradient-to-r from-cyan-400 to-emerald-400",
    },
    {
      label: "Triaged Findings",
      value: triagedCount,
      sub: `${rawCount} awaiting triage`,
      icon: ShieldAlert,
      accent: "text-amber-400",
      cornerGlow: "bg-amber-500/20",
      barPct: totalFindings > 0 ? Math.round((triagedCount / totalFindings) * 100) : 0,
      barClass: "bg-amber-400",
    },
    {
      label: "Draft Reports",
      value: overview?.reports_count ?? 0,
      sub: `${overview?.cves_count ?? 0} CVEs indexed`,
      icon: FileText,
      accent: "text-rose-400",
      cornerGlow: "bg-rose-500/20",
      barPct: Math.min(100, (overview?.reports_count ?? 0) * 10),
      barClass: "bg-rose-400",
    },
    {
      label: "Active Agents",
      value: activeAgents,
      suffix: ` / ${totalAgents}`,
      sub: "Autonomous swarm readiness",
      icon: Cpu,
      accent: "text-emerald-400",
      cornerGlow: "bg-emerald-500/20",
      barPct: totalAgents > 0 ? Math.round((activeAgents / totalAgents) * 100) : 100,
      barClass: "bg-emerald-400",
    },
  ];

  const squads = agentsData?.squads || {};
  const logs = overview?.agent_logs || [];

  return (
    <div className="space-y-6">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Top KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <SpotlightCard
              key={kpi.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -2 }}
              transition={{ duration: 0.22, delay: idx * 0.03 }}
              className="p-4"
            >
              <span
                className={`pointer-events-none absolute -top-6 -right-6 w-16 h-16 rounded-full blur-xl opacity-45 ${kpi.cornerGlow}`}
              />
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {kpi.label}
                </span>
                <Icon className={`w-4 h-4 ${kpi.accent}`} />
              </div>
              <div className="text-2xl font-mono font-bold text-slate-100 tracking-tight tabular-nums">
                <CountUpNumber value={kpi.value} />
                {kpi.suffix && (
                  <span className="text-sm font-normal text-slate-500">{kpi.suffix}</span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-1 truncate">{kpi.sub}</p>
              <div className="mt-3 h-1 rounded-full bg-slate-900/90 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${kpi.barPct}%` }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                  className={`h-full rounded-full ${kpi.barClass}`}
                />
              </div>
            </SpotlightCard>
          );
        })}
      </section>

      {/* Live 4-Squad Pipeline Visualizer */}
      <PipelineVisualizer squads={squads} tickRunning={tickRunning} />

      {/* 16-Agent Swarm Matrix */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              16-Agent Swarm Matrix
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Interactive ON/OFF toggles synced to MongoDB swarm_config
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {SQUAD_META.map((squad) => {
            const members = squads[squad.key] || [];
            return (
              <SpotlightCard key={squad.key} className="p-4">
                <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-white/[0.07]">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${squad.accent}`}
                    >
                      {squad.badge}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-100">{squad.label}</h3>
                  </div>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {members.filter((m) => m.enabled).length}/{members.length} active
                  </span>
                </div>

                {members.length === 0 ? (
                  <p className="text-xs font-mono text-slate-500 py-4 text-center">
                    No agents registered for {squad.label}.
                  </p>
                ) : (
                  <motion.div
                    variants={matrixVariants}
                    initial="hidden"
                    animate="visible"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                  >
                    {members.map((agent) => {
                      const isToggling = togglingAgent === agent.name;
                      const isHealthy = agent.enabled && agent.last_status === "success";
                      return (
                        <motion.div key={agent.name} variants={cardVariants}>
                          <SpotlightCard
                            className={`p-3 h-full transition-opacity ${
                              agent.enabled ? "opacity-100" : "opacity-55"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex items-start gap-2">
                                <span className="relative mt-1.5 flex h-2 w-2 shrink-0">
                                  {isHealthy && (
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-65" />
                                  )}
                                  <span
                                    className={`relative inline-flex rounded-full h-2 w-2 ${
                                      !agent.enabled
                                        ? "bg-slate-600"
                                        : agent.last_status === "error"
                                          ? "bg-rose-400"
                                          : isHealthy
                                            ? "bg-emerald-400"
                                            : "bg-cyan-400"
                                    }`}
                                  />
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-100 truncate">
                                    {formatAgentTitle(agent.name)}
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-500 truncate">
                                    {agent.name}
                                  </div>
                                </div>
                              </div>

                              {/* Spring-physics ON/OFF toggle */}
                              <button
                                type="button"
                                role="switch"
                                aria-checked={agent.enabled}
                                aria-label={`Toggle ${agent.name}`}
                                disabled={isToggling}
                                onClick={() => onToggleAgent(agent.name, !agent.enabled)}
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors cursor-pointer disabled:opacity-50 ${
                                  agent.enabled
                                    ? "justify-end bg-emerald-500/25 border-emerald-400/50 shadow-[0_0_12px_rgba(16,185,129,0.25)]"
                                    : "justify-start bg-slate-900 border-white/[0.1]"
                                }`}
                              >
                                <motion.span
                                  layout
                                  transition={{ type: "spring", stiffness: 520, damping: 30 }}
                                  className={`h-3.5 w-3.5 rounded-full ${
                                    agent.enabled ? "bg-emerald-400" : "bg-slate-500"
                                  }`}
                                />
                              </button>
                            </div>

                            <div className="flex items-center justify-between gap-2 mt-2.5">
                              <StatusBadge value={agent.last_status || "idle"} />
                              <span className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-white/[0.06] text-[10px] font-mono text-slate-300 tabular-nums">
                                {formatDurationMs(agent.last_duration_ms)}
                              </span>
                            </div>

                            <p className="text-[11px] text-slate-400 mt-2 line-clamp-2 min-h-[2rem]">
                              {agent.last_summary || "Awaiting first execution tick."}
                            </p>
                          </SpotlightCard>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                )}
              </SpotlightCard>
            );
          })}
        </div>
      </section>

      {/* Live Terminal Activity Feed */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              Live Terminal Activity Feed
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {logs.length} telemetry events
          </span>
        </div>

        {logs.length === 0 ? (
          <EmptyState
            icon={Terminal}
            title="No telemetry logs yet"
            description="Trigger a Swarm Tick from the top bar to watch Squads 1–4 stream live results."
          />
        ) : (
          <div className="bg-[#070B12]/90 backdrop-blur-xl border border-white/[0.07] rounded-xl overflow-hidden shadow-xl">
            <div className="px-4 py-2 border-b border-white/[0.07] bg-gradient-to-r from-cyan-500/[0.06] via-transparent to-emerald-500/[0.05] flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-slate-400">
              <span>OPS CONSOLE // SEQUENTIAL EXECUTION STREAM</span>
              <span className="text-emerald-400">STREAM READY</span>
            </div>

            <div className="divide-y divide-white/[0.05]">
              {logs.map((entry, idx) => {
                const logKey = entry.id || `${entry.agent}-${entry.timestamp}-${idx}`;
                const expanded = Boolean(expandedLogIds[logKey]);
                const sq = SQUAD_BADGE_MAP[entry.squad] || {
                  badge: "SYS",
                  accent: "text-slate-400 border-white/[0.08] bg-slate-900/50",
                  barColor: "bg-slate-600",
                };
                const detailsText = JSON.stringify(entry.details || {}, null, 2);

                return (
                  <motion.div
                    key={logKey}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.16, delay: Math.min(idx * 0.02, 0.25) }}
                    className="relative hover:bg-white/[0.02] transition-colors"
                  >
                    <span
                      className={`absolute left-0 top-0 bottom-0 w-[3px] ${sq.barColor} opacity-75`}
                    />

                    <button
                      type="button"
                      onClick={() => toggleLogExpand(logKey)}
                      className="w-full text-left pl-4 pr-4 py-2.5 flex flex-wrap items-center gap-2.5 cursor-pointer"
                    >
                      {expanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span className="text-[11px] font-mono text-slate-500 w-36 shrink-0 tabular-nums">
                        {formatTimestamp(entry.timestamp)}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${sq.accent}`}
                      >
                        {sq.badge}
                      </span>
                      <span className="text-xs font-mono font-medium text-cyan-300 w-44 truncate shrink-0">
                        {entry.agent}
                      </span>
                      <StatusBadge value={entry.status} className="shrink-0" />
                      <span className="text-xs text-slate-300 flex-1 min-w-[180px] truncate">
                        {entry.summary || "—"}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                        {formatDurationMs(entry.duration_ms)}
                      </span>
                    </button>

                    <AnimatePresence initial={false}>
                      {expanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="px-5 pb-3.5 pt-1 bg-[#04060A]/80 border-t border-white/[0.05]">
                            {entry.error && (
                              <div className="mb-2 px-3 py-2 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs font-mono text-rose-300">
                                {entry.error}
                              </div>
                            )}
                            <div className="relative">
                              <div className="absolute right-2.5 top-2.5 z-10">
                                <CopyButton
                                  text={detailsText}
                                  label="Copy JSON"
                                  copiedLabel="Copied"
                                  compact
                                />
                              </div>
                              <pre className="p-3 pr-16 rounded-lg border border-white/[0.07] bg-[#04060A] text-[11px] font-mono text-emerald-300/90 overflow-x-auto leading-relaxed">
                                {detailsText}
                              </pre>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
