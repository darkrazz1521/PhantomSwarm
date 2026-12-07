import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  CopyButton,
  EmptyState,
  ErrorBanner,
  SeverityBadge,
  SkeletonLoader,
  SpotlightCard,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const FINDING_FILTERS = ["all", "triaged", "raw", "verified", "dismissed"];

function cvssBarColor(score) {
  const num = Number(score) || 0;
  if (num >= 7.0) return "from-rose-500 to-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.45)]";
  if (num >= 4.0) return "from-amber-500 to-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.4)]";
  return "from-cyan-500 to-emerald-400 shadow-[0_0_10px_rgba(6,182,212,0.35)]";
}

export default function TriageQueue({
  data,
  statusFilter,
  onStatusFilterChange,
  loading,
  error,
  updatingId,
  onUpdateStatus,
  onRetry,
}) {
  const [expandedEvidence, setExpandedEvidence] = useState({});
  const items = data?.items || [];

  const toggleEvidence = (id) => {
    setExpandedEvidence((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading && !data) {
    return <SkeletonLoader variant="cards" />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Animated Filter Bar */}
      <SpotlightCard className="p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#04060A]/80 border border-white/[0.07]">
            {FINDING_FILTERS.map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => onStatusFilterChange(st)}
                  className={`relative px-3 py-1 rounded-md text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                    active ? "text-cyan-200" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="triageFilterPill"
                      transition={{ type: "spring", stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-md bg-cyan-500/18 border border-cyan-400/35"
                    />
                  )}
                  <span className="relative z-10">{st}</span>
                </button>
              );
            })}
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {data?.total ?? items.length} findings
          </span>
        </div>
      </SpotlightCard>

      {items.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No findings in this queue"
          description="Findings discovered by CVE correlation or security posture auditing appear here."
        />
      ) : (
        <div className="space-y-3">
          {items.map((finding, idx) => {
            const fid = finding.id || `${finding.asset_domain}-${finding.dedup_key}`;
            const isExpanded = Boolean(expandedEvidence[fid]);
            const isUpdating = updatingId === finding.id;
            const score = finding.cvss_score;
            const pct = score !== undefined && score !== null ? Math.min(100, Math.max(0, (Number(score) / 10) * 100)) : 0;
            const evidenceText = JSON.stringify(finding.evidence || {}, null, 2);

            return (
              <SpotlightCard
                key={fid}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.24) }}
                className="p-4"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={finding.severity} cvssScore={score} />
                        <StatusBadge value={finding.status} />
                        <span className="text-xs font-mono text-cyan-300 break-all">
                          {finding.asset_domain}
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100">{finding.title}</h3>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 tabular-nums">
                        <span>Type: {finding.finding_type}</span>
                        <span>Program: {finding.program_id || "—"}</span>
                        <span>Created: {formatTimestamp(finding.created_at)}</span>
                      </div>
                    </div>

                    {/* Quick Actions with Micro-Feedback */}
                    {finding.id && (
                      <div className="flex items-center gap-2 shrink-0">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.94 }}
                          disabled={isUpdating || finding.status === "verified"}
                          onClick={() => onUpdateStatus(finding.id, "verified")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
                        >
                          {isUpdating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          Mark Verified
                        </motion.button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.94 }}
                          disabled={isUpdating || finding.status === "dismissed"}
                          onClick={() => onUpdateStatus(finding.id, "dismissed")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Dismiss
                        </motion.button>
                      </div>
                    )}
                  </div>

                  {/* Visual CVSS Severity Meter Bar */}
                  {score !== undefined && score !== null && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                        <span>CVSS THREAT METER</span>
                        <span className="text-slate-300 font-semibold">
                          {Number(score).toFixed(1)} / 10.0
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#04060A] border border-white/[0.06] overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                          className={`h-full rounded-full bg-gradient-to-r ${cvssBarColor(score)}`}
                        />
                      </div>
                    </div>
                  )}

                  {finding.llm_reasoning && (
                    <div className="p-3 rounded-lg bg-[#04060A]/80 border border-white/[0.07] text-xs text-slate-300 leading-relaxed">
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
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      {isExpanded ? "Hide Evidence JSON" : "Inspect Evidence JSON"}
                    </button>

                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="relative mt-2">
                            <div className="absolute right-2.5 top-2.5 z-10">
                              <CopyButton
                                text={evidenceText}
                                label="Copy"
                                copiedLabel="Copied"
                                compact
                              />
                            </div>
                            <pre className="p-3 pr-16 rounded-lg border border-white/[0.07] bg-[#04060A] text-[11px] font-mono text-emerald-300/90 overflow-x-auto leading-relaxed">
                              {evidenceText}
                            </pre>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
