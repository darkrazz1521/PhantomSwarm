import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  BrainCircuit,
  Building2,
  CornerDownLeft,
  Cpu,
  FileText,
  Globe,
  Home,
  LogOut,
  Maximize2,
  Play,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { formatAgentTitle } from "./ui";

const TAB_ENTRIES = [
  { id: "brain", label: "Neural Brain", subtitle: "16-Agent Living Synapse Graph", icon: BrainCircuit },
  { id: "overview", label: "Command Center", subtitle: "KPI Strip, Hot Targets & Matrix", icon: Activity },
  { id: "assets", label: "Assets & Inventory", subtitle: "Passive Domains & HTTP Fingerprints", icon: Globe },
  { id: "findings", label: "Triage Queue", subtitle: "CVSS Scored Issues & Review", icon: ShieldAlert },
  { id: "reports", label: "Report Studio", subtitle: "HackerOne / Bugcrowd Markdown", icon: FileText },
  { id: "programs", label: "Programs", subtitle: "Monitored Bounty Scopes", icon: Building2 },
];

export default function CommandPalette({
  open,
  onClose,
  agentsData,
  assetsData,
  programsData,
  cinemaMode,
  onNavigateTab,
  onInspectAgent,
  onGoHome,
  onRunTick,
  onToggleCinemaMode,
  onLogout,
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      const id = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];

    // 1. Quick Actions
    const actions = [
      {
        key: "act-tick",
        category: "Action",
        label: "Run Swarm Tick",
        subtitle: "Cascade all enabled agents across 4 squads",
        icon: Play,
        run: () => onRunTick(),
      },
      {
        key: "act-cinema",
        category: "Action",
        label: cinemaMode ? "Exit Cinema Mode" : "Enter Zen Cinema Mode",
        subtitle: "Distraction-free Neural Brain fullscreen canvas",
        icon: Maximize2,
        run: () => onToggleCinemaMode(),
      },
      {
        key: "act-home",
        category: "Navigation",
        label: "Open Chrysalis Home Page",
        subtitle: "View public landing showcase & architecture",
        icon: Home,
        run: () => onGoHome(),
      },
      {
        key: "act-logout",
        category: "Session",
        label: "Sign Out Operator Session",
        subtitle: "Revoke local token and lock dashboard",
        icon: LogOut,
        run: () => onLogout(),
      },
    ];

    actions.forEach((act) => {
      if (!q || act.label.toLowerCase().includes(q) || act.subtitle.toLowerCase().includes(q)) {
        list.push(act);
      }
    });

    // 2. Navigation Tabs
    TAB_ENTRIES.forEach((tab) => {
      if (!q || tab.label.toLowerCase().includes(q) || tab.subtitle.toLowerCase().includes(q)) {
        list.push({
          key: `tab-${tab.id}`,
          category: "View",
          label: tab.label,
          subtitle: tab.subtitle,
          icon: tab.icon,
          run: () => onNavigateTab(tab.id),
        });
      }
    });

    // 3. 16 Agents
    const squads = agentsData?.squads || {};
    ["squad_1", "squad_2", "squad_3", "squad_4"].forEach((sqKey) => {
      const arr = Array.isArray(squads[sqKey]) ? squads[sqKey] : [];
      arr.forEach((agent) => {
        const pretty = formatAgentTitle(agent.name);
        if (
          !q ||
          pretty.toLowerCase().includes(q) ||
          agent.name.toLowerCase().includes(q) ||
          sqKey.toLowerCase().includes(q)
        ) {
          list.push({
            key: `agent-${agent.name}`,
            category: "Agent",
            label: pretty,
            subtitle: `${sqKey.replace("_", " ").toUpperCase()} · ${agent.enabled ? "Active" : "Disabled"}`,
            icon: Cpu,
            run: () => onInspectAgent(agent.name),
          });
        }
      });
    });

    // 4. Assets (top 6 matching)
    const assets = Array.isArray(assetsData?.items) ? assetsData.items : [];
    let assetMatches = 0;
    for (const asset of assets) {
      if (assetMatches >= 6) break;
      const hay = `${asset.domain || ""} ${asset.program_id || ""}`.toLowerCase();
      if (!q || hay.includes(q)) {
        assetMatches += 1;
        list.push({
          key: `asset-${asset._id || asset.domain}`,
          category: "Asset",
          label: asset.domain || "unknown",
          subtitle: `${asset.program_id || "—"} · HTTP ${asset.http_status ?? "—"}`,
          icon: Globe,
          run: () => onNavigateTab("assets", asset.domain || ""),
        });
      }
    }

    // 5. Programs (top 4 matching)
    const programs = Array.isArray(programsData?.items) ? programsData.items : [];
    let progMatches = 0;
    for (const prog of programs) {
      if (progMatches >= 4) break;
      const hay = `${prog.name || ""} ${prog.handle || ""}`.toLowerCase();
      if (!q || hay.includes(q)) {
        progMatches += 1;
        list.push({
          key: `prog-${prog._id || prog.handle || prog.name}`,
          category: "Program",
          label: prog.name || prog.handle || "Program",
          subtitle: `${(prog.in_scope_domains || []).length} in-scope domains`,
          icon: Building2,
          run: () => onNavigateTab("programs"),
        });
      }
    }

    return list.slice(0, 18);
  }, [
    query,
    agentsData,
    assetsData,
    programsData,
    cinemaMode,
    onRunTick,
    onToggleCinemaMode,
    onGoHome,
    onLogout,
    onNavigateTab,
    onInspectAgent,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === "Enter" && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].run();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-[#07040C]/80 backdrop-blur-md flex items-start justify-center pt-16 sm:pt-24 px-4"
        >
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            className="w-full max-w-2xl rounded-2xl bg-[#120B1C]/92 backdrop-blur-2xl border border-rose-300/25 shadow-[0_24px_80px_rgba(7,4,12,0.92)] overflow-hidden"
          >
            {/* Search Input Bar */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-rose-200/12">
              <Search className="w-4 h-4 text-rose-300 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search agents, views, assets, programs, or run actions..."
                className="flex-1 bg-transparent text-sm text-rose-50 placeholder:text-rose-200/40 focus:outline-none font-mono"
              />
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-rose-200/55 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Results List */}
            <div className="max-h-96 overflow-y-auto p-2 space-y-1">
              {items.length === 0 ? (
                <div className="py-10 text-center text-xs font-mono text-rose-200/50">
                  No matching views, agents, assets, or actions.
                </div>
              ) : (
                items.map((item, idx) => {
                  const Icon = item.icon;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        item.run();
                        onClose();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                        isActive
                          ? "bg-gradient-to-r from-rose-500/20 via-purple-500/15 to-sky-400/15 border border-rose-300/30"
                          : "border border-transparent hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-[#07040C]/85 border border-rose-200/15 flex items-center justify-center shrink-0">
                          <Icon className={`w-4 h-4 ${isActive ? "text-rose-300" : "text-rose-200/65"}`} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-medium text-rose-50 truncate">
                            {item.label}
                          </p>
                          <p className="text-[11px] font-mono text-rose-200/55 truncate">
                            {item.subtitle}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2 py-0.5 rounded-md bg-[#07040C]/80 border border-rose-200/12 text-[10px] font-mono text-rose-200/65">
                          {item.category}
                        </span>
                        {isActive && <CornerDownLeft className="w-3.5 h-3.5 text-rose-300" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer Hints */}
            <div className="px-4 py-2 border-t border-rose-200/10 bg-[#07040C]/70 flex items-center justify-between text-[10px] font-mono text-rose-200/50">
              <span>↑↓ Navigate · Enter Execute</span>
              <span>ESC Close · Ctrl+K Toggle</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
