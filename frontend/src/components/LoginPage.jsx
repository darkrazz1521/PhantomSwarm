import React, { useState } from "react";
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, ShieldCheck, User } from "lucide-react";
import { API_BASE_URL, api, setAuthToken } from "../api";

export default function LoginPage({ onLoginSuccess, notice = "" }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(notice || "");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    setError("");
    setSubmitting(true);
    try {
      const res = await api.login(username.trim(), password);
      setAuthToken(res.access_token, res.username || username.trim());
      onLoginSuccess(res);
    } catch (err) {
      setError(err?.message || "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070A0F] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      {/* Subtle tactical grid backdrop */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "radial-gradient(circle at 50% 20%, rgba(6, 182, 212, 0.16), transparent 55%)",
        }}
      />

      <div className="relative z-10 w-full max-w-md bg-[#0D131C] border border-[#1E293B] rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-[#1E293B] flex items-center gap-3 bg-[#070A0F]/40">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-400 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-slate-100">
              PhantomSwarm
            </h1>
            <p className="text-[11px] font-mono uppercase tracking-widest text-cyan-400">
              Mission Control · Operator Auth
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="font-mono break-words">{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="login-username"
              className="block text-xs font-mono uppercase tracking-wider text-slate-400"
            >
              Username
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="login-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#070A0F] border border-[#1E293B] text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-xs font-mono uppercase tracking-wider text-slate-400"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter operator password"
                className="w-full pl-9 pr-10 py-2.5 rounded-lg bg-[#070A0F] border border-[#1E293B] text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 cursor-pointer"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-sm font-semibold tracking-wide transition-colors disabled:opacity-60 cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                <span>Authenticating...</span>
              </>
            ) : (
              <span>Sign In to Mission Control</span>
            )}
          </button>

          <div className="pt-2 border-t border-[#1E293B] flex items-center justify-between text-[11px] font-mono text-slate-500">
            <span>API TARGET</span>
            <span className="text-slate-400 truncate max-w-[230px]">{API_BASE_URL}</span>
          </div>
        </form>
      </div>
    </div>
  );
}
