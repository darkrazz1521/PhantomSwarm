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
import MarkdownPreview from "./MarkdownPreview";
import {
  CopyButton,
  EditorialRow,
  EmptyState,
  ErrorBanner,
  SeverityBadge,
  SkeletonLoader,
  SmoothAccordion,
  StaggerList,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const FINDING_FILTERS = ["all", "triaged", "raw", "verified", "dismissed"];
const ITEMS_PER_PAGE = 8;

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
          <StaggerList className="border-t border-white/[0.07]">
            <AnimatePresence mode="popLayout" initial={false}>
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
                const hasFixOrEvidence = Boolean(finding.remediation) || Object.keys(finding.evidence || {}).length > 0;

                return (
                  <EditorialRow
                    as="article"
                    key={fid}
                    layout="position"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.2, delay: Math.min(idx * 0.025, 0.16) }}
                    className="py-5 pl-5 pr-1 sm:pr-2 space-y-3"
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
                          <CopyButton compact text={finding.asset_domain} label="Copy" copiedLabel="Copied" />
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

                    {/* Concise 2-line Triage Summary */}
                    {finding.llm_reasoning && (
                      <p className="text-xs text-rose-100/75 leading-relaxed break-words border-l border-purple-400/35 pl-3 line-clamp-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-purple-300 mr-2">
                          Triage:
                        </span>
                        {finding.llm_reasoning}
                      </p>
                    )}

                    {/* Collapsed Fix & Evidence Accordion (remediation rendered safely as Markdown!) */}
                    {hasFixOrEvidence && (
                      <div>
                        <button
                          type="button"
                          onClick={() => toggleEvidence(fid)}
                          className="inline-flex items-center gap-1.5 py-1 text-xs font-mono text-rose-200/65 hover:text-rose-100 transition-colors cursor-pointer"
                        >
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-rose-300/80 transition-transform duration-200 ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                          />
                          <span>
                            {isExpanded ? "Hide Fix & Evidence" : "Inspect Fix & Evidence"}
                          </span>
                        </button>

                        <SmoothAccordion open={isExpanded}>
                          <div className="mt-2.5 pt-3 border-t border-white/[0.06] space-y-4">
                            {finding.llm_reasoning && finding.llm_reasoning.length > 140 && (
                              <div className="border-l border-purple-400/35 pl-3">
                                <span className="block text-[10px] font-mono uppercase tracking-wider text-purple-300 mb-1">
                                  Full Triage Reasoning
                                </span>
                                <p className="text-xs text-rose-100/80 leading-relaxed break-words">
                                  {finding.llm_reasoning}
                                </p>
                              </div>
                            )}

                            {finding.remediation && (
                              <div className="border-l border-sky-400/35 pl-3 space-y-1">
                                <span className="block text-[10px] font-mono uppercase tracking-wider text-sky-300">
                                  Remediation Guidance
                                </span>
                                <MarkdownPreview markdown={finding.remediation} />
                              </div>
                            )}

                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className="text-[10px] font-mono uppercase tracking-wider text-rose-200/45">
                                  Raw Finding Evidence
                                </span>
                                <CopyButton
                                  text={evidenceText}
                                  label="Copy JSON"
                                  copiedLabel="Copied"
                                  compact
                                />
                              </div>
                              <pre className="p-3 border-l border-rose-400/35 bg-[#06030B]/70 text-[11px] font-mono text-rose-200/90 overflow-x-auto max-w-full leading-relaxed">
                                {evidenceText}
                              </pre>
                            </div>
                          </div>
                        </SmoothAccordion>
                      </div>
                    )}
                  </EditorialRow>
                );
              })}
            </AnimatePresence>
          </StaggerList>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.07]">
              <span className="text-xs font-mono text-rose-200/50 tabular-nums">
                Showing {(safePage - 1) * ITEMS_PER_PAGE + 1}–
                {Math.min(safePage * ITEMS_PER_PAGE, items.length)} of {items.length} · Page{" "}
                {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-rose-100 hover:text-white disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                {Array.from({ length: totalPages }).map((_, idx) => {
                  const pNum = idx + 1;
                  if (
                    totalPages > 6 &&
                    Math.abs(pNum - safePage) > 1 &&
                    pNum !== 1 &&
                    pNum !== totalPages
                  ) {
                    return null;
                  }
                  return (
                    <button
                      key={pNum}
                      type="button"
                      onClick={() => setClientPage(pNum)}
                      className={`min-w-[30px] min-h-[34px] px-2 text-xs font-mono tabular-nums cursor-pointer transition-colors border-b-2 ${
                        pNum === safePage
                          ? "border-rose-400 text-white font-semibold"
                          : "border-transparent text-rose-200/55 hover:text-white"
                      }`}
                    >
                      {pNum}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setClientPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-rose-100 hover:text-white disabled:opacity-35 cursor-pointer"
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
