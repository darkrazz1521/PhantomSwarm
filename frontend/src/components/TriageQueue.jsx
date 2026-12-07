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
  SeverityBadge,
  SkeletonLoader,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const FINDING_FILTERS = ["all", "triaged", "raw", "verified", "dismissed"];
const ITEMS_PER_PAGE = 12;

function severityBeamClass(severity, score) {
  const s = String(severity || "").toLowerCase();
  const num = Number(score) || 0;
  if (s === "critical" || s === "high" || num >= 7.0) {
    return "from-rose-400 via-pink-500 to-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.55)]";
  }
  if (s === "medium" || num >= 4.0) {
    return "from-amber-400 to-orange-400 shadow-[0_0_10px_rgba(251,191,36,0.45)]";
  }
  return "from-purple-400/75 to-slate-500";
}

function cvssBarColor(score) {
  const num = Number(score) || 0;
  if (num >= 7.0) {
    return "from-rose-500 via-pink-500 to-rose-400";
  }
  if (num >= 4.0) {
    return "from-amber-400 to-purple-400";
  }
  return "from-sky-400 to-emerald-400";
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
    <div className="space-y-6 pb-8">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Open Hairline Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/[0.07]">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
          {FINDING_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => onStatusFilterChange(st)}
                className={`relative shrink-0 px-3.5 py-2.5 text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                  active ? "text-rose-50 font-semibold" : "text-rose-200/50 hover:text-rose-100"
                }`}
              >
                <span>{st}</span>
                {active && (
                  <motion.span
                    layoutId="triageFilterPill"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-rose-400 via-purple-400 to-sky-400 shadow-[0_0_10px_rgba(251,113,133,0.65)]"
                  />
                )}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] sm:text-xs font-mono text-rose-200/55 tabular-nums pb-2 sm:pb-0 shrink-0">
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
        <div>
          <div className="divide-y divide-white/[0.07] border-b border-white/[0.07]">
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
                <motion.article
                  key={fid}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: Math.min(idx * 0.025, 0.2) }}
                  className="relative py-5 pl-5 pr-1 sm:pr-2 hover:bg-white/[0.02] transition-colors space-y-3"
                >
                  {/* Slim Vertical Severity Light Beam */}
                  <span
                    aria-hidden="true"
                    className={`absolute left-0 top-5 bottom-5 w-[2px] rounded-full bg-gradient-to-b ${severityBeamClass(
                      finding.severity,
                      score,
                    )}`}
                  />

                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={finding.severity} cvssScore={score} />
                        <StatusBadge value={finding.status} />
                        <span className="text-xs font-mono text-sky-300 break-all">
                          {finding.asset_domain}
                        </span>
                      </div>
                      <h3 className="font-display text-sm sm:text-base font-semibold text-rose-50 break-words">
                        {finding.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-rose-200/45 tabular-nums">
                        <span>Type: {finding.finding_type}</span>
                        <span>Program: {finding.program_id || "—"}</span>
                        <span>Created: {formatTimestamp(finding.created_at)}</span>
                      </div>
                    </div>

                    {/* Minimal Verify / Dismiss Controls */}
                    {finding.id && (
                      <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0 pt-1 sm:pt-0">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          disabled={isUpdating || finding.status === "verified"}
                          onClick={() => onUpdateStatus(finding.id, "verified")}
                          className="min-h-[42px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 text-xs font-mono transition-colors disabled:opacity-35 cursor-pointer"
                        >
                          {isUpdating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>Verify</span>
                        </motion.button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          disabled={isUpdating || finding.status === "dismissed"}
                          onClick={() => onUpdateStatus(finding.id, "dismissed")}
                          className="min-h-[42px] sm:min-h-[34px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/35 text-rose-300 text-xs font-mono transition-colors disabled:opacity-35 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Dismiss</span>
                        </motion.button>
                      </div>
                    )}
                  </div>

                  {/* Razor-thin 2px Animated CVSS Score Hairline Bar */}
                  {score !== undefined && score !== null && (
                    <div className="space-y-1 max-w-xl">
                      <div className="flex items-center justify-between text-[10px] font-mono text-rose-200/50 tabular-nums">
                        <span>CVSS BASE SCORE</span>
                        <span className="text-rose-100 font-semibold">
                          {Number(score).toFixed(1)} / 10.0
                        </span>
                      </div>
                      <div className="h-[2px] bg-white/[0.06] overflow-hidden rounded-full">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%` }}
                          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                          className={`h-full bg-gradient-to-r ${cvssBarColor(score)}`}
                        />
                      </div>
                    </div>
                  )}

                  {finding.llm_reasoning && (
                    <p className="text-xs text-rose-100/75 leading-relaxed break-words border-l border-purple-400/35 pl-3">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-purple-300 mr-2">
                        Triage:
                      </span>
                      {finding.llm_reasoning}
                    </p>
                  )}

                  {finding.remediation && (
                    <p className="text-xs text-sky-100/80 leading-relaxed break-words border-l border-sky-400/35 pl-3">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-sky-300 mr-2">
                        Fix:
                      </span>
                      {finding.remediation}
                    </p>
                  )}

                  <div>
                    <button
                      type="button"
                      onClick={() => toggleEvidence(fid)}
                      className="inline-flex items-center gap-1.5 py-1 text-xs font-mono text-rose-200/60 hover:text-rose-200 transition-colors cursor-pointer"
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
                          transition={{ duration: 0.18, ease: "easeOut" }}
                          className="overflow-hidden"
                        >
                          <div className="mt-2 pt-2 border-t border-white/[0.06]">
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-[10px] font-mono uppercase tracking-wider text-rose-200/45">
                                Raw Finding Evidence
                              </span>
                              <CopyButton
                                text={evidenceText}
                                label="Copy"
                                copiedLabel="Copied"
                                compact
                              />
                            </div>
                            <pre className="text-[11px] font-mono text-rose-200/90 overflow-x-auto max-w-full leading-relaxed">
                              {evidenceText}
                            </pre>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.07]">
              <span className="text-xs font-mono text-rose-200/50 tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-rose-100 hover:text-white disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setClientPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-rose-100 hover:text-white disabled:opacity-35 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
