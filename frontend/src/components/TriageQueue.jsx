import React, { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  SeverityBadge,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const FINDING_FILTERS = ["all", "triaged", "raw", "verified", "dismissed"];

export default function TriageQueue({
  data,
  statusFilter,
  onStatusFilterChange,
  loading,
  error,
  updatingId,
  onUpdateStatus,
  onRetry,
  onOpenKeyModal,
}) {
  const [expandedEvidence, setExpandedEvidence] = useState({});
  const items = data?.items || [];

  const toggleEvidence = (id) => {
    setExpandedEvidence((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading && !data) {
    return <LoadingState label="Loading advisory & posture findings..." />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onOpenKeyModal={onOpenKeyModal} onRetry={onRetry} />

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0D131C] border border-[#1E293B] rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FINDING_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => onStatusFilterChange(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-mono uppercase tracking-wider border transition-colors cursor-pointer ${
                statusFilter === st
                  ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300"
                  : "bg-[#070A0F] border-[#1E293B] text-slate-400 hover:text-slate-200"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <span className="text-xs font-mono text-slate-500">
          {data?.total ?? items.length} findings
        </span>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No findings in this queue"
          description="Findings discovered by CVE correlation or security posture auditing appear here."
        />
      ) : (
        <div className="space-y-3">
          {items.map((finding) => {
            const fid = finding.id || `${finding.asset_domain}-${finding.dedup_key}`;
            const isExpanded = Boolean(expandedEvidence[fid]);
            const isUpdating = updatingId === finding.id;

            return (
              <div
                key={fid}
                className="bg-[#0D131C] border border-[#1E293B] rounded-xl p-4 space-y-3 hover:border-slate-700 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={finding.severity} cvssScore={finding.cvss_score} />
                      <StatusBadge value={finding.status} />
                      <span className="text-xs font-mono text-cyan-400 break-all">
                        {finding.asset_domain}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100">{finding.title}</h3>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500">
                      <span>Type: {finding.finding_type}</span>
                      <span>Program: {finding.program_id || "—"}</span>
                      <span>Created: {formatTimestamp(finding.created_at)}</span>
                    </div>
                  </div>

                  {/* Quick Actions */}
                  {finding.id && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isUpdating || finding.status === "verified"}
                        onClick={() => onUpdateStatus(finding.id, "verified")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Verified
                      </button>
                      <button
                        type="button"
                        disabled={isUpdating || finding.status === "dismissed"}
                        onClick={() => onUpdateStatus(finding.id, "dismissed")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>

                {finding.llm_reasoning && (
                  <div className="p-3 rounded-lg bg-[#070A0F] border border-[#1E293B] text-xs text-slate-300 leading-relaxed">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-400 mr-2">
                      Triage Reasoning:
                    </span>
                    {finding.llm_reasoning}
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    onClick={() => toggleEvidence(fid)}
                    className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    {isExpanded ? "Hide Evidence JSON" : "Inspect Evidence JSON"}
                  </button>

                  {isExpanded && (
                    <pre className="mt-2 p-3 rounded-lg border border-[#1E293B] bg-[#070A0F] text-[11px] font-mono text-emerald-300/90 overflow-x-auto leading-relaxed">
                      {JSON.stringify(finding.evidence || {}, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
