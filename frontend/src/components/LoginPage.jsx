import React, { useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User,
} from "lucide-react";
import { api, setAuthToken } from "../api";
import { AtmosphericBackdrop, ButterflyEmblem, MirrorGlassCard } from "./ui";

export default function LoginPage({ onLoginSuccess, onBackHome }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      setError("Enter both operator username and password.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const result = await api.login(cleanUser, password);
      setAuthToken(result.access_token, result.username || cleanUser);
      onLoginSuccess(result.access_token, result.username || cleanUser);
    } catch (err) {
      setError(err?.message || "Authentication failed. Check your credentials.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh relative flex flex-col items-center justify-center p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] overflow-x-clip text-[#FDF2F8]">
      <AtmosphericBackdrop />

      {/* Back to Home Floating Link */}
      {onBackHome && (
        <div className="relative z-20 w-full max-w-md mb-4 flex justify-start">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#120B1C]/75 hover:bg-[#191026] border border-rose-200/15 text-xs font-medium text-rose-100/85 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-rose-300" />
            Back to Home
          </button>
        </div>
      )}

      {/* Concentric Iridescent Orbital Rings behind auth card */}
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-0">
        <motion.svg
          viewBox="0 0 600 600"
          className="w-[740px] h-[740px] max-w-[130vw] max-h-[130vw] opacity-35"
          animate={{ rotate: 360 }}
          transition={{ duration: 75, repeat: Infinity, ease: "linear" }}
        >
          <defs>
            <linearGradient id="roseRadarSweep" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(244, 63, 94, 0.55)" />
              <stop offset="50%" stopColor="rgba(192, 132, 252, 0.35)" />
              <stop offset="100%" stopColor="rgba(56, 189, 248, 0.1)" />
            </linearGradient>
          </defs>
          <circle
            cx="300"
            cy="300"
            r="265"
            fill="none"
            stroke="rgba(244,114,182,0.14)"
            strokeWidth="1"
            strokeDasharray="6 10"
          />
          <circle cx="300" cy="300" r="195" fill="none" stroke="rgba(192,132,252,0.15)" strokeWidth="1" />
          <path
            d="M300 300 L565 300 A265 265 0 0 0 432 70 Z"
            fill="url(#roseRadarSweep)"
            opacity="0.2"
          />
        </motion.svg>
      </div>

      {/* Frosted Mirror Glass Auth Card */}
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md relative z-10"
      >
        <MirrorGlassCard disableTilt className="p-7 sm:p-8 shadow-[0_24px_80px_rgba(7,4,12,0.85)]">
          {/* Glowing PhantomSwarm Butterfly Emblem */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08, duration: 0.25 }}
            className="flex flex-col items-center text-center mb-7"
          >
            <div className="relative w-16 h-16 mb-3 flex items-center justify-center">
              <motion.span
                animate={{ scale: [1, 1.15, 1], opacity: [0.35, 0.65, 0.35] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                className="absolute inset-0 rounded-2xl border border-rose-400/45 bg-rose-500/10"
              />
              <div className="w-13 h-13 rounded-2xl bg-[#07040C]/85 border border-rose-200/20 flex items-center justify-center shadow-[0_0_26px_rgba(244,63,94,0.28)]">
                <ButterflyEmblem className="w-8 h-8" />
              </div>
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight bg-gradient-to-r from-rose-200 via-purple-200 to-sky-200 bg-clip-text text-transparent">
              PhantomSwarm
            </h1>
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-rose-200/60 mt-1">
              Chrysalis Operator Access
            </p>
          </motion.div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.14, duration: 0.24 }}
            >
              <label
                htmlFor="login-username"
                className="block text-[11px] font-mono uppercase tracking-wider text-rose-200/70 mb-1.5"
              >
                Username
              </label>
              <div className="relative group">
                <User className="w-4 h-4 text-rose-200/50 group-focus-within:text-rose-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="admin"
                  disabled={submitting}
                  className="w-full pl-10 pr-3.5 py-3 rounded-xl bg-[#07040C]/90 border border-rose-200/15 text-base sm:text-sm font-mono text-rose-50 placeholder:text-rose-200/35 focus:outline-none focus:border-rose-400/60 focus:shadow-[0_0_20px_rgba(244,63,94,0.22)] transition-all disabled:opacity-60"
                />
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.24 }}
            >
              <label
                htmlFor="login-password"
                className="block text-[11px] font-mono uppercase tracking-wider text-rose-200/70 mb-1.5"
              >
                Password
              </label>
              <div className="relative group">
                <Lock className="w-4 h-4 text-rose-200/50 group-focus-within:text-rose-300 transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="••••••••••••"
                  disabled={submitting}
                  className="w-full pl-10 pr-11 py-3 rounded-xl bg-[#07040C]/90 border border-rose-200/15 text-base sm:text-sm font-mono text-rose-50 placeholder:text-rose-200/35 focus:outline-none focus:border-rose-400/60 focus:shadow-[0_0_20px_rgba(244,63,94,0.22)] transition-all disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-rose-200/55 hover:text-rose-100 transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </motion.div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border border-rose-400/45 bg-rose-500/14 text-xs text-rose-100 shadow-[0_0_16px_rgba(244,63,94,0.18)]"
              >
                <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <span>{error}</span>
              </motion.div>
            )}

            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25, duration: 0.24 }}
              type="submit"
              disabled={submitting}
              className="group relative overflow-hidden w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-rose-500 via-fuchsia-500 to-purple-500 hover:brightness-110 disabled:opacity-80 text-white text-sm font-semibold shadow-[0_0_30px_rgba(244,63,94,0.34)] transition-all cursor-pointer disabled:cursor-not-allowed mt-2"
            >
              {submitting && (
                <motion.div
                  initial={{ x: "-100%" }}
                  animate={{ x: "100%" }}
                  transition={{ duration: 1.05, repeat: Infinity, ease: "linear" }}
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none"
                />
              )}
              <ShieldCheck className={`w-4 h-4 ${submitting ? "animate-pulse" : ""}`} />
              <span>
                {submitting
                  ? "Authenticating · Establishing Encrypted Link..."
                  : "Sign In to Mission Control"}
              </span>
            </motion.button>
          </form>

          <p className="mt-6 pt-4 border-t border-rose-200/10 text-center text-[11px] font-mono text-rose-200/50">
            Session protected via HMAC-SHA256 Bearer token
          </p>
        </MirrorGlassCard>
      </motion.div>
    </div>
  );
}
