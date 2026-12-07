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
    accent: "#C2416B",
    glow: "rgba(194, 65, 107, 0.22)",
    textClass: "text-[#C2416B]",
    dotClass: "bg-[#C2416B]",
    agents: [
      { name: "Program Watcher", role: "Syncs bounty scopes & handles" },
      { name: "Scope Parser", role: "Extracts wildcard domain boundaries" },
      { name: "Subdomain Collector", role: "Queries crt.sh & passive DNS" },
      { name: "Asset Deduplicator", role: "Normalizes & saves unique hosts" },
    ],
  },
  {
    index: "02",
    id: "squad_2",
    title: "Surface Intel",
    tagline: "Non-intrusive header inspection, stack fingerprinting, and temporal snapshot diffs.",
    accent: "#2668A8",
    glow: "rgba(38, 104, 168, 0.2)",
    textClass: "text-[#2668A8]",
    dotClass: "bg-[#2668A8]",
    agents: [
      { name: "HTTP Metadata Reader", role: "Reads TLS, titles & status codes" },
      { name: "Tech Fingerprinter", role: "Detects servers, stack & WAFs" },
      { name: "Archive URL Collector", role: "Mines historical Wayback links" },
      { name: "Change Detector", role: "Flags drift across live captures" },
    ],
  },
  {
    index: "03",
    id: "squad_3",
    title: "Advisory & Triage",
    tagline: "Deterministic NVD CVE correlation, posture auditing, and noise suppression.",
    accent: "#7B4EC9",
    glow: "rgba(123, 78, 201, 0.22)",
    textClass: "text-[#7B4EC9]",
    dotClass: "bg-[#7B4EC9]",
    agents: [
      { name: "CVE Feed Watcher", role: "Streams prioritized NVD feeds" },
      { name: "Tech-CVE Matcher", role: "Maps detected stacks to CVEs" },
      { name: "Security Posture Auditor", role: "Audits CORS & security headers" },
      { name: "False-Positive Killer", role: "Scores confidence & drops noise" },
    ],
  },
  {
    index: "04",
    id: "squad_4",
    title: "Reporting & Alerts",
    tagline: "CVSS v3.1 quantification, remediation engineering, Markdown drafts, and Telegram ops.",
    accent: "#A86416",
    glow: "rgba(168, 100, 22, 0.2)",
    textClass: "text-[#A86416]",
    dotClass: "bg-[#A86416]",
    agents: [
      { name: "Severity Estimator", role: "Computes CVSS v3.1 base scores" },
      { name: "Remediation Advisor", role: "Authors concise fix runbooks" },
      { name: "Report Formatter", role: "Builds HackerOne Markdown drafts" },
      { name: "Telegram Dispatcher", role: "Pushes verified Telegram alerts" },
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

// Desktop 800x480 stage: Ring r=136 around (400, 240) spans x=[264..536], leaving 260px clear wings L & R
const DESKTOP_ORBIT_SLOTS = [
  {
    nx: 292,
    ny: 156,
    cx: 335,
    cy: 185,
    lx: 248,
    ly: 156,
    tx: 238,
    ty: 150,
    sy: 169,
    align: "end",
  },
  {
    nx: 508,
    ny: 156,
    cx: 465,
    cy: 185,
    lx: 552,
    ly: 156,
    tx: 562,
    ty: 150,
    sy: 169,
    align: "start",
  },
  {
    nx: 508,
    ny: 324,
    cx: 465,
    cy: 295,
    lx: 552,
    ly: 324,
    tx: 562,
    ty: 318,
    sy: 337,
    align: "start",
  },
  {
    nx: 292,
    ny: 324,
    cx: 335,
    cy: 295,
    lx: 248,
    ly: 324,
    tx: 238,
    ty: 318,
    sy: 337,
    align: "end",
  },
];

// Compact 280x280 mobile orbital coordinates (text lives cleanly in hairline list underneath)
const MOBILE_ORBIT_SLOTS = [
  { nx: 72, ny: 72, cx: 102, cy: 102 },
  { nx: 208, ny: 72, cx: 178, cy: 102 },
  { nx: 208, ny: 208, cx: 178, cy: 178 },
  { nx: 72, ny: 208, cx: 102, cy: 178 },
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
      className={`group relative inline-flex items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-[#C84B70] to-[#A63D6E] hover:from-[#B83E63] hover:to-[#953160] text-[#FFFDFD] px-6 py-3.5 text-sm font-semibold shadow-[0_6px_20px_-6px_rgba(200,75,112,0.45)] transition-all cursor-pointer ${className}`}
    >
      {children}
    </motion.button>
  );
}

function DesktopOrbitalHologram({ squad }) {
  const prefersReduced = useReducedMotion();

  return (
    <div className="relative w-full aspect-[800/480] mx-auto flex items-center justify-center select-none">
      {/* Subtle Watercolor Rose-Orchid Light Bloom behind ring */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[56%] aspect-square rounded-full blur-3xl transition-all duration-700 pointer-events-none"
        style={{
          background: `radial-gradient(circle, ${squad.glow} 0%, rgba(251,207,232,0.22) 50%, transparent 74%)`,
        }}
      />

      <svg viewBox="0 0 800 480" className="relative z-10 w-full h-full overflow-visible">
        <defs>
          <radialGradient id="desktopHoloCore" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={squad.accent} stopOpacity="0.2" />
            <stop offset="65%" stopColor="#FBCFE8" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#FDF7F8" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Concentric Orbital Tracks centered cleanly at (400, 240) */}
        <circle
          cx="400"
          cy="240"
          r="176"
          fill="none"
          stroke="rgba(157,46,87,0.14)"
          strokeWidth="1"
          strokeDasharray="3 10"
        />
        <g
          style={{
            transformOrigin: "400px 240px",
            animation: prefersReduced ? "none" : "specularOrbitSpin 26s linear infinite",
          }}
        >
          <circle
            cx="400"
            cy="240"
            r="136"
            fill="none"
            stroke={squad.accent}
            strokeOpacity="0.38"
            strokeWidth="1.2"
            strokeDasharray="52 24 14 28"
          />
        </g>
        <g
          style={{
            transformOrigin: "400px 240px",
            animation: prefersReduced ? "none" : "specularOrbitSpin 34s linear infinite reverse",
          }}
        >
          <circle
            cx="400"
            cy="240"
            r="96"
            fill="none"
            stroke="rgba(157,46,87,0.2)"
            strokeWidth="1"
            strokeDasharray="4 8"
          />
        </g>

        <AnimatePresence mode="wait">
          <motion.g
            key={squad.id}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.03 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: "400px 240px" }}
          >
            {squad.agents.map((ag, idx) => {
              const s = DESKTOP_ORBIT_SLOTS[idx];
              const arcId = `desk-holo-arc-${squad.id}-${idx}`;
              const arcPath = `M 400 240 Q ${s.cx} ${s.cy} ${s.nx} ${s.ny}`;

              return (
                <g key={ag.name}>
                  {/* Synaptic Bezier Arc from center core to orbiting node */}
                  <path
                    id={arcId}
                    d={arcPath}
                    fill="none"
                    stroke={squad.accent}
                    strokeOpacity="0.48"
                    strokeWidth="1.25"
                  />
                  {!prefersReduced && (
                    <circle r="2.5" fill={squad.accent}>
                      <animateMotion
                        dur={`${2.4 + idx * 0.35}s`}
                        repeatCount="indefinite"
                      >
                        <mpath href={`#${arcId}`} />
                      </animateMotion>
                    </circle>
                  )}

                  {/* Orbit Node */}
                  <circle cx={s.nx} cy={s.ny} r="10" fill={squad.accent} fillOpacity="0.12" />
                  <circle
                    cx={s.nx}
                    cy={s.ny}
                    r="4.2"
                    fill="#FFFDFD"
                    stroke={squad.accent}
                    strokeWidth="2"
                  />

                  {/* Hairline horizontal leader tick outward into open wing margin */}
                  <line
                    x1={s.nx}
                    y1={s.ny}
                    x2={s.lx}
                    y2={s.ly}
                    stroke={squad.accent}
                    strokeOpacity="0.38"
                    strokeWidth="1"
                  />

                  {/* Uncluttered Open Editorial Labels Outside the Ring */}
                  <text
                    x={s.tx}
                    y={s.ty}
                    textAnchor={s.align}
                    fill="#24141D"
                    fontSize="14"
                    fontWeight="600"
                    fontFamily="var(--font-display)"
                  >
                    {ag.name}
                  </text>
                  <text
                    x={s.tx}
                    y={s.sy}
                    textAnchor={s.align}
                    fill="#886F7E"
                    fontSize="10.5"
                    fontFamily="var(--font-mono)"
                  >
                    {ag.role}
                  </text>
                </g>
              );
            })}

            {/* Central Frosted Pearl Nucleus */}
            <circle cx="400" cy="240" r="68" fill="url(#desktopHoloCore)" />
            <circle
              cx="400"
              cy="240"
              r="42"
              fill="rgba(255, 250, 251, 0.9)"
              stroke={squad.accent}
              strokeOpacity="0.45"
              strokeWidth="1.25"
            />
            <text
              x="400"
              y="234"
              textAnchor="middle"
              fill={squad.accent}
              fontSize="10.5"
              fontFamily="var(--font-mono)"
              letterSpacing="2"
            >
              SQUAD {squad.index}
            </text>
            <text
              x="400"
              y="253"
              textAnchor="middle"
              fill="#24141D"
              fontSize="12.5"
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

function MobileOrbitalCompact({ squad }) {
  const prefersReduced = useReducedMotion();

  return (
    <div className="space-y-6">
      {/* Centered Compact Orbital Ring (max-w-[280px]) */}
      <div className="relative w-full max-w-[280px] aspect-square mx-auto flex items-center justify-center select-none">
        <div
          className="absolute inset-4 rounded-full blur-2xl pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${squad.glow} 0%, rgba(251,207,232,0.22) 55%, transparent 78%)`,
          }}
        />
        <svg viewBox="0 0 280 280" className="relative z-10 w-full h-full">
          <circle
            cx="140"
            cy="140"
            r="122"
            fill="none"
            stroke="rgba(157,46,87,0.14)"
            strokeWidth="1"
            strokeDasharray="3 8"
          />
          <g
            style={{
              transformOrigin: "140px 140px",
              animation: prefersReduced ? "none" : "specularOrbitSpin 24s linear infinite",
            }}
          >
            <circle
              cx="140"
              cy="140"
              r="96"
              fill="none"
              stroke={squad.accent}
              strokeOpacity="0.42"
              strokeWidth="1.2"
              strokeDasharray="38 18 10 20"
            />
          </g>

          <AnimatePresence mode="wait">
            <motion.g
              key={squad.id}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.04 }}
              transition={{ duration: 0.25 }}
              style={{ transformOrigin: "140px 140px" }}
            >
              {squad.agents.map((ag, idx) => {
                const s = MOBILE_ORBIT_SLOTS[idx];
                const arcId = `mob-holo-${squad.id}-${idx}`;
                return (
                  <g key={ag.name}>
                    <path
                      id={arcId}
                      d={`M 140 140 Q ${s.cx} ${s.cy} ${s.nx} ${s.ny}`}
                      fill="none"
                      stroke={squad.accent}
                      strokeOpacity="0.48"
                      strokeWidth="1.2"
                    />
                    {!prefersReduced && (
                      <circle r="2.2" fill={squad.accent}>
                        <animateMotion dur={`${2.2 + idx * 0.3}s`} repeatCount="indefinite">
                          <mpath href={`#${arcId}`} />
                        </animateMotion>
                      </circle>
                    )}
                    <circle cx={s.nx} cy={s.ny} r="10" fill={squad.accent} fillOpacity="0.14" />
                    <circle
                      cx={s.nx}
                      cy={s.ny}
                      r="4"
                      fill="#FFFDFD"
                      stroke={squad.accent}
                      strokeWidth="1.8"
                    />
                  </g>
                );
              })}

              <circle
                cx="140"
                cy="140"
                r="38"
                fill="rgba(255,250,251,0.92)"
                stroke={squad.accent}
                strokeOpacity="0.45"
                strokeWidth="1.2"
              />
              <text
                x="140"
                y="135"
                textAnchor="middle"
                fill={squad.accent}
                fontSize="9.5"
                fontFamily="var(--font-mono)"
                letterSpacing="1.5"
              >
                SQUAD {squad.index}
              </text>
              <text
                x="140"
                y="151"
                textAnchor="middle"
                fill="#24141D"
                fontSize="11"
                fontWeight="600"
                fontFamily="var(--font-display)"
              >
                {squad.title}
              </text>
            </motion.g>
          </AnimatePresence>
        </svg>
      </div>

      {/* Crisp Hairline 4-Agent List Underneath (100% readable on 360px+) */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`list-${squad.id}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2 }}
          className="border-t border-[#9D2E57]/[0.12] divide-y divide-[#9D2E57]/[0.12]"
        >
          {squad.agents.map((ag) => (
            <div key={ag.name} className="py-3.5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className={`w-1.5 h-1.5 rounded-full mt-2 shrink-0 ${squad.dotClass}`} />
                <div className="min-w-0">
                  <p className="font-display text-sm font-semibold text-[#24141D]">{ag.name}</p>
                  <p className="text-xs font-mono text-[#4F3B47] mt-0.5">{ag.role}</p>
                </div>
              </div>
              <span className="text-[10px] font-mono text-[#886F7E] shrink-0 pt-1">
                {squad.index}
              </span>
            </div>
          ))}
        </motion.div>
      </AnimatePresence>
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
    <div className="min-h-dvh relative bg-[#FDF7F8] text-[#24141D] overflow-x-clip selection:bg-[#C84B70]/18">
      {/* Subtle Watercolor Blush Mist */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div
          className="aurora-rose absolute -top-48 left-1/4 w-[520px] sm:w-[680px] h-[520px] sm:h-[680px] rounded-full blur-3xl opacity-35"
          style={{
            background:
              "radial-gradient(circle, #FBCFE8 0%, rgba(233,213,255,0.45) 45%, transparent 72%)",
          }}
        />
        <div
          className="aurora-morpho absolute bottom-[-220px] right-1/5 w-[480px] sm:w-[640px] h-[480px] sm:h-[640px] rounded-full blur-3xl opacity-35"
          style={{
            background:
              "radial-gradient(circle, #FFE4E6 0%, rgba(251,207,232,0.4) 45%, transparent 72%)",
          }}
        />
      </div>

      {/* Ultra-Minimal Floating Navbar */}
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-[#FFFAFB]/85 border-b border-[#9D2E57]/[0.12] pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
          {/* Left: Wordmark + Calm Pulse Dot (zero wrapping) */}
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#197B58] opacity-55" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-[#197B58]" />
            </span>
            <span className="font-display font-bold tracking-[-0.03em] text-base sm:text-lg text-[#24141D] whitespace-nowrap">
              PhantomSwarm
            </span>
          </div>

          {/* Right: Live status on sm+, Optional Install, Refined Pill CTA */}
          <div className="flex items-center gap-4 sm:gap-7 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-2 text-xs font-mono text-[#4F3B47] tracking-tight whitespace-nowrap">
              <span
                className={`text-[10px] ${
                  isOnline ? "text-[#197B58]" : "text-[#A86416]"
                }`}
              >
                ●
              </span>
              <span>
                {isOnline ? "Online · 16 Agents" : "Standby · Syncing"}
                {isAuthenticated ? " · Session Active" : ""}
              </span>
            </span>

            {canInstall && (
              <button
                type="button"
                onClick={onInstallApp}
                className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-[#4F3B47] hover:text-[#24141D] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#C84B70]" />
                <span>Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrimaryAction}
              className="group inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#C84B70] to-[#A63D6E] hover:from-[#B83E63] hover:to-[#953160] px-4 py-1.5 text-xs font-semibold text-[#FFFDFD] shadow-[0_6px_20px_-6px_rgba(200,75,112,0.45)] transition-all cursor-pointer whitespace-nowrap"
            >
              <span>{isAuthenticated ? "Open Workspace" : "Enter Core"}</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#FFFDFD] group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>
        </div>
      </header>

      {/* Sculptural Full-Screen Hero */}
      <section className="relative z-10 min-h-[calc(100dvh-4rem)] lg:min-h-[92dvh] flex flex-col justify-between">
        <ChrysalisCanvas className="absolute inset-0 w-full h-full" />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-full lg:w-[60%] bg-gradient-to-r from-[#FDF7F8] via-[#FDF7F8]/82 to-transparent"
        />

        <div className="relative z-10 max-w-7xl mx-auto w-full px-5 sm:px-8 pt-14 sm:pt-24 pb-12 flex-1 flex items-center">
          <div className="max-w-2xl w-full space-y-6 sm:space-y-8">
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="text-[11px] font-mono uppercase tracking-[0.22em] sm:tracking-[0.26em] text-[#C84B70]"
            >
              Chrysalis Passive Reconnaissance OS
            </motion.p>

            <h1 className="font-display text-[33px] sm:text-6xl lg:text-7xl font-bold tracking-[-0.04em] leading-[1.02] text-[#24141D]">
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
                  className="block bg-gradient-to-r from-[#C84B70] via-[#A84D8C] to-[#7B52C4] bg-clip-text text-transparent"
                >
                  quietly evolved.
                </motion.span>
              </span>
            </h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="text-sm sm:text-lg text-[#4F3B47] max-w-xl leading-relaxed"
            >
              Sixteen synchronized intelligence agents mapping bug bounty scopes, fingerprinting
              live infrastructure, and drafting verifiable advisories 24/7.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.38, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 pt-1"
            >
              <MagneticMirrorButton
                onClick={handlePrimaryAction}
                className="w-full sm:w-auto"
              >
                <span>Launch Neural Brain</span>
                <ArrowRight className="w-4 h-4 text-[#FFFDFD] group-hover:translate-x-0.5 transition-transform" />
              </MagneticMirrorButton>

              <div className="flex items-center justify-between sm:justify-start gap-4">
                <button
                  type="button"
                  onClick={scrollToArchitecture}
                  className="inline-flex items-center gap-2 text-sm text-[#4F3B47] hover:text-[#24141D] border-b border-[#9D2E57]/25 hover:border-[#C84B70] pb-1 transition-colors cursor-pointer"
                >
                  <span>Explore Architecture</span>
                  <ArrowDown className="w-3.5 h-3.5 text-[#C84B70]" />
                </button>

                {canInstall && (
                  <button
                    type="button"
                    onClick={onInstallApp}
                    className="sm:hidden inline-flex items-center gap-1.5 text-xs font-mono text-[#4F3B47] border-b border-[#9D2E57]/25 pb-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#C84B70]" />
                    <span>Install App</span>
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        </div>

        {/* Bottom Hero Hairline Telemetry Strip (ZERO BOXES) */}
        <div className="relative z-10 border-t border-[#9D2E57]/[0.12] bg-[#FFFAFB]/80 backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 grid grid-cols-2 lg:grid-cols-4">
            {HERO_METRICS.map((metric, idx) => (
              <div
                key={metric.label}
                className={`py-4 sm:py-5 border-[#9D2E57]/[0.12] ${
                  idx % 2 === 0 ? "pr-4 border-r" : "pl-4 sm:pl-6 lg:border-r"
                } ${idx < 2 ? "border-b lg:border-b-0" : ""} ${
                  idx === 3 ? "lg:border-r-0" : ""
                } ${idx > 0 && idx < 3 ? "lg:px-6" : ""}`}
              >
                <div className="font-mono text-xl sm:text-3xl font-semibold tracking-tight text-[#24141D] tabular-nums">
                  {metric.figure}
                </div>
                <div className="text-[10px] sm:text-xs font-mono uppercase tracking-[0.14em] text-[#886F7E] mt-1">
                  {metric.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Borderless Interactive 4-Squad Stage */}
      <section
        id="squad-architecture"
        onMouseEnter={() => setIsHoveringStage(true)}
        onMouseLeave={() => setIsHoveringStage(false)}
        className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 py-16 sm:py-24 lg:py-32"
      >
        <div className="mb-10 sm:mb-16 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.24em] text-[#C84B70]">
              Swarm Architecture
            </p>
            <h2 className="font-display text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#24141D] mt-2">
              Four stages of passive intelligence.
            </h2>
          </div>
          <p className="text-sm text-[#4F3B47] max-w-md leading-relaxed">
            Inspect each squad to trace how continuous OSINT flows from discovery to structured
            bug bounty reports.
          </p>
        </div>

        {/* Mobile/Tablet View (< lg): Horizontal Scrollable Pills + Compact Ring + Hairline List */}
        <div className="lg:hidden space-y-8">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2 border-b border-[#9D2E57]/[0.12]">
            {SQUADS_STAGE.map((squad, idx) => {
              const isActive = idx === activeSquadIdx;
              return (
                <button
                  key={squad.id}
                  type="button"
                  onClick={() => setActiveSquadIdx(idx)}
                  className={`relative shrink-0 inline-flex items-center gap-2 px-3.5 py-2 text-xs font-mono transition-colors cursor-pointer ${
                    isActive ? "text-[#24141D] font-semibold" : "text-[#886F7E]"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="mobileSquadUnderline"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full"
                      style={{ background: squad.accent }}
                    />
                  )}
                  <span className={isActive ? squad.textClass : ""}>{squad.index}</span>
                  <span>{squad.title}</span>
                </button>
              );
            })}
          </div>

          <p className="text-sm text-[#4F3B47] leading-relaxed">{activeSquad.tagline}</p>

          <MobileOrbitalCompact squad={activeSquad} />
        </div>

        {/* Desktop View (lg:): 2-Column Editorial Index + Open Floating Ring with Outer Wing Labels */}
        <div className="hidden lg:grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5 border-t border-[#9D2E57]/[0.12]">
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
                  className="relative pl-6 py-7 border-b border-[#9D2E57]/[0.12] cursor-pointer outline-none group"
                >
                  {isActive && (
                    <motion.span
                      layoutId="activeSquadBeam"
                      transition={{ type: "spring", stiffness: 360, damping: 32 }}
                      className="absolute left-0 top-3 bottom-3 w-[2px] rounded-full"
                      style={{
                        background: squad.accent,
                      }}
                    />
                  )}

                  <div className="flex items-baseline justify-between gap-4">
                    <div className="flex items-baseline gap-5">
                      <span
                        className={`font-mono text-xs tracking-widest transition-colors duration-300 ${
                          isActive ? squad.textClass : "text-[#886F7E]"
                        }`}
                      >
                        {squad.index}
                      </span>
                      <h3
                        className={`font-display text-2xl xl:text-3xl font-semibold tracking-tight transition-colors duration-300 ${
                          isActive
                            ? "text-[#24141D]"
                            : "text-[#886F7E] group-hover:text-[#4F3B47]"
                        }`}
                      >
                        {squad.title}
                      </h3>
                    </div>

                    <span
                      className={`text-[11px] font-mono uppercase tracking-wider transition-opacity duration-300 ${
                        isActive ? "opacity-90 text-[#886F7E]" : "opacity-0"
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
                        <p className="text-sm text-[#4F3B47] pt-3 pl-10 max-w-md leading-relaxed">
                          {squad.tagline}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-7 lg:sticky lg:top-24">
            <DesktopOrbitalHologram squad={activeSquad} />
          </div>
        </div>
      </section>

      {/* Open Kinetic Neural Stream & Minimal Closing CTA */}
      <section className="relative z-10 border-t border-[#9D2E57]/[0.12] pt-8 pb-20 sm:pb-24">
        <div
          className="neural-marquee-wrapper overflow-hidden py-5 border-b border-[#9D2E57]/[0.12]"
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
                    <span className="font-mono text-xs sm:text-sm tracking-wide text-[#4F3B47] whitespace-nowrap px-4 sm:px-5">
                      {agentName}
                    </span>
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-[#C84B70]/70"
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div className="relative max-w-4xl mx-auto px-5 sm:px-8 pt-20 sm:pt-24 pb-8 text-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-0 w-[340px] sm:w-[560px] h-[220px] sm:h-[260px] rounded-full blur-3xl opacity-45"
            style={{
              background:
                "radial-gradient(ellipse at bottom, rgba(251,207,232,0.55) 0%, rgba(233,213,255,0.35) 45%, transparent 75%)",
            }}
          />

          <p className="relative z-10 text-[11px] font-mono uppercase tracking-[0.26em] text-[#C84B70] mb-4">
            Continuous Security Intelligence
          </p>
          <h2 className="relative z-10 font-display text-3xl sm:text-5xl font-bold tracking-[-0.03em] text-[#24141D] mb-8">
            Ready when every scope changes.
          </h2>
          <div className="relative z-10 flex justify-center">
            <MagneticMirrorButton onClick={handlePrimaryAction} className="w-full sm:w-auto">
              <span>
                {isAuthenticated ? "Open Workspace" : "Enter Mission Control"}
              </span>
              <ArrowRight className="w-4 h-4 text-[#FFFDFD] group-hover:translate-x-0.5 transition-transform" />
            </MagneticMirrorButton>
          </div>
        </div>
      </section>

      <footer className="relative z-10 border-t border-[#9D2E57]/[0.12] pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] font-mono text-[#886F7E] text-center sm:text-left">
          <span>PhantomSwarm · Passive Recon Engine</span>
          <span>100% Read-Only Telemetry · Zero Intrusion</span>
        </div>
      </footer>
    </div>
  );
}
