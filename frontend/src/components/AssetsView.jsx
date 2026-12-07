import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Archive,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitBranch,
  GitCompareArrows,
  Globe,
  Radar,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  CopyButton,
  EditorialRow,
  EmptyState,
  ErrorBanner,
  HttpStatusPill,
  SkeletonLoader,
  SmoothAccordion,
  StaggerList,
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
  searchPool = null,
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
  const [filteredPage, setFilteredPage] = useState(1);
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [postureNotesOpen, setPostureNotesOpen] = useState(false);

  useEffect(() => {
    setPostureNotesOpen(false);
  }, [selectedAsset]);

  useEffect(() => {
    if (initialSearch) {
      setSearchTerm(initialSearch);
      setFilteredPage(1);
    }
  }, [initialSearch]);

  const serverItems = data?.items || [];
  const serverTotal = data?.total ?? serverItems.length;
  const serverLimit = data?.limit || ITEMS_PER_PAGE;
  const isFiltered = Boolean(searchTerm.trim()) || statusFilter !== "all";

  const poolItems = useMemo(() => {
    if (searchPool?.items?.length) return searchPool.items;
    return serverItems;
  }, [searchPool, serverItems]);

  const filteredItems = useMemo(() => {
    if (!isFiltered) return serverItems;
    const q = searchTerm.trim().toLowerCase();
    return poolItems.filter((asset) => {
      if (statusFilter !== "all" && asset.status !== statusFilter) return false;
      if (!q) return true;
      const techStr = (asset.technologies || asset.tech_stack || []).join(" ").toLowerCase();
      return (
        String(asset.domain || "").toLowerCase().includes(q) ||
        String(asset.program_id || "").toLowerCase().includes(q) ||
        techStr.includes(q)
      );
    });
  }, [isFiltered, serverItems, poolItems, searchTerm, statusFilter]);

  useEffect(() => {
    setFilteredPage(1);
  }, [searchTerm, statusFilter]);

  const totalCount = isFiltered ? filteredItems.length : serverTotal;
  const pageSize = isFiltered ? ITEMS_PER_PAGE : serverLimit;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(isFiltered ? filteredPage : page, totalPages);

  const visibleItems = useMemo(() => {
    if (!isFiltered) return serverItems;
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredItems.slice(start, start + ITEMS_PER_PAGE);
  }, [isFiltered, serverItems, filteredItems, currentPage]);

  const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const rangeEnd = totalCount === 0 ? 0 : Math.min(rangeStart + visibleItems.length - 1, totalCount);

  const handlePageSelect = (nextPage) => {
    const bounded = Math.max(1, Math.min(totalPages, nextPage));
    if (isFiltered) {
      setFilteredPage(bounded);
    } else if (onPageChange) {
      onPageChange(bounded);
    }
  };

  const handleClearSearch = () => {
    setSearchTerm("");
    if (onClearInitialSearch) onClearInitialSearch();
  };

  if (loading && !data) {
    return <SkeletonLoader variant="table" />;
  }

  return (
    <div className="space-y-6 pb-8">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Borderless Hairline Search & Status Filter Bar */}
      <div className="border-b border-[#9D2E57]/[0.12] pb-3.5 space-y-3 md:space-y-0 md:flex md:items-center md:justify-between md:gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-1 min-w-0">
          {/* Underline Search Input with Quick Clear Button */}
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="w-4 h-4 text-[#C84B70] absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                if (initialSearch && onClearInitialSearch) onClearInitialSearch();
              }}
              placeholder="Search domain, program, or tech..."
              className="w-full pl-6 pr-8 py-2 bg-transparent border-b border-[#9D2E57]/18 focus:border-[#C84B70] text-base sm:text-sm font-mono text-[#24141D] placeholder:text-[#886F7E] focus:outline-none transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Clear search"
                className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 text-[#886F7E] hover:text-[#24141D] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Inline Hairline Status Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[#9D2E57]/[0.12] sm:border-b-0">
            {STATUS_FILTERS.map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`relative shrink-0 px-3 py-2 text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                    active ? "text-[#24141D] font-semibold" : "text-[#886F7E] hover:text-[#4F3B47]"
                  }`}
                >
                  <span>{st}</span>
                  {active && (
                    <motion.span
                      layoutId="assetsStatusFilterUnderline"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#C84B70]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="text-[11px] sm:text-xs font-mono text-[#886F7E] tabular-nums shrink-0">
          {totalCount === 0
            ? "0 results"
            : `Showing ${rangeStart}–${rangeEnd} of ${totalCount}${
                isFiltered && serverTotal > totalCount ? ` (${serverTotal} total)` : ""
              }`}
        </div>
      </div>

      {/* Assets Directory: Open Mobile Tappable List (< md) + Full-Width Hairline Table (md+) */}
      {visibleItems.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No assets match your filters"
          description="Clear the search input or run a Swarm Tick to harvest and fingerprint in-scope domains."
        />
      ) : (
        <div>
          {/* Mobile (< md): Clean Hairline-Separated Tappable Rows */}
          <StaggerList className="md:hidden border-t border-[#9D2E57]/[0.12]">
            {visibleItems.map((asset) => {
              const techs = asset.technologies || asset.tech_stack || [];
              const hasDrift =
                Array.isArray(asset.surface_changes || asset.changes_detected) &&
                (asset.surface_changes || asset.changes_detected).length > 0;
              return (
                <EditorialRow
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
                  className="py-4 px-2 cursor-pointer space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-[#24141D] truncate">
                          {asset.domain}
                        </span>
                        {asset.is_new && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FCECF1] border border-[#F5C6D6] text-[#C2416B] text-[9px] font-mono shrink-0">
                            NEW
                          </span>
                        )}
                        {hasDrift && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F3EEFD] border border-[#DACDF8] text-[#7B4EC9] text-[9px] font-mono shrink-0">
                            DRIFT
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-[#886F7E] truncate mt-0.5">
                        {asset.program_id || "—"}
                      </p>
                    </div>

                    <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                      <CopyButton compact text={asset.domain} label="Copy" />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <HttpStatusPill code={asset.http_status} status={asset.status} />
                    <StatusBadge value={asset.status} />
                    {techs.slice(0, 3).map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-full border border-[#C7DDF6] bg-[#EBF3FC] text-[#2668A8] font-mono text-[10px]"
                      >
                        {t}
                      </span>
                    ))}
                    {techs.length > 3 && (
                      <span className="px-1.5 py-0.5 text-[#886F7E] font-mono text-[10px]">
                        +{techs.length - 3}
                      </span>
                    )}
                  </div>
                </EditorialRow>
              );
            })}
          </StaggerList>

          {/* Desktop / Tablet (md+): Open Full-Width Hairline Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#9D2E57]/[0.12] text-[10px] font-mono uppercase tracking-[0.16em] text-[#886F7E]">
                  <th className="py-3 pr-4 pl-2 font-medium">Domain</th>
                  <th className="py-3 px-3 font-medium">Program</th>
                  <th className="py-3 px-3 font-medium">Status</th>
                  <th className="py-3 px-3 font-medium">HTTP</th>
                  <th className="py-3 px-3 font-medium">Technologies</th>
                  <th className="py-3 px-3 font-medium">Source</th>
                  <th className="py-3 pl-3 pr-2 text-right font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#9D2E57]/[0.12] border-b border-[#9D2E57]/[0.12] text-sm">
                {visibleItems.map((asset, idx) => {
                  const techs = asset.technologies || asset.tech_stack || [];
                  const isSelected =
                    (selectedAsset?.id || selectedAsset?.domain) === (asset.id || asset.domain);
                  const hasUpdatedTs = Boolean(asset.updated_at || asset.last_inspected_at);

                  return (
                    <motion.tr
                      key={asset.id || asset.domain}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: Math.min(idx * 0.02, 0.14) }}
                      onClick={() => setSelectedAsset(asset)}
                      className={`group cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-[#C84B70]/10"
                          : "hover:bg-[#C84B70]/[0.04]"
                      }`}
                    >
                      <td className="py-3.5 pr-4 pl-2 font-mono text-xs text-[#24141D] font-medium">
                        <div className="flex items-center gap-2">
                          <span className="truncate max-w-[280px] group-hover:text-[#C84B70] transition-colors">
                            {asset.domain}
                          </span>
                          {asset.is_new && (
                            <span className="px-1.5 py-0.5 rounded bg-[#FCECF1] border border-[#F5C6D6] text-[#C2416B] text-[10px] font-mono">
                              NEW
                            </span>
                          )}
                        </div>
                        {(asset.page_title || asset.title) && (
                          <div className="text-[11px] text-[#886F7E] font-sans truncate max-w-[280px] mt-0.5">
                            {asset.page_title || asset.title}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs text-[#4F3B47]">
                        {asset.program_id}
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusBadge value={asset.status} />
                      </td>
                      <td className="py-3.5 px-3">
                        <HttpStatusPill code={asset.http_status} status={asset.status} />
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex flex-wrap gap-1 max-w-[220px]">
                          {techs.length === 0 ? (
                            <span className="text-xs font-mono text-[#886F7E]/70">—</span>
                          ) : (
                            techs.slice(0, 3).map((t) => (
                              <span
                                key={t}
                                className="px-2 py-0.5 rounded-full border border-[#C7DDF6] bg-[#EBF3FC] text-[#2668A8] font-mono text-[10px]"
                              >
                                {t}
                              </span>
                            ))
                          )}
                          {techs.length > 3 && (
                            <span className="px-1.5 py-0.5 text-[#886F7E] font-mono text-[10px]">
                              +{techs.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <StatusBadge value={asset.source || "unknown"} />
                      </td>
                      <td className="py-3.5 pl-3 pr-2 text-right font-mono text-[11px] text-[#886F7E] tabular-nums">
                        {hasUpdatedTs ? (
                          formatTimestamp(asset.updated_at || asset.last_inspected_at)
                        ) : (
                          <span className="text-[#886F7E]/80">Pending</span>
                        )}
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Unified Hairline Pagination Footer */}
          <div className="pt-4 border-t border-[#9D2E57]/[0.12] flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-mono text-[#886F7E] tabular-nums">
              Showing {rangeStart}–{rangeEnd} of {totalCount} · Page {currentPage} of {totalPages}
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1 || loading}
                onClick={() => handlePageSelect(currentPage - 1)}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-[#4F3B47] hover:text-[#24141D] border-b border-transparent hover:border-[#C84B70] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>

              {Array.from({ length: totalPages }).map((_, idx) => {
                const pNum = idx + 1;
                if (
                  totalPages > 7 &&
                  Math.abs(pNum - currentPage) > 1 &&
                  pNum !== 1 &&
                  pNum !== totalPages
                ) {
                  return null;
                }
                return (
                  <button
                    key={pNum}
                    type="button"
                    disabled={loading}
                    onClick={() => handlePageSelect(pNum)}
                    className={`min-w-[30px] min-h-[34px] px-2 text-xs font-mono tabular-nums cursor-pointer transition-colors border-b-2 ${
                      pNum === currentPage
                        ? "border-[#C84B70] text-[#24141D] font-semibold"
                        : "border-transparent text-[#886F7E] hover:text-[#24141D]"
                    }`}
                  >
                    {pNum}
                  </button>
                );
              })}

              <button
                type="button"
                disabled={currentPage >= totalPages || loading}
                onClick={() => handlePageSelect(currentPage + 1)}
                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-[#4F3B47] hover:text-[#24141D] border-b border-transparent hover:border-[#C84B70] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Responsive Asset Inspector: Slide-Up Bottom Sheet (< md), Right Drawer (md+) */}
      <AnimatePresence>
        {selectedAsset && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-end md:items-stretch justify-center md:justify-end bg-[#24141D]/25 backdrop-blur-sm"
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
              className="w-full md:max-w-xl bg-[#FFFAFB]/95 backdrop-blur-2xl border-t md:border-t-0 md:border-l border-[#9D2E57]/[0.14] rounded-t-3xl md:rounded-none max-h-[85dvh] md:max-h-none md:h-dvh overflow-y-auto p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-6 shadow-[0_24px_70px_-14px_rgba(36,20,29,0.18)]"
            >
              <div className="w-10 h-1 rounded-full bg-[#9D2E57]/20 mx-auto -mt-1 md:hidden" />

              <div className="flex items-start justify-between gap-4 border-b border-[#9D2E57]/[0.12] pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <StatusBadge value={selectedAsset.status} />
                    <HttpStatusPill code={selectedAsset.http_status} status={selectedAsset.status} />
                    <StatusBadge value={selectedAsset.source || "unknown"} />
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-mono text-sm sm:text-base font-bold text-[#24141D] break-all">
                      {selectedAsset.domain}
                    </h3>
                    <CopyButton compact text={selectedAsset.domain} label="Copy" />
                  </div>
                  <p className="text-xs text-[#886F7E] font-mono mt-1">
                    Program: {selectedAsset.program_id}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedAsset(null)}
                  className="p-2 rounded-xl text-[#886F7E] hover:text-[#24141D] hover:bg-[#F8ECF0] cursor-pointer shrink-0"
                  aria-label="Close detail drawer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {(() => {
                const selectedTechs = selectedAsset.technologies || selectedAsset.tech_stack || [];
                const selectedHeaders = selectedAsset.security_headers || selectedAsset.headers || {};
                const selectedTitle = selectedAsset.page_title || selectedAsset.title;
                const selectedServer = selectedAsset.server_header || selectedHeaders.server;
                const selectedWayback = selectedAsset.wayback_urls || selectedAsset.archived_sample_paths || [];
                const selectedChanges = selectedAsset.surface_changes || selectedAsset.change_events || selectedAsset.changes_detected || [];
                const cnameChain = Array.isArray(selectedAsset.dns_cname_chain) ? selectedAsset.dns_cname_chain : [];
                const dnsStatus = selectedAsset.dns_status;
                const corsProbe = selectedAsset.cors_probe && typeof selectedAsset.cors_probe === "object" ? selectedAsset.cors_probe : null;
                const postureNotes = Array.isArray(selectedAsset.posture_notes) ? selectedAsset.posture_notes : [];
                const corsArbitraryRisk = Boolean(corsProbe?.arbitrary_origin_reflected && corsProbe?.arbitrary_origin_credentials);
                const corsNullRisk = Boolean(corsProbe?.null_origin_reflected && corsProbe?.null_origin_credentials);

                return (
              <motion.div
                variants={drawerSectionsVariants}
                initial="hidden"
                animate="visible"
                className="space-y-6"
              >
                <motion.div
                  variants={drawerItemVariants}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border-b border-[#9D2E57]/[0.12] pb-4"
                >
                  <div>
                    <span className="text-[#886F7E] block mb-1 font-mono uppercase text-[10px]">
                      Page Title
                    </span>
                    <span className="text-[#24141D] font-medium break-words">
                      {selectedTitle || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#886F7E] block mb-1 font-mono uppercase text-[10px]">
                      Server Header
                    </span>
                    <span className="text-[#24141D] font-mono break-words">
                      {selectedServer || "—"}
                    </span>
                  </div>
                </motion.div>

                {cnameChain.length > 0 && (
                  <motion.div variants={drawerItemVariants} className="space-y-2 border-b border-[#9D2E57]/[0.12] pb-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-mono uppercase tracking-wider text-[#4F3B47] flex items-center gap-1.5">
                        <GitBranch className="w-3.5 h-3.5 text-[#7B4EC9]" />
                        CNAME Chain ({cnameChain.length})
                      </h4>
                      {dnsStatus !== null && dnsStatus !== undefined && (
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-mono ${
                            dnsStatus === 3
                              ? "border-[#F3C4CF] bg-[#FCEBEF] text-[#B8324F] font-semibold"
                              : "border-[#BBE6D4] bg-[#E8F8F1] text-[#197B58]"
                          }`}
                        >
                          {dnsStatus === 3 ? "NXDOMAIN (Status 3)" : `DNS Status ${dnsStatus}`}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {cnameChain.map((hop, idx) => (
                        <div
                          key={`${hop}-${idx}`}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#F9EFF2] border border-[#EBD5DD] text-[11px] font-mono text-[#24141D]"
                        >
                          <span className="truncate">
                            <span className="text-[#886F7E] mr-2">#{idx + 1}</span>
                            {hop}
                          </span>
                          <CopyButton compact text={hop} label="Copy" />
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}

                {corsProbe && (
                  <motion.div variants={drawerItemVariants} className="space-y-2 border-b border-[#9D2E57]/[0.12] pb-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-mono uppercase tracking-wider text-[#4F3B47] flex items-center gap-1.5">
                        {corsArbitraryRisk || corsNullRisk ? (
                          <ShieldAlert className="w-3.5 h-3.5 text-[#B8324F]" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-[#197B58]" />
                        )}
                        CORS Probe Status
                      </h4>
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-semibold ${
                          corsArbitraryRisk
                            ? "border-[#F3C4CF] bg-[#FCEBEF] text-[#B8324F]"
                            : corsNullRisk
                            ? "border-[#F5D9A6] bg-[#FEF5E7] text-[#A86416]"
                            : "border-[#BBE6D4] bg-[#E8F8F1] text-[#197B58]"
                        }`}
                      >
                        {corsArbitraryRisk
                          ? "Credentialed Origin Reflection"
                          : corsNullRisk
                          ? "Credentialed Null Origin"
                          : "Safe / Not Reflected"}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F9EFF2] border border-[#EBD5DD] text-[11px] font-mono text-[#4F3B47] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#886F7E]">Tested Origin</span>
                        <span className="text-[#24141D] truncate">{corsProbe.tested_origin || "—"}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#886F7E]">ACAO / ACAC</span>
                        <span className="text-[#24141D] truncate">
                          {corsProbe.acao || "—"} · credentials={String(Boolean(corsProbe.acac))}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}

                <motion.div variants={drawerItemVariants}>
                  <h4 className="text-xs font-mono uppercase tracking-wider text-[#4F3B47] mb-2 flex items-center gap-1.5">
                    <Radar className="w-3.5 h-3.5 text-[#2668A8]" />
                    Detected Technologies ({selectedTechs.length})
                  </h4>
                  {selectedTechs.length === 0 ? (
                    <p className="text-xs font-mono text-[#886F7E]">No technologies fingerprinted.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedTechs.map((tech) => (
                        <span
                          key={tech}
                          className="px-2.5 py-1 rounded-full border border-[#C7DDF6] bg-[#EBF3FC] text-[#2668A8] font-mono text-xs"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}
                </motion.div>

                <motion.div variants={drawerItemVariants}>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-mono uppercase tracking-wider text-[#4F3B47]">
                      Security &amp; HTTP Headers
                    </h4>
                    <CopyButton
                      compact
                      text={JSON.stringify(selectedHeaders, null, 2)}
                      label="Copy Headers"
                    />
                  </div>
                  <pre className="p-3.5 rounded-r-xl border border-[#EBD5DD] border-l-2 border-l-[#C84B70]/50 bg-[#F9EFF2] text-[11px] font-mono text-[#2C1925] overflow-x-auto max-w-full leading-relaxed">
                    {JSON.stringify(selectedHeaders, null, 2)}
                  </pre>
                </motion.div>

                {postureNotes.length > 0 && (
                  <motion.div variants={drawerItemVariants} className="border-y border-[#9D2E57]/[0.12] py-2">
                    <button
                      type="button"
                      onClick={() => setPostureNotesOpen((prev) => !prev)}
                      className="w-full py-1.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                    >
                      <span className="text-xs font-mono uppercase tracking-wider text-[#4F3B47] flex items-center gap-2">
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            postureNotesOpen ? "rotate-180 text-[#C84B70]" : "text-[#886F7E]"
                          }`}
                        />
                        <span>Posture Notes ({postureNotes.length})</span>
                      </span>
                      <span className="text-[10px] font-mono text-[#886F7E]">Quiet header hygiene</span>
                    </button>
                    <SmoothAccordion open={postureNotesOpen}>
                      <div className="pt-2 pb-1 space-y-1.5">
                        {postureNotes.map((note, idx) => (
                          <div
                            key={`${note?.type || idx}-${idx}`}
                            className="px-3 py-1.5 rounded-lg bg-[#F9EFF2] border border-[#EBD5DD] text-[11px] font-mono text-[#4F3B47] flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{note?.title || note?.type || String(note)}</span>
                            {note?.missing_header && (
                              <span className="text-[10px] text-[#886F7E] shrink-0">
                                {note.missing_header}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </SmoothAccordion>
                  </motion.div>
                )}

                <motion.div variants={drawerItemVariants}>
                  <h4 className="text-xs font-mono uppercase tracking-wider text-[#4F3B47] mb-2 flex items-center gap-1.5">
                    <Archive className="w-3.5 h-3.5 text-[#A86416]" />
                    Wayback Historical Endpoints ({selectedWayback.length})
                  </h4>
                  {selectedWayback.length === 0 ? (
                    <p className="text-xs font-mono text-[#886F7E]">
                      No Wayback URLs harvested for this asset yet.
                    </p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto border-t border-[#9D2E57]/[0.12] divide-y divide-[#9D2E57]/[0.12]">
                      {selectedWayback.map((url) => {
                        const safeHref = safeExternalUrl(url);
                        return (
                          <div
                            key={url}
                            className="py-2 flex items-center justify-between gap-2 text-[11px] font-mono text-[#4F3B47]"
                          >
                            <span className="truncate">{url}</span>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="text-[#C84B70] hover:text-[#24141D] shrink-0"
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
                  <h4 className="text-xs font-mono uppercase tracking-wider text-[#4F3B47] mb-2 flex items-center gap-1.5">
                    <GitCompareArrows className="w-3.5 h-3.5 text-[#B8324F]" />
                    Surface Diff Changes ({selectedChanges.length})
                  </h4>
                  {selectedChanges.length === 0 ? (
                    <p className="text-xs font-mono text-[#886F7E]">
                      No surface mutations recorded across snapshots.
                    </p>
                  ) : (
                    <pre className="p-3.5 rounded-r-xl border border-[#F3C4CF] border-l-2 border-l-[#B8324F]/60 bg-[#FCEBEF]/55 text-[11px] font-mono text-[#2C1925] overflow-x-auto max-w-full leading-relaxed">
                      {JSON.stringify(selectedChanges, null, 2)}
                    </pre>
                  )}
                </motion.div>
              </motion.div>
                );
              })()}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
