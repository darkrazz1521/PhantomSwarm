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
      if (programFilter === "bounty" && p.offers_bounties !== true) return false;
      if (programFilter === "vdp" && p.offers_bounties === true) return false;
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
      <div className="border-b border-[#9D2E57]/[0.12] pb-3.5 space-y-3 lg:space-y-0 lg:flex lg:items-center lg:justify-between lg:gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-1 min-w-0">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="w-4 h-4 text-[#C84B70] absolute left-0 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search programs by name, handle, or platform..."
              className="w-full pl-6 pr-8 py-2 bg-transparent border-b border-[#9D2E57]/18 focus:border-[#C84B70] text-base sm:text-sm font-mono text-[#24141D] placeholder:text-[#886F7E] focus:outline-none transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                aria-label="Clear program search"
                className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 text-[#886F7E] hover:text-[#24141D] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[#9D2E57]/[0.12] sm:border-b-0">
            {PROGRAM_FILTERS.map((flt) => {
              const active = programFilter === flt.id;
              return (
                <button
                  key={flt.id}
                  type="button"
                  onClick={() => setProgramFilter(flt.id)}
                  className={`relative shrink-0 px-3 py-2 text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer ${
                    active ? "text-[#24141D] font-semibold" : "text-[#886F7E] hover:text-[#4F3B47]"
                  }`}
                >
                  <span>{flt.label}</span>
                  {active && (
                    <motion.span
                      layoutId="programsFilterUnderline"
                      transition={{ type: "spring", stiffness: 450, damping: 32 }}
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#C84B70]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <span className="text-[11px] sm:text-xs font-mono text-[#886F7E] tabular-nums shrink-0">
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
          <StaggerList className="border-t border-[#9D2E57]/[0.12]">
            {paginated.map((prog) => {
              const progKey = prog.id || prog._id || prog.handle || prog.name;
              const domains = prog.in_scope_domains || [];
              const domainCount = prog.domain_count ?? domains.length;
              const domainPct = Math.min(100, Math.max(8, domainCount * 8));
              const safeUrl = safeExternalUrl(prog.program_url || prog.url);
              const isHackerOne = String(prog.platform || "").toLowerCase().includes("hacker");
              const isPaidBounty = prog.offers_bounties === true;
              const bountyLabel = isPaidBounty
                ? prog.max_severity || prog.bounty_range || "Paid"
                : "VDP";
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
                          ? "border-[#F5C6D6] bg-[#FCECF1] text-[#C2416B]"
                          : "border-[#DACDF8] bg-[#F3EEFD] text-[#7B4EC9]"
                      }`}
                    >
                      {prog.platform || "program"}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="inline-flex items-center gap-1.5 max-w-full">
                        <h3 className="font-display text-sm sm:text-base font-semibold text-[#24141D] truncate">
                          {prog.name || prog.handle}
                        </h3>
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="text-[#886F7E] hover:text-[#C84B70] transition-colors shrink-0 p-0.5"
                            title="Open program scope"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-[#886F7E] truncate mt-0.5">
                        {prog.handle}
                      </p>
                    </div>
                  </div>

                  {/* Scope Domain Preview (Inline Expandable Pills) */}
                  <div className="flex-1 min-w-0">
                    {domains.length === 0 ? (
                      <span className="text-xs font-mono text-[#886F7E]">
                        {domainCount > 0 ? `${domainCount} scope targets synced` : "No root domains"}
                      </span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {visibleDomains.map((dom) => (
                          <span
                            key={dom}
                            className="px-2 py-0.5 rounded-full bg-[#EBF3FC] border border-[#C7DDF6] font-mono text-[11px] text-[#2668A8] break-words"
                          >
                            {dom}
                          </span>
                        ))}
                        {domains.length > 4 && (
                          <button
                            type="button"
                            onClick={() => toggleDomains(progKey)}
                            className="px-2 py-0.5 rounded-full border border-[#F5C6D6] hover:border-[#C84B70]/45 bg-[#FCECF1] text-[11px] font-mono text-[#C84B70] hover:text-[#24141D] transition-colors tabular-nums cursor-pointer"
                          >
                            {showAllDomains ? "Show less" : `+${domains.length - 4} more`}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bounty Status + Wide Scope Meter + Timestamp */}
                  <div className="flex items-center justify-between lg:justify-end gap-5 lg:shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[11px] font-mono font-semibold shrink-0 ${
                        isPaidBounty
                          ? programFilter === "bounty"
                            ? "border-[#197B58] bg-[#E8F8F1] text-[#197B58] shadow-[0_2px_10px_-3px_rgba(25,123,88,0.28)]"
                            : "border-[#BBE6D4] bg-[#E8F8F1] text-[#197B58]"
                          : "border-[#9D2E57]/[0.14] bg-[#F5E7EC] text-[#886F7E]"
                      }`}
                    >
                      {bountyLabel}
                    </span>

                    <div className="w-20 space-y-1 shrink-0">
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#886F7E] tabular-nums">
                        <span>Scope</span>
                        <span className="text-[#24141D] font-semibold">{domainCount}</span>
                      </div>
                      <div className="h-[2px] w-full bg-[#9D2E57]/[0.10] overflow-hidden rounded-full">
                        <div
                          className="h-full bg-gradient-to-r from-[#C84B70] to-[#7B4EC9]"
                          style={{ width: `${domainPct}%` }}
                        />
                      </div>
                    </div>

                    <span className="hidden sm:inline text-[11px] font-mono text-[#886F7E] tabular-nums shrink-0">
                      {formatTimestamp(prog.updated_at || prog.created_at)}
                    </span>
                  </div>
                </EditorialRow>
              );
            })}
          </StaggerList>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#9D2E57]/[0.12]">
              <span className="text-xs font-mono text-[#886F7E] tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-[#4F3B47] hover:text-[#24141D] disabled:opacity-35 cursor-pointer"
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
                  disabled={safePage >= totalPages}
                  onClick={() => setClientPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono text-[#4F3B47] hover:text-[#24141D] disabled:opacity-35 cursor-pointer"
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
