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
  Zap,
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
    dotColor: "bg-[#C2416B]",
    textAccent: "text-[#C2416B]",
    barLeft: "border-l-[#C2416B]",
    accentHex: "#C2416B",
  },
  {
    key: "squad_2",
    index: "02",
    shortCode: "S2",
    shortLabel: "Surface Intel",
    label: "02 Surface Intel",
    dotColor: "bg-[#2668A8]",
    textAccent: "text-[#2668A8]",
    barLeft: "border-l-[#2668A8]",
    accentHex: "#2668A8",
  },
  {
    key: "squad_3",
    index: "03",
    shortCode: "S3",
    shortLabel: "Advisory & Triage",
    label: "03 Advisory & Triage",
    dotColor: "bg-[#7B4EC9]",
    textAccent: "text-[#7B4EC9]",
    barLeft: "border-l-[#7B4EC9]",
    accentHex: "#7B4EC9",
  },
  {
    key: "squad_4",
    index: "04",
    shortCode: "S4",
    shortLabel: "Reporting & Alerts",
    label: "04 Reporting & Alerts",
    dotColor: "bg-[#A86416]",
    textAccent: "text-[#A86416]",
    barLeft: "border-l-[#A86416]",
    accentHex: "#A86416",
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
  huntingPreferences,
  updatingPreference,
  onUpdatePreferences,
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
  const firstMoverEvents = Array.isArray(overview?.first_mover_events)
    ? overview.first_mover_events
    : [];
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
      accent: "text-[#C2416B]",
      barPct: Math.min(100, (overview?.programs_count ?? 0) * 5),
      barClass: "bg-[#C2416B]",
    },
    {
      label: "In-Scope Domains",
      value: overview?.in_scope_domains_count ?? 0,
      sub: "Root watch targets",
      icon: Globe,
      accent: "text-[#2668A8]",
      barPct: Math.min(100, (overview?.in_scope_domains_count ?? 0) * 4),
      barClass: "bg-[#2668A8]",
    },
    {
      label: "Total Assets",
      value: totalAssets,
      sub: `${newAssets} newly found`,
      icon: Radar,
      accent: "text-[#7B4EC9]",
      barPct: totalAssets > 0 ? Math.max(12, Math.round((newAssets / totalAssets) * 100)) : 0,
      barClass: "bg-[#7B4EC9]",
    },
    {
      label: "Triaged Findings",
      value: triagedCount,
      sub: `${rawCount} awaiting triage`,
      icon: ShieldAlert,
      accent: "text-[#A86416]",
      barPct:
        triagedCount + rawCount > 0
          ? Math.max(10, Math.round((triagedCount / (triagedCount + rawCount)) * 100))
          : 0,
      barClass: "bg-[#A86416]",
    },
    {
      label: "Draft Reports",
      value: overview?.reports_count ?? 0,
      sub: `${overview?.cves_count ?? 0} NVD CVEs`,
      icon: FileText,
      accent: "text-[#C84B70]",
      barPct: Math.min(100, (overview?.reports_count ?? 0) * 12),
      barClass: "bg-[#C84B70]",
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
      accent: activeAgents === totalAgents ? "text-[#197B58]" : "text-[#A86416]",
      barPct: totalAgents > 0 ? Math.round((activeAgents / totalAgents) * 100) : 0,
      barClass: activeAgents === totalAgents ? "bg-[#197B58]" : "bg-[#A86416]",
    },
  ];

  return (
    <div className="space-y-10 pb-8">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* A. Open Hairline Telemetry Ribbon (ZERO BOXES) */}
      <section className="border-y border-[#9D2E57]/[0.12]">
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#9D2E57]/[0.12]">
          {ribbonMetrics.map((kpi, idx) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className={`relative py-4 px-4 sm:px-5 flex flex-col justify-between ${
                  idx % 2 === 0 ? "border-r sm:border-r-0 border-[#9D2E57]/[0.12]" : ""
                } ${idx >= 3 ? "sm:border-t xl:border-t-0 border-[#9D2E57]/[0.12]" : ""}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#886F7E] truncate">
                    {kpi.label}
                  </span>
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${kpi.accent}`} />
                </div>

                <div className="mt-2 font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-[#24141D] tabular-nums">
                  <CountUpNumber value={kpi.value} />
                  {kpi.suffix && (
                    <span className="text-sm font-normal text-[#886F7E]">{kpi.suffix}</span>
                  )}
                </div>

                <p className="mt-1 text-[11px] font-mono text-[#886F7E] truncate">{kpi.sub}</p>

                {/* Razor-thin 2px bottom hairline */}
                <div className="mt-3 h-[2px] w-full bg-[#9D2E57]/[0.08] overflow-hidden">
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

      {/* B. Borderless Priority Signals / Hot Targets Strip + Hunting Preferences */}
      <section className="relative pl-5 border-b border-[#9D2E57]/[0.12] pb-8 space-y-5">
        {/* Dusty Rose Left Vertical Beam */}
        <span
          aria-hidden="true"
          className="absolute left-0 top-1 bottom-8 w-[2px] rounded-full bg-[#C84B70]"
        />

        {/* Sleek Borderless Hunting Mode Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#9D2E57]/[0.12] pb-3.5">
          <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#886F7E]">
            Priority Signals &amp; Hunting Mode
          </span>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(huntingPreferences?.bounty_only_mode ?? true)}
              disabled={updatingPreference === "bounty_only_mode"}
              onClick={() =>
                onUpdatePreferences?.({
                  bounty_only_mode: !(huntingPreferences?.bounty_only_mode ?? true),
                })
              }
              className="inline-flex items-center gap-2.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <span className="text-xs font-mono text-[#4F3B47]">Paid Bounties Only</span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-colors duration-200 ${
                  (huntingPreferences?.bounty_only_mode ?? true)
                    ? "bg-[#C84B70] border-[#C84B70]"
                    : "bg-[#E7D5DC] border-[#9D2E57]/[0.14]"
                }`}
              >
                <motion.span
                  layout
                  transition={{ type: "spring", stiffness: 500, damping: 32 }}
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-[#FFFDFD] shadow-sm ${
                    (huntingPreferences?.bounty_only_mode ?? true) ? "ml-[18px]" : "ml-[2px]"
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(huntingPreferences?.enable_deep_recon_probes ?? true)}
              disabled={updatingPreference === "enable_deep_recon_probes"}
              onClick={() =>
                onUpdatePreferences?.({
                  enable_deep_recon_probes: !(huntingPreferences?.enable_deep_recon_probes ?? true),
                })
              }
              className="inline-flex items-center gap-2.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <span className="text-xs font-mono text-[#4F3B47]">Deep Recon Probes</span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-colors duration-200 ${
                  (huntingPreferences?.enable_deep_recon_probes ?? true)
                    ? "bg-[#C84B70] border-[#C84B70]"
                    : "bg-[#E7D5DC] border-[#9D2E57]/[0.14]"
                }`}
              >
                <motion.span
                  layout
                  transition={{ type: "spring", stiffness: 500, damping: 32 }}
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-[#FFFDFD] shadow-sm ${
                    (huntingPreferences?.enable_deep_recon_probes ?? true) ? "ml-[18px]" : "ml-[2px]"
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(huntingPreferences?.enable_low_value_header_findings)}
              disabled={updatingPreference === "enable_low_value_header_findings"}
              onClick={() =>
                onUpdatePreferences?.({
                  enable_low_value_header_findings: !Boolean(
                    huntingPreferences?.enable_low_value_header_findings,
                  ),
                })
              }
              className="inline-flex items-center gap-2.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
            >
              <span className="text-xs font-mono text-[#4F3B47]">Low Header Noise</span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-colors duration-200 ${
                  huntingPreferences?.enable_low_value_header_findings
                    ? "bg-[#C84B70] border-[#C84B70]"
                    : "bg-[#E7D5DC] border-[#9D2E57]/[0.14]"
                }`}
              >
                <motion.span
                  layout
                  transition={{ type: "spring", stiffness: 500, damping: 32 }}
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-[#FFFDFD] shadow-sm ${
                    huntingPreferences?.enable_low_value_header_findings ? "ml-[18px]" : "ml-[2px]"
                  }`}
                />
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: High-CVSS Findings (>= 7.0) */}
          <div className="lg:col-span-5 space-y-3 min-w-0">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#B8324F] font-semibold">
                Priority Findings (CVSS ≥ 7.0)
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab?.("findings")}
                className="inline-flex items-center gap-1 text-xs font-mono text-[#4F3B47] hover:text-[#24141D] border-b border-[#9D2E57]/20 hover:border-[#C84B70] pb-0.5 transition-colors cursor-pointer"
              >
                <span>Triage</span>
                <ArrowRight className="w-3 h-3 text-[#C84B70]" />
              </button>
            </div>

            {hotFindings.length === 0 ? (
              <p className="text-xs font-mono text-[#886F7E] py-1.5">
                No critical CVSS ≥ 7.0 alerts queued
              </p>
            ) : (
              <div className="divide-y divide-[#9D2E57]/[0.12]">
                {hotFindings.map((f) => (
                  <button
                    key={f.id || f._id || f.title}
                    type="button"
                    onClick={() => onNavigateTab?.("findings")}
                    className="w-full py-2.5 flex items-center justify-between gap-3 hover:bg-[#C84B70]/[0.04] text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-medium text-[#24141D] truncate">
                        {f.title}
                      </p>
                      <p className="text-[11px] font-mono text-[#2668A8] truncate mt-0.5">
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
              <span className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#2668A8] font-semibold">
                Elevated Target Domains
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab?.("assets")}
                className="inline-flex items-center gap-1 text-xs font-mono text-[#4F3B47] hover:text-[#24141D] border-b border-[#9D2E57]/20 hover:border-[#2668A8] pb-0.5 transition-colors cursor-pointer"
              >
                <span>Assets</span>
                <ArrowRight className="w-3 h-3 text-[#2668A8]" />
              </button>
            </div>

            {hotDomains.length === 0 ? (
              <p className="text-xs font-mono text-[#886F7E] py-1.5">
                No elevated `dev`, `stage`, `hml`, `admin`, or `api` subdomains matched yet
              </p>
            ) : (
              <div className="flex flex-wrap gap-2 pt-0.5">
                {hotDomains.map((a) => (
                  <button
                    key={a.id || a._id || a.domain}
                    type="button"
                    onClick={() => onNavigateTab?.("assets", a.domain)}
                    className="max-w-full inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/80 hover:bg-[#F6E6EC] border border-[#9D2E57]/15 hover:border-[#2668A8]/40 text-xs font-mono text-[#24141D] transition-all cursor-pointer"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#A86416] shrink-0" />
                    <span className="truncate">{a.domain}</span>
                    {a.http_status && (
                      <span className="text-[10px] text-[#2668A8] tabular-nums shrink-0">
                        {a.http_status}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sleek Hairline First-Mover Surface Changes Stream */}
        <div className="border-t border-[#9D2E57]/[0.12] pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[#7B4EC9] font-semibold">
              <Zap className="w-3.5 h-3.5 text-[#C84B70]" />
              <span>First-Mover Surface Changes</span>
            </span>
            <span className="text-[11px] font-mono text-[#886F7E] tabular-nums">
              {firstMoverEvents.length} recent
            </span>
          </div>

          {firstMoverEvents.length === 0 ? (
            <p className="text-xs font-mono text-[#886F7E] py-1">
              No newly surfaced hosts, status resurrections, or JS endpoint diffs recorded yet
            </p>
          ) : (
            <div className="divide-y divide-[#9D2E57]/[0.12]">
              {firstMoverEvents.slice(0, 6).map((ev) => {
                const evKey = ev.id || ev.dedup_key || `${ev.event_type}-${ev.asset_domain}`;
                const badgeMeta =
                  ev.event_type === "asset_came_online"
                    ? {
                        label: `${ev.details?.previous_status ?? "offline"} → ${ev.details?.current_status ?? 200}`,
                        cls: "border-[#BBE6D4] bg-[#E8F8F1] text-[#197B58]",
                      }
                    : ev.event_type === "new_js_endpoints"
                    ? {
                        label: `+${ev.details?.count ?? (ev.details?.added_endpoints || []).length} New JS APIs`,
                        cls: "border-[#F5C6D6] bg-[#FCECF1] text-[#C2416B]",
                      }
                    : {
                        label: "New Privileged Host",
                        cls: "border-[#DACDF8] bg-[#F3EEFD] text-[#7B4EC9]",
                      };

                return (
                  <button
                    key={evKey}
                    type="button"
                    onClick={() => onNavigateTab?.("assets", ev.asset_domain)}
                    className="w-full py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-[#C84B70]/[0.04] text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-mono font-semibold shrink-0 ${badgeMeta.cls}`}
                      >
                        {badgeMeta.label}
                      </span>
                      <span className="font-mono text-xs font-medium text-[#24141D] truncate">
                        {ev.asset_domain}
                      </span>
                      <span className="hidden md:inline text-xs text-[#4F3B47] truncate">
                        {ev.summary}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#886F7E] tabular-nums shrink-0">
                      {formatTimestamp(ev.created_at)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* C. Unified 4-Squad Control Runway (Zero Nested Boxes) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-mono uppercase tracking-[0.2em] text-[#4F3B47] font-semibold">
            Swarm Squad Control Runway
          </h2>
          <span className="text-[11px] font-mono text-[#886F7E] tabular-nums">
            {activeAgents}/{totalAgents} active · tap name to inspect neuron
          </span>
        </div>

        {/* Horizontally Scrollable Squad Hairline Tab Bar */}
        <div className="flex items-center gap-1 border-b border-[#9D2E57]/[0.12] overflow-x-auto no-scrollbar">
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
                  active ? "text-[#24141D] font-semibold" : "text-[#886F7E] hover:text-[#4F3B47]"
                }`}
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  {isExecuting && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#C84B70] opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      isExecuting ? sq.dotColor : active ? sq.dotColor : "bg-[#DEC3CD]"
                    }`}
                  />
                </span>
                <span>{sq.label}</span>
                <span className="text-[10px] text-[#886F7E] tabular-nums">
                  {activeCount}/{sqList.length || 4}
                </span>

                {active && (
                  <motion.span
                    layoutId="commandCenterSquadTab"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#C84B70]"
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
                ? "text-[#24141D] font-semibold"
                : "text-[#886F7E] hover:text-[#4F3B47]"
            }`}
          >
            <span>All 16</span>
            {selectedSquad === "all" && (
              <motion.span
                layoutId="commandCenterSquadTab"
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#C84B70]"
              />
            )}
          </button>
        </div>

        {/* Borderless Hairline Agent Rows */}
        <AnimatePresence mode="wait">
          <StaggerList
            key={selectedSquad}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.16 } }}
            className="border-t border-[#9D2E57]/[0.12]"
          >
            {displayedAgents.length === 0 ? (
              <p className="py-8 text-xs font-mono text-[#886F7E] border-b border-[#9D2E57]/[0.12]">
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
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#C84B70] opacity-80" />
                          )}
                          <span
                            className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                              isRunning
                                ? "bg-[#C84B70]"
                                : isError
                                ? "bg-[#B8324F]"
                                : isSuccess
                                ? "bg-[#197B58]"
                                : "bg-[#B9A5B1]"
                            }`}
                          />
                        </span>

                        <button
                          type="button"
                          onClick={() => onInspectAgent?.(agent.name)}
                          className="min-w-0 text-left group cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-display text-sm font-semibold text-[#24141D] group-hover:text-[#C84B70] transition-colors truncate">
                              {formatAgentTitle(agent.name)}
                            </span>
                            {selectedSquad === "all" && (
                              <span
                                className={`text-[10px] font-mono font-semibold ${agent.squadMeta.textAccent}`}
                              >
                                {agent.squadMeta.shortCode}
                              </span>
                            )}
                          </div>
                          <span className="block text-[11px] font-mono text-[#886F7E] truncate">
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
                            className="text-left text-xs text-[#B8324F] hover:opacity-90 transition-opacity cursor-pointer break-words"
                          >
                            <span className="font-mono uppercase text-[10px] mr-1.5 underline">
                              {errExpanded ? "Hide Error:" : "Error (tap):"}
                            </span>
                            <span className={errExpanded ? "break-words" : "line-clamp-1"}>
                              {summaryText}
                            </span>
                          </button>
                        ) : (
                          <p className="text-xs text-[#4F3B47] leading-relaxed break-words">
                            {summaryText}
                          </p>
                        )}
                      </div>

                      {/* Right: Duration + Spring Toggle */}
                      <div className="flex items-center justify-between md:justify-end gap-4 pl-5 md:pl-0 shrink-0">
                        <span className="text-xs font-mono text-[#886F7E] tabular-nums">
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
                                ? "bg-[#C84B70] border-[#C84B70]"
                                : "bg-[#E7D5DC] border-[#9D2E57]/[0.12]"
                            } ${isBusy ? "opacity-50" : ""}`}
                          >
                            <motion.span
                              layout
                              transition={{ type: "spring", stiffness: 500, damping: 32 }}
                              className={`inline-block h-4 w-4 rounded-full bg-[#FFFDFD] shadow-sm ${
                                isEnabled ? "ml-[22px]" : "ml-[3px]"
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
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#9D2E57]/[0.12] pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#C84B70] shrink-0" />
            <h2 className="text-xs font-mono uppercase tracking-[0.18em] text-[#4F3B47] font-semibold">
              Live Execution Stream
            </h2>
            <span className="text-[11px] font-mono text-[#886F7E] tabular-nums">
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
                      ? "bg-[#C84B70]/12 text-[#24141D] border border-[#C84B70]/35 font-semibold"
                      : "text-[#886F7E] hover:text-[#4F3B47] border border-transparent"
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
          <StaggerList className="border-t border-[#9D2E57]/[0.12]">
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
                          isExpanded ? "rotate-180 text-[#C84B70]" : "text-[#886F7E]"
                        }`}
                      />

                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 mt-1.5 md:mt-0 ${
                          logStatus === "error"
                            ? "bg-[#B8324F]"
                            : logStatus === "skipped"
                            ? "bg-[#A86416]"
                            : "bg-[#197B58]"
                        }`}
                      />

                      <span className="font-mono font-semibold text-[#24141D] shrink-0">
                        {log.agent_name || log.agent}
                      </span>

                      <span className="text-[#4F3B47] break-words md:truncate flex-1">
                        {log.summary}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] font-mono text-[#886F7E] pl-6 md:pl-0 shrink-0 tabular-nums">
                      <span>{formatDurationMs(log.duration_ms)}</span>
                      <span>{formatTimestamp(log.created_at)}</span>
                    </div>
                  </button>

                  <SmoothAccordion open={isExpanded}>
                    <div className="px-4 pb-3.5 pl-8">
                      <div className="flex items-center justify-between py-1.5 border-b border-[#9D2E57]/[0.12] mb-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#886F7E]">
                          Raw Details JSON
                        </span>
                        <CopyButton
                          compact
                          text={JSON.stringify(log.details ?? log, null, 2)}
                          label="Copy JSON"
                        />
                      </div>
                      <pre className="p-3.5 rounded-r-xl border border-[#EBD5DD] border-l-2 border-l-[#C84B70]/50 bg-[#F9EFF2] text-[11px] font-mono text-[#2C1925] overflow-x-auto max-w-full leading-relaxed">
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
