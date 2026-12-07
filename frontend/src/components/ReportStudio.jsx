import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Code2, Eye, FileText } from "lucide-react";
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
    <div className="inline-flex items-center gap-2 pr-2">
      <div className="relative w-10 h-10 flex items-center justify-center">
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
  const [viewMode, setViewMode] = useState("preview");

  useEffect(() => {
    if (items.length === 0) {
      setSelectedId(null);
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:h-[calc(100vh-11rem)] lg:min-h-[560px]">
          {/* Left Pane: Report List */}
          <div className="lg:col-span-4 h-[360px] lg:h-full min-h-0 bg-[#120B1C]/75 backdrop-blur-2xl border border-rose-200/15 rounded-2xl flex flex-col overflow-hidden shadow-[0_14px_45px_rgba(7,4,12,0.6)]">
            <div className="px-4 py-3 border-b border-rose-200/12 flex items-center justify-between bg-[#07040C]/55 shrink-0">
              <span className="text-xs font-mono uppercase tracking-wider text-rose-200/80 font-semibold tabular-nums">
                Drafted Reports ({items.length})
              </span>
            </div>
            <div className="divide-y divide-rose-200/10 overflow-y-auto flex-1 min-h-0">
              {items.map((rep) => {
                const key = rep.id || rep.finding_id;
                const active = (selectedReport?.id || selectedReport?.finding_id) === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedId(key)}
                    className={`relative w-full text-left p-3.5 transition-colors cursor-pointer ${
                      active ? "bg-rose-500/[0.11]" : "hover:bg-white/[0.03]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="selectedReportIndicator"
                        transition={{ type: "spring", stiffness: 450, damping: 32 }}
                        className="absolute left-0 top-0 bottom-0 w-[3px] bg-gradient-to-b from-rose-400 via-purple-400 to-sky-400 shadow-[0_0_12px_rgba(244,63,94,0.55)]"
                      />
                    )}
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <SeverityBadge severity={rep.severity} cvssScore={rep.cvss_score} />
                      <StatusBadge value={rep.status} />
                    </div>
                    <div className="text-xs font-semibold text-rose-50 line-clamp-2">
                      {rep.title}
                    </div>
                    <div className="text-[11px] font-mono text-sky-300/90 mt-1 truncate">
                      {rep.asset_domain}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Pane: Unclipped Editorial Report Preview & Raw Source */}
          <div className="lg:col-span-8 lg:h-full min-h-[500px] lg:min-h-0 bg-[#120B1C]/75 backdrop-blur-2xl border border-rose-200/15 rounded-2xl flex flex-col overflow-hidden shadow-[0_18px_60px_rgba(7,4,12,0.72)]">
            {selectedReport ? (
              <>
                <div className="px-5 py-3 border-b border-rose-200/12 flex flex-wrap items-center justify-between gap-3 bg-[#07040C]/55 shrink-0">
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
                      <span className="block text-[11px] font-mono text-rose-200/55 mt-1 tabular-nums">
                        {formatTimestamp(selectedReport.created_at)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1 border-b border-rose-200/12 pb-0.5 mr-1">
                      <button
                        type="button"
                        onClick={() => setViewMode("preview")}
                        className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          viewMode === "preview"
                            ? "text-rose-200"
                            : "text-rose-200/55 hover:text-rose-100"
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
                        className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          viewMode === "raw"
                            ? "text-rose-200"
                            : "text-rose-200/55 hover:text-rose-100"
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
                      className="px-2.5 py-1.5 rounded-xl border border-rose-200/15 bg-[#07040C] text-xs font-mono uppercase text-rose-100 focus:outline-none focus:border-rose-400 cursor-pointer"
                    >
                      {REPORT_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Unclipped Scrollable Report Container */}
                <div className="p-5 sm:p-6 overflow-y-auto overflow-x-hidden flex-1 min-h-0">
                  {viewMode === "preview" ? (
                    <MarkdownPreview markdown={selectedReport.markdown_report} />
                  ) : (
                    <pre className="p-4 rounded-xl border border-rose-200/12 bg-[#07040C]/90 text-xs font-mono text-rose-200/95 whitespace-pre-wrap break-words overflow-x-auto leading-relaxed">
                      {selectedReport.markdown_report}
                    </pre>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
