import React, { useEffect, useState } from "react";
import { Check, Code2, Copy, Eye, FileText } from "lucide-react";
import MarkdownPreview from "./MarkdownPreview";
import {
  EmptyState,
  ErrorBanner,
  LoadingState,
  SeverityBadge,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const REPORT_STATUSES = ["draft", "reviewed", "submitted"];

export default function ReportStudio({
  data,
  loading,
  error,
  updatingId,
  onUpdateStatus,
  onRetry,
  onOpenKeyModal,
}) {
  const items = data?.items || [];
  const [selectedId, setSelectedId] = useState(null);
  const [viewMode, setViewMode] = useState("preview");
  const [copiedId, setCopiedId] = useState(null);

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
    return <LoadingState label="Loading HackerOne / Bugcrowd report drafts..." />;
  }

  const selectedReport = items.find((r) => (r.id || r.finding_id) === selectedId) || items[0] || null;

  const handleCopyMarkdown = async () => {
    if (!selectedReport?.markdown_report) return;
    try {
      await navigator.clipboard.writeText(selectedReport.markdown_report);
      const key = selectedReport.id || selectedReport.finding_id;
      setCopiedId(key);
      setTimeout(() => {
        setCopiedId((curr) => (curr === key ? null : curr));
      }, 2000);
    } catch {
      // Fallback ignored if clipboard permissions restricted
    }
  };

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onOpenKeyModal={onOpenKeyModal} onRetry={onRetry} />

      {items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No report drafts generated yet"
          description="Squad 4 formats scored and remediated triaged findings into submission-ready Markdown drafts here."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px]">
          {/* Left Pane: Report List */}
          <div className="lg:col-span-4 bg-[#0D131C] border border-[#1E293B] rounded-xl flex flex-col overflow-hidden max-h-[75vh]">
            <div className="px-4 py-3 border-b border-[#1E293B] flex items-center justify-between">
              <span className="text-xs font-mono uppercase tracking-wider text-slate-300 font-semibold">
                Drafted Reports ({items.length})
              </span>
            </div>
            <div className="divide-y divide-[#1E293B] overflow-y-auto flex-1">
              {items.map((rep) => {
                const key = rep.id || rep.finding_id;
                const active = (selectedReport?.id || selectedReport?.finding_id) === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedId(key)}
                    className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                      active
                        ? "bg-cyan-500/10 border-l-2 border-l-cyan-400"
                        : "hover:bg-slate-900/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <SeverityBadge severity={rep.severity} cvssScore={rep.cvss_score} />
                      <StatusBadge value={rep.status} />
                    </div>
                    <div className="text-xs font-semibold text-slate-100 line-clamp-2">
                      {rep.title}
                    </div>
                    <div className="text-[11px] font-mono text-cyan-400/90 mt-1 truncate">
                      {rep.asset_domain}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Pane: Selected Report Preview / Editor Actions */}
          <div className="lg:col-span-8 bg-[#0D131C] border border-[#1E293B] rounded-xl flex flex-col overflow-hidden max-h-[75vh]">
            {selectedReport ? (
              <>
                <div className="px-5 py-3.5 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-3 bg-[#070A0F]/40">
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge
                      severity={selectedReport.severity}
                      cvssScore={selectedReport.cvss_score}
                    />
                    <span className="text-xs font-mono text-slate-400">
                      {formatTimestamp(selectedReport.created_at)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Preview / Raw Toggle */}
                    <div className="inline-flex rounded-lg border border-[#1E293B] bg-[#070A0F] p-0.5">
                      <button
                        type="button"
                        onClick={() => setViewMode("preview")}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          viewMode === "preview"
                            ? "bg-slate-800 text-cyan-300"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("raw")}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                          viewMode === "raw"
                            ? "bg-slate-800 text-cyan-300"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        Raw Markdown
                      </button>
                    </div>

                    {/* Copy Button */}
                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 text-xs font-medium transition-colors cursor-pointer"
                    >
                      {copiedId === (selectedReport.id || selectedReport.finding_id) ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-300">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Markdown</span>
                        </>
                      )}
                    </button>

                    {/* Status Selector */}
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
                      className="px-2.5 py-1.5 rounded-lg border border-[#1E293B] bg-[#070A0F] text-xs font-mono uppercase text-slate-200 focus:outline-none focus:border-cyan-500 cursor-pointer"
                    >
                      {REPORT_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="p-6 overflow-y-auto flex-1">
                  {viewMode === "preview" ? (
                    <MarkdownPreview markdown={selectedReport.markdown_report} />
                  ) : (
                    <pre className="p-4 rounded-xl border border-[#1E293B] bg-[#070A0F] text-xs font-mono text-emerald-300/95 whitespace-pre-wrap leading-relaxed">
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
