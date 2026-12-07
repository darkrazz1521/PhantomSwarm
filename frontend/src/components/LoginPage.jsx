import React, { useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Eye, EyeOff, Loader2, Lock, ShieldCheck, User } from "lucide-react";
import { API_BASE_URL, api, setAuthToken } from "../api";
import { AtmosphericBackdrop, SpotlightCard } from "./ui";

const formVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.07, delayChildren: 0.1 },
  },
};

const fieldVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: "spring", stiffness: 360, damping: 28 },
  },
};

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
    <div className="min-h-screen bg-[#04060A] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      <AtmosphericBackdrop />

      {/* Rotating Concentric Tactical Radar SVG Backdrop */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-0 overflow-hidden">
        <motion.svg
          viewBox="0 0 600 600"
          className="w-[680px] h-[680px] opacity-30"
          animate={{ rotate: 360 }}
          transition={{ duration: 75, repeat: Infinity, ease: "linear" }}
        >
          <circle
            cx="300"
            cy="300"
            r="140"
            fill="none"
            stroke="rgba(6, 182, 212, 0.25)"
            strokeWidth="1"
            strokeDasharray="6 10"
          />
          <circle
            cx="300"
            cy="300"
            r="220"
            fill="none"
            stroke="rgba(16, 185, 129, 0.18)"
            strokeWidth="1"
            strokeDasharray="2 14"
          />
          <circle
            cx="300"
            cy="300"
            r="290"
            fill="none"
            stroke="rgba(148, 163, 184, 0.12)"
            strokeWidth="1"
          />
          <line x1="300" y1="10" x2="300" y2="590" stroke="rgba(6, 182, 212, 0.08)" strokeWidth="1" />
          <line x1="10" y1="300" x2="590" y2="300" stroke="rgba(6, 182, 212, 0.08)" strokeWidth="1" />
        </motion.svg>

        <motion.svg
          viewBox="0 0 400 400"
          className="absolute w-[420px] h-[420px] opacity-25"
          animate={{ rotate: -360 }}
          transition={{ duration: 48, repeat: Infinity, ease: "linear" }}
        >
          <path
            d="M 200 20 A 180 180 0 0 1 380 200"
            fill="none"
            stroke="rgba(6, 182, 212, 0.55)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M 200 380 A 180 180 0 0 1 20 200"
            fill="none"
            stroke="rgba(16, 185, 129, 0.4)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </motion.svg>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -12, scale: 0.98 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-md"
      >
        <SpotlightCard className="shadow-[0_24px_80px_rgba(0,0,0,0.7)] rounded-2xl">
          <div className="px-6 py-5 border-b border-white/[0.07] flex items-center gap-3.5 bg-slate-950/40">
            {/* Animated Pulsing Emblem */}
            <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
              <motion.span
                className="absolute inset-0 rounded-xl border border-cyan-400/50"
                animate={{ scale: [1, 1.18, 1], opacity: [0.6, 0.15, 0.6] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
              />
              <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-300 shadow-[0_0_20px_rgba(6,182,212,0.22)]">
                <ShieldCheck className="w-6 h-6" />
              </div>
            </div>

            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-100">
                PhantomSwarm
              </h1>
              <p className="text-[11px] font-mono uppercase tracking-widest text-cyan-400">
                Mission Control · Tactical Auth
              </p>
            </div>
          </div>

          <motion.form
            onSubmit={handleSubmit}
            variants={formVariants}
            initial="hidden"
            animate="visible"
            className="p-6 space-y-5"
          >
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                role="alert"
                className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="font-mono break-words">{error}</span>
              </motion.div>
            )}

            <motion.div variants={fieldVariants} className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-[11px] font-mono uppercase tracking-wider text-slate-400"
              >
                Operator Username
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
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#04060A]/90 border border-white/[0.08] text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400/70 focus:ring-2 focus:ring-cyan-500/20 transition-all"
                />
              </div>
            </motion.div>

            <motion.div variants={fieldVariants} className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-[11px] font-mono uppercase tracking-wider text-slate-400"
              >
                Passphrase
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
                  className="w-full pl-9 pr-10 py-2.5 rounded-lg bg-[#04060A]/90 border border-white/[0.08] text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-cyan-400/70 focus:ring-2 focus:ring-cyan-500/20 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </motion.div>

            <motion.div variants={fieldVariants}>
              <motion.button
                type="submit"
                disabled={submitting}
                whileTap={{ scale: 0.985 }}
                className="relative overflow-hidden w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-gradient-to-r from-cyan-500/25 via-cyan-400/20 to-emerald-500/25 hover:from-cyan-500/35 hover:to-emerald-500/35 border border-cyan-400/45 text-cyan-100 text-sm font-semibold tracking-wide shadow-[0_0_24px_rgba(6,182,212,0.18)] transition-all disabled:opacity-75 cursor-pointer"
              >
                {submitting && (
                  <motion.span
                    className="absolute inset-0 bg-gradient-to-r from-transparent via-cyan-300/20 to-transparent"
                    animate={{ x: ["-100%", "100%"] }}
                    transition={{ duration: 1.1, repeat: Infinity, ease: "linear" }}
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-2">
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                      <span className="font-mono text-xs">
                        Establishing Encrypted Link...
                      </span>
                    </>
                  ) : (
                    <span>Sign In to Mission Control</span>
                  )}
                </span>
              </motion.button>
            </motion.div>

            <motion.div
              variants={fieldVariants}
              className="pt-3 border-t border-white/[0.07] flex items-center justify-between text-[11px] font-mono text-slate-500"
            >
              <span>ENDPOINT</span>
              <span className="text-cyan-400/80 truncate max-w-[235px]">{API_BASE_URL}</span>
            </motion.div>
          </motion.form>
        </SpotlightCard>
      </motion.div>
    </div>
  );
}
