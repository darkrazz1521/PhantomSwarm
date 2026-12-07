import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Globe,
  Layers,
  Radar,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import {
  CopyButton,
  CountUpNumber,
  EmptyState,
  ErrorBanner,
  SeverityBadge,
  SkeletonLoader,
  formatAgentTitle,
  formatDurationMs,
  formatTimestamp,
} from "./ui";

const SQUAD_META = [
  {
    key: "squad_1",
    index: "01",
    shortCode: "S1",
    shortLabel: "Discovery",
    label: "01 Discovery",
    dotColor: "bg-rose-400",
    textAccent: "text-rose-300",
    barLeft: "border-l-rose-400/80",
    accentHex: "#FB7185",
  },
  {
    key: "squad_2",
    index: "02",
    shortCode: "S2",
    shortLabel: "Surface Intel",
    label: "02 Surface Intel",
    dotColor: "bg-sky-400",
    textAccent: "text-sky-300",
    barLeft: "border-l-sky-400/80",
    accentHex: "#38BDF8",
  },
  {
    key: "squad_3",
    index: "03",
    shortCode: "S3",
    shortLabel: "Advisory & Triage",
    label: "03 Advisory & Triage",
    dotColor: "bg-purple-400",
    textAccent: "text-purple-300",
    barLeft: "border-l-purple-400/80",
    accentHex: "#C084FC",
  },
  {
    key: "squad_4",
    index: "04",
    shortCode: "S4",
    shortLabel: "Reporting & Alerts",
    label: "04 Reporting & Alerts",
    dotColor: "bg-amber-400",
    textAccent: "text-amber-300",
    barLeft: "border-l-amber-400/80",
    accentHex: "#FBBF24",
  },
];

const SQUAD_MAP = Object.fromEntries(SQUAD_META.map((s) => [s.key, s]));
const HIGH_SIGNAL_DOMAIN_RE = /(?:^|\.)(dev|stage|staging|hml|admin|api)(?:[-.]|$)/i;

const LOG_FILTERS = [
  { id: "all", label: "All" },
  { id: "errors", label: "Errors" },
  { id: "squad_1", label: "S1" },
  { id: "squad_2", label: "S2" },
  { id: "squad_3", label: "S3" },
  { id: "squad_4", label: "S4" },
];

export default function CommandCenter({
  overview,
  agentsData,
  assetsData,
  findingsData,
  telemetry,
  loading,
  error,
  togglingAgent,
  tickRunning,
  onToggleAgent,
  onNavigateTab,
  onInspectAgent,
  onRetry,
}) {
  const [selectedSquad, setSelectedSquad] = useState("squad_1");
  const [logFilter, setLogFilter] = useState("all");
  const [expandedLogIds, setExpandedLogIds] = useState({});
  const [expandedErrorAgents, setExpandedErrorAgents] = useState({});

  const squads = agentsData?.squads || {};
  const logs = overview?.agent_logs || [];
  const nodeStates = telemetry?.nodeStates || {};
  const activeAgent = telemetry?.activeAgent || null;

  const hotFindings = useMemo(() => {
    const items = Array.isArray(findingsData?.items) ? findingsData.items : [];
    return items
      .filter((f) => Number(f.cvss_score) >= 7.0 || ["high", "critical"].includes(f.severity))
      .slice(0, 4);
  }, [findingsData]);

  const hotDomains = useMemo(() => {
    const items = Array.isArray(assetsData?.items) ? assetsData.items : [];
    return items.filter((a) => HIGH_SIGNAL_DOMAIN_RE.test(String(a.domain || ""))).slice(0, 6);
  }, [assetsData]);

  const allAgents = useMemo(() => {
    const list = [];
    SQUAD_META.forEach((sq) => {
      const arr = Array.isArray(squads[sq.key]) ? squads[sq.key] : [];
      arr.forEach((ag) => list.push({ ...ag, squadMeta: sq }));
    });
    return list;
  }, [squads]);

  const displayedAgents = useMemo(() => {
    if (selectedSquad === "all") return allAgents;
    return allAgents.filter((ag) => ag.squad === selectedSquad || ag.squadMeta.key === selectedSquad);
  }, [allAgents, selectedSquad]);

  const filteredLogs = useMemo(() => {
    if (logFilter === "all") return logs;
    if (logFilter === "errors") return logs.filter((l) => l.status === "error");
    return logs.filter((l) => l.squad === logFilter);
  }, [logs, logFilter]);

  if (loading && !overview && !agentsData) {
    return <SkeletonLoader variant="command-center" />;
  }

  const toggleLogExpand = (logKey) => {
    setExpandedLogIds((prev) => ({ ...prev, [logKey]: !prev[logKey] }));
  };

  const toggleErrorExpand = (agentName) => {
    setExpandedErrorAgents((prev) => ({ ...prev, [agentName]: !prev[agentName] }));
  };

  const totalAssets = overview?.total_assets ?? 0;
  const newAssets = overview?.new_assets ?? 0;
  const triagedCount = overview?.triaged_findings_count ?? 0;
  const rawCount = overview?.raw_findings_count ?? 0;
  const activeAgents = overview?.active_agents_count ?? agentsData?.active_agents ?? 16;
  const totalAgents = overview?.total_agents_count ?? agentsData?.total_agents ?? 16;

  const ribbonMetrics = [
    {
      label: "Programs",
      value: overview?.programs_count ?? 0,
      sub: "HackerOne / Bugcrowd",
      icon: Layers,
      accent: "text-rose-300",
      barPct: Math.min(100, (overview?.programs_count ?? 0) * 5),
      barClass: "from-rose-400 to-pink-400",
    },
    {
      label: "In-Scope Domains",
      value: overview?.in_scope_domains_count ?? 0,
      sub: "Root watch targets",
      icon: Globe,
      accent: "text-sky-300",
      barPct: Math.min(100, (overview?.in_scope_domains_count ?? 0) * 4),
      barClass: "from-sky-400 to-cyan-300",
    },
    {
      label: "Total Assets",
      value: totalAssets,
      sub: `${newAssets} newly found`,
      icon: Radar,
      accent: "text-purple-300",
      barPct: totalAssets > 0 ? Math.max(12, Math.round((newAssets / totalAssets) * 100)) : 0,
      barClass: "from-rose-400 via-purple-400 to-sky-400",
    },
    {
      label: "Triaged Findings",
      value: triagedCount,
      sub: `${rawCount} awaiting triage`,
      icon: ShieldAlert,
      accent: "text-amber-300",
      barPct:
        triagedCount + rawCount > 0
          ? Math.max(10, Math.round((triagedCount / (triagedCount + rawCount)) * 100))
          : 0,
      barClass: "from-amber-400 to-rose-400",
    },
    {
      label: "Draft Reports",
      value: overview?.reports_count ?? 0,
      sub: `${overview?.cves_count ?? 0} NVD CVEs`,
      icon: FileText,
      accent: "text-pink-300",
      barPct: Math.min(100, (overview?.reports_count ?? 0) * 12),
      barClass: "from-pink-400 to-purple-400",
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
      barPct: totalAgents > 0 ? Math.round((activeAgents / totalAgents) * 100) : 0,
      barClass: "from-emerald-400 to-sky-400",
    },
  ];

  return (
    <div className="space-y-10 pb-8">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* A. Open Hairline Telemetry Ribbon (ZERO BOXES) */}
      <section className="border-y border-white/[0.07]">
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
          {ribbonMetrics.map((kpi, idx) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className={`relative py-4 px-4 sm:px-5 flex flex-col justify-between ${
                  idx % 2 === 0 ? "border-r sm:border-r-0 border-white/[0.07]" : ""
                } ${idx >= 3 ? "sm:border-t xl:border-t-0 border-white/[0.07]" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-rose-200/55 truncate">
                    {kpi.label}
                  </span>
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${kpi.accent}`} />
                </div>

                <div className="mt-2 font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-rose-50 tabular-nums">
                  <CountUpNumber value={kpi.value} />
                  {kpi.suffix && (
                    <span className="text-sm font-normal text-rose-200/45">{kpi.suffix}</span>
                  )}
                </div>

                <p className="mt-1 text-[11px] font-mono text-rose-100/50 truncate">{kpi.sub}</p>

                {/* Razor-thin 2px bottom hairline */}
                <div className="mt-3 h-[2px] w-full bg-white/[0.05] overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${kpi.barPct}%` }}
                    transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full bg-gradient-to-r ${kpi.barClass}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* B. Borderless Priority Signals / Hot Targets Strip */}
      <section className="relative pl-5 border-b border-white/[0.07] pb-8">
        {/* Glowing rose-orchid left vertical beam */}
        <span
          aria-hidden="true"
          className="absolute left-0 top-1 bottom-8 w-[2px] rounded-full bg-gradient-to-b from-rose-400 via-purple-400 to-sky-400 shadow-[0_0_16px_rgba(251,113,133,0.5)]"
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: High-CVSS Findings (>= 7.0) */}
          <div className="lg:col-span-5 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-rose-300 font-semibold">
                Priority Findings (CVSS ≥ 7.0)
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab?.("findings")}
                className="inline-flex items-center gap-1 text-xs font-mono text-rose-200/70 hover:text-white border-b border-white/15 hover:border-rose-300 pb-0.5 transition-colors cursor-pointer"
              >
                <span>Triage</span>
                <ArrowRight className="w-3 h-3 text-rose-300" />
              </button>
            </div>

            {hotFindings.length === 0 ? (
              <p className="text-xs font-mono text-rose-200/45 py-1.5">
                No critical CVSS ≥ 7.0 alerts queued
              </p>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {hotFindings.map((f) => (
                  <button
                    key={f.id || f._id || f.title}
                    type="button"
                    onClick={() => onNavigateTab?.("findings")}
                    className="w-full py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.02] text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-medium text-rose-50 truncate">
                        {f.title}
                      </p>
                      <p className="text-[11px] font-mono text-sky-300/85 truncate mt-0.5">
                        {f.asset_domain}
                      </p>
                    </div>
                    <SeverityBadge severity={f.severity} cvssScore={f.cvss_score} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right: Elevated Target Domains */}
          <div className="lg:col-span-7 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-sky-300 font-semibold">
                Elevated Target Domains
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab?.("assets")}
                className="inline-flex items-center gap-1 text-xs font-mono text-rose-200/70 hover:text-white border-b border-white/15 hover:border-sky-300 pb-0.5 transition-colors cursor-pointer"
              >
                <span>Assets</span>
                <ArrowRight className="w-3 h-3 text-sky-300" />
              </button>
            </div>

            {hotDomains.length === 0 ? (
              <p className="text-xs font-mono text-rose-200/45 py-1.5">
                No elevated `dev`, `stage`, `hml`, `admin`, or `api` subdomains matched yet
              </p>
            ) : (
              <div className="flex flex-wrap gap-2 pt-0.5">
                {hotDomains.map((a) => (
                  <button
                    key={a.id || a._id || a.domain}
                    type="button"
                    onClick={() => onNavigateTab?.("assets", a.domain)}
                    className="max-w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.03] hover:bg-sky-400/10 border border-white/[0.1] hover:border-sky-400/40 text-xs font-mono text-rose-100 transition-all cursor-pointer"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shadow-[0_0_8px_#FB7185] shrink-0" />
                    <span className="truncate">{a.domain}</span>
                    {a.http_status && (
                      <span className="text-[10px] text-sky-300 tabular-nums shrink-0">
                        {a.http_status}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* C. Unified 4-Squad Control Runway (Zero Nested Boxes) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-rose-200/80 font-semibold">
            Swarm Squad Control Runway
          </h2>
          <span className="text-[11px] font-mono text-rose-200/55 tabular-nums">
            {activeAgents}/{totalAgents} active · tap name to inspect neuron
          </span>
        </div>

        {/* Horizontally Scrollable Squad Hairline Tab Bar */}
        <div className="flex items-center gap-1 border-b border-white/[0.08] overflow-x-auto no-scrollbar">
          {SQUAD_META.map((sq) => {
            const sqList = Array.isArray(squads[sq.key]) ? squads[sq.key] : [];
            const activeCount = sqList.filter((a) => a.enabled).length;
            const isExecuting =
              tickRunning &&
              sqList.some(
                (a) => activeAgent === a.name || nodeStates[a.name]?.state === "running",
              );
            const active = selectedSquad === sq.key;

            return (
              <button
                key={sq.key}
                type="button"
                onClick={() => setSelectedSquad(sq.key)}
                className={`relative shrink-0 inline-flex items-center gap-2 px-4 py-3 text-xs font-mono transition-colors cursor-pointer ${
                  active ? "text-rose-50 font-semibold" : "text-rose-200/50 hover:text-rose-100"
                }`}
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  {isExecuting && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-80" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      isExecuting ? sq.dotColor : active ? sq.dotColor : "bg-white/25"
                    }`}
                  />
                </span>
                <span>{sq.label}</span>
                <span className="text-[10px] text-rose-200/45 tabular-nums">
                  {activeCount}/{sqList.length || 4}
                </span>

                {active && (
                  <motion.span
                    layoutId="commandCenterSquadTab"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-rose-400 via-purple-400 to-sky-400 shadow-[0_0_12px_rgba(251,113,133,0.7)]"
                  />
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setSelectedSquad("all")}
            className={`relative shrink-0 inline-flex items-center gap-2 px-4 py-3 text-xs font-mono transition-colors cursor-pointer ${
              selectedSquad === "all"
                ? "text-rose-50 font-semibold"
                : "text-rose-200/50 hover:text-rose-100"
            }`}
          >
            <span>All 16</span>
            {selectedSquad === "all" && (
              <motion.span
                layoutId="commandCenterSquadTab"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-rose-400 via-purple-400 to-sky-400 shadow-[0_0_12px_rgba(251,113,133,0.7)]"
              />
            )}
          </button>
        </div>

        {/* Borderless Hairline Agent Rows */}
        <AnimatePresence mode="wait">
          <motion.div
            key={selectedSquad}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="divide-y divide-white/[0.07] border-b border-white/[0.07]"
          >
            {displayedAgents.length === 0 ? (
              <p className="py-8 text-xs font-mono text-rose-200/45">
                No agent telemetry available for this squad yet.
              </p>
            ) : (
              displayedAgents.map((agent) => {
                const isBusy = togglingAgent === agent.name;
                const isEnabled = Boolean(agent.enabled);
                const liveState = nodeStates[agent.name]?.state;
                const effectiveStatus =
                  liveState && liveState !== "dormant"
                    ? liveState
                    : !isEnabled
                    ? "skipped"
                    : agent.last_status || "idle";

                const isRunning = effectiveStatus === "running" || activeAgent === agent.name;
                const isError = effectiveStatus === "error";
                const isSuccess = effectiveStatus === "success";
                const summaryText =
                  nodeStates[agent.name]?.summary ||
                  agent.last_summary ||
                  "Waiting for next execution cycle.";
                const errExpanded = Boolean(expandedErrorAgents[agent.name]);

                return (
                  <div
                    key={agent.name}
                    className={`py-3.5 px-2 sm:px-3 hover:bg-white/[0.02] transition-colors ${
                      !isEnabled ? "opacity-55" : ""
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-4">
                      {/* Left: Pulse Dot + Agent Name + Slug */}
                      <div className="flex items-start md:items-center gap-3 md:w-[30%] min-w-0">
                        <span className="relative flex h-2.5 w-2.5 mt-1.5 md:mt-0 shrink-0">
                          {isRunning && (
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-85" />
                          )}
                          <span
                            className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                              isRunning
                                ? "bg-rose-400 shadow-[0_0_10px_#FB7185]"
                                : isError
                                ? "bg-rose-500 shadow-[0_0_10px_#F43F5E]"
                                : isSuccess
                                ? "bg-emerald-400"
                                : "bg-slate-600"
                            }`}
                          />
                        </span>

                        <button
                          type="button"
                          onClick={() => onInspectAgent?.(agent.name)}
                          className="min-w-0 text-left group cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-semibold text-rose-50 group-hover:text-rose-300 transition-colors truncate">
                              {formatAgentTitle(agent.name)}
                            </span>
                            {selectedSquad === "all" && (
                              <span
                                className={`text-[10px] font-mono ${agent.squadMeta.textAccent}`}
                              >
                                {agent.squadMeta.shortCode}
                              </span>
                            )}
                          </div>
                          <span className="block text-[11px] font-mono text-rose-200/45 truncate">
                            {agent.name}
                          </span>
                        </button>
                      </div>

                      {/* Middle: Summary (gracefully wraps on mobile; expandable if error) */}
                      <div className="flex-1 min-w-0 pl-5 md:pl-0">
                        {isError ? (
                          <button
                            type="button"
                            onClick={() => toggleErrorExpand(agent.name)}
                            className="text-left text-xs text-rose-300 hover:text-rose-200 transition-colors cursor-pointer break-words"
                          >
                            <span className="font-mono uppercase text-[10px] mr-1.5 underline">
                              {errExpanded ? "Hide Error:" : "Error (tap):"}
                            </span>
                            <span className={errExpanded ? "break-words" : "line-clamp-1"}>
                              {summaryText}
                            </span>
                          </button>
                        ) : (
                          <p className="text-xs text-rose-100/65 leading-relaxed break-words">
                            {summaryText}
                          </p>
                        )}
                      </div>

                      {/* Right: Duration + Spring Toggle */}
                      <div className="flex items-center justify-between md:justify-end gap-4 pl-5 md:pl-0 shrink-0">
                        <span className="text-xs font-mono text-rose-200/60 tabular-nums">
                          {isRunning
                            ? "RUNNING..."
                            : formatDurationMs(
                                nodeStates[agent.name]?.durationMs ?? agent.last_duration_ms,
                              )}
                        </span>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={isEnabled}
                          aria-label={`Toggle ${agent.name}`}
                          disabled={isBusy}
                          onClick={() => onToggleAgent(agent.name, !isEnabled)}
                          className="min-w-[52px] min-h-[44px] flex items-center justify-end cursor-pointer disabled:cursor-not-allowed"
                        >
                          <span
                            className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors duration-200 ${
                              isEnabled
                                ? "bg-rose-500/30 border-rose-400/60 shadow-[0_0_12px_rgba(244,63,94,0.28)]"
                                : "bg-white/[0.04] border-white/15"
                            } ${isBusy ? "opacity-50" : ""}`}
                          >
                            <motion.span
                              layout
                              transition={{ type: "spring", stiffness: 500, damping: 32 }}
                              className={`inline-block h-4 w-4 rounded-full ${
                                isEnabled
                                  ? "ml-[22px] bg-rose-300 shadow-[0_0_8px_rgba(251,113,133,0.9)]"
                                  : "ml-[3px] bg-slate-500"
                              }`}
                            />
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </motion.div>
        </AnimatePresence>
      </section>

      {/* D. Borderless Live Execution Console */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-purple-300 shrink-0" />
            <h2 className="text-xs font-mono uppercase tracking-[0.18em] text-rose-200/80 font-semibold">
              Live Execution Stream
            </h2>
            <span className="text-[11px] font-mono text-rose-200/45 tabular-nums">
              ({filteredLogs.length})
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {LOG_FILTERS.map((flt) => {
              const active = logFilter === flt.id;
              return (
                <button
                  key={flt.id}
                  type="button"
                  onClick={() => setLogFilter(flt.id)}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-mono transition-colors cursor-pointer ${
                    active
                      ? "bg-white/[0.1] text-rose-50 font-semibold"
                      : "text-rose-200/50 hover:text-rose-100"
                  }`}
                >
                  {flt.label}
                </button>
              );
            })}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <EmptyState
            icon={Terminal}
            title="No execution logs match filter"
            description="Run a Swarm Tick or switch filters to inspect agent execution records."
          />
        ) : (
          <div className="divide-y divide-white/[0.06] border-b border-white/[0.07]">
            {filteredLogs.map((log, idx) => {
              const logKey = log._id || `${log.agent_name || log.agent}-${log.created_at}-${idx}`;
              const isExpanded = Boolean(expandedLogIds[logKey]);
              const sqMeta = SQUAD_MAP[log.squad] || SQUAD_MAP.squad_1;
              const logStatus = log.status || "ok";

              return (
                <div
                  key={logKey}
                  className={`border-l-2 ${sqMeta.barLeft} hover:bg-white/[0.02] transition-colors`}
                >
                  <button
                    type="button"
                    onClick={() => toggleLogExpand(logKey)}
                    className="w-full text-left px-3.5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-1.5 md:gap-4 text-xs cursor-pointer"
                  >
                    <div className="flex items-start md:items-center gap-2.5 min-w-0 flex-1">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5 md:mt-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-rose-200/45 shrink-0 mt-0.5 md:mt-0" />
                      )}

                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 md:mt-0 ${
                          logStatus === "error"
                            ? "bg-rose-400"
                            : logStatus === "skipped"
                            ? "bg-amber-300"
                            : "bg-emerald-400"
                        }`}
                      />

                      <span className="font-mono font-semibold text-rose-50 shrink-0">
                        {log.agent_name || log.agent}
                      </span>

                      <span className="text-rose-100/65 break-words md:truncate flex-1">
                        {log.summary}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] font-mono text-rose-200/50 pl-6 md:pl-0 shrink-0 tabular-nums">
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
                        transition={{ duration: 0.18, ease: "easeOut" }}
                        className="overflow-hidden"
                      >
                        <div className="px-4 pb-3.5 pl-8">
                          <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06] mb-2">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-rose-200/50">
                              Raw Details JSON
                            </span>
                            <CopyButton
                              compact
                              text={JSON.stringify(log.details ?? log, null, 2)}
                              label="Copy JSON"
                            />
                          </div>
                          <pre className="text-[11px] font-mono text-rose-200/85 overflow-x-auto max-w-full leading-relaxed">
                            {JSON.stringify(log.details ?? log, null, 2)}
                          </pre>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
