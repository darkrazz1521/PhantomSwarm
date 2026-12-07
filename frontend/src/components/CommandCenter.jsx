import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Flame,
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
  MirrorGlassCard,
  SeverityBadge,
  SkeletonLoader,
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
    accent: "text-rose-300 border-rose-400/35 bg-rose-500/12",
    barColor: "bg-rose-400",
    glowClass: "shadow-[0_0_24px_rgba(244,63,94,0.22)] border-rose-400/50",
  },
  {
    key: "squad_2",
    shortLabel: "Surface Intel",
    label: "Squad 2: Surface Intel",
    badge: "SQ2",
    accent: "text-sky-300 border-sky-400/35 bg-sky-400/12",
    barColor: "bg-sky-400",
    glowClass: "shadow-[0_0_24px_rgba(56,189,248,0.22)] border-sky-400/50",
  },
  {
    key: "squad_3",
    shortLabel: "Advisory",
    label: "Squad 3: Advisory & Triage",
    badge: "SQ3",
    accent: "text-purple-300 border-purple-400/35 bg-purple-500/12",
    barColor: "bg-purple-400",
    glowClass: "shadow-[0_0_24px_rgba(192,132,252,0.22)] border-purple-400/50",
  },
  {
    key: "squad_4",
    shortLabel: "Reporting",
    label: "Squad 4: Reporting & Alerts",
    badge: "SQ4",
    accent: "text-amber-300 border-amber-400/35 bg-amber-400/12",
    barColor: "bg-amber-400",
    glowClass: "shadow-[0_0_24px_rgba(251,191,36,0.22)] border-amber-400/50",
  },
];

const SQUAD_BADGE_MAP = Object.fromEntries(SQUAD_META.map((s) => [s.key, s]));
const HIGH_SIGNAL_DOMAIN_RE = /(?:^|\.)(dev|stage|staging|hml|admin|api)(?:[-.]|$)/i;

const matrixVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.035 },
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
    const interval = setInterval(() => {
      setPulseStage((prev) => (prev + 1) % 4);
    }, 620);
    return () => clearInterval(interval);
  }, [tickRunning]);

  return (
    <MirrorGlassCard disableTilt className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 sm:mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <Zap
            className={`w-4 h-4 shrink-0 ${
              tickRunning ? "text-rose-300 animate-pulse" : "text-purple-300"
            }`}
          />
          <span className="text-[11px] sm:text-xs font-mono uppercase tracking-[0.14em] text-rose-200/80 font-semibold truncate">
            Autonomous Recon Pipeline
          </span>
        </div>
        <span className="text-[10px] sm:text-[11px] font-mono text-rose-200/55">
          {tickRunning ? "Cascading..." : "4 Synchronized Stages"}
        </span>
      </div>

      {/* Compact 2x2 on Mobile, 7-slot horizontal beam flow on md+ */}
      <div className="grid grid-cols-2 md:grid-cols-7 items-center gap-2.5">
        {SQUAD_META.map((squad, idx) => {
          const list = Array.isArray(squads?.[squad.key]) ? squads[squad.key] : [];
          const activeCount = list.filter((a) => a.enabled).length;
          const hasErrors = list.some((a) => a.enabled && a.last_status === "error");
          const stageHighlighted = tickRunning && pulseStage === idx;

          return (
            <React.Fragment key={squad.key}>
              <motion.div
                animate={{
                  scale: stageHighlighted ? 1.02 : 1,
                  y: stageHighlighted ? -2 : 0,
                }}
                transition={{ duration: 0.2 }}
                className={`px-3 py-2.5 rounded-xl border bg-[#07040C]/80 transition-all ${
                  stageHighlighted
                    ? squad.glowClass
                    : hasErrors
                    ? "border-rose-500/40"
                    : "border-rose-200/12"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${squad.accent}`}>
                    {squad.badge}
                  </span>
                  <span className="text-[11px] font-mono text-rose-200/65 tabular-nums">
                    {activeCount}/{list.length || 4}
                  </span>
                </div>
                <div className="text-xs font-semibold text-rose-50 mt-1.5 truncate">
                  {squad.shortLabel}
                </div>
                <div className="mt-2 flex items-center gap-1">
                  {(list.length ? list : Array.from({ length: 4 })).map((agent, i) => {
                    const enabled = agent ? agent.enabled : true;
                    const err = agent?.last_status === "error";
                    return (
                      <span
                        key={agent?.name || i}
                        className={`h-1 flex-1 rounded-full transition-colors ${
                          !enabled ? "bg-slate-800" : err ? "bg-rose-400" : squad.barColor
                        }`}
                      />
                    );
                  })}
                </div>
              </motion.div>

              {idx < SQUAD_META.length - 1 && (
                <div className="hidden md:flex items-center justify-center px-0.5">
                  <svg viewBox="0 0 80 16" className="w-full h-4 overflow-visible">
                    <line
                      x1="4"
                      y1="8"
                      x2="70"
                      y2="8"
                      stroke={tickRunning ? "rgba(251, 113, 133, 0.72)" : "rgba(253, 242, 248, 0.16)"}
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                    <polygon
                      points="70,4 78,8 70,12"
                      fill={tickRunning ? "#FB7185" : "rgba(253, 242, 248, 0.28)"}
                    />
                    {tickRunning && (
                      <motion.circle
                        r="3"
                        cy="8"
                        fill="#38BDF8"
                        initial={{ cx: 4, opacity: 0.25 }}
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
    </MirrorGlassCard>
  );
}

function HotTargetsSpotlight({ assetsData, findingsData, onNavigateTab }) {
  const hotFindings = useMemo(() => {
    const items = Array.isArray(findingsData?.items) ? findingsData.items : [];
    return items
      .filter((f) => Number(f.cvss_score) >= 7.0 || ["high", "critical"].includes(f.severity))
      .slice(0, 4);
  }, [findingsData]);

  const hotDomains = useMemo(() => {
    const items = Array.isArray(assetsData?.items) ? assetsData.items : [];
    return items.filter((a) => HIGH_SIGNAL_DOMAIN_RE.test(String(a.domain || ""))).slice(0, 5);
  }, [assetsData]);

  return (
    <MirrorGlassCard disableTilt className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center shrink-0">
            <Flame className="w-4 h-4 text-rose-300" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-mono uppercase tracking-[0.14em] text-rose-200 font-semibold">
              Hot Targets Spotlight
            </h2>
            <p className="text-[11px] text-rose-100/55 break-words">
              High-CVSS findings (≥7.0) and privileged subdomains (`dev`, `stage`, `hml`, `admin`, `api`)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab?.("findings")}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#07040C]/80 hover:bg-[#191026] border border-rose-200/15 text-[11px] font-mono text-rose-200 transition-colors cursor-pointer"
          >
            Triage <ArrowUpRight className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab?.("assets")}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#07040C]/80 hover:bg-[#191026] border border-rose-200/15 text-[11px] font-mono text-sky-200 transition-colors cursor-pointer"
          >
            Assets <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {hotFindings.length === 0 && hotDomains.length === 0 ? (
        <div className="px-4 py-4 rounded-xl bg-[#07040C]/70 border border-rose-200/10 text-xs font-mono text-rose-200/55">
          No high-severity CVEs or privileged `dev`/`stage`/`admin`/`api` subdomains flagged yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2 min-w-0">
            <span className="block text-[10px] font-mono uppercase tracking-wider text-rose-300/80">
              High-Impact Findings ({hotFindings.length})
            </span>
            {hotFindings.length === 0 ? (
              <div className="px-3 py-3 rounded-xl bg-[#07040C]/70 border border-rose-200/10 text-xs font-mono text-rose-200/45">
                No findings ≥ 7.0 CVSS currently queued.
              </div>
            ) : (
              hotFindings.map((f) => (
                <button
                  key={f.id || f._id || f.title}
                  type="button"
                  onClick={() => onNavigateTab?.("findings")}
                  className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-[#07040C]/75 hover:bg-rose-500/10 border border-rose-200/12 hover:border-rose-400/35 text-left transition-all cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-rose-50 truncate">{f.title}</p>
                    <p className="text-[11px] font-mono text-sky-300/90 truncate mt-0.5">
                      {f.asset_domain}
                    </p>
                  </div>
                  <div className="shrink-0">
                    <SeverityBadge severity={f.severity} cvssScore={f.cvss_score} />
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="space-y-2 min-w-0">
            <span className="block text-[10px] font-mono uppercase tracking-wider text-sky-300/80">
              Elevated Target Domains ({hotDomains.length})
            </span>
            {hotDomains.length === 0 ? (
              <div className="px-3 py-3 rounded-xl bg-[#07040C]/70 border border-rose-200/10 text-xs font-mono text-rose-200/45">
                No dev/stage/admin/api subdomains matched in recent batch.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {hotDomains.map((a) => (
                  <button
                    key={a.id || a._id || a.domain}
                    type="button"
                    onClick={() => onNavigateTab?.("assets", a.domain)}
                    className="max-w-full inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#07040C]/80 hover:bg-sky-400/10 border border-rose-200/15 hover:border-sky-400/40 text-xs font-mono text-rose-100 transition-all cursor-pointer"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                    <span className="truncate">{a.domain}</span>
                    {a.http_status && (
                      <span className="text-[10px] text-sky-300/85 tabular-nums shrink-0">
                        {a.http_status}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </MirrorGlassCard>
  );
}

export default function CommandCenter({
  overview,
  agentsData,
  assetsData,
  findingsData,
  loading,
  error,
  togglingAgent,
  tickRunning,
  onToggleAgent,
  onNavigateTab,
  onInspectAgent,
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
  const activeAgents = overview?.active_agents_count ?? agentsData?.active_agents ?? 16;
  const totalAgents = overview?.total_agents_count ?? agentsData?.total_agents ?? 16;

  const kpis = [
    {
      label: "Programs",
      value: overview?.programs_count ?? 0,
      sub: "HackerOne / Bugcrowd",
      icon: Layers,
      accent: "text-rose-300",
      cornerGlow: "bg-rose-500/20",
      barPct: Math.min(100, (overview?.programs_count ?? 0) * 5),
      barClass: "bg-rose-400",
    },
    {
      label: "In-Scope",
      value: overview?.in_scope_domains_count ?? 0,
      sub: "Root watch targets",
      icon: Globe,
      accent: "text-sky-300",
      cornerGlow: "bg-sky-400/20",
      barPct: Math.min(100, (overview?.in_scope_domains_count ?? 0) * 4),
      barClass: "bg-sky-400",
    },
    {
      label: "Total Assets",
      value: totalAssets,
      sub: `${newAssets} newly found`,
      icon: Radar,
      accent: "text-purple-300",
      cornerGlow: "bg-purple-500/20",
      barPct: totalAssets > 0 ? Math.max(12, Math.round((newAssets / totalAssets) * 100)) : 0,
      barClass: "bg-gradient-to-r from-rose-400 via-purple-400 to-sky-400",
    },
    {
      label: "Triaged",
      value: triagedCount,
      sub: `${rawCount} awaiting triage`,
      icon: ShieldAlert,
      accent: "text-amber-300",
      cornerGlow: "bg-amber-400/20",
      barPct:
        triagedCount + rawCount > 0
          ? Math.max(10, Math.round((triagedCount / (triagedCount + rawCount)) * 100))
          : 0,
      barClass: "bg-amber-400",
    },
    {
      label: "Draft Reports",
      value: overview?.reports_count ?? 0,
      sub: `${overview?.cves_count ?? 0} NVD CVEs`,
      icon: FileText,
      accent: "text-pink-300",
      cornerGlow: "bg-pink-500/20",
      barPct: Math.min(100, (overview?.reports_count ?? 0) * 12),
      barClass: "bg-gradient-to-r from-rose-400 to-amber-400",
    },
    {
      label: "Active Agents",
      value: activeAgents,
      suffix: `/${totalAgents}`,
      sub:
        totalAgents - activeAgents > 0
          ? `${totalAgents - activeAgents} paused`
          : "All squads live",
      icon: Cpu,
      accent: activeAgents === totalAgents ? "text-emerald-300" : "text-amber-300",
      cornerGlow: activeAgents === totalAgents ? "bg-emerald-500/20" : "bg-amber-500/20",
      barPct: totalAgents > 0 ? Math.round((activeAgents / totalAgents) * 100) : 0,
      barClass: "bg-gradient-to-r from-emerald-400 to-sky-400",
    },
  ];

  const squads = agentsData?.squads || {};
  const logs = overview?.agent_logs || [];

  return (
    <div className="space-y-5 sm:space-y-6">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* 6-Card Animated KPI Strip (2 cols on mobile, 3 on md, 6 on xl) */}
      <motion.div
        variants={matrixVariants}
        initial="hidden"
        animate="visible"
        className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4"
      >
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <MirrorGlassCard key={kpi.label} variants={cardVariants} className="p-3.5 sm:p-4">
              <div
                className={`absolute -top-6 -right-6 w-16 h-16 rounded-full blur-2xl pointer-events-none opacity-65 ${kpi.cornerGlow}`}
              />

              <div className="flex items-center justify-between text-rose-200/70 text-[10px] sm:text-[11px] font-medium uppercase tracking-wider mb-1.5">
                <span className="truncate">{kpi.label}</span>
                <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${kpi.accent}`} />
              </div>

              <div className="text-xl sm:text-2xl font-bold font-mono tracking-tight text-rose-50 tabular-nums">
                <CountUpNumber value={kpi.value} />
                {kpi.suffix && (
                  <span className="text-xs sm:text-sm font-normal text-rose-200/50">{kpi.suffix}</span>
                )}
              </div>

              <div className="text-[10px] sm:text-[11px] font-mono text-rose-200/55 mt-1 truncate">
                {kpi.sub}
              </div>

              <div className="mt-2.5 h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${kpi.barPct}%` }}
                  transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                  className={`h-full rounded-full ${kpi.barClass}`}
                />
              </div>
            </MirrorGlassCard>
          );
        })}
      </motion.div>

      <HotTargetsSpotlight
        assetsData={assetsData}
        findingsData={findingsData}
        onNavigateTab={onNavigateTab}
      />

      <PipelineVisualizer squads={squads} tickRunning={tickRunning} />

      {/* 16-Agent Swarm Matrix */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-rose-300" />
            <h2 className="text-xs font-mono uppercase tracking-[0.14em] text-rose-200/80 font-semibold">
              16-Agent Swarm Control Matrix
            </h2>
          </div>
          <span className="text-[11px] font-mono text-rose-200/55 tabular-nums">
            {activeAgents}/{totalAgents} operational
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {SQUAD_META.map((squad) => {
            const squadAgents = squads[squad.key] || [];
            return (
              <MirrorGlassCard key={squad.key} disableTilt className="p-3.5 sm:p-4">
                <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-rose-200/12">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-mono border font-semibold shrink-0 ${squad.accent}`}
                    >
                      {squad.badge}
                    </span>
                    <h3 className="text-xs sm:text-sm font-semibold text-rose-50 truncate">
                      {squad.label}
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-rose-200/55 tabular-nums shrink-0">
                    {squadAgents.filter((a) => a.enabled).length}/{squadAgents.length} ON
                  </span>
                </div>

                {squadAgents.length === 0 ? (
                  <p className="text-xs font-mono text-rose-200/45 py-4">
                    No telemetry recorded for {squad.label} yet.
                  </p>
                ) : (
                  <motion.div
                    variants={matrixVariants}
                    initial="hidden"
                    animate="visible"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                  >
                    {squadAgents.map((agent) => {
                      const isBusy = togglingAgent === agent.name;
                      const isEnabled = Boolean(agent.enabled);
                      const status = agent.last_status || "idle";

                      return (
                        <motion.div
                          key={agent.name}
                          variants={cardVariants}
                          className={`group rounded-xl border p-3 transition-all duration-200 flex flex-col justify-between ${
                            isEnabled
                              ? "border-rose-200/14 bg-[#07040C]/80 hover:border-rose-400/40"
                              : "border-rose-200/8 bg-[#07040C]/45 opacity-65"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onInspectAgent?.(agent.name)}
                                className="min-w-0 flex-1 text-left py-1 cursor-pointer"
                              >
                                <div className="text-xs font-semibold text-rose-50 group-hover:text-rose-200 transition-colors truncate">
                                  {formatAgentTitle(agent.name)}
                                </div>
                                <div className="text-[11px] font-mono text-rose-200/45 truncate">
                                  {agent.name}
                                </div>
                              </button>

                              {/* Touch-Friendly 44px Hit Area Wrapper for Agent Toggle */}
                              <button
                                type="button"
                                role="switch"
                                aria-checked={isEnabled}
                                aria-label={`Toggle ${agent.name}`}
                                disabled={isBusy}
                                onClick={() => onToggleAgent(agent.name, !isEnabled)}
                                className="min-w-[48px] min-h-[44px] flex items-center justify-end cursor-pointer disabled:cursor-not-allowed shrink-0"
                              >
                                <span
                                  className={`relative inline-flex h-6 w-10 items-center rounded-full border transition-all duration-200 ${
                                    isEnabled
                                      ? "bg-rose-500/35 border-rose-400/60 shadow-[0_0_12px_rgba(244,63,94,0.28)]"
                                      : "bg-slate-800/80 border-white/10"
                                  } ${isBusy ? "opacity-50" : ""}`}
                                >
                                  <span
                                    className={`pointer-events-none inline-block h-4 w-4 rounded-full transition-transform duration-200 ${
                                      isEnabled
                                        ? "translate-x-5 bg-rose-300 shadow-[0_0_8px_rgba(251,113,133,0.9)]"
                                        : "translate-x-0.5 bg-slate-500"
                                    }`}
                                  />
                                </span>
                              </button>
                            </div>

                            <div className="flex items-center justify-between gap-2 mt-1.5">
                              <StatusBadge value={status} />
                              <span className="text-[11px] font-mono text-rose-200/60 tabular-nums">
                                {formatDurationMs(agent.last_duration_ms)}
                              </span>
                            </div>
                          </div>

                          <p
                            className="text-[11px] text-rose-100/60 mt-2 line-clamp-2 min-h-[2rem]"
                            title={agent.last_summary || ""}
                          >
                            {agent.last_summary || "Waiting for next scheduled swarm tick."}
                          </p>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                )}
              </MirrorGlassCard>
            );
          })}
        </div>
      </section>

      {/* Live Terminal Activity Feed */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-purple-300" />
            <h2 className="text-xs font-mono uppercase tracking-[0.14em] text-rose-200/80 font-semibold">
              Live Execution Feed
            </h2>
          </div>
          <span className="text-[11px] font-mono text-rose-200/55 tabular-nums">
            Latest {logs.length} events
          </span>
        </div>

        {logs.length === 0 ? (
          <EmptyState
            icon={Terminal}
            title="No agent logs recorded yet"
            description="Run a Swarm Tick to execute enabled agents and capture live pipeline logs."
          />
        ) : (
          <MirrorGlassCard disableTilt className="overflow-hidden">
            <div className="divide-y divide-rose-200/10 max-h-[420px] overflow-y-auto">
              {logs.map((log, idx) => {
                const logKey = log._id || `${log.agent_name || log.agent}-${log.created_at}-${idx}`;
                const isExpanded = Boolean(expandedLogIds[logKey]);
                const sqMeta = SQUAD_BADGE_MAP[log.squad] || SQUAD_BADGE_MAP.squad_1;
                const logStatus = log.status || "ok";

                return (
                  <div
                    key={logKey}
                    className={`relative border-l-2 transition-colors hover:bg-rose-500/[0.04] ${
                      logStatus === "error"
                        ? "border-l-rose-400"
                        : sqMeta.key === "squad_2"
                        ? "border-l-sky-400"
                        : sqMeta.key === "squad_3"
                        ? "border-l-purple-400"
                        : sqMeta.key === "squad_4"
                        ? "border-l-amber-400"
                        : "border-l-rose-400"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleLogExpand(logKey)}
                      className="w-full text-left px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 text-xs cursor-pointer"
                    >
                      <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5 sm:mt-0" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-rose-200/45 shrink-0 mt-0.5 sm:mt-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono border shrink-0 ${sqMeta.accent}`}
                            >
                              {sqMeta.badge}
                            </span>
                            <span className="font-mono font-semibold text-rose-50 break-all">
                              {log.agent_name || log.agent}
                            </span>
                            <StatusBadge value={logStatus} />
                          </div>
                          <p className="text-rose-100/70 mt-1 sm:mt-0.5 break-words sm:truncate">
                            {log.summary}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-[11px] font-mono text-rose-200/50 shrink-0 pl-5 sm:pl-0 tabular-nums">
                        <span>{formatDurationMs(log.duration_ms)}</span>
                        <span>{formatTimestamp(log.created_at)}</span>
                      </div>
                    </button>

                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: "easeOut" }}
                          className="overflow-hidden"
                        >
                          <div className="px-3.5 sm:px-4 pb-3 sm:pl-10">
                            <div className="rounded-xl border border-rose-200/12 bg-[#07040C]/90 overflow-hidden">
                              <div className="px-3 py-1.5 border-b border-rose-200/10 flex items-center justify-between gap-2">
                                <span className="text-[10px] font-mono uppercase tracking-wider text-rose-200/55">
                                  Raw JSON
                                </span>
                                <CopyButton
                                  compact
                                  text={JSON.stringify(log.details ?? log, null, 2)}
                                  label="Copy"
                                />
                              </div>
                              <pre className="p-3 text-[11px] font-mono text-rose-200/90 overflow-x-auto max-w-full leading-relaxed">
                                {JSON.stringify(log.details ?? log, null, 2)}
                              </pre>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </MirrorGlassCard>
        )}
      </section>
    </div>
  );
}
