import React from "react";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Bell,
  Download,
  Radar,
  ShieldCheck,
  Sparkles,
  Telescope,
} from "lucide-react";
import { AtmosphericBackdrop, ButterflyEmblem, MirrorGlassCard } from "./ui";

const SQUAD_SHOWCASE = [
  {
    id: "squad_1",
    badge: "SQUAD 01 · DISCOVERY",
    title: "Passive Scope & Subdomain Harvester",
    accentText: "text-rose-300",
    accentBorder: "border-rose-400/25",
    accentBg: "bg-rose-500/12",
    dotColor: "bg-rose-400",
    icon: Radar,
    description:
      "Continuously pulls bug bounty scopes, queries crt.sh transparency logs, HackerTarget passive DNS, and seeds high-value domain targets.",
    agents: ["ScopeHarvester", "SubdomainScout", "CTLogMonitor", "AssetSeeder"],
  },
  {
    id: "squad_2",
    badge: "SQUAD 02 · SURFACE INTEL",
    title: "Passive Fingerprinting & Diff Engine",
    accentText: "text-sky-300",
    accentBorder: "border-sky-400/25",
    accentBg: "bg-sky-400/12",
    dotColor: "bg-sky-400",
    icon: Telescope,
    description:
      "Inspects live HTTP headers, TLS metadata, Wayback historical snapshots, and stack fingerprints while detecting surface drift.",
    agents: ["HttpInspector", "TechDetector", "WaybackMiner", "SurfaceDiffer"],
  },
  {
    id: "squad_3",
    badge: "SQUAD 03 · ADVISORY & TRIAGE",
    title: "NVD Correlation & Smart Triage",
    accentText: "text-purple-300",
    accentBorder: "border-purple-400/25",
    accentBg: "bg-purple-500/12",
    dotColor: "bg-purple-400",
    icon: ShieldCheck,
    description:
      "Syncs CISA/NVD CVE feeds, correlates detected technologies, inspects passive CORS policies, and elevates high-signal exposures.",
    agents: ["NvdSyncAgent", "VulnCorrelator", "MisconfigAuditor", "TriageEvaluator"],
  },
  {
    id: "squad_4",
    badge: "SQUAD 04 · REPORTING & ALERTS",
    title: "CVSS Scoring, Reports & Telegram",
    accentText: "text-amber-300",
    accentBorder: "border-amber-400/25",
    accentBg: "bg-amber-400/12",
    dotColor: "bg-amber-400",
    icon: Bell,
    description:
      "Computes deterministic CVSS v3.1 scores, crafts developer remediation guidance, compiles Markdown bounty drafts, and dispatches alerts.",
    agents: [
      "SeverityEstimator",
      "RemediationAdvisor",
      "ReportFormatter",
      "TelegramDispatcher",
    ],
  },
];

function PrismaticButterflyHero() {
  return (
    <div className="relative w-full max-w-[430px] aspect-square mx-auto flex items-center justify-center select-none">
      {/* Iridescent ambient aura behind centerpiece */}
      <div
        className="absolute inset-4 rounded-full blur-3xl opacity-75 pointer-events-none"
        style={{
          background:
            "radial-gradient(circle at 42% 40%, rgba(244,63,94,0.34), rgba(192,132,252,0.22) 45%, rgba(56,189,248,0.16) 72%, transparent 82%)",
        }}
      />

      {/* Outer rotating orbital mirror ring */}
      <motion.svg
        viewBox="0 0 420 420"
        animate={{ rotate: 360 }}
        transition={{ duration: 54, repeat: Infinity, ease: "linear" }}
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <linearGradient id="heroOrbitalA" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FB7185" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#C084FC" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.6" />
          </linearGradient>
        </defs>
        <circle
          cx="210"
          cy="210"
          r="192"
          fill="none"
          stroke="url(#heroOrbitalA)"
          strokeWidth="1.2"
          strokeDasharray="10 14"
        />
        <circle cx="210" cy="18" r="3.5" fill="#FB7185" />
        <circle cx="210" cy="402" r="3.5" fill="#38BDF8" />
      </motion.svg>

      {/* Counter-rotating crystal facet ring */}
      <motion.svg
        viewBox="0 0 420 420"
        animate={{ rotate: -360 }}
        transition={{ duration: 38, repeat: Infinity, ease: "linear" }}
        className="absolute inset-4 w-[calc(100%-2rem)] h-[calc(100%-2rem)] pointer-events-none"
      >
        <circle
          cx="210"
          cy="210"
          r="156"
          fill="none"
          stroke="rgba(244,114,182,0.24)"
          strokeWidth="1"
          strokeDasharray="3 9"
        />
        <polygon
          points="210,36 216,48 210,60 204,48"
          fill="#C084FC"
          fillOpacity="0.7"
        />
        <polygon
          points="384,210 372,216 360,210 372,204"
          fill="#38BDF8"
          fillOpacity="0.7"
        />
        <polygon
          points="210,384 216,372 210,360 204,372"
          fill="#FB7185"
          fillOpacity="0.7"
        />
      </motion.svg>

      {/* Central mirror-glass disc + prismatic butterfly */}
      <motion.div
        animate={{ y: [-6, 6, -6] }}
        transition={{ duration: 6.5, repeat: Infinity, ease: "easeInOut" }}
        className="relative w-[68%] h-[68%] rounded-full mirror-glass-card bg-[#120B1C]/75 backdrop-blur-2xl border border-rose-200/20 shadow-[0_0_70px_rgba(244,63,94,0.25)] flex items-center justify-center p-8"
      >
        <svg viewBox="0 0 220 220" className="w-full h-full drop-shadow-[0_0_24px_rgba(244,63,94,0.45)]" fill="none">
          <defs>
            <linearGradient id="wingLeftTop" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="48%" stopColor="#C084FC" />
              <stop offset="100%" stopColor="#F43F5E" />
            </linearGradient>
            <linearGradient id="wingRightTop" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#EC4899" />
              <stop offset="52%" stopColor="#C084FC" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
            <linearGradient id="wingLowerPrism" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FB7185" stopOpacity="0.92" />
              <stop offset="55%" stopColor="#A855F7" stopOpacity="0.86" />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.82" />
            </linearGradient>
            <linearGradient id="glassFacetEdge" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FDF2F8" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#C084FC" stopOpacity="0.2" />
            </linearGradient>
          </defs>

          {/* Neural filament halos inside wings */}
          <circle cx="110" cy="110" r="82" stroke="rgba(253,242,248,0.12)" strokeWidth="1" />
          <circle cx="110" cy="110" r="56" stroke="rgba(192,132,252,0.18)" strokeWidth="1" strokeDasharray="4 6" />

          {/* Upper Left Wing */}
          <path
            d="M110 105 C80 44, 18 32, 24 94 C28 130, 74 126, 108 112 Z"
            fill="url(#wingLeftTop)"
            fillOpacity="0.88"
            stroke="url(#glassFacetEdge)"
            strokeWidth="1.4"
          />
          {/* Geometric prism inner facet L */}
          <polygon
            points="106,106 46,66 36,96 76,112"
            fill="#FDF2F8"
            fillOpacity="0.14"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="0.9"
          />

          {/* Lower Left Wing */}
          <path
            d="M108 117 C76 128, 36 146, 46 182 C58 198, 94 176, 108 134 Z"
            fill="url(#wingLowerPrism)"
            fillOpacity="0.78"
            stroke="url(#glassFacetEdge)"
            strokeWidth="1.2"
          />

          {/* Upper Right Wing */}
          <path
            d="M110 105 C140 44, 202 32, 196 94 C192 130, 146 126, 112 112 Z"
            fill="url(#wingRightTop)"
            fillOpacity="0.88"
            stroke="url(#glassFacetEdge)"
            strokeWidth="1.4"
          />
          {/* Geometric prism inner facet R */}
          <polygon
            points="114,106 174,66 184,96 144,112"
            fill="#FDF2F8"
            fillOpacity="0.14"
            stroke="rgba(255,255,255,0.28)"
            strokeWidth="0.9"
          />

          {/* Lower Right Wing */}
          <path
            d="M112 117 C144 128, 184 146, 174 182 C162 198, 126 176, 112 134 Z"
            fill="url(#wingLowerPrism)"
            fillOpacity="0.78"
            stroke="url(#glassFacetEdge)"
            strokeWidth="1.2"
          />

          {/* Central neural crystal thorax & antennae */}
          <path
            d="M108 72 C102 52, 92 40, 82 34 M112 72 C118 52, 128 40, 138 34"
            stroke="#FDF2F8"
            strokeOpacity="0.72"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <polygon
            points="110,64 117,110 110,162 103,110"
            fill="#FDF2F8"
            fillOpacity="0.94"
          />
          <circle cx="110" cy="110" r="6" fill="#F43F5E" />
          <circle cx="110" cy="110" r="11" stroke="#FB7185" strokeOpacity="0.65" strokeWidth="1.5" />
        </svg>
      </motion.div>
    </div>
  );
}

export default function HomePage({
  health,
  isAuthenticated,
  onEnterMissionControl,
  onOpenLogin,
  canInstall,
  onInstallApp,
}) {
  const isOnline = health?.status === "ok";

  const scrollToSquads = () => {
    const el = document.getElementById("squad-architecture");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen relative text-[#FDF2F8] overflow-x-hidden">
      <AtmosphericBackdrop />

      {/* Floating Glass Navbar */}
      <header className="sticky top-0 z-30 backdrop-blur-2xl bg-[#07040C]/75 border-b border-rose-200/12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500/20 via-purple-500/20 to-sky-400/20 border border-rose-200/20 flex items-center justify-center shadow-[0_0_24px_rgba(244,63,94,0.2)]">
              <ButterflyEmblem className="w-6 h-6" />
            </div>
            <div>
              <span className="font-display font-bold tracking-tight text-base bg-gradient-to-r from-rose-200 via-purple-200 to-sky-200 bg-clip-text text-transparent">
                PhantomSwarm
              </span>
              <span className="hidden sm:block text-[10px] font-mono uppercase tracking-[0.18em] text-rose-200/55">
                Chrysalis Recon Engine
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Live Public /api/health Pill */}
            <div
              className={`hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[11px] font-mono ${
                isOnline
                  ? "bg-emerald-500/10 border-emerald-400/35 text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.18)]"
                  : "bg-[#120B1C]/80 border-rose-200/15 text-rose-200/75"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isOnline ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                }`}
              />
              <span>
                {isOnline
                  ? "Swarm Online • 16 Autonomous Agents • 24/7 Cloud Recon"
                  : "Swarm Standby • Telemetry Syncing"}
              </span>
            </div>

            {canInstall && (
              <button
                type="button"
                onClick={onInstallApp}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#120B1C]/85 hover:bg-[#1B112B] border border-rose-200/20 text-xs font-medium text-rose-100 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-rose-300" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={isAuthenticated ? onEnterMissionControl : onOpenLogin}
              className="group relative overflow-hidden inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 via-pink-500 to-purple-500 hover:brightness-110 text-white text-xs sm:text-sm font-semibold shadow-[0_0_26px_rgba(244,63,94,0.34)] transition-all cursor-pointer"
            >
              <span>{isAuthenticated ? "Open Mission Control" : "Sign In"}</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-16 pb-20 space-y-20">
        {/* Hero Section */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#120B1C]/80 border border-rose-300/25 text-xs font-mono text-rose-200">
              <Sparkles className="w-3.5 h-3.5 text-rose-400" />
              <span>Chrysalis Edition · 100% Passive Attack Surface OS</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.06] text-rose-50">
              Autonomous{" "}
              <span className="bg-gradient-to-r from-rose-300 via-purple-300 to-sky-300 bg-clip-text text-transparent">
                Neural Recon
              </span>{" "}
              with Surgical Precision.
            </h1>

            <p className="text-base sm:text-lg text-rose-100/75 leading-relaxed max-w-2xl">
              Sixteen coordinated agents operating across four specialized squads—harvesting bug
              bounty scopes, fingerprinting live infrastructure, correlating CVEs, and authoring
              HackerOne-grade drafts cleanly around the clock.
            </p>

            {/* Mobile Health Badge */}
            <div className="flex md:hidden items-center gap-2 text-xs font-mono text-rose-200/80">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {isOnline
                  ? "Swarm Online • 16 Autonomous Agents • 24/7 Cloud Recon"
                  : "Telemetry Standby"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <button
                type="button"
                onClick={isAuthenticated ? onEnterMissionControl : onOpenLogin}
                className="group relative overflow-hidden inline-flex items-center gap-2.5 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-rose-500 via-fuchsia-500 to-purple-500 hover:brightness-110 text-white text-sm font-semibold shadow-[0_10px_38px_rgba(244,63,94,0.38)] transition-all cursor-pointer"
              >
                <span className="relative z-10">
                  {isAuthenticated ? "Launch Neural Brain" : "Enter Mission Control"}
                </span>
                <ArrowRight className="w-4 h-4 relative z-10 group-hover:translate-x-0.5 transition-transform" />
                <div className="absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000 bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none" />
              </button>

              <button
                type="button"
                onClick={scrollToSquads}
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-[#120B1C]/80 hover:bg-[#191026] border border-rose-200/20 text-rose-100 text-sm font-medium transition-colors cursor-pointer"
              >
                Explore 4 Squads
              </button>
            </div>

            {/* Key Architectural Pillars */}
            <div className="grid grid-cols-3 gap-3 pt-4 max-w-xl">
              <div className="px-3.5 py-3 rounded-xl bg-[#120B1C]/65 border border-rose-200/12">
                <div className="font-mono text-lg font-bold text-rose-300 tabular-nums">16</div>
                <div className="text-[11px] text-rose-100/60 mt-0.5">Autonomous Agents</div>
              </div>
              <div className="px-3.5 py-3 rounded-xl bg-[#120B1C]/65 border border-rose-200/12">
                <div className="font-mono text-lg font-bold text-purple-300 tabular-nums">100%</div>
                <div className="text-[11px] text-rose-100/60 mt-0.5">Passive & Read-Only</div>
              </div>
              <div className="px-3.5 py-3 rounded-xl bg-[#120B1C]/65 border border-rose-200/12">
                <div className="font-mono text-lg font-bold text-sky-300 tabular-nums">CVSS 3.1</div>
                <div className="text-[11px] text-rose-100/60 mt-0.5">Triage & Drafts</div>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-5"
          >
            <PrismaticButterflyHero />
          </motion.div>
        </section>

        {/* Interactive 4-Squad Architecture Showcase */}
        <section id="squad-architecture" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-rose-300">
                Swarm Architecture
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-rose-50 mt-1">
                Four Synchronized Chrysalis Squads
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-rose-100/65 max-w-md">
              Every `/api/tick` cascades intelligence linearly from raw scope ingestion to verified
              markdown reports and instant Telegram alerts.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {SQUAD_SHOWCASE.map((squad, idx) => {
              const Icon = squad.icon;
              return (
                <MirrorGlassCard
                  key={squad.id}
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.3, delay: idx * 0.06 }}
                  className="p-6"
                >
                  <div className="flex items-start justify-between gap-4 mb-4">
                    <div>
                      <span className={`text-[10px] font-mono uppercase tracking-widest ${squad.accentText}`}>
                        {squad.badge}
                      </span>
                      <h3 className="font-display text-lg font-semibold text-rose-50 mt-1">
                        {squad.title}
                      </h3>
                    </div>
                    <div
                      className={`w-10 h-10 rounded-xl border ${squad.accentBorder} ${squad.accentBg} flex items-center justify-center shrink-0`}
                    >
                      <Icon className={`w-4.5 h-4.5 ${squad.accentText}`} />
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-rose-100/70 leading-relaxed mb-5">
                    {squad.description}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {squad.agents.map((agentName) => (
                      <span
                        key={agentName}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#07040C]/80 border border-rose-200/15 text-[11px] font-mono text-rose-100/85"
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${squad.dotColor}`} />
                        {agentName}
                      </span>
                    ))}
                  </div>
                </MirrorGlassCard>
              );
            })}
          </div>
        </section>

        {/* Bottom Footer */}
        <footer className="pt-8 border-t border-rose-200/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono text-rose-200/55">
          <div className="flex items-center gap-2">
            <ButterflyEmblem className="w-4 h-4" />
            <span>PhantomSwarm · Passive Security Intelligence Platform</span>
          </div>
          <span>Protected by Stateless HMAC-SHA256 Session Control</span>
        </footer>
      </main>
    </div>
  );
}
