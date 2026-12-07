import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, ExternalLink, Layers, Search, X } from "lucide-react";
import {
  EditorialRow,
  EmptyState,
  ErrorBanner,
  SkeletonLoader,
  StaggerList,
  formatTimestamp,
} from "./ui";

const ITEMS_PER_PAGE = 12;
const PROGRAM_FILTERS = [
  { id: "all", label: "All" },
  { id: "with_scope", label: "With Scope" },
  { id: "bounty", label: "Bounty" },
  { id: "vdp", label: "VDP" },
];

function safeExternalUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null;
}

export default function ProgramsView({ data, loading, error, onRetry }) {
  const [searchTerm, setSearchTerm] = useState("");
  const [programFilter, setProgramFilter] = useState("all");
  const [expandedDomains, setExpandedDomains] = useState({});
  const [clientPage, setClientPage] = useState(1);
  const items = data?.items || [];

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((p) => {
      const domainCount = p.domain_count ?? (p.in_scope_domains || []).length;
      if (programFilter === "with_scope" && domainCount <= 0) return false;
      if (programFilter === "bounty" && p.offers_bounties === false) return false;
      if (programFilter === "vdp" && p.offers_bounties !== false) return false;
      if (!q) return true;
      return (
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.handle || "").toLowerCase().includes(q) ||
        String(p.platform || "").toLowerCase().includes(q)
      );
    });
  }, [items, searchTerm, programFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(clientPage, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filtered.slice(start, start + ITEMS_PER_PAGE);
  }, [filtered, safePage]);

  useEffect(() => {
    setClientPage(1);
  }, [searchTerm, programFilter]);

  const toggleDomains = (key) => {
    setExpandedDomains((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (loading && !data) {
    return <SkeletonLoader variant="cards" />;
  }

  return (
    <div className="space-y-6 pb-8">
      <ErrorBanner error={error} onRetry={onRetry} />

      {/* Borderless Hairline Search, Quick Filters & Readout */}
      <div className="border-b border-white/[0.07] pb-3.5 space-y-3 lg:space-y-0 lg:flex lg:items-center lg:justify-between lg:gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-1 min-w-0">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="w-4 h-4 text-rose-300/60 absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search programs by name, handle, or platform..."
              className="w-full pl-6 pr-8 py-2 bg-transparent border-b border-white/[0.14] focus:border-rose-400 text-base sm:text-sm font-mono text-rose-50 placeholder:text-rose-200/35 focus:outline-none transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                aria-label="Clear program search"
                className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 text-rose-200/55 hover:text-rose-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-white/[0.06] sm:border-b-0">
            {PROGRAM_FILTERS.map((flt) => {
              const active = programFilter === flt.id;
              return (
                <button
                  key={flt.id}
                  type="button"
                  onClick={() => setProgramFilter(flt.id)}
                  className={`relative shrink-0 px-3 py-2 text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                    active ? "text-rose-50 font-semibold" : "text-rose-200/50 hover:text-rose-100"
                  }`}
                >
                  <span>{flt.label}</span>
                  {active && (
                    <motion.span
                      layoutId="programsFilterUnderline"
                      transition={{ type: "spring", stiffness: 450, damping: 32 }}
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-rose-400 via-purple-400 to-sky-400 shadow-[0_0_10px_rgba(251,113,133,0.65)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <span className="text-[11px] sm:text-xs font-mono text-rose-200/55 tabular-nums shrink-0">
          Showing {paginated.length} of {filtered.length}
          {data?.total && data.total !== filtered.length ? ` (${data.total} total)` : ""}
        </span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No bug bounty programs match"
          description="Adjust your filter tabs or run a Swarm Tick so Squad 1 ingests programs with in-scope domains."
        />
      ) : (
        <div>
          {/* Open Hairline-Divided Editorial Directory */}
          <StaggerList className="border-t border-white/[0.07]">
            {paginated.map((prog) => {
              const progKey = prog.id || prog._id || prog.handle || prog.name;
              const domains = prog.in_scope_domains || [];
              const domainCount = prog.domain_count ?? domains.length;
              const domainPct = Math.min(100, Math.max(8, domainCount * 8));
              const safeUrl = safeExternalUrl(prog.program_url || prog.url);
              const isHackerOne = String(prog.platform || "").toLowerCase().includes("hacker");
              const bountyLabel =
                prog.max_severity ||
                prog.bounty_range ||
                (prog.offers_bounties === false ? "VDP" : "Bounty");
              const showAllDomains = Boolean(expandedDomains[progKey]);
              const visibleDomains = showAllDomains ? domains : domains.slice(0, 4);

              return (
                <EditorialRow
                  key={progKey}
                  className="py-4 px-2 sm:px-3 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  {/* Platform Tag + Name / Handle + Link (no clipping on link) */}
                  <div className="flex items-start gap-3 lg:w-[32%] min-w-0">
                    <span
                      className={`mt-0.5 px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase tracking-wider shrink-0 ${
                        isHackerOne
                          ? "border-rose-400/35 bg-rose-500/10 text-rose-300"
                          : "border-purple-400/35 bg-purple-500/10 text-purple-300"
                      }`}
                    >
                      {prog.platform || "program"}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="inline-flex items-center gap-1.5 max-w-full">
                        <h3 className="font-display text-sm sm:text-base font-semibold text-rose-50 truncate">
                          {prog.name || prog.handle}
                        </h3>
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-rose-200/55 hover:text-rose-200 transition-colors shrink-0 p-0.5"
                            title="Open program scope"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-rose-200/50 truncate mt-0.5">
                        {prog.handle}
                      </p>
                    </div>
                  </div>

                  {/* Scope Domain Preview (Inline Expandable Pills) */}
                  <div className="flex-1 min-w-0">
                    {domains.length === 0 ? (
                      <span className="text-xs font-mono text-rose-200/35">
                        {domainCount > 0 ? `${domainCount} scope targets synced` : "No root domains"}
                      </span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {visibleDomains.map((dom) => (
                          <span
                            key={dom}
                            className="px-2 py-0.5 rounded-full bg-white/[0.03] border border-white/[0.08] font-mono text-[11px] text-sky-300 break-words"
                          >
                            {dom}
                          </span>
                        ))}
                        {domains.length > 4 && (
                          <button
                            type="button"
                            onClick={() => toggleDomains(progKey)}
                            className="px-2 py-0.5 rounded-full border border-rose-300/25 hover:border-rose-300/50 bg-rose-500/[0.06] text-[11px] font-mono text-rose-200/80 hover:text-white transition-colors tabular-nums cursor-pointer"
                          >
                            {showAllDomains ? "Show less" : `+${domains.length - 4} more`}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bounty Status + Wide Scope Meter + Timestamp */}
                  <div className="flex items-center justify-between lg:justify-end gap-5 lg:shrink-0">
                    <span className="text-xs font-mono text-emerald-300/90 shrink-0">
                      {bountyLabel}
                    </span>

                    <div className="w-20 space-y-1 shrink-0">
                      <div className="flex items-center justify-between text-[10px] font-mono text-rose-200/60 tabular-nums">
                        <span>Scope</span>
                        <span className="text-rose-50 font-semibold">{domainCount}</span>
                      </div>
                      <div className="h-[2px] w-full bg-white/[0.07] overflow-hidden rounded-full">
                        <div
                          className="h-full bg-gradient-to-r from-rose-400 via-purple-400 to-sky-400"
                          style={{ width: `${domainPct}%` }}
                        />
                      </div>
                    </div>

                    <span className="hidden sm:inline text-[11px] font-mono text-rose-200/45 tabular-nums shrink-0">
                      {formatTimestamp(prog.updated_at || prog.created_at)}
                    </span>
                  </div>
                </EditorialRow>
              );
            })}
          </StaggerList>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.07]">
              <span className="text-xs font-mono text-rose-200/50 tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-rose-100 hover:text-white disabled:opacity-35 cursor-pointer"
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
