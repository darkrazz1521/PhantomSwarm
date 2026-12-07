import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  ChevronDown,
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
  EditorialRow,
  EmptyState,
  ErrorBanner,
  SeverityBadge,
  SkeletonLoader,
  SmoothAccordion,
  StaggerList,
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
    dotColor: "bg-[#7C8CF8]",
    textAccent: "text-[#7C8CF8]",
    barLeft: "border-l-[#7C8CF8]",
    accentHex: "#7C8CF8",
  },
  {
    key: "squad_2",
    index: "02",
    shortCode: "S2",
    shortLabel: "Surface Intel",
    label: "02 Surface Intel",
    dotColor: "bg-[#67B3E8]",
    textAccent: "text-[#67B3E8]",
    barLeft: "border-l-[#67B3E8]",
    accentHex: "#67B3E8",
  },
  {
    key: "squad_3",
    index: "03",
    shortCode: "S3",
    shortLabel: "Advisory & Triage",
    label: "03 Advisory & Triage",
    dotColor: "bg-[#A78BFA]",
    textAccent: "text-[#A78BFA]",
    barLeft: "border-l-[#A78BFA]",
    accentHex: "#A78BFA",
  },
  {
    key: "squad_4",
    index: "04",
    shortCode: "S4",
    shortLabel: "Reporting & Alerts",
    label: "04 Reporting & Alerts",
    dotColor: "bg-[#E2B35A]",
    textAccent: "text-[#E2B35A]",
    barLeft: "border-l-[#E2B35A]",
    accentHex: "#E2B35A",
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
      accent: "text-[#7C8CF8]",
      barPct: Math.min(100, (overview?.programs_count ?? 0) * 5),
      barClass: "bg-[#7C8CF8]",
    },
    {
      label: "In-Scope Domains",
      value: overview?.in_scope_domains_count ?? 0,
      sub: "Root watch targets",
      icon: Globe,
      accent: "text-[#67B3E8]",
      barPct: Math.min(100, (overview?.in_scope_domains_count ?? 0) * 4),
      barClass: "bg-[#67B3E8]",
    },
    {
      label: "Total Assets",
      value: totalAssets,
      sub: `${newAssets} newly found`,
      icon: Radar,
      accent: "text-[#A78BFA]",
      barPct: totalAssets > 0 ? Math.max(12, Math.round((newAssets / totalAssets) * 100)) : 0,
      barClass: "bg-[#A78BFA]",
    },
    {
      label: "Triaged Findings",
      value: triagedCount,
      sub: `${rawCount} awaiting triage`,
      icon: ShieldAlert,
      accent: "text-[#E2B35A]",
      barPct:
        triagedCount + rawCount > 0
          ? Math.max(10, Math.round((triagedCount / (triagedCount + rawCount)) * 100))
          : 0,
      barClass: "bg-[#E2B35A]",
    },
    {
      label: "Draft Reports",
      value: overview?.reports_count ?? 0,
      sub: `${overview?.cves_count ?? 0} NVD CVEs`,
      icon: FileText,
      accent: "text-[#7C8CF8]",
      barPct: Math.min(100, (overview?.reports_count ?? 0) * 12),
      barClass: "bg-[#7C8CF8]",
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
      accent: activeAgents === totalAgents ? "text-[#4DC496]" : "text-[#E2B35A]",
      barPct: totalAgents > 0 ? Math.round((activeAgents / totalAgents) * 100) : 0,
      barClass: activeAgents === totalAgents ? "bg-[#4DC496]" : "bg-[#E2B35A]",
    },
  ];

  return (
    <div className="space-y-10 pb-8">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* A. Open Hairline Telemetry Ribbon (ZERO BOXES) */}
      <section className="border-y border-white/[0.08]">
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
          {ribbonMetrics.map((kpi, idx) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className={`relative py-4 px-4 sm:px-5 flex flex-col justify-between ${
                  idx % 2 === 0 ? "border-r sm:border-r-0 border-white/[0.08]" : ""
                } ${idx >= 3 ? "sm:border-t xl:border-t-0 border-white/[0.08]" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#7D8699] truncate">
                    {kpi.label}
                  </span>
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${kpi.accent}`} />
                </div>

                <div className="mt-2 font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-[#ECEEF2] tabular-nums">
                  <CountUpNumber value={kpi.value} />
                  {kpi.suffix && (
                    <span className="text-sm font-normal text-[#7D8699]">{kpi.suffix}</span>
                  )}
                </div>

                <p className="mt-1 text-[11px] font-mono text-[#7D8699] truncate">{kpi.sub}</p>

                {/* Razor-thin 2px bottom hairline */}
                <div className="mt-3 h-[2px] w-full bg-white/[0.06] overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${kpi.barPct}%` }}
                    transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full ${kpi.barClass}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* B. Borderless Priority Signals / Hot Targets Strip */}
      <section className="relative pl-5 border-b border-white/[0.08] pb-8">
        {/* Calm Indigo Left Vertical Beam */}
        <span
          aria-hidden="true"
          className="absolute left-0 top-1 bottom-8 w-[2px] rounded-full bg-[#7C8CF8]"
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: High-CVSS Findings (>= 7.0) */}
          <div className="lg:col-span-5 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#E06C75] font-semibold">
                Priority Findings (CVSS ≥ 7.0)
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab?.("findings")}
                className="inline-flex items-center gap-1 text-xs font-mono text-[#B4BCCB] hover:text-[#ECEEF2] border-b border-white/[0.14] hover:border-[#7C8CF8] pb-0.5 transition-colors cursor-pointer"
              >
                <span>Triage</span>
                <ArrowRight className="w-3 h-3 text-[#7C8CF8]" />
              </button>
            </div>

            {hotFindings.length === 0 ? (
              <p className="text-xs font-mono text-[#7D8699] py-1.5">
                No critical CVSS ≥ 7.0 alerts queued
              </p>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {hotFindings.map((f) => (
                  <button
                    key={f.id || f._id || f.title}
                    type="button"
                    onClick={() => onNavigateTab?.("findings")}
                    className="w-full py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.03] text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-medium text-[#ECEEF2] truncate">
                        {f.title}
                      </p>
                      <p className="text-[11px] font-mono text-[#67B3E8] truncate mt-0.5">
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
              <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#67B3E8] font-semibold">
                Elevated Target Domains
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab?.("assets")}
                className="inline-flex items-center gap-1 text-xs font-mono text-[#B4BCCB] hover:text-[#ECEEF2] border-b border-white/[0.14] hover:border-[#67B3E8] pb-0.5 transition-colors cursor-pointer"
              >
                <span>Assets</span>
                <ArrowRight className="w-3 h-3 text-[#67B3E8]" />
              </button>
            </div>

            {hotDomains.length === 0 ? (
              <p className="text-xs font-mono text-[#7D8699] py-1.5">
                No elevated `dev`, `stage`, `hml`, `admin`, or `api` subdomains matched yet
              </p>
            ) : (
              <div className="flex flex-wrap gap-2 pt-0.5">
                {hotDomains.map((a) => (
                  <button
                    key={a.id || a._id || a.domain}
                    type="button"
                    onClick={() => onNavigateTab?.("assets", a.domain)}
                    className="max-w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#161922] hover:bg-[#1C202B] border border-white/[0.08] hover:border-[#67B3E8]/35 text-xs font-mono text-[#ECEEF2] transition-all cursor-pointer"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E2B35A] shrink-0" />
                    <span className="truncate">{a.domain}</span>
                    {a.http_status && (
                      <span className="text-[10px] text-[#67B3E8] tabular-nums shrink-0">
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
          <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#B4BCCB] font-semibold">
            Swarm Squad Control Runway
          </h2>
          <span className="text-[11px] font-mono text-[#7D8699] tabular-nums">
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
                  active ? "text-[#ECEEF2] font-semibold" : "text-[#7D8699] hover:text-[#B4BCCB]"
                }`}
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  {isExecuting && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#7C8CF8] opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      isExecuting ? sq.dotColor : active ? sq.dotColor : "bg-white/25"
                    }`}
                  />
                </span>
                <span>{sq.label}</span>
                <span className="text-[10px] text-[#7D8699] tabular-nums">
                  {activeCount}/{sqList.length || 4}
                </span>

                {active && (
                  <motion.span
                    layoutId="commandCenterSquadTab"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#7C8CF8]"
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
                ? "text-[#ECEEF2] font-semibold"
                : "text-[#7D8699] hover:text-[#B4BCCB]"
            }`}
          >
            <span>All 16</span>
            {selectedSquad === "all" && (
              <motion.span
                layoutId="commandCenterSquadTab"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#7C8CF8]"
              />
            )}
          </button>
        </div>

        {/* Borderless Hairline Agent Rows */}
        <AnimatePresence mode="wait">
          <StaggerList
            key={selectedSquad}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.16 } }}
            className="border-t border-white/[0.08]"
          >
            {displayedAgents.length === 0 ? (
              <p className="py-8 text-xs font-mono text-[#7D8699] border-b border-white/[0.08]">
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
                  <EditorialRow
                    key={agent.name}
                    className={`py-3.5 px-2 sm:px-3 ${
                      !isEnabled ? "opacity-55" : ""
                    }`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-4">
                      {/* Left: Pulse Dot + Agent Name + Slug */}
                      <div className="flex items-start md:items-center gap-3 md:w-[30%] min-w-0">
                        <span className="relative flex h-2.5 w-2.5 mt-1.5 md:mt-0 shrink-0">
                          {isRunning && (
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#7C8CF8] opacity-80" />
                          )}
                          <span
                            className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                              isRunning
                                ? "bg-[#7C8CF8]"
                                : isError
                                ? "bg-[#E06C75]"
                                : isSuccess
                                ? "bg-[#4DC496]"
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
                            <span className="font-display text-sm font-semibold text-[#ECEEF2] group-hover:text-[#7C8CF8] transition-colors truncate">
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
                          <span className="block text-[11px] font-mono text-[#7D8699] truncate">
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
                            className="text-left text-xs text-[#E06C75] hover:opacity-90 transition-opacity cursor-pointer break-words"
                          >
                            <span className="font-mono uppercase text-[10px] mr-1.5 underline">
                              {errExpanded ? "Hide Error:" : "Error (tap):"}
                            </span>
                            <span className={errExpanded ? "break-words" : "line-clamp-1"}>
                              {summaryText}
                            </span>
                          </button>
                        ) : (
                          <p className="text-xs text-[#B4BCCB] leading-relaxed break-words">
                            {summaryText}
                          </p>
                        )}
                      </div>

                      {/* Right: Duration + Spring Toggle */}
                      <div className="flex items-center justify-between md:justify-end gap-4 pl-5 md:pl-0 shrink-0">
                        <span className="text-xs font-mono text-[#7D8699] tabular-nums">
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
                                ? "bg-[#5B6AD0]/30 border-[#7C8CF8]/45"
                                : "bg-white/[0.04] border-white/[0.12]"
                            } ${isBusy ? "opacity-50" : ""}`}
                          >
                            <motion.span
                              layout
                              transition={{ type: "spring", stiffness: 500, damping: 32 }}
                              className={`inline-block h-4 w-4 rounded-full ${
                                isEnabled
                                  ? "ml-[22px] bg-[#7C8CF8]"
                                  : "ml-[3px] bg-[#7D8699]"
                              }`}
                            />
                          </span>
                        </button>
                      </div>
                    </div>
                  </EditorialRow>
                );
              })
            )}
          </StaggerList>
        </AnimatePresence>
      </section>

      {/* D. Borderless Live Execution Console */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#7C8CF8] shrink-0" />
            <h2 className="text-xs font-mono uppercase tracking-[0.18em] text-[#B4BCCB] font-semibold">
              Live Execution Stream
            </h2>
            <span className="text-[11px] font-mono text-[#7D8699] tabular-nums">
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
                      ? "bg-[#5B6AD0]/22 text-[#ECEEF2] border border-[#7C8CF8]/35 font-semibold"
                      : "text-[#7D8699] hover:text-[#B4BCCB] border border-transparent"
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
          <StaggerList className="border-t border-white/[0.08]">
            {filteredLogs.map((log, idx) => {
              const logKey = log._id || `${log.agent_name || log.agent}-${log.created_at}-${idx}`;
              const isExpanded = Boolean(expandedLogIds[logKey]);
              const sqMeta = SQUAD_MAP[log.squad] || SQUAD_MAP.squad_1;
              const logStatus = log.status || "ok";

              return (
                <EditorialRow
                  key={logKey}
                  className={`border-l-2 ${sqMeta.barLeft}`}
                >
                  <button
                    type="button"
                    onClick={() => toggleLogExpand(logKey)}
                    className="w-full text-left px-3.5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-1.5 md:gap-4 text-xs cursor-pointer"
                  >
                    <div className="flex items-start md:items-center gap-2.5 min-w-0 flex-1">
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 md:mt-0 transition-transform duration-200 ${
                          isExpanded ? "rotate-180 text-[#7C8CF8]" : "text-[#7D8699]"
                        }`}
                      />

                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 md:mt-0 ${
                          logStatus === "error"
                            ? "bg-[#E06C75]"
                            : logStatus === "skipped"
                            ? "bg-[#E2B35A]"
                            : "bg-[#4DC496]"
                        }`}
                      />

                      <span className="font-mono font-semibold text-[#ECEEF2] shrink-0">
                        {log.agent_name || log.agent}
                      </span>

                      <span className="text-[#B4BCCB] break-words md:truncate flex-1">
                        {log.summary}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] font-mono text-[#7D8699] pl-6 md:pl-0 shrink-0 tabular-nums">
                      <span>{formatDurationMs(log.duration_ms)}</span>
                      <span>{formatTimestamp(log.created_at)}</span>
                    </div>
                  </button>

                  <SmoothAccordion open={isExpanded}>
                    <div className="px-4 pb-3.5 pl-8">
                      <div className="flex items-center justify-between py-1.5 border-b border-white/[0.08] mb-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#7D8699]">
                          Raw Details JSON
                        </span>
                        <CopyButton
                          compact
                          text={JSON.stringify(log.details ?? log, null, 2)}
                          label="Copy JSON"
                        />
                      </div>
                      <pre className="p-3.5 rounded-r-xl border-l-2 border-[#7C8CF8]/40 bg-[#161922] text-[11px] font-mono text-[#D8DEE9] overflow-x-auto max-w-full leading-relaxed">
                        {JSON.stringify(log.details ?? log, null, 2)}
                      </pre>
                    </div>
                  </SmoothAccordion>
                </EditorialRow>
              );
            })}
          </StaggerList>
        )}
      </section>
    </div>
  );
}
