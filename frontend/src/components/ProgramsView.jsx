import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Layers, Search } from "lucide-react";
import {
  EmptyState,
  ErrorBanner,
  MirrorGlassCard,
  SkeletonLoader,
  formatTimestamp,
} from "./ui";

const ITEMS_PER_PAGE = 12;

function safeExternalUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null;
}

export default function ProgramsView({ data, loading, error, onRetry }) {
  const [searchTerm, setSearchTerm] = useState("");
  const [clientPage, setClientPage] = useState(1);
  const items = data?.items || [];

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (p) =>
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.handle || "").toLowerCase().includes(q) ||
        String(p.platform || "").toLowerCase().includes(q),
    );
  }, [items, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(clientPage, totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filtered.slice(start, start + ITEMS_PER_PAGE);
  }, [filtered, safePage]);

  useEffect(() => {
    setClientPage(1);
  }, [searchTerm]);

  if (loading && !data) {
    return <SkeletonLoader variant="cards" />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onRetry={onRetry} />

      <MirrorGlassCard disableTilt className="p-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="w-4 h-4 text-rose-300/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search programs by name, handle, or platform..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#07040C]/85 border border-rose-200/15 text-base sm:text-sm font-mono text-rose-50 placeholder:text-rose-200/40 focus:outline-none focus:border-rose-400/65 transition-all"
            />
          </div>
          <span className="text-[11px] sm:text-xs font-mono text-rose-200/60 tabular-nums shrink-0">
            Showing {paginated.length} of {filtered.length} ({data?.total ?? filtered.length} total)
          </span>
        </div>
      </MirrorGlassCard>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No bug bounty programs tracked"
          description="Run a Swarm Tick so Squad 1 ingests programs with in-scope domains."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {paginated.map((prog) => {
              const domains = prog.in_scope_domains || [];
              const safeUrl = safeExternalUrl(prog.program_url || prog.url);
              const isHackerOne = String(prog.platform || "").toLowerCase().includes("hacker");
              return (
                <MirrorGlassCard
                  key={prog.id || prog._id || prog.handle || prog.name}
                  className="p-4 sm:p-5 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-mono uppercase tracking-wider ${
                          isHackerOne
                            ? "border-rose-400/35 bg-rose-500/12 text-rose-300"
                            : "border-purple-400/35 bg-purple-500/12 text-purple-300"
                        }`}
                      >
                        {prog.platform || "program"}
                      </span>
                      {safeUrl && (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="p-1 text-rose-200/50 hover:text-rose-200 transition-colors"
                          title="Open program page"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-rose-50 break-words">
                      {prog.name || prog.handle}
                    </h3>
                    <p className="text-xs font-mono text-rose-200/55 mt-0.5 truncate">
                      {prog.handle}
                    </p>

                    <div className="mt-4">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-rose-200/60 block mb-1.5 tabular-nums">
                        In-Scope Domains ({domains.length})
                      </span>
                      {domains.length === 0 ? (
                        <span className="text-xs font-mono text-rose-200/40">No root domains</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {domains.slice(0, 6).map((dom) => (
                            <span
                              key={dom}
                              className="px-2 py-0.5 rounded-md bg-[#07040C]/85 border border-rose-200/15 font-mono text-[11px] text-sky-300 break-all"
                            >
                              {dom}
                            </span>
                          ))}
                          {domains.length > 6 && (
                            <span className="px-2 py-0.5 rounded-md bg-white/[0.04] font-mono text-[11px] text-rose-200/60 tabular-nums">
                              +{domains.length - 6} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-rose-200/10 flex items-center justify-between gap-2 text-[11px] font-mono text-rose-200/50 tabular-nums">
                    <span className="truncate">{prog.max_severity || prog.bounty_range || "Active Scope"}</span>
                    <span className="shrink-0">Synced {formatTimestamp(prog.updated_at || prog.created_at)}</span>
                  </div>
                </MirrorGlassCard>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#120B1C]/75 border border-rose-200/15">
              <span className="text-xs font-mono text-rose-200/60 tabular-nums">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                  className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200/15 bg-[#07040C]/85 text-xs font-mono text-rose-100 hover:bg-[#191026] disabled:opacity-40 cursor-pointer"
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
                      className={`min-w-[36px] min-h-[38px] px-2 rounded-xl text-xs font-mono tabular-nums border cursor-pointer ${
                        pNum === safePage
                          ? "bg-gradient-to-r from-rose-500/30 to-purple-500/30 border-rose-400/50 text-white font-semibold"
                          : "bg-[#07040C]/80 border-rose-200/12 text-rose-200/70 hover:text-white"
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
                  className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200/15 bg-[#07040C]/85 text-xs font-mono text-rose-100 hover:bg-[#191026] disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
