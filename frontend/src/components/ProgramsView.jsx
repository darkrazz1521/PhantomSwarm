import React, { useMemo, useState } from "react";
import { ExternalLink, Layers, Search } from "lucide-react";
import { EmptyState, ErrorBanner, LoadingState, formatTimestamp } from "./ui";

function safeExternalUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null;
}

export default function ProgramsView({ data, loading, error, onRetry, onOpenKeyModal }) {
  const [searchTerm, setSearchTerm] = useState("");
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

  if (loading && !data) {
    return <LoadingState label="Loading tracked bug bounty programs..." />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onOpenKeyModal={onOpenKeyModal} onRetry={onRetry} />

      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0D131C] border border-[#1E293B] rounded-xl p-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search programs by name, handle, or platform..."
            className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#070A0F] border border-[#1E293B] text-sm font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/60"
          />
        </div>
        <span className="text-xs font-mono text-slate-500">
          {data?.total ?? filtered.length} tracked programs
        </span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No bug bounty programs tracked"
          description="Trigger a Swarm Tick to ingest public HackerOne and Bugcrowd programs."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((prog) => {
            const isHackerOne = String(prog.platform || "").toLowerCase() === "hackerone";
            const safeUrl = safeExternalUrl(prog.url);
            const domains = prog.in_scope_domains || [];

            return (
              <div
                key={prog.id || prog.program_id}
                className="bg-[#0D131C] border border-[#1E293B] rounded-xl p-4 flex flex-col justify-between gap-3 hover:border-slate-700 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase tracking-wider ${
                        isHackerOne
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                          : "bg-amber-500/10 border-amber-500/30 text-amber-400"
                      }`}
                    >
                      {prog.platform}
                    </span>

                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${
                        prog.offers_bounties
                          ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300"
                          : "bg-slate-800/70 border-slate-700 text-slate-400"
                      }`}
                    >
                      {prog.offers_bounties ? "Paid Bounty" : "VDP"}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-100 truncate">
                        {prog.name || prog.handle}
                      </h3>
                      <p className="text-xs font-mono text-slate-500 truncate">
                        {prog.program_id}
                      </p>
                    </div>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg border border-[#1E293B] bg-[#070A0F] text-slate-400 hover:text-cyan-300 shrink-0"
                        title="Open public bounty brief"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {domains.slice(0, 4).map((d) => (
                      <span
                        key={d}
                        className="px-1.5 py-0.5 rounded bg-[#070A0F] border border-[#1E293B] text-[11px] font-mono text-slate-300"
                      >
                        {d}
                      </span>
                    ))}
                    {domains.length > 4 && (
                      <span className="px-1.5 py-0.5 text-[11px] font-mono text-slate-500">
                        +{domains.length - 4} more
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#1E293B] flex items-center justify-between text-xs font-mono text-slate-400">
                  <span>
                    <strong className="text-cyan-300">{prog.domain_count ?? domains.length}</strong>{" "}
                    in-scope roots
                  </span>
                  <span className="text-slate-500">
                    {prog.out_of_scope_count ?? 0} excluded · {formatTimestamp(prog.updated_at)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
