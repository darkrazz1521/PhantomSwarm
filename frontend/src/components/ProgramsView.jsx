import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ExternalLink, Layers, Search } from "lucide-react";
import {
  EmptyState,
  ErrorBanner,
  SkeletonLoader,
  SpotlightCard,
  formatTimestamp,
} from "./ui";

function safeExternalUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : null;
}

export default function ProgramsView({ data, loading, error, onRetry }) {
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
    return <SkeletonLoader variant="cards" />;
  }

  return (
    <div className="space-y-4">
      <ErrorBanner error={error} onRetry={onRetry} />

      <SpotlightCard className="p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search programs by name, handle, or platform..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#04060A]/90 border border-white/[0.08] text-sm font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400/70 focus:ring-2 focus:ring-cyan-500/20 transition-all"
            />
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {data?.total ?? filtered.length} tracked programs
          </span>
        </div>
      </SpotlightCard>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No bug bounty programs tracked"
          description="Trigger a Swarm Tick to ingest public HackerOne and Bugcrowd programs."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((prog, idx) => {
            const isHackerOne = String(prog.platform || "").toLowerCase() === "hackerone";
            const safeUrl = safeExternalUrl(prog.url);
            const domains = prog.in_scope_domains || [];
            const inCount = prog.domain_count ?? domains.length;
            const outCount = prog.out_of_scope_count ?? 0;
            const totalRules = inCount + outCount;
            const coveragePct = totalRules > 0 ? Math.round((inCount / totalRules) * 100) : 100;

            return (
              <SpotlightCard
                key={prog.id || prog.program_id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                whileHover={{ y: -2 }}
                transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.24) }}
                className="p-4 flex flex-col justify-between"
              >
                <div className="flex flex-col justify-between h-full gap-3">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-mono uppercase tracking-wider ${
                          isHackerOne
                            ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.14)]"
                            : "bg-amber-500/10 border-amber-500/35 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.14)]"
                        }`}
                      >
                        {prog.platform}
                      </span>

                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-mono uppercase ${
                          prog.offers_bounties
                            ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300"
                            : "bg-slate-900/80 border-white/[0.08] text-slate-400"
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
                          className="p-1.5 rounded-lg border border-white/[0.08] bg-[#04060A]/80 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/35 transition-colors shrink-0"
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
                          className="px-1.5 py-0.5 rounded-md bg-[#04060A]/90 border border-white/[0.07] text-[11px] font-mono text-slate-300"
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

                  {/* Scope Coverage Bar & Summary */}
                  <div className="space-y-2 pt-3 border-t border-white/[0.07]">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                        <span>IN-SCOPE COVERAGE</span>
                        <span className="text-cyan-300">{coveragePct}%</span>
                      </div>
                      <div className="h-1 rounded-full bg-[#04060A] overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${coveragePct}%` }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-mono text-slate-400 tabular-nums">
                      <span>
                        <strong className="text-cyan-300">{inCount}</strong> in-scope
                      </span>
                      <span className="text-slate-500">
                        {outCount} excluded · {formatTimestamp(prog.updated_at)}
                      </span>
                    </div>
                  </div>
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
