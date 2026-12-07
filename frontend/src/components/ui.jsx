import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, Check, Copy, ShieldAlert } from "lucide-react";

const STATUS_STYLES = {
  success:
    "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.16)]",
  ok: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.16)]",
  connected:
    "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.16)]",
  verified:
    "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.16)]",
  submitted:
    "bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.16)]",
  inspected:
    "bg-cyan-500/10 text-cyan-300 border-cyan-500/30 shadow-[0_0_12px_rgba(6,182,212,0.16)]",
  reviewed:
    "bg-cyan-500/10 text-cyan-300 border-cyan-500/30 shadow-[0_0_12px_rgba(6,182,212,0.16)]",
  triaged:
    "bg-cyan-500/10 text-cyan-300 border-cyan-500/30 shadow-[0_0_12px_rgba(6,182,212,0.16)]",
  hackertarget:
    "bg-cyan-500/10 text-cyan-300 border-cyan-500/30 shadow-[0_0_12px_rgba(6,182,212,0.14)]",
  discovered:
    "bg-amber-500/10 text-amber-300 border-amber-500/30 shadow-[0_0_12px_rgba(245,158,11,0.14)]",
  draft:
    "bg-amber-500/10 text-amber-300 border-amber-500/30 shadow-[0_0_12px_rgba(245,158,11,0.14)]",
  raw: "bg-amber-500/10 text-amber-300 border-amber-500/30 shadow-[0_0_12px_rgba(245,158,11,0.14)]",
  skipped:
    "bg-amber-500/10 text-amber-300 border-amber-500/30 shadow-[0_0_10px_rgba(245,158,11,0.12)]",
  "crt.sh":
    "bg-amber-500/10 text-amber-300 border-amber-500/30 shadow-[0_0_10px_rgba(245,158,11,0.12)]",
  error:
    "bg-rose-500/10 text-rose-400 border-rose-500/35 shadow-[0_0_14px_rgba(244,63,94,0.2)]",
  disconnected:
    "bg-rose-500/10 text-rose-400 border-rose-500/35 shadow-[0_0_14px_rgba(244,63,94,0.2)]",
  dismissed: "bg-slate-800/50 text-slate-400 border-white/[0.08]",
  idle: "bg-slate-900/70 text-slate-400 border-white/[0.08]",
};

const SEVERITY_STYLES = {
  critical:
    "bg-rose-500/15 text-rose-300 border-rose-500/45 shadow-[0_0_14px_rgba(244,63,94,0.22)]",
  high: "bg-rose-500/10 text-rose-400 border-rose-500/35 shadow-[0_0_12px_rgba(244,63,94,0.15)]",
  medium:
    "bg-amber-500/10 text-amber-300 border-amber-500/35 shadow-[0_0_12px_rgba(245,158,11,0.15)]",
  low: "bg-cyan-500/10 text-cyan-300 border-cyan-500/30 shadow-[0_0_10px_rgba(6,182,212,0.14)]",
  none: "bg-slate-900/70 text-slate-400 border-white/[0.08]",
};

export function AtmosphericBackdrop() {
  return (
    <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
      <div className="absolute inset-0 bg-[#04060A]" />
      <div className="absolute inset-0 tactical-dot-grid opacity-60" />
      <div
        className="ambient-mesh-cyan absolute -top-36 -left-32 w-[540px] h-[540px] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(6, 182, 212, 0.14) 0%, rgba(6, 182, 212, 0.03) 45%, transparent 72%)",
        }}
      />
      <div
        className="ambient-mesh-emerald absolute -top-40 -right-32 w-[560px] h-[560px] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(16, 185, 129, 0.12) 0%, rgba(16, 185, 129, 0.02) 45%, transparent 72%)",
        }}
      />
      <div className="absolute inset-0 obsidian-noise" />
    </div>
  );
}

export function SpotlightCard({
  children,
  className = "",
  onMouseMove,
  onClick,
  ...motionProps
}) {
  const cardRef = useRef(null);
  const prefersReduced = useReducedMotion();

  const handleMouseMove = useCallback(
    (e) => {
      if (!prefersReduced && cardRef.current) {
        const rect = cardRef.current.getBoundingClientRect();
        cardRef.current.style.setProperty("--mouse-x", `${e.clientX - rect.left}px`);
        cardRef.current.style.setProperty("--mouse-y", `${e.clientY - rect.top}px`);
      }
      if (onMouseMove) onMouseMove(e);
    },
    [onMouseMove, prefersReduced],
  );

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onClick={onClick}
      className={`spotlight-card bg-[#0B1018]/80 backdrop-blur-xl border border-white/[0.07] rounded-xl ${className}`}
      {...motionProps}
    >
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
}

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
      // Clipboard API blocked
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
          ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.22)]"
          : "border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300"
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
            <Check className="w-3.5 h-3.5 text-emerald-400" />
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

export function HttpStatusPill({ code }) {
  if (code === null || code === undefined) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-white/[0.08] bg-slate-950/80 text-slate-500 font-mono text-[11px] tabular-nums">
        UNREACHABLE
      </span>
    );
  }
  const num = Number(code);
  let style = "border-white/[0.08] bg-slate-900/70 text-slate-300";
  if (num >= 200 && num < 300) {
    style =
      "border-emerald-500/35 bg-emerald-500/10 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.18)]";
  } else if (num >= 300 && num < 400) {
    style =
      "border-cyan-500/35 bg-cyan-500/10 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.18)]";
  } else if (num >= 400 && num < 500) {
    style =
      "border-amber-500/35 bg-amber-500/10 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.16)]";
  } else if (num >= 500) {
    style =
      "border-rose-500/35 bg-rose-500/10 text-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.2)]";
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
      className={`relative overflow-hidden rounded-lg bg-[#0B1018]/80 border border-white/[0.06] skeleton-shimmer ${className}`}
    />
  );
}

export function SkeletonLoader({ variant = "cards" }) {
  if (variant === "command-center") {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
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
        <div className="bg-[#0B1018]/80 border border-white/[0.07] rounded-xl p-4 space-y-3">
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
    <SpotlightCard
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="text-center py-16 px-6"
    >
      <div className="flex flex-col items-center justify-center">
        <div className="w-12 h-12 rounded-xl bg-slate-950/90 border border-white/[0.08] flex items-center justify-center mb-3 text-cyan-400/80 shadow-inner">
          <Icon className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
        {description && <p className="text-xs text-slate-400 mt-1 max-w-md">{description}</p>}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </SpotlightCard>
  );
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  const isAuth = Boolean(error.isAuthError || error.status === 401 || error.status === 403);
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-rose-500/35 bg-rose-500/10 backdrop-blur-md text-rose-200"
    >
      <div className="flex items-start gap-2.5 text-sm">
        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
        <div>
          <p className="font-medium text-rose-300">
            {isAuth ? "Session Expired or Unauthorized" : "Telemetry Request Failed"}
          </p>
          <p className="text-xs text-rose-200/80 font-mono mt-0.5">{error.message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1.5 rounded-lg bg-slate-950/80 hover:bg-slate-900 border border-white/[0.08] text-slate-200 text-xs font-medium transition-colors cursor-pointer"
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
