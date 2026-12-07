import React, { useEffect, useState } from "react";
import { Clock, Eye, EyeOff, KeyRound, Lock, Trash2, Unlock, X } from "lucide-react";
import { API_BASE_URL } from "../api";

const POLL_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "30s", value: 30000 },
  { label: "60s", value: 60000 },
];

export default function OperatorKeyModal({
  isOpen,
  onClose,
  currentKey,
  pollInterval,
  onSave,
  onClear,
  onPollIntervalChange,
}) {
  const [draftKey, setDraftKey] = useState(currentKey || "");
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraftKey(currentKey || "");
      setShowKey(false);
    }
  }, [isOpen, currentKey]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(draftKey);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md bg-[#0D131C] border border-[#1E293B] rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1E293B]">
          <div className="flex items-center gap-2.5">
            {currentKey ? (
              <Unlock className="w-4 h-4 text-emerald-400" />
            ) : (
              <Lock className="w-4 h-4 text-amber-400" />
            )}
            <h2 className="text-sm font-semibold text-slate-100">
              Operator Authentication & Polling
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          <div className="space-y-1.5">
            <label
              htmlFor="operator-key-input"
              className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-slate-400"
            >
              <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
              X-Cron-Secret (Operator Key)
            </label>
            <p className="text-xs text-slate-500">
              Stored locally in browser <code className="font-mono text-slate-400">localStorage</code>{" "}
              and sent on POST/PATCH control requests to{" "}
              <code className="font-mono text-cyan-400">{API_BASE_URL}</code>.
            </p>
            <div className="relative mt-2">
              <input
                id="operator-key-input"
                type={showKey ? "text" : "password"}
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="Paste your CRON_SECRET..."
                autoComplete="off"
                className="w-full pr-10 pl-3 py-2 rounded-lg bg-[#070A0F] border border-[#1E293B] text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                aria-label={showKey ? "Hide operator key" : "Show operator key"}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-slate-400">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              Auto-Refresh Polling
            </div>
            <div className="grid grid-cols-3 gap-2">
              {POLL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onPollIntervalChange(opt.value)}
                  className={`py-2 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                    pollInterval === opt.value
                      ? "bg-cyan-500/15 border-cyan-500/45 text-cyan-300 font-semibold"
                      : "bg-[#070A0F] border-[#1E293B] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#1E293B]">
            <button
              type="button"
              onClick={() => {
                setDraftKey("");
                onClear();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Key
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg border border-[#1E293B] bg-[#070A0F] text-slate-300 hover:text-slate-100 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
