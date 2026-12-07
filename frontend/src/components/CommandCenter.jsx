import React, { useState } from "react";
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
} from "lucide-react";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  formatAgentTitle,
  formatDurationMs,
  formatTimestamp,
} from "./ui";

const SQUAD_META = [
  { key: "squad_1", label: "Squad 1: Discovery", badge: "SQ1", accent: "text-cyan-400 border-cyan-500/30 bg-cyan-500/10" },
  { key: "squad_2", label: "Squad 2: Surface Intel", badge: "SQ2", accent: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10" },
  { key: "squad_3", label: "Squad 3: Advisory & Triage", badge: "SQ3", accent: "text-amber-400 border-amber-500/30 bg-amber-500/10" },
  { key: "squad_4", label: "Squad 4: Reporting & Alerts", badge: "SQ4", accent: "text-rose-400 border-rose-500/30 bg-rose-500/10" },
];

const SQUAD_BADGE_MAP = Object.fromEntries(SQUAD_META.map((s) => [s.key, s]));

export default function CommandCenter({
  overview,
  agentsData,
  loading,
  error,
  togglingAgent,
  onToggleAgent,
  onRetry,
  onOpenKeyModal,
}) {
  const [expandedLogIds, setExpandedLogIds] = useState({});

  if (loading && !overview && !agentsData) {
    return <LoadingState label="Initializing PhantomSwarm Command Center..." />;
  }

  const toggleLogExpand = (logKey) => {
    setExpandedLogIds((prev) => ({ ...prev, [logKey]: !prev[logKey] }));
  };

  const kpis = [
    {
      label: "Programs",
      value: overview?.programs_count ?? 0,
      sub: "Tracked HackerOne / Bugcrowd",
      icon: Layers,
      accent: "text-cyan-400",
    },
    {
      label: "In-Scope Domains",
      value: overview?.in_scope_domains_count ?? 0,
      sub: "Active root watch targets",
      icon: Globe,
      accent: "text-emerald-400",
    },
    {
      label: "Total Assets",
      value: overview?.total_assets ?? 0,
      sub: `${overview?.new_assets ?? 0} newly discovered`,
      icon: Radar,
      accent: "text-cyan-400",
    },
    {
      label: "Triaged Findings",
      value: overview?.triaged_findings_count ?? 0,
      sub: `${overview?.raw_findings_count ?? 0} awaiting triage`,
      icon: ShieldAlert,
      accent: "text-amber-400",
    },
    {
      label: "Draft Reports",
      value: overview?.reports_count ?? 0,
      sub: `${overview?.cves_count ?? 0} CVEs indexed`,
      icon: FileText,
      accent: "text-rose-400",
    },
    {
      label: "Active Agents",
      value: `${overview?.active_agents_count ?? agentsData?.active_agents ?? 16} / ${
        overview?.total_agents_count ?? agentsData?.total_agents ?? 16
      }`,
      sub: "Autonomous swarm readiness",
      icon: Cpu,
      accent: "text-emerald-400",
    },
  ];

  const squads = agentsData?.squads || {};
  const logs = overview?.agent_logs || [];

  return (
    <div className="space-y-6">
      <ErrorBanner error={error} onOpenKeyModal={onOpenKeyModal} onRetry={onRetry} />

      {/* Top KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-[#0D131C] border border-[#1E293B] rounded-xl p-4 hover:border-slate-700 transition-colors"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {kpi.label}
                </span>
                <Icon className={`w-4 h-4 ${kpi.accent}`} />
              </div>
              <div className="text-2xl font-mono font-bold text-slate-100 tracking-tight">
                {kpi.value}
              </div>
              <p className="text-[11px] text-slate-500 mt-1 truncate">{kpi.sub}</p>
            </div>
          );
        })}
      </section>

      {/* 16-Agent Swarm Matrix */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              16-Agent Swarm Matrix
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Toggle agents ON/OFF (persisted in swarm_config)
          </span>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {SQUAD_META.map((squad) => {
            const members = squads[squad.key] || [];
            return (
              <div
                key={squad.key}
                className="bg-[#0D131C] border border-[#1E293B] rounded-xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between pb-2.5 border-b border-[#1E293B]">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${squad.accent}`}
                    >
                      {squad.badge}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-200">{squad.label}</h3>
                  </div>
                  <span className="text-xs font-mono text-slate-500">
                    {members.filter((m) => m.enabled).length}/{members.length} active
                  </span>
                </div>

                {members.length === 0 ? (
                  <p className="text-xs font-mono text-slate-500 py-4 text-center">
                    No agents registered for {squad.label}.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {members.map((agent) => {
                      const isToggling = togglingAgent === agent.name;
                      return (
                        <div
                          key={agent.name}
                          className={`rounded-lg border p-3 transition-colors ${
                            agent.enabled
                              ? "bg-[#070A0F]/80 border-[#1E293B]"
                              : "bg-slate-950/60 border-slate-800/70 opacity-70"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-100 truncate">
                                {formatAgentTitle(agent.name)}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 truncate">
                                {agent.name}
                              </div>
                            </div>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={agent.enabled}
                              aria-label={`Toggle ${agent.name}`}
                              disabled={isToggling}
                              onClick={() => onToggleAgent(agent.name, !agent.enabled)}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                                agent.enabled
                                  ? "bg-emerald-500/25 border-emerald-500/50"
                                  : "bg-slate-800 border-slate-700"
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
                                  agent.enabled
                                    ? "translate-x-4 bg-emerald-400"
                                    : "translate-x-0.5 bg-slate-500"
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 mt-2.5">
                            <StatusBadge value={agent.last_status || "idle"} />
                            <span className="text-[11px] font-mono text-slate-400">
                              {formatDurationMs(agent.last_duration_ms)}
                            </span>
                          </div>

                          <p className="text-[11px] text-slate-400 mt-2 line-clamp-2 min-h-[2rem]">
                            {agent.last_summary || "Awaiting first execution tick."}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Activity Feed */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              Live Activity Feed
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Last {logs.length} agent executions
          </span>
        </div>

        {logs.length === 0 ? (
          <EmptyState
            icon={Terminal}
            title="No telemetry logs yet"
            description="Trigger a Swarm Tick from the top bar to watch Squads 1–4 execute sequentially."
          />
        ) : (
          <div className="bg-[#0D131C] border border-[#1E293B] rounded-xl divide-y divide-[#1E293B] overflow-hidden">
            {logs.map((entry, idx) => {
              const logKey = entry.id || `${entry.agent}-${entry.timestamp}-${idx}`;
              const expanded = Boolean(expandedLogIds[logKey]);
              const sq = SQUAD_BADGE_MAP[entry.squad] || {
                badge: "SYS",
                accent: "text-slate-400 border-slate-700 bg-slate-800/40",
              };

              return (
                <div key={logKey} className="hover:bg-slate-900/40 transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleLogExpand(logKey)}
                    className="w-full text-left px-4 py-2.5 flex flex-wrap items-center gap-2.5 cursor-pointer"
                  >
                    {expanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                    <span className="text-[11px] font-mono text-slate-500 w-36 shrink-0">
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
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">
                      {formatDurationMs(entry.duration_ms)}
                    </span>
                  </button>

                  {expanded && (
                    <div className="px-4 pb-3 pt-1 bg-[#070A0F]/80 border-t border-[#1E293B]/60">
                      {entry.error && (
                        <div className="mb-2 px-3 py-2 rounded border border-rose-500/30 bg-rose-500/10 text-xs font-mono text-rose-300">
                          {entry.error}
                        </div>
                      )}
                      <pre className="p-3 rounded-lg border border-[#1E293B] bg-[#070A0F] text-[11px] font-mono text-emerald-300/90 overflow-x-auto leading-relaxed">
                        {JSON.stringify(entry.details || {}, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
