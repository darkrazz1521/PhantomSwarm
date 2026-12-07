import React from "react";
import { AlertTriangle, KeyRound, Loader2, ShieldAlert } from "lucide-react";

const STATUS_STYLES = {
  success: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  ok: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  connected: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  verified: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  submitted: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
  inspected: "bg-cyan-500/10 text-cyan-400 border-cyan-500/30",
  reviewed: "bg-cyan-500/10 text-cyan-400 border-cyan-500/30",
  triaged: "bg-cyan-500/10 text-cyan-400 border-cyan-500/30",
  hackertarget: "bg-cyan-500/10 text-cyan-400 border-cyan-500/30",
  discovered: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  draft: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  raw: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  skipped: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  "crt.sh": "bg-amber-500/10 text-amber-400 border-amber-500/30",
  error: "bg-rose-500/10 text-rose-400 border-rose-500/30",
  disconnected: "bg-rose-500/10 text-rose-400 border-rose-500/30",
  dismissed: "bg-slate-700/30 text-slate-400 border-slate-600/40",
  idle: "bg-slate-800/60 text-slate-400 border-slate-700/60",
};

const SEVERITY_STYLES = {
  critical: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  high: "bg-rose-500/10 text-rose-400 border-rose-500/30",
  medium: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  low: "bg-cyan-500/10 text-cyan-400 border-cyan-500/30",
  none: "bg-slate-800/60 text-slate-400 border-slate-700",
};

export function StatusBadge({ value, className = "" }) {
  const key = String(value || "idle").toLowerCase();
  const style = STATUS_STYLES[key] || STATUS_STYLES.idle;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-mono uppercase tracking-wider ${style} ${className}`}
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
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-mono uppercase tracking-wider ${style}`}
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
      <span className="inline-flex items-center px-2 py-0.5 rounded border border-slate-800 bg-slate-900/80 text-slate-500 font-mono text-xs">
        UNREACHABLE
      </span>
    );
  }
  const num = Number(code);
  let style = "border-slate-700 bg-slate-800/60 text-slate-300";
  if (num >= 200 && num < 300) {
    style = "border-emerald-500/30 bg-emerald-500/10 text-emerald-400";
  } else if (num >= 300 && num < 400) {
    style = "border-cyan-500/30 bg-cyan-500/10 text-cyan-400";
  } else if (num >= 400 && num < 500) {
    style = "border-amber-500/30 bg-amber-500/10 text-amber-400";
  } else if (num >= 500) {
    style = "border-rose-500/30 bg-rose-500/10 text-rose-400";
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded border font-mono text-xs ${style}`}>
      {num}
    </span>
  );
}

export function LoadingState({ label = "Synchronizing telemetry..." }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 bg-[#0D131C] border border-[#1E293B] rounded-xl">
      <Loader2 className="w-7 h-7 text-cyan-400 animate-spin mb-3" />
      <p className="text-sm font-mono text-slate-400">{label}</p>
    </div>
  );
}

export function EmptyState({ title, description, icon: Icon = ShieldAlert, action = null }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6 bg-[#0D131C] border border-[#1E293B] rounded-xl">
      <div className="w-11 h-11 rounded-lg bg-slate-900 border border-[#1E293B] flex items-center justify-center mb-3 text-slate-400">
        <Icon className="w-5 h-5" />
      </div>
      <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
      {description && <p className="text-xs text-slate-400 mt-1 max-w-md">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ error, onOpenKeyModal, onRetry }) {
  if (!error) return null;
  const isAuth = Boolean(error.isAuthError || error.status === 401 || error.status === 403);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200">
      <div className="flex items-start gap-2.5 text-sm">
        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
        <div>
          <p className="font-medium text-rose-300">
            {isAuth ? "Operator Authorization Required" : "Telemetry Request Failed"}
          </p>
          <p className="text-xs text-rose-200/80 font-mono mt-0.5">{error.message}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {isAuth && onOpenKeyModal && (
          <button
            type="button"
            onClick={onOpenKeyModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-medium transition-colors cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Set Operator Key
          </button>
        )}
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-lg bg-slate-900/80 hover:bg-slate-800 border border-[#1E293B] text-slate-200 text-xs font-medium transition-colors cursor-pointer"
          >
            Retry
          </button>
        )}
      </div>
    </div>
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
