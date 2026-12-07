import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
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
  CopyButton,
  EmptyState,
  ErrorBanner,
  HttpStatusPill,
  SkeletonLoader,
  SpotlightCard,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const STATUS_FILTERS = ["all", "discovered", "inspected"];

function safeExternalUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null;
}

const drawerSectionsVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.05, delayChildren: 0.06 },
  },
};

const drawerItemVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.2 } },
};

export default function AssetsView({
  data,
  loading,
  error,
  page,
  onPageChange,
  onRetry,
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
    return <SkeletonLoader variant="table" />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Controls Bar */}
      <SpotlightCard className="p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter by domain or program..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#04060A]/90 border border-white/[0.08] text-sm font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400/70 focus:ring-2 focus:ring-cyan-500/20 transition-all"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#04060A]/80 border border-white/[0.07]">
            {STATUS_FILTERS.map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`relative px-3 py-1 rounded-md text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                    active ? "text-cyan-200" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="assetFilterPill"
                      transition={{ type: "spring", stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-md bg-cyan-500/18 border border-cyan-400/35"
                    />
                  )}
                  <span className="relative z-10">{st}</span>
                </button>
              );
            })}
          </div>
        </div>
      </SpotlightCard>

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
        <div className="bg-[#0B1018]/80 backdrop-blur-xl border border-white/[0.07] rounded-xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.07] bg-[#04060A]/60 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  <th className="py-3 px-4">Domain</th>
                  <th className="py-3 px-4">Program</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">HTTP Status</th>
                  <th className="py-3 px-4">Tech Stack</th>
                  <th className="py-3 px-4">Drift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-sm">
                {filtered.map((asset) => {
                  const techs = asset.tech_stack || [];
                  const isSelected = selectedAsset?.domain === asset.domain;
                  return (
                    <tr
                      key={asset.id || asset.domain}
                      onClick={() => setSelectedAsset(asset)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-cyan-500/12"
                          : "hover:bg-cyan-500/[0.04]"
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-cyan-300">
                          {asset.domain}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <StatusBadge value={asset.status} />
                          {asset.title && (
                            <span className="text-[11px] text-slate-500 truncate max-w-[210px]">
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
                                className="px-1.5 py-0.5 rounded-md bg-slate-950/80 border border-white/[0.08] text-[11px] font-mono text-slate-300"
                              >
                                {tech}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {asset.has_changes ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-300 font-mono text-[11px] shadow-[0_0_12px_rgba(245,158,11,0.16)]">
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
            <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.07] bg-[#04060A]/40 text-xs font-mono text-slate-400 tabular-nums">
              <span>
                Page {page} of {totalPages} ({total} total assets)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => onPageChange(page - 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.08] bg-[#0B1018] disabled:opacity-40 hover:border-cyan-500/40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange(page + 1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/[0.08] bg-[#0B1018] disabled:opacity-40 hover:border-cyan-500/40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Spring-Animated Slide-over Asset Inspector Drawer */}
      <AnimatePresence>
        {selectedAsset && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/75 backdrop-blur-sm"
              onClick={() => setSelectedAsset(null)}
              aria-hidden="true"
            />

            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              className="relative z-10 w-full max-w-xl bg-[#0B1018]/95 backdrop-blur-2xl border-l border-white/[0.09] h-full overflow-y-auto p-6 shadow-2xl"
            >
              <motion.div
                variants={drawerSectionsVariants}
                initial="hidden"
                animate="visible"
                className="space-y-5"
              >
                <motion.div
                  variants={drawerItemVariants}
                  className="flex items-start justify-between gap-4 pb-4 border-b border-white/[0.07]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-mono text-cyan-400 mb-1">
                      <Globe className="w-3.5 h-3.5" />
                      <span>ASSET INSPECTOR</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-mono font-bold text-slate-100 break-all">
                        {selectedAsset.domain}
                      </h2>
                      <CopyButton
                        text={selectedAsset.domain}
                        label="Copy"
                        copiedLabel="Copied"
                        compact
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-2">
                      <StatusBadge value={selectedAsset.status} />
                      <StatusBadge value={selectedAsset.source || "crt.sh"} />
                      <HttpStatusPill code={selectedAsset.http_status} />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAsset(null)}
                    className="p-1.5 rounded-lg border border-white/[0.08] bg-[#04060A] text-slate-400 hover:text-slate-100 cursor-pointer"
                    aria-label="Close inspector"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </motion.div>

                {/* Metadata Summary */}
                <motion.div
                  variants={drawerItemVariants}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
                >
                  <div className="p-3 rounded-xl bg-[#04060A]/80 border border-white/[0.07]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 uppercase font-mono text-[10px]">
                        Final URL
                      </span>
                      {selectedAsset.final_url && (
                        <CopyButton
                          text={selectedAsset.final_url}
                          label="Copy URL"
                          copiedLabel="Copied"
                          compact
                        />
                      )}
                    </div>
                    {safeExternalUrl(selectedAsset.final_url) ? (
                      <a
                        href={safeExternalUrl(selectedAsset.final_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 flex items-center gap-1 font-mono text-cyan-400 hover:underline break-all"
                      >
                        <span>{selectedAsset.final_url}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ) : (
                      <p className="mt-1.5 font-mono text-slate-400">
                        {selectedAsset.final_url || "—"}
                      </p>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-[#04060A]/80 border border-white/[0.07]">
                    <span className="text-slate-500 uppercase font-mono text-[10px]">
                      Page Title
                    </span>
                    <p className="mt-1.5 text-slate-200 break-words">
                      {selectedAsset.title || "—"}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-[#04060A]/80 border border-white/[0.07]">
                    <span className="text-slate-500 uppercase font-mono text-[10px]">Program</span>
                    <p className="mt-1.5 font-mono text-slate-300">
                      {selectedAsset.program_id || "—"}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-[#04060A]/80 border border-white/[0.07]">
                    <span className="text-slate-500 uppercase font-mono text-[10px]">
                      Inspected At
                    </span>
                    <p className="mt-1.5 font-mono text-slate-300 tabular-nums">
                      {formatTimestamp(selectedAsset.inspected_at || selectedAsset.discovered_at)}
                    </p>
                  </div>
                </motion.div>

                {selectedAsset.probe_error && (
                  <motion.div
                    variants={drawerItemVariants}
                    className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs font-mono text-rose-300"
                  >
                    Probe Error: {selectedAsset.probe_error}
                  </motion.div>
                )}

                {selectedAsset.has_changes && (selectedAsset.changes_detected || []).length > 0 && (
                  <motion.div
                    variants={drawerItemVariants}
                    className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 space-y-1"
                  >
                    <div className="text-xs font-mono font-semibold text-amber-300">
                      Detected Surface Drift
                    </div>
                    {selectedAsset.changes_detected.map((change, idx) => (
                      <p key={idx} className="text-xs font-mono text-amber-200/90">
                        {change}
                      </p>
                    ))}
                  </motion.div>
                )}

                {/* Tech Stack */}
                <motion.div variants={drawerItemVariants}>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-2">
                    Fingerprinted Tech Stack
                  </h3>
                  {(selectedAsset.tech_stack || []).length === 0 ? (
                    <p className="text-xs font-mono text-slate-600">
                      No technologies fingerprinted.
                    </p>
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
                </motion.div>

                {/* Response Headers */}
                <motion.div variants={drawerItemVariants}>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-2">
                    Response Headers
                  </h3>
                  {Object.keys(selectedAsset.headers || {}).length === 0 ? (
                    <p className="text-xs font-mono text-slate-600">No headers captured.</p>
                  ) : (
                    <div className="rounded-xl border border-white/[0.07] bg-[#04060A]/80 divide-y divide-white/[0.05] max-h-60 overflow-y-auto">
                      {Object.entries(selectedAsset.headers).map(([key, val]) => (
                        <div key={key} className="px-3 py-2 text-xs font-mono flex gap-3">
                          <span className="text-cyan-400 shrink-0 w-44 truncate">{key}</span>
                          <span className="text-slate-300 break-all">{String(val)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>

                {/* Meta Tags */}
                <motion.div variants={drawerItemVariants}>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-2">
                    HTML Meta Tags
                  </h3>
                  {Object.keys(selectedAsset.meta_tags || {}).length === 0 ? (
                    <p className="text-xs font-mono text-slate-600">No HTML meta tags captured.</p>
                  ) : (
                    <div className="rounded-xl border border-white/[0.07] bg-[#04060A]/80 divide-y divide-white/[0.05] max-h-48 overflow-y-auto">
                      {Object.entries(selectedAsset.meta_tags).map(([key, val]) => (
                        <div key={key} className="px-3 py-2 text-xs font-mono flex gap-3">
                          <span className="text-emerald-400 shrink-0 w-36 truncate">{key}</span>
                          <span className="text-slate-300 break-all">{String(val)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>

                {/* Wayback Archived Paths */}
                <motion.div variants={drawerItemVariants}>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <Archive className="w-3.5 h-3.5 text-amber-400" />
                      Wayback Archived Paths
                    </h3>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      {selectedAsset.archived_urls_count ?? 0} unique URLs
                    </span>
                  </div>
                  {(selectedAsset.archived_sample_paths || []).length === 0 ? (
                    <p className="text-xs font-mono text-slate-600">
                      No archived paths collected yet.
                    </p>
                  ) : (
                    <div className="rounded-xl border border-white/[0.07] bg-[#04060A]/80 p-3 space-y-1 max-h-52 overflow-y-auto">
                      {selectedAsset.archived_sample_paths.map((path, idx) => (
                        <div
                          key={`${path}-${idx}`}
                          className="text-xs font-mono text-slate-300 break-all"
                        >
                          {path}
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              </motion.div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
