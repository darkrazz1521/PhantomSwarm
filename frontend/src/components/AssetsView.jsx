import React, { useEffect, useMemo, useState } from "react";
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
  MirrorGlassCard,
  SkeletonLoader,
  StatusBadge,
  formatTimestamp,
} from "./ui";

const STATUS_FILTERS = ["all", "discovered", "inspected"];
const ITEMS_PER_PAGE = 12;

function safeExternalUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null;
}

const drawerSectionsVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.045, delayChildren: 0.04 },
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
  initialSearch = "",
  onClearInitialSearch,
  onPageChange,
  onRetry,
}) {
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState("all");
  const [clientPage, setClientPage] = useState(1);
  const [selectedAsset, setSelectedAsset] = useState(null);

  useEffect(() => {
    if (initialSearch) {
      setSearchTerm(initialSearch);
      setClientPage(1);
    }
  }, [initialSearch]);

  const items = data?.items || [];
  const total = data?.total ?? items.length;
  const backendLimit = data?.limit ?? 100;
  const backendPages = Math.max(1, Math.ceil(total / backendLimit));

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((asset) => {
      if (statusFilter !== "all" && asset.status !== statusFilter) return false;
      if (!q) return true;
      const techStr = (asset.technologies || []).join(" ").toLowerCase();
      return (
        String(asset.domain || "").toLowerCase().includes(q) ||
        String(asset.program_id || "").toLowerCase().includes(q) ||
        techStr.includes(q)
      );
    });
  }, [items, searchTerm, statusFilter]);

  const totalClientPages = Math.max(1, Math.ceil(filteredItems.length / ITEMS_PER_PAGE));
  const safeClientPage = Math.min(clientPage, totalClientPages);
  const paginatedItems = useMemo(() => {
    const start = (safeClientPage - 1) * ITEMS_PER_PAGE;
    return filteredItems.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredItems, safeClientPage]);

  useEffect(() => {
    setClientPage(1);
  }, [searchTerm, statusFilter, page]);

  if (loading && !data) {
    return <SkeletonLoader variant="table" />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Search & Filter Toolbar */}
      <MirrorGlassCard disableTilt className="p-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-1 sm:max-w-md">
              <Search className="w-4 h-4 text-rose-300/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  if (initialSearch && onClearInitialSearch) onClearInitialSearch();
                }}
                placeholder="Search domain, program, or tech..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#07040C]/85 border border-rose-200/15 text-base sm:text-sm font-mono text-rose-50 placeholder:text-rose-200/40 focus:outline-none focus:border-rose-400/65 transition-all"
              />
            </div>

            <div className="inline-flex items-center p-1 rounded-xl bg-[#07040C]/85 border border-rose-200/12 overflow-x-auto no-scrollbar max-w-full">
              {STATUS_FILTERS.map((st) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`relative shrink-0 px-3 py-1.5 rounded-lg text-xs font-mono uppercase transition-colors cursor-pointer ${
                      active ? "text-white font-semibold" : "text-rose-200/55 hover:text-rose-100"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="assetsStatusFilterPill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-gradient-to-r from-rose-500/30 to-purple-500/30 border border-rose-300/40"
                      />
                    )}
                    <span className="relative z-10">{st}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="text-[11px] sm:text-xs font-mono text-rose-200/60 tabular-nums shrink-0">
            Showing {paginatedItems.length} of {filteredItems.length} ({total} total)
          </div>
        </div>
      </MirrorGlassCard>

      {/* Assets View: Mobile Card Rows (< md) + Desktop Table (md+) */}
      {filteredItems.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No assets match your filters"
          description="Clear the search input or run a Swarm Tick to harvest and fingerprint in-scope domains."
        />
      ) : (
        <MirrorGlassCard disableTilt className="overflow-hidden">
          {/* Mobile (< md): Clean Hairline-Separated Tappable Rows */}
          <div className="md:hidden divide-y divide-rose-200/10">
            {paginatedItems.map((asset) => {
              const techs = asset.technologies || [];
              const hasDrift = Array.isArray(asset.surface_changes) && asset.surface_changes.length > 0;
              return (
                <div
                  key={`mob-${asset.id || asset.domain}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedAsset(asset)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedAsset(asset);
                    }
                  }}
                  className="p-4 active:bg-rose-500/[0.08] transition-colors cursor-pointer space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-rose-50 truncate">
                          {asset.domain}
                        </span>
                        {asset.is_new && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/18 border border-rose-400/40 text-rose-200 text-[9px] font-mono shrink-0">
                            NEW
                          </span>
                        )}
                        {hasDrift && (
                          <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-200 text-[9px] font-mono shrink-0">
                            DRIFT
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-rose-200/50 truncate mt-0.5">
                        {asset.program_id || "—"}
                      </p>
                    </div>

                    <div
                      className="shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <CopyButton compact text={asset.domain} label="Copy" />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <HttpStatusPill code={asset.http_status} />
                    <StatusBadge value={asset.status} />
                    {techs.slice(0, 3).map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-md border border-sky-400/30 bg-sky-400/10 text-sky-200 font-mono text-[10px]"
                      >
                        {t}
                      </span>
                    ))}
                    {techs.length > 3 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-white/[0.05] text-rose-200/60 font-mono text-[10px]">
                        +{techs.length - 3}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop / Tablet (md+): Full Structured Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rose-200/12 bg-[#07040C]/70 text-[11px] font-mono uppercase tracking-wider text-rose-200/60">
                  <th className="py-3 px-4">Domain</th>
                  <th className="py-3 px-3">Program</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">HTTP</th>
                  <th className="py-3 px-3">Technologies</th>
                  <th className="py-3 px-3">Source</th>
                  <th className="py-3 px-4 text-right">Inspected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rose-200/8 text-sm">
                {paginatedItems.map((asset) => {
                  const techs = asset.technologies || [];
                  const isSelected =
                    (selectedAsset?.id || selectedAsset?.domain) === (asset.id || asset.domain);

                  return (
                    <tr
                      key={asset.id || asset.domain}
                      onClick={() => setSelectedAsset(asset)}
                      className={`group cursor-pointer transition-all duration-150 ${
                        isSelected
                          ? "bg-rose-500/[0.1] border-l-2 border-l-rose-400"
                          : "hover:bg-rose-500/[0.04]"
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-xs text-rose-100 font-medium">
                        <div className="flex items-center gap-2">
                          <span className="truncate max-w-[260px] group-hover:text-rose-300 transition-colors">
                            {asset.domain}
                          </span>
                          {asset.is_new && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/18 border border-rose-400/40 text-rose-200 text-[10px] font-mono shadow-[0_0_8px_rgba(244,63,94,0.2)]">
                              NEW
                            </span>
                          )}
                        </div>
                        {asset.page_title && (
                          <div className="text-[11px] text-rose-200/45 font-sans truncate max-w-[260px] mt-0.5">
                            {asset.page_title}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-rose-200/75">
                        {asset.program_id}
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge value={asset.status} />
                      </td>
                      <td className="py-3 px-3">
                        <HttpStatusPill code={asset.http_status} />
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1 max-w-[220px]">
                          {techs.length === 0 ? (
                            <span className="text-xs font-mono text-rose-200/35">—</span>
                          ) : (
                            techs.slice(0, 3).map((t) => (
                              <span
                                key={t}
                                className="px-2 py-0.5 rounded-md border border-sky-400/30 bg-sky-400/10 text-sky-200 font-mono text-[10px]"
                              >
                                {t}
                              </span>
                            ))
                          )}
                          {techs.length > 3 && (
                            <span className="px-1.5 py-0.5 rounded-md bg-white/[0.04] text-rose-200/60 font-mono text-[10px]">
                              +{techs.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge value={asset.source || "unknown"} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[11px] text-rose-200/50 tabular-nums">
                        {formatTimestamp(asset.last_inspected_at || asset.discovered_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Crisp Client-Side (12/page) + Batch Pagination Footer */}
          <div className="px-4 py-3 border-t border-rose-200/12 flex flex-wrap items-center justify-between gap-3 bg-[#07040C]/65">
            <span className="text-xs font-mono text-rose-200/55 tabular-nums">
              Page {safeClientPage} of {totalClientPages}
              {backendPages > 1 ? ` · Batch ${page}/${backendPages}` : ""}
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={safeClientPage <= 1}
                onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200/15 bg-[#120B1C] text-xs font-mono text-rose-100 hover:bg-[#1A1028] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>

              {Array.from({ length: totalClientPages }).map((_, idx) => {
                const pNum = idx + 1;
                if (
                  totalClientPages > 6 &&
                  Math.abs(pNum - safeClientPage) > 1 &&
                  pNum !== 1 &&
                  pNum !== totalClientPages
                ) {
                  return null;
                }
                return (
                  <button
                    key={pNum}
                    type="button"
                    onClick={() => setClientPage(pNum)}
                    className={`min-w-[34px] min-h-[36px] px-2 rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer border ${
                      pNum === safeClientPage
                        ? "bg-gradient-to-r from-rose-500/30 to-purple-500/30 border-rose-400/50 text-white font-semibold"
                        : "bg-[#120B1C] border-rose-200/12 text-rose-200/70 hover:text-white"
                    }`}
                  >
                    {pNum}
                  </button>
                );
              })}

              <button
                type="button"
                disabled={safeClientPage >= totalClientPages}
                onClick={() => setClientPage((p) => Math.min(totalClientPages, p + 1))}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200/15 bg-[#120B1C] text-xs font-mono text-rose-100 hover:bg-[#1A1028] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              {backendPages > 1 && (
                <div className="inline-flex items-center gap-1 ml-1 pl-2 border-l border-rose-200/12">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => onPageChange(Math.max(1, page - 1))}
                    className="min-h-[36px] px-2 py-1 rounded-md border border-rose-200/12 text-[11px] font-mono text-rose-200/70 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    ‹ Batch
                  </button>
                  <button
                    type="button"
                    disabled={page >= backendPages}
                    onClick={() => onPageChange(Math.min(backendPages, page + 1))}
                    className="min-h-[36px] px-2 py-1 rounded-md border border-rose-200/12 text-[11px] font-mono text-rose-200/70 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    Batch ›
                  </button>
                </div>
              )}
            </div>
          </div>
        </MirrorGlassCard>
      )}

      {/* Responsive Asset Inspector: Slide-Up Bottom Sheet on Mobile (< md), Right Drawer on md+ */}
      <AnimatePresence>
        {selectedAsset && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-end md:items-stretch justify-center md:justify-end bg-[#07040C]/80 backdrop-blur-sm"
            onClick={() => setSelectedAsset(null)}
          >
            <motion.div
              initial={
                typeof window !== "undefined" && window.innerWidth >= 768
                  ? { x: "100%", y: 0 }
                  : { y: "100%", x: 0 }
              }
              animate={{ x: 0, y: 0 }}
              exit={
                typeof window !== "undefined" && window.innerWidth >= 768
                  ? { x: "100%", y: 0 }
                  : { y: "100%", x: 0 }
              }
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-xl bg-[#120B1C]/98 backdrop-blur-2xl border-t md:border-t-0 md:border-l border-rose-200/20 rounded-t-3xl md:rounded-none max-h-[85dvh] md:max-h-none md:h-dvh overflow-y-auto p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-6 shadow-2xl"
            >
              <div className="w-10 h-1 rounded-full bg-rose-200/25 mx-auto -mt-1 md:hidden" />

              <div className="flex items-start justify-between gap-4 border-b border-rose-200/12 pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <StatusBadge value={selectedAsset.status} />
                    <HttpStatusPill code={selectedAsset.http_status} />
                    <StatusBadge value={selectedAsset.source || "unknown"} />
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-mono text-sm sm:text-base font-bold text-rose-50 break-all">
                      {selectedAsset.domain}
                    </h3>
                    <CopyButton compact text={selectedAsset.domain} label="Copy" />
                  </div>
                  <p className="text-xs text-rose-200/55 font-mono mt-1">
                    Program: {selectedAsset.program_id}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedAsset(null)}
                  className="p-2 rounded-xl text-rose-200/60 hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
                  aria-label="Close detail drawer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <motion.div
                variants={drawerSectionsVariants}
                initial="hidden"
                animate="visible"
                className="space-y-6"
              >
                <motion.div variants={drawerItemVariants} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-rose-200/12 bg-[#07040C]/80">
                    <span className="text-rose-200/50 block mb-1 font-mono uppercase text-[10px]">
                      Page Title
                    </span>
                    <span className="text-rose-50 font-medium break-words">
                      {selectedAsset.page_title || "—"}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl border border-rose-200/12 bg-[#07040C]/80">
                    <span className="text-rose-200/50 block mb-1 font-mono uppercase text-[10px]">
                      Server Header
                    </span>
                    <span className="text-rose-50 font-mono break-words">
                      {selectedAsset.server_header || "—"}
                    </span>
                  </div>
                </motion.div>

                <motion.div variants={drawerItemVariants}>
                  <h4 className="text-xs font-mono uppercase tracking-wider text-rose-200/65 mb-2 flex items-center gap-1.5">
                    <Radar className="w-3.5 h-3.5 text-sky-300" />
                    Detected Technologies ({(selectedAsset.technologies || []).length})
                  </h4>
                  {(selectedAsset.technologies || []).length === 0 ? (
                    <p className="text-xs font-mono text-rose-200/45">No technologies fingerprinted.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedAsset.technologies.map((tech) => (
                        <span
                          key={tech}
                          className="px-2.5 py-1 rounded-lg border border-sky-400/30 bg-sky-400/10 text-sky-200 font-mono text-xs"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}
                </motion.div>

                <motion.div variants={drawerItemVariants}>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-mono uppercase tracking-wider text-rose-200/65">
                      Security &amp; HTTP Headers
                    </h4>
                    <CopyButton
                      compact
                      text={JSON.stringify(selectedAsset.security_headers || {}, null, 2)}
                      label="Copy Headers"
                    />
                  </div>
                  <pre className="p-3 rounded-xl border border-rose-200/12 bg-[#07040C]/90 text-[11px] font-mono text-purple-200 overflow-x-auto max-w-full leading-relaxed">
                    {JSON.stringify(selectedAsset.security_headers || {}, null, 2)}
                  </pre>
                </motion.div>

                <motion.div variants={drawerItemVariants}>
                  <h4 className="text-xs font-mono uppercase tracking-wider text-rose-200/65 mb-2 flex items-center gap-1.5">
                    <Archive className="w-3.5 h-3.5 text-amber-300" />
                    Wayback Historical Endpoints ({(selectedAsset.wayback_urls || []).length})
                  </h4>
                  {(selectedAsset.wayback_urls || []).length === 0 ? (
                    <p className="text-xs font-mono text-rose-200/45">
                      No Wayback URLs harvested for this asset yet.
                    </p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto rounded-xl border border-rose-200/12 bg-[#07040C]/85 divide-y divide-rose-200/8">
                      {selectedAsset.wayback_urls.map((url) => {
                        const safeHref = safeExternalUrl(url);
                        return (
                          <div
                            key={url}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono text-rose-100/80"
                          >
                            <span className="truncate">{url}</span>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="text-rose-300 hover:text-rose-200 shrink-0"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.div>

                <motion.div variants={drawerItemVariants}>
                  <h4 className="text-xs font-mono uppercase tracking-wider text-rose-200/65 mb-2 flex items-center gap-1.5">
                    <GitCompareArrows className="w-3.5 h-3.5 text-rose-300" />
                    Surface Diff Changes ({(selectedAsset.surface_changes || []).length})
                  </h4>
                  {(selectedAsset.surface_changes || []).length === 0 ? (
                    <p className="text-xs font-mono text-rose-200/45">
                      No surface mutations recorded across snapshots.
                    </p>
                  ) : (
                    <pre className="p-3 rounded-xl border border-rose-200/12 bg-[#07040C]/90 text-[11px] font-mono text-rose-200 overflow-x-auto max-w-full leading-relaxed">
                      {JSON.stringify(selectedAsset.surface_changes, null, 2)}
                    </pre>
                  )}
                </motion.div>
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
