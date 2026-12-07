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
    <div className="min-h-dvh relative flex flex-col items-center justify-center p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] overflow-x-clip text-[#ECEEF2]">
      <AtmosphericBackdrop />

      {/* Back to Home Floating Link */}
      {onBackHome && (
        <div className="relative z-20 w-full max-w-md mb-4 flex justify-start">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#161922] hover:bg-[#1C202B] border border-white/[0.08] text-xs font-medium text-[#B4BCCB] hover:text-[#ECEEF2] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#7C8CF8]" />
            Back to Home
          </button>
        </div>
      )}

      {/* Concentric Subtle Slate-Indigo Orbital Rings behind auth card */}
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-0">
        <motion.svg
          viewBox="0 0 600 600"
          className="w-[740px] h-[740px] max-w-[130vw] max-h-[130vw] opacity-30"
          animate={{ rotate: 360 }}
          transition={{ duration: 75, repeat: Infinity, ease: "linear" }}
        >
          <defs>
            <linearGradient id="roseRadarSweep" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(124, 140, 248, 0.35)" />
              <stop offset="50%" stopColor="rgba(167, 139, 250, 0.2)" />
              <stop offset="100%" stopColor="rgba(103, 179, 232, 0.06)" />
            </linearGradient>
          </defs>
          <circle
            cx="300"
            cy="300"
            r="265"
            fill="none"
            stroke="rgba(124, 140, 248, 0.14)"
            strokeWidth="1"
            strokeDasharray="6 10"
          />
          <circle cx="300" cy="300" r="195" fill="none" stroke="rgba(103, 179, 232, 0.12)" strokeWidth="1" />
          <path
            d="M300 300 L565 300 A265 265 0 0 0 432 70 Z"
            fill="url(#roseRadarSweep)"
            opacity="0.18"
          />
        </motion.svg>
      </div>

      {/* Matte Graphite Auth Card */}
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md relative z-10"
      >
        <MirrorGlassCard disableTilt className="p-7 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
          {/* Calm PhantomSwarm Butterfly Emblem */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08, duration: 0.25 }}
            className="flex flex-col items-center text-center mb-7"
          >
            <div className="relative w-16 h-16 mb-3 flex items-center justify-center">
              <motion.span
                animate={{ scale: [1, 1.12, 1], opacity: [0.25, 0.5, 0.25] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                className="absolute inset-0 rounded-2xl border border-[#7C8CF8]/35 bg-[#7C8CF8]/10"
              />
              <div className="w-13 h-13 rounded-2xl bg-[#0F1117] border border-white/[0.1] flex items-center justify-center">
                <ButterflyEmblem className="w-8 h-8" />
              </div>
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight bg-gradient-to-r from-[#ECEEF2] via-[#D8DEE9] to-[#9DB4F8] bg-clip-text text-transparent">
              PhantomSwarm
            </h1>
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#7D8699] mt-1">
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
                className="block text-[11px] font-mono uppercase tracking-wider text-[#B4BCCB] mb-1.5"
              >
                Username
              </label>
              <div className="relative group">
                <User className="w-4 h-4 text-[#7D8699] group-focus-within:text-[#7C8CF8] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  className="w-full pl-10 pr-3.5 py-3 rounded-xl bg-[#0F1117] border border-white/[0.1] text-base sm:text-sm font-mono text-[#ECEEF2] placeholder:text-[#7D8699]/60 focus:outline-none focus:border-[#7C8CF8] transition-all disabled:opacity-60"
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
                className="block text-[11px] font-mono uppercase tracking-wider text-[#B4BCCB] mb-1.5"
              >
                Password
              </label>
              <div className="relative group">
                <Lock className="w-4 h-4 text-[#7D8699] group-focus-within:text-[#7C8CF8] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  className="w-full pl-10 pr-11 py-3 rounded-xl bg-[#0F1117] border border-white/[0.1] text-base sm:text-sm font-mono text-[#ECEEF2] placeholder:text-[#7D8699]/60 focus:outline-none focus:border-[#7C8CF8] transition-all disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#7D8699] hover:text-[#ECEEF2] transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </motion.div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border border-[#E06C75]/35 bg-[#E06C75]/12 text-xs text-[#E06C75]"
              >
                <AlertTriangle className="w-4 h-4 text-[#E06C75] shrink-0 mt-0.5" />
                <span>{error}</span>
              </motion.div>
            )}

            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25, duration: 0.24 }}
              type="submit"
              disabled={submitting}
              className="group relative overflow-hidden w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#ECEEF2] hover:bg-[#FFFFFF] disabled:opacity-75 text-[#0F1117] text-sm font-semibold transition-all cursor-pointer disabled:cursor-not-allowed mt-2"
            >
              {submitting && (
                <motion.div
                  initial={{ x: "-100%" }}
                  animate={{ x: "100%" }}
                  transition={{ duration: 1.05, repeat: Infinity, ease: "linear" }}
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-[#0F1117]/10 to-transparent pointer-events-none"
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

          <p className="mt-6 pt-4 border-t border-white/[0.08] text-center text-[11px] font-mono text-[#7D8699]">
            Session protected via HMAC-SHA256 Bearer token
          </p>
        </MirrorGlassCard>
      </motion.div>
    </div>
  );
}
