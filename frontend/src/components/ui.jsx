import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, Check, Copy, ShieldAlert } from "lucide-react";

const STATUS_STYLES = {
  success: "bg-[#4DC496]/12 text-[#4DC496] border-[#4DC496]/25",
  ok: "bg-[#4DC496]/12 text-[#4DC496] border-[#4DC496]/25",
  connected: "bg-[#4DC496]/12 text-[#4DC496] border-[#4DC496]/25",
  verified: "bg-[#4DC496]/12 text-[#4DC496] border-[#4DC496]/25",
  submitted: "bg-[#4DC496]/12 text-[#4DC496] border-[#4DC496]/25",
  inspected: "bg-[#67B3E8]/12 text-[#67B3E8] border-[#67B3E8]/25",
  reviewed: "bg-[#A78BFA]/12 text-[#A78BFA] border-[#A78BFA]/25",
  triaged: "bg-[#A78BFA]/12 text-[#A78BFA] border-[#A78BFA]/25",
  hackertarget: "bg-[#67B3E8]/12 text-[#67B3E8] border-[#67B3E8]/25",
  discovered: "bg-[#7C8CF8]/12 text-[#7C8CF8] border-[#7C8CF8]/25",
  draft: "bg-[#E2B35A]/12 text-[#E2B35A] border-[#E2B35A]/25",
  raw: "bg-[#E2B35A]/12 text-[#E2B35A] border-[#E2B35A]/25",
  skipped: "bg-[#E2B35A]/12 text-[#E2B35A] border-[#E2B35A]/25",
  "crt.sh": "bg-[#A78BFA]/12 text-[#A78BFA] border-[#A78BFA]/25",
  error: "bg-[#E06C75]/12 text-[#E06C75] border-[#E06C75]/30",
  disconnected: "bg-[#E06C75]/12 text-[#E06C75] border-[#E06C75]/30",
  dismissed: "bg-white/[0.04] text-[#7D8699] border-white/[0.08]",
  idle: "bg-[#161922] text-[#7D8699] border-white/[0.08]",
};

const SEVERITY_STYLES = {
  critical: "bg-[#E06C75]/15 text-[#E06C75] border-[#E06C75]/35",
  high: "bg-[#E06C75]/12 text-[#E06C75] border-[#E06C75]/25",
  medium: "bg-[#E2B35A]/12 text-[#E2B35A] border-[#E2B35A]/25",
  low: "bg-[#67B3E8]/12 text-[#67B3E8] border-[#67B3E8]/25",
  none: "bg-[#161922] text-[#7D8699] border-white/[0.08]",
};

export function ButterflyEmblem({ className = "w-6 h-6" }) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="psWingL" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#67B3E8" />
          <stop offset="52%" stopColor="#7C8CF8" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
        <linearGradient id="psWingR" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#A78BFA" />
          <stop offset="52%" stopColor="#7C8CF8" />
          <stop offset="100%" stopColor="#67B3E8" />
        </linearGradient>
      </defs>
      <path
        d="M32 30 C23 12, 6 10, 10 28 C12 37, 24 35, 32 32 Z"
        fill="url(#psWingL)"
        fillOpacity="0.88"
      />
      <path
        d="M32 34 C24 37, 13 43, 16 53 C20 57, 29 50, 32 39 Z"
        fill="url(#psWingL)"
        fillOpacity="0.68"
      />
      <path
        d="M32 30 C41 12, 58 10, 54 28 C52 37, 40 35, 32 32 Z"
        fill="url(#psWingR)"
        fillOpacity="0.88"
      />
      <path
        d="M32 34 C40 37, 51 43, 48 53 C44 57, 35 50, 32 39 Z"
        fill="url(#psWingR)"
        fillOpacity="0.68"
      />
      <polygon points="32,18 35,32 32,46 29,32" fill="#ECEEF2" />
    </svg>
  );
}

export function AtmosphericBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 pointer-events-none overflow-hidden bg-[#0F1117]"
    >
      <div
        className="aurora-rose absolute -top-44 -left-32 w-[620px] h-[620px] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(124, 140, 248, 0.065) 0%, rgba(124, 140, 248, 0.02) 45%, transparent 72%)",
        }}
      />
      <div
        className="aurora-orchid absolute -top-32 right-[-12%] w-[640px] h-[640px] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(103, 179, 232, 0.05) 0%, rgba(167, 139, 250, 0.02) 45%, transparent 72%)",
        }}
      />
      <div
        className="aurora-morpho absolute bottom-[-20%] left-[22%] w-[680px] h-[540px] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(124, 140, 248, 0.045) 0%, rgba(103, 179, 232, 0.018) 46%, transparent 74%)",
        }}
      />
    </div>
  );
}

const staggerListVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.03 },
  },
};

export function StaggerList({ children, className = "", ...props }) {
  const prefersReduced = useReducedMotion();
  return (
    <motion.div
      variants={prefersReduced ? undefined : staggerListVariants}
      initial={prefersReduced ? false : "hidden"}
      animate="visible"
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
}

export function EditorialRow({
  children,
  className = "",
  onClick,
  as = "div",
  ...motionProps
}) {
  const prefersReduced = useReducedMotion();
  const MotionTag = as === "article" ? motion.article : motion.div;

  return (
    <MotionTag
      onClick={onClick}
      variants={
        prefersReduced
          ? undefined
          : {
              hidden: { opacity: 0, y: 8 },
              visible: {
                opacity: 1,
                y: 0,
                transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
              },
            }
      }
      exit={
        prefersReduced
          ? undefined
          : { opacity: 0, x: -14, transition: { duration: 0.16, ease: "easeOut" } }
      }
      className={`group relative border-b border-white/[0.08] transition-colors hover:bg-[#1C202B]/55 ${className}`}
      {...motionProps}
    >
      {!prefersReduced && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-gradient-to-b from-[#7C8CF8]/0 via-[#7C8CF8]/80 to-[#67B3E8]/0 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        />
      )}
      {children}
    </MotionTag>
  );
}

export function SmoothAccordion({ open, children, className = "" }) {
  const prefersReduced = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={prefersReduced ? false : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={prefersReduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className={`overflow-hidden ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function MagneticButton({
  children,
  onClick,
  disabled = false,
  className = "",
  type = "button",
  ...rest
}) {
  const btnRef = useRef(null);
  const prefersReduced = useReducedMotion();
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const handleMouseMove = (e) => {
    if (prefersReduced || disabled || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    setOffset({ x: dx * 0.14, y: dy * 0.18 });
  };

  const handleMouseLeave = () => {
    setOffset({ x: 0, y: 0 });
  };

  return (
    <motion.button
      ref={btnRef}
      type={type}
      disabled={disabled}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      animate={prefersReduced ? undefined : { x: offset.x, y: offset.y }}
      transition={{ type: "spring", stiffness: 280, damping: 18, mass: 0.4 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      className={className}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

export function MirrorGlassCard({
  children,
  className = "",
  disableTilt = false,
  onMouseMove,
  onMouseLeave,
  onClick,
  ...motionProps
}) {
  const cardRef = useRef(null);
  const prefersReduced = useReducedMotion();

  const handleMouseMove = useCallback(
    (e) => {
      if (!prefersReduced && cardRef.current) {
        const rect = cardRef.current.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        cardRef.current.style.setProperty("--mouse-x", `${px}px`);
        cardRef.current.style.setProperty("--mouse-y", `${py}px`);

        if (!disableTilt && rect.width > 0 && rect.height > 0) {
          const rx = ((py / rect.height) - 0.5) * -4.2;
          const ry = ((px / rect.width) - 0.5) * 4.2;
          cardRef.current.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
        }
      }
      if (onMouseMove) onMouseMove(e);
    },
    [disableTilt, onMouseMove, prefersReduced],
  );

  const handleMouseLeave = useCallback(
    (e) => {
      if (cardRef.current && !disableTilt) {
        cardRef.current.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)";
      }
      if (onMouseLeave) onMouseLeave(e);
    },
    [disableTilt, onMouseLeave],
  );

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      style={{ transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)" }}
      className={`mirror-glass-card bg-[#161922]/85 backdrop-blur-2xl border border-white/[0.08] rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.38)] ${className}`}
      {...motionProps}
    >
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
}

export const SpotlightCard = MirrorGlassCard;

export function CountUpNumber({ value, duration = 550 }) {
  const target = Number(value) || 0;
  const prefersReduced = useReducedMotion();
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(target);
      prevRef.current = target;
      return undefined;
    }

    const startVal = prevRef.current;
    if (startVal === target) {
      setDisplay(target);
      return undefined;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startVal + (target - startVal) * eased);
      setDisplay(current);
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevRef.current = target;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, duration, prefersReduced]);

  return <span className="tabular-nums">{display.toLocaleString()}</span>;
}

export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied!",
  compact = false,
  className = "",
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e) => {
    e.stopPropagation();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(String(text));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API restricted
    }
  };

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      whileHover={{ scale: 1.02 }}
      onClick={handleCopy}
      title={copied ? copiedLabel : label}
      className={`inline-flex items-center gap-1.5 rounded-lg border transition-colors cursor-pointer ${
        compact ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
      } ${
        copied
          ? "border-[#4DC496]/35 bg-[#4DC496]/12 text-[#4DC496]"
          : "border-white/[0.1] bg-[#161922] hover:bg-[#1C202B] text-[#B4BCCB] hover:text-[#ECEEF2]"
      } ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {copied ? (
          <motion.span
            key="copied"
            initial={{ scale: 0.5, opacity: 0, rotate: -20 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            exit={{ scale: 0.5, opacity: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 24 }}
            className="inline-flex items-center gap-1"
          >
            <Check className="w-3.5 h-3.5 text-[#4DC496]" />
            {!compact && <span>{copiedLabel}</span>}
          </motion.span>
        ) : (
          <motion.span
            key="idle"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="inline-flex items-center gap-1"
          >
            <Copy className="w-3.5 h-3.5" />
            {!compact && <span>{label}</span>}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}

export function StatusBadge({ value, className = "" }) {
  const key = String(value || "idle").toLowerCase();
  const style = STATUS_STYLES[key] || STATUS_STYLES.idle;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono uppercase tracking-wider tabular-nums ${style} ${className}`}
    >
      {key}
    </span>
  );
}

export function SeverityBadge({ severity, cvssScore }) {
  const key = String(severity || "low").toLowerCase();
  const style = SEVERITY_STYLES[key] || SEVERITY_STYLES.low;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-mono uppercase tracking-wider tabular-nums ${style}`}
    >
      <span>{key}</span>
      {cvssScore !== undefined && cvssScore !== null && (
        <span className="border-l border-current/25 pl-1.5 font-semibold">
          {Number(cvssScore).toFixed(1)}
        </span>
      )}
    </span>
  );
}

export function HttpStatusPill({ code, status }) {
  if (code === null || code === undefined) {
    if (status === "inspected") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#E06C75]/25 bg-[#E06C75]/10 text-[#E06C75] font-mono text-[11px] tabular-nums">
          UNREACHABLE
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-white/[0.08] bg-white/[0.03] text-[#7D8699] font-mono text-[11px] tabular-nums">
        {status === "retry_pending" ? "Retrying · —" : "Queued · —"}
      </span>
    );
  }
  const num = Number(code);
  let style = "border-white/[0.08] bg-[#161922] text-[#B4BCCB]";
  if (num >= 200 && num < 300) {
    style = "border-[#4DC496]/25 bg-[#4DC496]/12 text-[#4DC496]";
  } else if (num >= 300 && num < 400) {
    style = "border-[#67B3E8]/25 bg-[#67B3E8]/12 text-[#67B3E8]";
  } else if (num >= 400 && num < 500) {
    style = "border-[#E2B35A]/25 bg-[#E2B35A]/12 text-[#E2B35A]";
  } else if (num >= 500) {
    style = "border-[#E06C75]/30 bg-[#E06C75]/12 text-[#E06C75]";
  }
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md border font-mono text-[11px] font-semibold tabular-nums ${style}`}
    >
      {num}
    </span>
  );
}

function SkeletonBlock({ className = "" }) {
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-[#161922] border border-white/[0.08] skeleton-shimmer ${className}`}
    />
  );
}

export function SkeletonLoader({ variant = "cards" }) {
  if (variant === "brain") {
    return (
      <div className="space-y-4">
        <SkeletonBlock className="h-14" />
        <SkeletonBlock className="h-[580px]" />
      </div>
    );
  }

  if (variant === "command-center") {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-28" />
          ))}
        </div>
        <SkeletonBlock className="h-24" />
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-64" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === "table") {
    return (
      <div className="space-y-4">
        <SkeletonBlock className="h-14" />
        <div className="bg-[#161922] border border-white/[0.08] rounded-2xl p-4 space-y-3">
          {Array.from({ length: 7 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-12" />
          ))}
        </div>
      </div>
    );
  }

  if (variant === "split-pane") {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[560px]">
        <div className="lg:col-span-4 space-y-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-24" />
          ))}
        </div>
        <SkeletonBlock className="lg:col-span-8 h-[560px]" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SkeletonBlock className="h-14" />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-44" />
        ))}
      </div>
    </div>
  );
}

export function EmptyState({ title, description, icon: Icon = ShieldAlert, action = null }) {
  return (
    <MirrorGlassCard
      disableTilt
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="text-center py-16 px-6"
    >
      <div className="flex flex-col items-center justify-center">
        <div className="w-12 h-12 rounded-xl bg-[#0F1117] border border-white/[0.08] flex items-center justify-center mb-3 text-[#7C8CF8]">
          <Icon className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-semibold text-[#ECEEF2]">{title}</h3>
        {description && <p className="text-xs text-[#B4BCCB] mt-1 max-w-md">{description}</p>}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </MirrorGlassCard>
  );
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  const isAuth = Boolean(error.isAuthError || error.status === 401 || error.status === 403);
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-[#E06C75]/30 bg-[#E06C75]/10 text-[#ECEEF2]"
    >
      <div className="flex items-start gap-2.5 text-sm">
        <AlertTriangle className="w-4 h-4 text-[#E06C75] shrink-0 mt-0.5" />
        <div>
          <p className="font-medium text-[#E06C75]">
            {isAuth ? "Session Expired or Unauthorized" : "Telemetry Request Failed"}
          </p>
          <p className="text-xs text-[#B4BCCB] font-mono mt-0.5">{error.message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1.5 rounded-lg bg-[#161922] hover:bg-[#1C202B] border border-white/[0.1] text-[#ECEEF2] text-xs font-medium transition-colors cursor-pointer"
        >
          Retry
        </button>
      )}
    </motion.div>
  );
}

export function formatAgentTitle(name) {
  return String(name || "")
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatTimestamp(isoString) {
  if (!isoString) return "—";
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return String(isoString);
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatDurationMs(ms) {
  if (ms === null || ms === undefined) return "—";
  const num = Number(ms);
  if (Number.isNaN(num)) return "—";
  if (num >= 1000) return `${(num / 1000).toFixed(2)}s`;
  return `${Math.round(num)}ms`;
}
