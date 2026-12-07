import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Code2, Eye, FileText } from "lucide-react";
import MarkdownPreview from "./MarkdownPreview";
import {
  CopyButton,
  EmptyState,
  ErrorBanner,
  SeverityBadge,
  SkeletonLoader,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const REPORT_STATUSES = ["draft", "reviewed", "submitted"];

function CvssThreatGauge({ score }) {
  const numeric = Math.min(10, Math.max(0, Number(score) || 0));
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (numeric / 10) * circumference;

  let strokeColor = "#38BDF8";
  if (numeric >= 7.0) strokeColor = "#FB7185";
  else if (numeric >= 4.0) strokeColor = "#C084FC";

  return (
    <div className="inline-flex items-center gap-2 pr-1">
      <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
        <svg viewBox="0 0 40 40" className="w-10 h-10 -rotate-90">
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            stroke="rgba(251, 113, 133, 0.14)"
            strokeWidth="3"
          />
          <motion.circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: offset }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <span className="absolute text-[10px] font-mono font-bold text-rose-50 tabular-nums">
          {numeric.toFixed(1)}
        </span>
      </div>
    </div>
  );
}

export default function ReportStudio({
  data,
  loading,
  error,
  updatingId,
  onUpdateStatus,
  onRetry,
}) {
  const items = data?.items || [];
  const [selectedId, setSelectedId] = useState(null);
  const [mobileReaderOpen, setMobileReaderOpen] = useState(false);
  const [viewMode, setViewMode] = useState("preview");

  useEffect(() => {
    if (items.length === 0) {
      setSelectedId(null);
      setMobileReaderOpen(false);
      return;
    }
    const stillExists = items.some((r) => (r.id || r.finding_id) === selectedId);
    if (!stillExists) {
      setSelectedId(items[0].id || items[0].finding_id);
    }
  }, [items, selectedId]);

  if (loading && !data) {
    return <SkeletonLoader variant="split-pane" />;
  }

  const selectedReport =
    items.find((r) => (r.id || r.finding_id) === selectedId) || items[0] || null;

  const openReportMobile = (key) => {
    setSelectedId(key);
    setMobileReaderOpen(true);
  };

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onRetry={onRetry} />

      {items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No report drafts generated yet"
          description="Squad 4 formats scored and remediated triaged findings into submission-ready Markdown drafts here."
        />
      ) : (
        <>
          {/* MOBILE / TABLET (< lg): Borderless Master -> Detail Flow */}
          <div className="lg:hidden">
            <AnimatePresence mode="wait">
              {!mobileReaderOpen ? (
                <motion.div
                  key="mobile-report-master"
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.18 }}
                >
                  <div className="pb-2.5 border-b border-white/[0.08] flex items-center justify-between">
                    <span className="text-xs font-mono uppercase tracking-[0.16em] text-rose-200/75 font-semibold tabular-nums">
                      Drafted Reports ({items.length})
                    </span>
                    <span className="text-[11px] font-mono text-rose-200/45">
                      Tap to open
                    </span>
                  </div>
                  <div className="divide-y divide-white/[0.07] border-b border-white/[0.07]">
                    {items.map((rep) => {
                      const key = rep.id || rep.finding_id;
                      return (
                        <button
                          key={`mob-${key}`}
                          type="button"
                          onClick={() => openReportMobile(key)}
                          className="w-full text-left py-4 px-1 active:bg-white/[0.03] transition-colors cursor-pointer space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <SeverityBadge severity={rep.severity} cvssScore={rep.cvss_score} />
                            <StatusBadge value={rep.status} />
                          </div>
                          <div className="font-display text-sm font-semibold text-rose-50 line-clamp-2">
                            {rep.title}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                            <span className="text-sky-300/90 truncate">{rep.asset_domain}</span>
                            <span className="text-rose-200/45 shrink-0 tabular-nums">
                              {formatTimestamp(rep.created_at)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              ) : (
                selectedReport && (
                  <motion.div
                    key="mobile-report-detail"
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-x-clip"
                  >
                    {/* Sticky Borderless Reader Header */}
                    <div className="sticky top-14 z-10 -mx-3.5 px-3.5 py-3 border-b border-white/[0.08] bg-[#07040C]/92 backdrop-blur-2xl space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setMobileReaderOpen(false)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 text-xs font-mono text-rose-100 hover:text-white cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5 text-rose-300" />
                          <span>Back</span>
                        </button>

                        <div className="flex items-center gap-2.5">
                          <CopyButton
                            text={selectedReport.markdown_report}
                            label="Copy MD"
                            copiedLabel="Copied!"
                          />
                          <select
                            aria-label="Report Status"
                            value={selectedReport.status}
                            disabled={
                              updatingId === (selectedReport.id || selectedReport.finding_id)
                            }
                            onChange={(e) =>
                              onUpdateStatus(
                                selectedReport.id || selectedReport.finding_id,
                                e.target.value,
                              )
                            }
                            className="min-h-[34px] px-2 py-1 border-b border-white/[0.2] bg-[#07040C] text-[11px] font-mono uppercase text-rose-100 focus:outline-none focus:border-rose-400 cursor-pointer"
                          >
                            {REPORT_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <CvssThreatGauge score={selectedReport.cvss_score} />
                          <div className="min-w-0">
                            <SeverityBadge
                              severity={selectedReport.severity}
                              cvssScore={selectedReport.cvss_score}
                            />
                            <p className="text-[11px] font-mono text-sky-300 truncate mt-1">
                              {selectedReport.asset_domain}
                            </p>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-1 border-b border-white/[0.08] shrink-0">
                          <button
                            type="button"
                            onClick={() => setViewMode("preview")}
                            className={`px-2.5 py-1.5 text-xs font-mono cursor-pointer border-b-2 transition-colors ${
                              viewMode === "preview"
                                ? "border-rose-400 text-rose-50 font-semibold"
                                : "border-transparent text-rose-200/50"
                            }`}
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewMode("raw")}
                            className={`px-2.5 py-1.5 text-xs font-mono cursor-pointer border-b-2 transition-colors ${
                              viewMode === "raw"
                                ? "border-rose-400 text-rose-50 font-semibold"
                                : "border-transparent text-rose-200/50"
                            }`}
                          >
                            Raw
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="pt-5 pb-6 overflow-x-hidden">
                      {viewMode === "preview" ? (
                        <MarkdownPreview markdown={selectedReport.markdown_report} />
                      ) : (
                        <pre className="p-3.5 border-l-2 border-rose-400/50 bg-[#07040C]/80 text-xs font-mono text-rose-200/95 whitespace-pre-wrap break-words overflow-x-auto max-w-full leading-relaxed">
                          {selectedReport.markdown_report}
                        </pre>
                      )}
                    </div>
                  </motion.div>
                )
              )}
            </AnimatePresence>
          </div>

          {/* DESKTOP (lg+): Viewport-Locked Borderless Split Workspace Divided by Single Vertical 1px Hairline */}
          <div className="hidden lg:grid lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] lg:h-[calc(100dvh-6.5rem)] lg:overflow-hidden">
            {/* Left Report List Column (Independently Scrollable) */}
            <div className="lg:col-span-4 h-full min-h-0 overflow-hidden flex flex-col lg:border-r border-white/[0.07]">
              <div className="pb-3 pr-4 border-b border-white/[0.07] flex items-center justify-between shrink-0">
                <span className="text-xs font-mono uppercase tracking-[0.16em] text-rose-200/75 font-semibold tabular-nums">
                  Drafted Reports ({items.length})
                </span>
              </div>

              <div className="divide-y divide-white/[0.06] overflow-y-auto flex-1 min-h-0 pr-3 pb-4">
                {items.map((rep) => {
                  const key = rep.id || rep.finding_id;
                  const active = (selectedReport?.id || selectedReport?.finding_id) === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedId(key)}
                      className={`relative w-full text-left py-4 pl-4 pr-2 transition-colors cursor-pointer ${
                        active ? "bg-white/[0.035]" : "hover:bg-white/[0.02]"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="selectedReportIndicator"
                          transition={{ type: "spring", stiffness: 450, damping: 32 }}
                          className="absolute left-0 top-3 bottom-3 w-[2px] rounded-full bg-gradient-to-b from-rose-400 via-purple-400 to-sky-400 shadow-[0_0_12px_rgba(244,63,94,0.65)]"
                        />
                      )}
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <SeverityBadge severity={rep.severity} cvssScore={rep.cvss_score} />
                        <StatusBadge value={rep.status} />
                      </div>
                      <div className="font-display text-xs sm:text-sm font-semibold text-rose-50 line-clamp-2">
                        {rep.title}
                      </div>
                      <div className="text-[11px] font-mono text-sky-300/85 mt-1 truncate">
                        {rep.asset_domain}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Open Editorial Reading Canvas (Independently Scrollable) */}
            <div className="lg:col-span-8 h-full min-h-0 overflow-hidden flex flex-col lg:pl-7">
              {selectedReport ? (
                <>
                  <div className="pb-3.5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <CvssThreatGauge score={selectedReport.cvss_score} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityBadge
                            severity={selectedReport.severity}
                            cvssScore={selectedReport.cvss_score}
                          />
                          <StatusBadge value={selectedReport.status} />
                        </div>
                        <span className="block text-[11px] font-mono text-rose-200/50 mt-1 tabular-nums">
                          {formatTimestamp(selectedReport.created_at)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="inline-flex items-center gap-1 border-b border-white/[0.08]">
                        <button
                          type="button"
                          onClick={() => setViewMode("preview")}
                          className={`relative inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono transition-colors cursor-pointer ${
                            viewMode === "preview"
                              ? "text-rose-50 font-semibold"
                              : "text-rose-200/50 hover:text-rose-100"
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview</span>
                          {viewMode === "preview" && (
                            <motion.span
                              layoutId="reportViewTabUnderline"
                              transition={{ type: "spring", stiffness: 460, damping: 32 }}
                              className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-rose-400 to-purple-400 shadow-[0_0_10px_rgba(244,63,94,0.65)]"
                            />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => setViewMode("raw")}
                          className={`relative inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono transition-colors cursor-pointer ${
                            viewMode === "raw"
                              ? "text-rose-50 font-semibold"
                              : "text-rose-200/50 hover:text-rose-100"
                          }`}
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          <span>Raw Markdown</span>
                          {viewMode === "raw" && (
                            <motion.span
                              layoutId="reportViewTabUnderline"
                              transition={{ type: "spring", stiffness: 460, damping: 32 }}
                              className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-rose-400 to-purple-400 shadow-[0_0_10px_rgba(244,63,94,0.65)]"
                            />
                          )}
                        </button>
                      </div>

                      <CopyButton
                        text={selectedReport.markdown_report}
                        label="Copy Markdown"
                        copiedLabel="Copied!"
                      />

                      <select
                        aria-label="Report Status"
                        value={selectedReport.status}
                        disabled={updatingId === (selectedReport.id || selectedReport.finding_id)}
                        onChange={(e) =>
                          onUpdateStatus(
                            selectedReport.id || selectedReport.finding_id,
                            e.target.value,
                          )
                        }
                        className="px-2.5 py-1.5 border-b border-white/[0.2] bg-[#07040C] text-xs font-mono uppercase text-rose-100 focus:outline-none focus:border-rose-400 cursor-pointer"
                      >
                        {REPORT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="pt-5 pb-10 pr-2 overflow-y-auto overflow-x-hidden flex-1 min-h-0">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={`${selectedReport.id || selectedReport.finding_id}-${viewMode}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      >
                        {viewMode === "preview" ? (
                          <MarkdownPreview markdown={selectedReport.markdown_report} />
                        ) : (
                          <pre className="p-4 border-l-2 border-rose-400/50 bg-[#07040C]/80 text-xs font-mono text-rose-200/95 whitespace-pre-wrap break-words overflow-x-auto max-w-full leading-relaxed">
                            {selectedReport.markdown_report}
                          </pre>
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
