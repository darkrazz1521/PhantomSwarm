import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowRight, Download } from "lucide-react";
import ChrysalisCanvas from "./ChrysalisCanvas";

const SQUADS_STAGE = [
  {
    index: "01",
    id: "squad_1",
    title: "Discovery",
    tagline: "Continuous scope ingestion and passive DNS certificate transparency harvesting.",
    accent: "#FB7185",
    glow: "rgba(251, 113, 133, 0.55)",
    textClass: "text-rose-300",
    agents: [
      { name: "Program Watcher", role: "Syncs HackerOne & Bugcrowd scopes" },
      { name: "Scope Parser", role: "Extracts wildcard & apex boundaries" },
      { name: "Subdomain Collector", role: "Queries crt.sh & passive DNS logs" },
      { name: "Asset Deduplicator", role: "Normalizes & persists unique hosts" },
    ],
  },
  {
    index: "02",
    id: "squad_2",
    title: "Surface Intel",
    tagline: "Non-intrusive header inspection, stack fingerprinting, and temporal snapshot diffs.",
    accent: "#38BDF8",
    glow: "rgba(56, 189, 248, 0.55)",
    textClass: "text-sky-300",
    agents: [
      { name: "HTTP Metadata Reader", role: "Reads TLS, titles & response codes" },
      { name: "Tech Fingerprinter", role: "Identifies servers, frameworks & WAFs" },
      { name: "Archive URL Collector", role: "Harvests historical Wayback endpoints" },
      { name: "Change Detector", role: "Flags drift across live captures" },
    ],
  },
  {
    index: "03",
    id: "squad_3",
    title: "Advisory & Triage",
    tagline: "Deterministic NVD CVE correlation, posture auditing, and noise suppression.",
    accent: "#C084FC",
    glow: "rgba(192, 132, 252, 0.55)",
    textClass: "text-purple-300",
    agents: [
      { name: "CVE Feed Watcher", role: "Streams high-priority NVD advisories" },
      { name: "Tech-CVE Matcher", role: "Maps detected software versions to CVEs" },
      { name: "Security Posture Auditor", role: "Checks CORS, headers & exposure signals" },
      { name: "False-Positive Killer", role: "Scores signal confidence & drops noise" },
    ],
  },
  {
    index: "04",
    id: "squad_4",
    title: "Reporting & Alerts",
    tagline: "CVSS v3.1 quantification, remediation engineering, Markdown drafts, and Telegram ops.",
    accent: "#FDA4AF",
    glow: "rgba(253, 164, 175, 0.55)",
    textClass: "text-rose-200",
    agents: [
      { name: "Severity Estimator", role: "Computes deterministic CVSS v3.1 scores" },
      { name: "Remediation Advisor", role: "Authors actionable developer patches" },
      { name: "Report Formatter", role: "Compiles HackerOne & Bugcrowd drafts" },
      { name: "Telegram Dispatcher", role: "Pushes instant high-signal alerts" },
    ],
  },
];

const PIPELINE_STREAM = SQUADS_STAGE.flatMap((sq) => sq.agents.map((ag) => ag.name));

const HERO_METRICS = [
  { figure: "16", label: "Autonomous Agents" },
  { figure: "04", label: "Synchronized Squads" },
  { figure: "100%", label: "Passive OSINT" },
  { figure: "24/7", label: "Cloud Autopilot" },
];

const ORBIT_SLOTS = [
  { x: 148, y: 146, cx: 196, cy: 186, align: "middle", tx: 148, ty: 118, sy: 103 },
  { x: 372, y: 146, cx: 324, cy: 186, align: "middle", tx: 372, ty: 118, sy: 103 },
  { x: 372, y: 374, cx: 324, cy: 334, align: "middle", tx: 372, ty: 406, sy: 421 },
  { x: 148, y: 374, cx: 196, cy: 334, align: "middle", tx: 148, ty: 406, sy: 421 },
];

function MagneticMirrorButton({ children, onClick, className = "" }) {
  const btnRef = useRef(null);
  const prefersReduced = useReducedMotion();
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const handleMouseMove = (e) => {
    if (prefersReduced || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    setOffset({ x: dx * 0.2, y: dy * 0.24 });
  };

  const handleMouseLeave = () => {
    setOffset({ x: 0, y: 0 });
  };

  return (
    <motion.button
      ref={btnRef}
      type="button"
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      animate={{ x: offset.x, y: offset.y }}
      transition={{ type: "spring", stiffness: 260, damping: 18, mass: 0.45 }}
      whileTap={{ scale: 0.97 }}
      className={`group relative inline-flex items-center gap-2.5 rounded-full p-[1px] overflow-hidden cursor-pointer ${className}`}
    >
      {/* Rotating Liquid Specular Rim */}
      <span
        aria-hidden="true"
        className="orbital-mirror-spin pointer-events-none absolute -inset-[120%] opacity-80 group-hover:opacity-100 transition-opacity"
        style={{
          background:
            "conic-gradient(from 0deg, transparent 0deg, #FB7185 65deg, #FDA4AF 125deg, #C084FC 205deg, #38BDF8 275deg, transparent 340deg)",
        }}
      />
      <span className="relative z-10 inline-flex items-center gap-2.5 rounded-full bg-[#0A0512]/90 backdrop-blur-xl px-6 py-3.5 text-sm font-medium text-rose-50 transition-colors group-hover:bg-[#130921]/90">
        {children}
      </span>
    </motion.button>
  );
}

function LiquidMirrorHologram({ squad }) {
  const prefersReduced = useReducedMotion();
  return (
    <div className="relative w-full max-w-[520px] aspect-square mx-auto flex items-center justify-center select-none">
      {/* Open Velvet Space Ambient Light Bloom (zero bounding border) */}
      <div
        className="absolute inset-8 rounded-full blur-3xl transition-all duration-700 pointer-events-none"
        style={{
          background: `radial-gradient(circle, ${squad.glow.replace(
            "0.55",
            "0.22",
          )} 0%, rgba(192,132,252,0.12) 45%, transparent 74%)`,
        }}
      />

      {/* Rotating Outer Conic Specular Ring */}
      <div
        className="orbital-mirror-spin absolute inset-[8%] rounded-full pointer-events-none opacity-65"
        style={{
          padding: "1px",
          background: `conic-gradient(from 40deg, transparent 0deg, ${squad.accent} 70deg, rgba(192,132,252,0.5) 140deg, transparent 220deg, rgba(56,189,248,0.4) 300deg, transparent 360deg)`,
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          maskComposite: "exclude",
        }}
      />

      {/* Counter-Rotating Inner Conic Mirror Halo */}
      <div
        className="orbital-mirror-spin-reverse absolute inset-[21%] rounded-full pointer-events-none opacity-45"
        style={{
          padding: "1px",
          background:
            "conic-gradient(from 180deg, transparent 0deg, rgba(253,164,175,0.8) 80deg, transparent 190deg, rgba(192,132,252,0.65) 280deg, transparent 360deg)",
          WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
          WebkitMaskComposite: "xor",
          maskComposite: "exclude",
        }}
      />

      {/* Spatial SVG Orbital Manifold */}
      <svg viewBox="0 0 520 520" className="relative z-10 w-full h-full overflow-visible">
        <defs>
          <radialGradient id="holoCorePulse" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={squad.accent} stopOpacity="0.4" />
            <stop offset="65%" stopColor="#C084FC" stopOpacity="0.1" />
            <stop offset="100%" stopColor="#06030B" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Faint hairline circular orbital tracks */}
        <circle
          cx="260"
          cy="260"
          r="214"
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
          strokeDasharray="3 10"
        />
        <circle
          cx="260"
          cy="260"
          r="158"
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="1"
        />
        <circle
          cx="260"
          cy="260"
          r="92"
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
          strokeDasharray="4 6"
        />

        {/* Animated Morphed Core + 4 Real Agents */}
        <AnimatePresence mode="wait">
          <motion.g
            key={squad.id}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.04 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: "260px 260px" }}
          >
            {/* Synaptic Bezier Arcs from Center Core to the 4 Orbiting Agents */}
            {squad.agents.map((ag, idx) => {
              const slot = ORBIT_SLOTS[idx];
              const d = `M 260 260 Q ${slot.cx} ${slot.cy} ${slot.x} ${slot.y}`;
              const arcId = `holo-arc-${squad.id}-${idx}`;
              return (
                <g key={ag.name}>
                  <path
                    id={arcId}
                    d={d}
                    fill="none"
                    stroke={squad.accent}
                    strokeOpacity="0.42"
                    strokeWidth="1.25"
                  />
                  {/* Traveling photon spark */}
                  {!prefersReduced && (
                    <circle r="2.6" fill="#FDF2F8">
                      <animateMotion
                        dur={`${2.4 + idx * 0.35}s`}
                        repeatCount="indefinite"
                      >
                        <mpath href={`#${arcId}`} />
                      </animateMotion>
                    </circle>
                  )}

                  {/* Orbit Node Glow Dot */}
                  <circle
                    cx={slot.x}
                    cy={slot.y}
                    r="11"
                    fill={squad.accent}
                    fillOpacity="0.16"
                  />
                  <circle
                    cx={slot.x}
                    cy={slot.y}
                    r="4.2"
                    fill="#FDF2F8"
                    stroke={squad.accent}
                    strokeWidth="2"
                  />

                  {/* Borderless Editorial Label */}
                  <text
                    x={slot.tx}
                    y={slot.ty}
                    textAnchor={slot.align}
                    fill="#FDF2F8"
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="var(--font-display)"
                  >
                    {ag.name}
                  </text>
                  <text
                    x={slot.tx}
                    y={slot.sy}
                    textAnchor={slot.align}
                    fill="rgba(253, 242, 248, 0.52)"
                    fontSize="9.5"
                    fontFamily="var(--font-mono)"
                  >
                    {ag.role}
                  </text>
                </g>
              );
            })}

            {/* Pulsing Central Rose-Orchid Neural Nucleus */}
            <circle cx="260" cy="260" r="68" fill="url(#holoCorePulse)" />
            <circle
              cx="260"
              cy="260"
              r="34"
              fill="rgba(6, 3, 11, 0.85)"
              stroke={squad.accent}
              strokeOpacity="0.5"
              strokeWidth="1.2"
            />
            <text
              x="260"
              y="256"
              textAnchor="middle"
              fill={squad.accent}
              fontSize="11"
              fontFamily="var(--font-mono)"
              letterSpacing="2"
            >
              SQUAD {squad.index}
            </text>
            <text
              x="260"
              y="273"
              textAnchor="middle"
              fill="#FDF2F8"
              fontSize="12"
              fontWeight="600"
              fontFamily="var(--font-display)"
            >
              {squad.title}
            </text>
          </motion.g>
        </AnimatePresence>
      </svg>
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
  const [activeSquadIdx, setActiveSquadIdx] = useState(0);
  const [isHoveringStage, setIsHoveringStage] = useState(false);

  // Auto-cycle active squad every 6s when user is not hovering/interacting
  useEffect(() => {
    if (isHoveringStage) return undefined;
    const id = setInterval(() => {
      setActiveSquadIdx((prev) => (prev + 1) % SQUADS_STAGE.length);
    }, 6000);
    return () => clearInterval(id);
  }, [isHoveringStage]);

  const handlePrimaryAction = isAuthenticated ? onEnterMissionControl : onOpenLogin;
  const activeSquad = SQUADS_STAGE[activeSquadIdx] || SQUADS_STAGE[0];

  const scrollToArchitecture = () => {
    const el = document.getElementById("squad-architecture");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen relative bg-[#06030B] text-[#FDF2F8] overflow-x-hidden selection:bg-rose-500/30">
      {/* Subtle Ambient Velvet Glows */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div
          className="aurora-rose absolute -top-48 left-1/4 w-[680px] h-[680px] rounded-full blur-3xl opacity-70"
          style={{
            background:
              "radial-gradient(circle, rgba(244,63,94,0.12) 0%, rgba(192,132,252,0.05) 45%, transparent 72%)",
          }}
        />
        <div
          className="aurora-morpho absolute bottom-[-220px] right-1/5 w-[640px] h-[640px] rounded-full blur-3xl opacity-60"
          style={{
            background:
              "radial-gradient(circle, rgba(56,189,248,0.08) 0%, rgba(251,113,133,0.06) 45%, transparent 72%)",
          }}
        />
      </div>

      {/* 2. Ultra-Minimal Floating Navbar */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-[#06030B]/40 border-b border-white/[0.05]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          {/* Left: Wordmark + Glowing Rose-Pearl Pulse Dot (Zero Box) */}
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-300 opacity-70" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-300 shadow-[0_0_12px_#FDA4AF]" />
            </span>
            <span className="font-display font-bold tracking-[-0.03em] text-base sm:text-lg text-rose-50">
              PhantomSwarm
            </span>
          </div>

          {/* Center/Right: Minimal Status + Optional Install + Single Luminous Pill CTA */}
          <div className="flex items-center gap-5 sm:gap-7">
            <span className="hidden sm:inline-flex items-center gap-2 text-xs font-mono text-rose-100/70 tracking-tight">
              <span
                className={`text-[10px] ${
                  isOnline ? "text-emerald-400" : "text-amber-300"
                }`}
              >
                ●
              </span>
              <span>
                {isOnline ? "Online · 16 Agents" : "Standby · Syncing"}
              </span>
            </span>

            {canInstall && (
              <button
                type="button"
                onClick={onInstallApp}
                className="inline-flex items-center gap-1.5 text-xs font-mono text-rose-200/75 hover:text-white transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-rose-300" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrimaryAction}
              className="group relative inline-flex items-center gap-2 rounded-full p-[1px] overflow-hidden cursor-pointer"
            >
              <span
                aria-hidden="true"
                className="orbital-mirror-spin pointer-events-none absolute -inset-[120%] opacity-75 group-hover:opacity-100 transition-opacity"
                style={{
                  background:
                    "conic-gradient(from 0deg, transparent, #FB7185 90deg, #C084FC 200deg, #38BDF8 290deg, transparent)",
                }}
              />
              <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full bg-[#0D0617]/90 backdrop-blur-xl px-4 py-1.5 text-xs font-medium text-rose-50 group-hover:bg-[#170B28]/90 transition-colors">
                <span>{isAuthenticated ? "Mission Control" : "Enter Core"}</span>
                <ArrowRight className="w-3.5 h-3.5 text-rose-300 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* 3. Sculptural Full-Screen Hero (min-h-[92vh]) */}
      <section className="relative z-10 min-h-[92vh] flex flex-col justify-between">
        {/* Seamless 60fps Bioluminescent Parametric Particle Canvas */}
        <ChrysalisCanvas className="absolute inset-0 w-full h-full" />

        {/* Soft gradient vignette on left edge so headline stays crystal sharp on any screen */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-full lg:w-[58%] bg-gradient-to-r from-[#06030B] via-[#06030B]/70 to-transparent"
        />

        {/* Hero Copy Overlay */}
        <div className="relative z-10 max-w-7xl mx-auto w-full px-5 sm:px-8 pt-20 sm:pt-28 pb-16 flex-1 flex items-center">
          <div className="max-w-2xl space-y-8">
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="text-[11px] font-mono uppercase tracking-[0.26em] text-rose-300/85"
            >
              Chrysalis Passive Reconnaissance OS
            </motion.p>

            {/* Staggered Masked Headline */}
            <h1 className="font-display text-5xl sm:text-7xl font-bold tracking-[-0.04em] leading-[0.98] text-rose-50">
              <span className="block overflow-hidden pb-1">
                <motion.span
                  initial={{ y: "105%", opacity: 0 }}
                  animate={{ y: "0%", opacity: 1 }}
                  transition={{ duration: 0.6, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
                  className="block"
                >
                  Autonomous recon,
                </motion.span>
              </span>
              <span className="block overflow-hidden pb-2">
                <motion.span
                  initial={{ y: "105%", opacity: 0 }}
                  animate={{ y: "0%", opacity: 1 }}
                  transition={{ duration: 0.65, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="block liquid-gradient-text"
                >
                  quietly evolved.
                </motion.span>
              </span>
            </h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="text-base sm:text-lg text-rose-100/70 max-w-xl leading-relaxed"
            >
              Sixteen synchronized intelligence agents mapping bug bounty scopes, fingerprinting
              live infrastructure, and drafting verifiable advisories 24/7.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.38, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-wrap items-center gap-6 pt-1"
            >
              <MagneticMirrorButton onClick={handlePrimaryAction}>
                <span>
                  {isAuthenticated ? "Launch Neural Brain" : "Launch Neural Brain"}
                </span>
                <ArrowRight className="w-4 h-4 text-rose-300 group-hover:translate-x-0.5 transition-transform" />
              </MagneticMirrorButton>

              <button
                type="button"
                onClick={scrollToArchitecture}
                className="inline-flex items-center gap-2 text-sm text-rose-100/75 hover:text-white border-b border-white/25 hover:border-rose-300 pb-1 transition-colors cursor-pointer"
              >
                <span>Explore Architecture</span>
                <ArrowDown className="w-3.5 h-3.5 text-rose-300" />
              </button>
            </motion.div>
          </div>
        </div>

        {/* Bottom Hero Hairline Telemetry Strip (ZERO BOXES) */}
        <div className="relative z-10 border-t border-white/[0.08] bg-[#06030B]/45 backdrop-blur-sm">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-white/[0.07]">
            {HERO_METRICS.map((metric) => (
              <div key={metric.label} className="py-5 sm:px-6 first:pl-0 last:pr-0">
                <div className="font-mono text-2xl sm:text-3xl font-semibold tracking-tight text-rose-50 tabular-nums">
                  {metric.figure}
                </div>
                <div className="text-xs font-mono uppercase tracking-[0.16em] text-rose-200/55 mt-1">
                  {metric.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Borderless Interactive 4-Squad Stage (NO 2x2 Grid / ZERO Boxes) */}
      <section
        id="squad-architecture"
        onMouseEnter={() => setIsHoveringStage(true)}
        onMouseLeave={() => setIsHoveringStage(false)}
        className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 py-24 sm:py-32"
      >
        <div className="mb-14 sm:mb-20 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.24em] text-rose-300/80">
              Swarm Architecture
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-rose-50 mt-2">
              Four stages of passive intelligence.
            </h2>
          </div>
          <p className="text-sm text-rose-100/60 max-w-md leading-relaxed">
            Hover or select any squad below to inspect its orbital modules and trace real-time
            coordination across the autonomous pipeline.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
          {/* Left Column: Hairline Editorial Index */}
          <div className="lg:col-span-6 border-t border-white/[0.07]">
            {SQUADS_STAGE.map((squad, idx) => {
              const isActive = idx === activeSquadIdx;
              return (
                <div
                  key={squad.id}
                  role="button"
                  tabIndex={0}
                  onMouseEnter={() => setActiveSquadIdx(idx)}
                  onClick={() => setActiveSquadIdx(idx)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveSquadIdx(idx);
                    }
                  }}
                  className="relative pl-6 py-7 sm:py-8 border-b border-white/[0.07] cursor-pointer outline-none group"
                >
                  {/* Animated Vertical Left Light Beam */}
                  {isActive && (
                    <motion.span
                      layoutId="activeSquadBeam"
                      transition={{ type: "spring", stiffness: 360, damping: 32 }}
                      className="absolute left-0 top-3 bottom-3 w-[2px] rounded-full"
                      style={{
                        background: `linear-gradient(180deg, ${squad.accent}, #C084FC)`,
                        boxShadow: `0 0 18px ${squad.glow}`,
                      }}
                    />
                  )}

                  <div className="flex items-baseline justify-between gap-4">
                    <div className="flex items-baseline gap-4 sm:gap-6">
                      <span
                        className={`font-mono text-xs tracking-widest transition-colors duration-300 ${
                          isActive ? squad.textClass : "text-rose-200/35"
                        }`}
                      >
                        {squad.index}
                      </span>
                      <h3
                        className={`font-display text-2xl sm:text-3xl font-semibold tracking-tight transition-colors duration-300 ${
                          isActive
                            ? "text-rose-50"
                            : "text-rose-100/45 group-hover:text-rose-100/75"
                        }`}
                      >
                        {squad.title}
                      </h3>
                    </div>

                    <span
                      className={`text-[11px] font-mono uppercase tracking-wider transition-opacity duration-300 ${
                        isActive ? "opacity-80 text-rose-200/70" : "opacity-0"
                      }`}
                    >
                      04 Modules
                    </span>
                  </div>

                  <AnimatePresence initial={false}>
                    {isActive && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <p className="text-sm text-rose-100/70 pt-3 pl-9 sm:pl-11 max-w-lg leading-relaxed">
                          {squad.tagline}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          {/* Right Column: Sticky Open-Space Rotating Liquid-Mirror Hologram */}
          <div className="lg:col-span-6 lg:sticky lg:top-24">
            <LiquidMirrorHologram squad={activeSquad} />
          </div>
        </div>
      </section>

      {/* 5. Open Kinetic Neural Stream & Minimal Closing CTA */}
      <section className="relative z-10 border-t border-white/[0.06] pt-10 pb-24">
        {/* Full-bleed horizontal infinite marquee strip with left/right fade masks */}
        <div
          className="neural-marquee-wrapper overflow-hidden py-5 border-b border-white/[0.06]"
          style={{
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)",
            maskImage:
              "linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%)",
          }}
        >
          <div className="neural-marquee-track">
            {[0, 1].map((dup) => (
              <div key={dup} className="flex items-center shrink-0">
                {PIPELINE_STREAM.map((agentName, idx) => (
                  <div key={`${dup}-${agentName}-${idx}`} className="flex items-center">
                    <span className="font-mono text-xs sm:text-sm tracking-wide text-rose-100/70 whitespace-nowrap px-5">
                      {agentName}
                    </span>
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-rose-400/80 shadow-[0_0_10px_#FB7185]"
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Centered Closing Horizon Callout */}
        <div className="relative max-w-4xl mx-auto px-5 sm:px-8 pt-24 pb-8 text-center">
          {/* Rising Rose-Violet Horizon Bloom */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-0 w-[560px] h-[260px] rounded-full blur-3xl opacity-55"
            style={{
              background:
                "radial-gradient(ellipse at bottom, rgba(244,63,94,0.28) 0%, rgba(192,132,252,0.16) 45%, transparent 75%)",
            }}
          />

          <p className="relative z-10 text-[11px] font-mono uppercase tracking-[0.26em] text-rose-300/80 mb-4">
            Continuous Security Intelligence
          </p>
          <h2 className="relative z-10 font-display text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-rose-50 mb-8">
            Ready when every scope changes.
          </h2>
          <div className="relative z-10 flex justify-center">
            <MagneticMirrorButton onClick={handlePrimaryAction}>
              <span>
                {isAuthenticated ? "Return to Mission Control" : "Enter Mission Control"}
              </span>
              <ArrowRight className="w-4 h-4 text-rose-300 group-hover:translate-x-0.5 transition-transform" />
            </MagneticMirrorButton>
          </div>
        </div>
      </section>

      {/* Minimal Hairline Footer */}
      <footer className="relative z-10 border-t border-white/[0.07]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] font-mono text-rose-200/45">
          <span>PhantomSwarm · Passive Recon Engine</span>
          <span>100% Read-Only Telemetry · Zero Intrusion</span>
        </div>
      </footer>
    </div>
  );
}
