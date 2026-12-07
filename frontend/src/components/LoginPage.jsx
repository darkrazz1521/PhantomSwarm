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
    <div className="min-h-dvh relative flex flex-col items-center justify-center p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] overflow-x-clip text-[#24141D]">
      <AtmosphericBackdrop />

      {/* Back to Home Floating Link */}
      {onBackHome && (
        <div className="relative z-20 w-full max-w-md mb-4 flex justify-start">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 hover:bg-[#F6E6EC] border border-[#9D2E57]/15 text-xs font-medium text-[#3E2735] hover:text-[#24141D] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#C84B70]" />
            Back to Home
          </button>
        </div>
      )}

      {/* Concentric Subtle Rose-Gold Orbital Rings behind auth card */}
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none z-0">
        <motion.svg
          viewBox="0 0 600 600"
          className="w-[740px] h-[740px] max-w-[130vw] max-h-[130vw] opacity-40"
          animate={{ rotate: 360 }}
          transition={{ duration: 75, repeat: Infinity, ease: "linear" }}
        >
          <defs>
            <linearGradient id="roseRadarSweep" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(200, 75, 112, 0.34)" />
              <stop offset="50%" stopColor="rgba(123, 78, 201, 0.2)" />
              <stop offset="100%" stopColor="rgba(251, 207, 232, 0.08)" />
            </linearGradient>
          </defs>
          <circle
            cx="300"
            cy="300"
            r="265"
            fill="none"
            stroke="rgba(157, 46, 87, 0.16)"
            strokeWidth="1"
            strokeDasharray="6 10"
          />
          <circle cx="300" cy="300" r="195" fill="none" stroke="rgba(123, 78, 201, 0.14)" strokeWidth="1" />
          <path
            d="M300 300 L565 300 A265 265 0 0 0 432 70 Z"
            fill="url(#roseRadarSweep)"
            opacity="0.24"
          />
        </motion.svg>
      </div>

      {/* Airy Frosted Porcelain Auth Card */}
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md relative z-10"
      >
        <MirrorGlassCard
          disableTilt
          className="p-7 sm:p-8 !bg-[#FFFAFB]/92 shadow-[0_24px_70px_-16px_rgba(157,46,87,0.16)]"
        >
          {/* Calm PhantomSwarm Butterfly Emblem */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08, duration: 0.25 }}
            className="flex flex-col items-center text-center mb-7"
          >
            <div className="relative w-16 h-16 mb-3 flex items-center justify-center">
              <motion.span
                animate={{ scale: [1, 1.12, 1], opacity: [0.35, 0.65, 0.35] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
                className="absolute inset-0 rounded-2xl border border-[#C84B70]/35 bg-[#C84B70]/10"
              />
              <div className="w-13 h-13 rounded-2xl bg-[#F5E7EC] border border-[#9D2E57]/[0.12] flex items-center justify-center">
                <ButterflyEmblem className="w-8 h-8" />
              </div>
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight bg-gradient-to-r from-[#24141D] via-[#8B2E52] to-[#C84B70] bg-clip-text text-transparent">
              PhantomSwarm
            </h1>
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#886F7E] mt-1">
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
                className="block text-[11px] font-mono uppercase tracking-wider text-[#4F3B47] mb-1.5"
              >
                Username
              </label>
              <div className="relative group">
                <User className="w-4 h-4 text-[#886F7E] group-focus-within:text-[#C84B70] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  className="w-full pl-10 pr-3.5 py-3 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/15 text-base sm:text-sm font-mono text-[#24141D] placeholder:text-[#886F7E]/75 focus:outline-none focus:border-[#C84B70] focus:bg-[#FFFAFB] transition-all disabled:opacity-60"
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
                className="block text-[11px] font-mono uppercase tracking-wider text-[#4F3B47] mb-1.5"
              >
                Password
              </label>
              <div className="relative group">
                <Lock className="w-4 h-4 text-[#886F7E] group-focus-within:text-[#C84B70] transition-colors absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  className="w-full pl-10 pr-11 py-3 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/15 text-base sm:text-sm font-mono text-[#24141D] placeholder:text-[#886F7E]/75 focus:outline-none focus:border-[#C84B70] focus:bg-[#FFFAFB] transition-all disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#886F7E] hover:text-[#24141D] transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </motion.div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border border-[#F3C4CF] bg-[#FCEBEF] text-xs text-[#B8324F]"
              >
                <AlertTriangle className="w-4 h-4 text-[#B8324F] shrink-0 mt-0.5" />
                <span>{error}</span>
              </motion.div>
            )}

            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25, duration: 0.24 }}
              type="submit"
              disabled={submitting}
              className="group relative overflow-hidden w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-[#C84B70] to-[#A63D6E] hover:from-[#B83E63] hover:to-[#953160] disabled:opacity-75 text-[#FFFDFD] text-sm font-semibold shadow-[0_6px_20px_-6px_rgba(200,75,112,0.45)] transition-all cursor-pointer disabled:cursor-not-allowed mt-2"
            >
              {submitting && (
                <motion.div
                  initial={{ x: "-100%" }}
                  animate={{ x: "100%" }}
                  transition={{ duration: 1.05, repeat: Infinity, ease: "linear" }}
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-[#FFFDFD]/20 to-transparent pointer-events-none"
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

          <p className="mt-6 pt-4 border-t border-[#9D2E57]/[0.12] text-center text-[11px] font-mono text-[#886F7E]">
            Session protected via HMAC-SHA256 Bearer token
          </p>
        </MirrorGlassCard>
      </motion.div>
    </div>
  );
}
