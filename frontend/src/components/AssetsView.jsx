import React, { useMemo, useState } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitCompareArrows,
  Globe,
  Radar,
  Search,
  X,
} from "lucide-react";
import {
  EmptyState,
  ErrorBanner,
  HttpStatusPill,
  LoadingState,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const STATUS_FILTERS = ["all", "discovered", "inspected"];

function safeExternalUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null;
}

export default function AssetsView({
  data,
  loading,
  error,
  page,
  onPageChange,
  onRetry,
  onOpenKeyModal,
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedAsset, setSelectedAsset] = useState(null);

  const items = data?.items || [];
  const total = data?.total ?? 0;
  const limit = data?.limit ?? 50;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((asset) => {
      if (statusFilter !== "all" && asset.status !== statusFilter) return false;
      if (!q) return true;
      const dom = String(asset.domain || "").toLowerCase();
      const prog = String(asset.program_id || "").toLowerCase();
      return dom.includes(q) || prog.includes(q);
    });
  }, [items, searchTerm, statusFilter]);

  if (loading && !data) {
    return <LoadingState label="Loading passive asset inventory..." />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onOpenKeyModal={onOpenKeyModal} onRetry={onRetry} />

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0D131C] border border-[#1E293B] rounded-xl p-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter by domain or program..."
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#070A0F] border border-[#1E293B] text-sm font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/60"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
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
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Radar}
          title="No matching assets found"
          description={
            items.length === 0
              ? "Run a Swarm Tick to discover subdomains passively from HackerTarget and crt.sh."
              : "Adjust your search query or status filter."
          }
        />
      ) : (
        <div className="bg-[#0D131C] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E293B] bg-[#070A0F]/60 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Domain</th>
                  <th className="py-3 px-4">Program</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">HTTP Status</th>
                  <th className="py-3 px-4">Tech Stack</th>
                  <th className="py-3 px-4">Drift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B] text-sm">
                {filtered.map((asset) => {
                  const techs = asset.tech_stack || [];
                  const isSelected = selectedAsset?.domain === asset.domain;
                  return (
                    <tr
                      key={asset.id || asset.domain}
                      onClick={() => setSelectedAsset(asset)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-cyan-500/10" : "hover:bg-slate-900/50"
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-cyan-300">
                          {asset.domain}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <StatusBadge value={asset.status} />
                          {asset.title && (
                            <span className="text-[11px] text-slate-500 truncate max-w-[200px]">
                              {asset.title}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-300">
                        {asset.program_id || "—"}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge value={asset.source || "crt.sh"} />
                      </td>
                      <td className="py-3 px-4">
                        {asset.status === "discovered" ? (
                          <span className="text-xs font-mono text-slate-500">Pending probe</span>
                        ) : (
                          <HttpStatusPill code={asset.http_status} />
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {techs.length === 0 ? (
                          <span className="text-xs font-mono text-slate-600">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {techs.map((tech) => (
                              <span
                                key={tech}
                                className="px-1.5 py-0.5 rounded bg-slate-900 border border-[#1E293B] text-[11px] font-mono text-slate-300"
                              >
                                {tech}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {asset.has_changes ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500/35 bg-amber-500/10 text-amber-300 font-mono text-[11px]">
                            <GitCompareArrows className="w-3 h-3" />
                            CHANGED
                          </span>
                        ) : (
                          <span className="text-xs font-mono text-slate-600">Stable</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-[#1E293B] bg-[#070A0F]/40 text-xs font-mono text-slate-400">
              <span>
                Page {page} of {totalPages} ({total} total assets)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => onPageChange(page - 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#1E293B] bg-[#0D131C] disabled:opacity-40 hover:border-slate-600 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(page + 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#1E293B] bg-[#0D131C] disabled:opacity-40 hover:border-slate-600 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Slide-over Asset Inspector Drawer */}
      {selectedAsset && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
          <div
            className="fixed inset-0"
            onClick={() => setSelectedAsset(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-full max-w-xl bg-[#0D131C] border-l border-[#1E293B] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#1E293B]">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-mono text-cyan-400 mb-1">
                  <Globe className="w-3.5 h-3.5" />
                  <span>ASSET INSPECTOR</span>
                </div>
                <h2 className="text-lg font-mono font-bold text-slate-100 break-all">
                  {selectedAsset.domain}
                </h2>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <StatusBadge value={selectedAsset.status} />
                  <StatusBadge value={selectedAsset.source || "crt.sh"} />
                  <HttpStatusPill code={selectedAsset.http_status} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAsset(null)}
                className="p-1.5 rounded-lg border border-[#1E293B] bg-[#070A0F] text-slate-400 hover:text-slate-200 cursor-pointer"
                aria-label="Close inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Metadata Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#070A0F] border border-[#1E293B]">
                <span className="text-slate-500 uppercase font-mono text-[10px]">Final URL</span>
                {safeExternalUrl(selectedAsset.final_url) ? (
                  <a
                    href={safeExternalUrl(selectedAsset.final_url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 flex items-center gap-1 font-mono text-cyan-400 hover:underline break-all"
                  >
                    <span>{selectedAsset.final_url}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <p className="mt-1 font-mono text-slate-400">
                    {selectedAsset.final_url || "—"}
                  </p>
                )}
              </div>

              <div className="p-3 rounded-lg bg-[#070A0F] border border-[#1E293B]">
                <span className="text-slate-500 uppercase font-mono text-[10px]">Page Title</span>
                <p className="mt-1 text-slate-200 break-words">{selectedAsset.title || "—"}</p>
              </div>

              <div className="p-3 rounded-lg bg-[#070A0F] border border-[#1E293B]">
                <span className="text-slate-500 uppercase font-mono text-[10px]">Program</span>
                <p className="mt-1 font-mono text-slate-300">{selectedAsset.program_id || "—"}</p>
              </div>

              <div className="p-3 rounded-lg bg-[#070A0F] border border-[#1E293B]">
                <span className="text-slate-500 uppercase font-mono text-[10px]">Inspected At</span>
                <p className="mt-1 font-mono text-slate-300">
                  {formatTimestamp(selectedAsset.inspected_at || selectedAsset.discovered_at)}
                </p>
              </div>
            </div>

            {selectedAsset.probe_error && (
              <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs font-mono text-rose-300">
                Probe Error: {selectedAsset.probe_error}
              </div>
            )}

            {selectedAsset.has_changes && (selectedAsset.changes_detected || []).length > 0 && (
              <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 space-y-1">
                <div className="text-xs font-mono font-semibold text-amber-300">
                  Detected Surface Drift
                </div>
                {selectedAsset.changes_detected.map((change, idx) => (
                  <p key={idx} className="text-xs font-mono text-amber-200/90">
                    {change}
                  </p>
                ))}
              </div>
            )}

            {/* Tech Stack */}
            <div>
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-2">
                Fingerprinted Tech Stack
              </h3>
              {(selectedAsset.tech_stack || []).length === 0 ? (
                <p className="text-xs font-mono text-slate-600">No technologies fingerprinted.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedAsset.tech_stack.map((tech) => (
                    <span
                      key={tech}
                      className="px-2 py-1 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-xs font-mono text-cyan-300"
                    >
                      {tech}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Response Headers */}
            <div>
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-2">
                Response Headers
              </h3>
              {Object.keys(selectedAsset.headers || {}).length === 0 ? (
                <p className="text-xs font-mono text-slate-600">No headers captured.</p>
              ) : (
                <div className="rounded-lg border border-[#1E293B] bg-[#070A0F] divide-y divide-[#1E293B] max-h-60 overflow-y-auto">
                  {Object.entries(selectedAsset.headers).map(([key, val]) => (
                    <div key={key} className="px-3 py-2 text-xs font-mono flex gap-3">
                      <span className="text-cyan-400 shrink-0 w-44 truncate">{key}</span>
                      <span className="text-slate-300 break-all">{String(val)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Meta Tags */}
            <div>
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-2">
                HTML Meta Tags
              </h3>
              {Object.keys(selectedAsset.meta_tags || {}).length === 0 ? (
                <p className="text-xs font-mono text-slate-600">No HTML meta tags captured.</p>
              ) : (
                <div className="rounded-lg border border-[#1E293B] bg-[#070A0F] divide-y divide-[#1E293B] max-h-48 overflow-y-auto">
                  {Object.entries(selectedAsset.meta_tags).map(([key, val]) => (
                    <div key={key} className="px-3 py-2 text-xs font-mono flex gap-3">
                      <span className="text-emerald-400 shrink-0 w-36 truncate">{key}</span>
                      <span className="text-slate-300 break-all">{String(val)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Wayback Archived Paths */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Archive className="w-3.5 h-3.5 text-amber-400" />
                  Wayback Archived Paths
                </h3>
                <span className="text-xs font-mono text-slate-500">
                  {selectedAsset.archived_urls_count ?? 0} unique URLs
                </span>
              </div>
              {(selectedAsset.archived_sample_paths || []).length === 0 ? (
                <p className="text-xs font-mono text-slate-600">
                  No archived paths collected yet.
                </p>
              ) : (
                <div className="rounded-lg border border-[#1E293B] bg-[#070A0F] p-3 space-y-1 max-h-52 overflow-y-auto">
                  {selectedAsset.archived_sample_paths.map((path, idx) => (
                    <div key={`${path}-${idx}`} className="text-xs font-mono text-slate-300 break-all">
                      {path}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
