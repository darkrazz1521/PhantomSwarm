import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import {
  CopyButton,
  EmptyState,
  ErrorBanner,
  MirrorGlassCard,
  SeverityBadge,
  SkeletonLoader,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const FINDING_FILTERS = ["all", "triaged", "raw", "verified", "dismissed"];
const ITEMS_PER_PAGE = 12;

function cvssBarColor(score) {
  const num = Number(score) || 0;
  if (num >= 7.0) {
    return "from-rose-500 via-pink-500 to-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.48)]";
  }
  if (num >= 4.0) {
    return "from-purple-500 to-fuchsia-400 shadow-[0_0_12px_rgba(192,132,252,0.4)]";
  }
  return "from-sky-400 to-emerald-400 shadow-[0_0_10px_rgba(56,189,248,0.35)]";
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
  const [clientPage, setClientPage] = useState(1);
  const items = data?.items || [];

  const totalPages = Math.max(1, Math.ceil(items.length / ITEMS_PER_PAGE));
  const safePage = Math.min(clientPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return items.slice(start, start + ITEMS_PER_PAGE);
  }, [items, safePage]);

  useEffect(() => {
    setClientPage(1);
  }, [statusFilter, items.length]);

  const toggleEvidence = (id) => {
    setExpandedEvidence((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading && !data) {
    return <SkeletonLoader variant="cards" />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Horizontally Scrollable Filter Bar on Mobile */}
      <MirrorGlassCard disableTilt className="p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#07040C]/85 border border-rose-200/12 overflow-x-auto no-scrollbar max-w-full">
            {FINDING_FILTERS.map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => onStatusFilterChange(st)}
                  className={`relative shrink-0 px-3 py-1.5 rounded-lg text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                    active ? "text-white font-semibold" : "text-rose-200/55 hover:text-rose-100"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="triageFilterPill"
                      transition={{ type: "spring", stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-rose-500/30 to-purple-500/30 border border-rose-300/40"
                    />
                  )}
                  <span className="relative z-10">{st}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] sm:text-xs font-mono text-rose-200/60 tabular-nums shrink-0">
            {data?.total ?? items.length} findings
          </span>
        </div>
      </MirrorGlassCard>

      {items.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="No findings in this queue"
          description="Findings discovered by CVE correlation or security posture auditing appear here."
        />
      ) : (
        <>
          <div className="space-y-3">
            {paginatedItems.map((finding, idx) => {
              const fid = finding.id || `${finding.asset_domain}-${finding.dedup_key}`;
              const isExpanded = Boolean(expandedEvidence[fid]);
              const isUpdating = updatingId === finding.id;
              const score = finding.cvss_score;
              const pct =
                score !== undefined && score !== null
                  ? Math.min(100, Math.max(0, (Number(score) / 10) * 100))
                  : 0;
              const evidenceText = JSON.stringify(finding.evidence || {}, null, 2);

              return (
                <MirrorGlassCard
                  key={fid}
                  disableTilt
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.24) }}
                  className="p-4 sm:p-5"
                >
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityBadge severity={finding.severity} cvssScore={score} />
                          <StatusBadge value={finding.status} />
                          <span className="text-xs font-mono text-sky-300 break-all">
                            {finding.asset_domain}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-rose-50 break-words">
                          {finding.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-rose-200/50 tabular-nums">
                          <span>Type: {finding.finding_type}</span>
                          <span>Program: {finding.program_id || "—"}</span>
                          <span>Created: {formatTimestamp(finding.created_at)}</span>
                        </div>
                      </div>

                      {/* Full-Width Touch-Friendly Action Buttons on Mobile */}
                      {finding.id && (
                        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            disabled={isUpdating || finding.status === "verified"}
                            onClick={() => onUpdateStatus(finding.id, "verified")}
                            className="min-h-[42px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-300 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
                          >
                            {isUpdating ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>Mark Verified</span>
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.96 }}
                            disabled={isUpdating || finding.status === "dismissed"}
                            onClick={() => onUpdateStatus(finding.id, "dismissed")}
                            className="min-h-[42px] sm:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/22 border border-rose-400/35 text-rose-300 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Dismiss</span>
                          </motion.button>
                        </div>
                      )}
                    </div>

                    {score !== undefined && score !== null && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono text-rose-200/55 tabular-nums">
                          <span>CVSS THREAT METER</span>
                          <span className="text-rose-100 font-semibold">
                            {Number(score).toFixed(1)} / 10.0
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#07040C] border border-rose-200/10 overflow-hidden">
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
                      <div className="p-3 rounded-xl bg-[#07040C]/80 border border-rose-200/12 text-xs text-rose-100/80 leading-relaxed break-words">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-purple-300 mr-2">
                          Triage Reasoning:
                        </span>
                        {finding.llm_reasoning}
                      </div>
                    )}

                    {finding.remediation && (
                      <div className="p-3 rounded-xl bg-[#07040C]/80 border border-sky-400/20 text-xs text-sky-100/85 leading-relaxed break-words">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-sky-300 mr-2">
                          Remediation:
                        </span>
                        {finding.remediation}
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() => toggleEvidence(fid)}
                        className="inline-flex items-center gap-1.5 py-1 text-xs font-mono text-rose-200/65 hover:text-rose-200 transition-colors cursor-pointer"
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
                            transition={{ duration: 0.2, ease: "easeOut" }}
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
                              <pre className="p-3 pr-20 rounded-xl border border-rose-200/12 bg-[#07040C]/90 text-[11px] font-mono text-rose-200/90 overflow-x-auto max-w-full leading-relaxed">
                                {evidenceText}
                              </pre>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>
                </MirrorGlassCard>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#120B1C]/75 border border-rose-200/15">
              <span className="text-xs font-mono text-rose-200/60 tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200/15 bg-[#07040C]/85 text-xs font-mono text-rose-100 hover:bg-[#191026] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setClientPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200/15 bg-[#07040C]/85 text-xs font-mono text-rose-100 hover:bg-[#191026] disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
