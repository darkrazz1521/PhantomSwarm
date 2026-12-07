import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  CheckCircle2,
  FileText,
  Layers,
  LogOut,
  Menu,
  Play,
  Radar,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import {
  api,
  clearAuthToken,
  getAuthToken,
  getStoredPollInterval,
  getStoredUsername,
  setStoredPollInterval,
  setUnauthorizedHandler,
} from "./api";
import AssetsView from "./components/AssetsView";
import CommandCenter from "./components/CommandCenter";
import LoginPage from "./components/LoginPage";
import ProgramsView from "./components/ProgramsView";
import ReportStudio from "./components/ReportStudio";
import TriageQueue from "./components/TriageQueue";
import { AtmosphericBackdrop, formatDurationMs } from "./components/ui";

const NAV_ITEMS = [
  { id: "overview", label: "Command Center", icon: Activity },
  { id: "assets", label: "Assets", icon: Radar },
  { id: "findings", label: "Triage Queue", icon: ShieldAlert },
  { id: "reports", label: "Report Studio", icon: FileText },
  { id: "programs", label: "Programs", icon: Layers },
];

const POLL_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "30s", value: 30000 },
  { label: "60s", value: 60000 },
];

const TOAST_TTL_MS = 5500;

export default function App() {
  const [authToken, setAuthTokenState] = useState(() => getAuthToken());
  const [authUsername, setAuthUsername] = useState(() => getStoredUsername());
  const [loginNotice, setLoginNotice] = useState("");

  const [activeTab, setActiveTab] = useState("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pollInterval, setPollInterval] = useState(() => getStoredPollInterval());

  // System health & tick state
  const [health, setHealth] = useState({ status: "checking", db: "unknown", latencyMs: null });
  const [tickRunning, setTickRunning] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Data per view
  const [overview, setOverview] = useState(null);
  const [agentsData, setAgentsData] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState(null);
  const [togglingAgent, setTogglingAgent] = useState(null);

  const [assetsData, setAssetsData] = useState(null);
  const [assetsPage, setAssetsPage] = useState(1);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsError, setAssetsError] = useState(null);

  const [findingsData, setFindingsData] = useState(null);
  const [findingsFilter, setFindingsFilter] = useState("all");
  const [findingsLoading, setFindingsLoading] = useState(false);
  const [findingsError, setFindingsError] = useState(null);
  const [updatingFindingId, setUpdatingFindingId] = useState(null);

  const [reportsData, setReportsData] = useState(null);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState(null);
  const [updatingReportId, setUpdatingReportId] = useState(null);

  const [programsData, setProgramsData] = useState(null);
  const [programsLoading, setProgramsLoading] = useState(false);
  const [programsError, setProgramsError] = useState(null);

  const resetDashboardState = useCallback(() => {
    setOverview(null);
    setAgentsData(null);
    setAssetsData(null);
    setFindingsData(null);
    setReportsData(null);
    setProgramsData(null);
    setOverviewError(null);
    setAssetsError(null);
    setFindingsError(null);
    setReportsError(null);
    setProgramsError(null);
    setToasts([]);
  }, []);

  const handleLogout = useCallback(
    (noticeMsg = "") => {
      clearAuthToken();
      setAuthTokenState("");
      setAuthUsername("admin");
      setLoginNotice(noticeMsg);
      resetDashboardState();
    },
    [resetDashboardState],
  );

  useEffect(() => {
    setUnauthorizedHandler((detail) => {
      handleLogout(detail || "Session expired. Please sign in again.");
    });
    return () => setUnauthorizedHandler(null);
  }, [handleLogout]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (type, title, detail = "") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, detail }]);
      setTimeout(() => {
        dismissToast(id);
      }, TOAST_TTL_MS);
    },
    [dismissToast],
  );

  const loadHealth = useCallback(async () => {
    const start = performance.now();
    try {
      const res = await api.fetchHealth();
      const latencyMs = Math.max(1, Math.round(performance.now() - start));
      setHealth({
        status: res.status || "ok",
        db: res.db || "connected",
        latencyMs,
      });
    } catch {
      setHealth({ status: "error", db: "disconnected", latencyMs: null });
    }
  }, []);

  const loadOverviewAndAgents = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const [ov, ag] = await Promise.all([api.fetchOverview(), api.fetchAgents()]);
      setOverview(ov);
      setAgentsData(ag);
    } catch (err) {
      setOverviewError(err);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadAssets = useCallback(
    async (page = assetsPage) => {
      setAssetsLoading(true);
      setAssetsError(null);
      try {
        const res = await api.fetchAssets(page, 50);
        setAssetsData(res);
      } catch (err) {
        setAssetsError(err);
      } finally {
        setAssetsLoading(false);
      }
    },
    [assetsPage],
  );

  const loadFindings = useCallback(
    async (status = findingsFilter) => {
      setFindingsLoading(true);
      setFindingsError(null);
      try {
        const res = await api.fetchFindings(status, 1, 50);
        setFindingsData(res);
      } catch (err) {
        setFindingsError(err);
      } finally {
        setFindingsLoading(false);
      }
    },
    [findingsFilter],
  );

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    setReportsError(null);
    try {
      const res = await api.fetchReports(null, 1, 50);
      setReportsData(res);
    } catch (err) {
      setReportsError(err);
    } finally {
      setReportsLoading(false);
    }
  }, []);

  const loadPrograms = useCallback(async () => {
    setProgramsLoading(true);
    setProgramsError(null);
    try {
      const res = await api.fetchPrograms(1, 50);
      setProgramsData(res);
    } catch (err) {
      setProgramsError(err);
    } finally {
      setProgramsLoading(false);
    }
  }, []);

  const refreshActiveTab = useCallback(() => {
    if (!authToken) return undefined;
    loadHealth();
    if (activeTab === "overview") return loadOverviewAndAgents();
    if (activeTab === "assets") return loadAssets(assetsPage);
    if (activeTab === "findings") return loadFindings(findingsFilter);
    if (activeTab === "reports") return loadReports();
    if (activeTab === "programs") return loadPrograms();
    return undefined;
  }, [
    authToken,
    activeTab,
    assetsPage,
    findingsFilter,
    loadAssets,
    loadFindings,
    loadHealth,
    loadOverviewAndAgents,
    loadPrograms,
    loadReports,
  ]);

  useEffect(() => {
    refreshActiveTab();
  }, [refreshActiveTab]);

  useEffect(() => {
    if (!authToken || !pollInterval) return undefined;
    const id = setInterval(() => {
      refreshActiveTab();
    }, pollInterval);
    return () => clearInterval(id);
  }, [authToken, pollInterval, refreshActiveTab]);

  const handleRunTick = async () => {
    if (tickRunning) return;
    setTickRunning(true);
    try {
      const summary = await api.triggerTick();
      const agents = summary?.agents || {};
      const newAssets = agents.asset_deduplicator?.details?.new_assets_inserted ?? 0;
      const newCveFindings = agents.tech_cve_matcher?.details?.findings_created ?? 0;
      const newPostureFindings = agents.security_posture_auditor?.details?.findings_created ?? 0;
      const newReports = agents.report_formatter?.details?.reports_inserted ?? 0;

      showToast(
        "success",
        `Swarm Tick Complete (${formatDurationMs(summary?.duration_ms)})`,
        `+${newAssets} assets · +${newCveFindings + newPostureFindings} findings · +${newReports} reports`,
      );
      await Promise.all([
        loadHealth(),
        loadOverviewAndAgents(),
        activeTab === "assets" ? loadAssets(assetsPage) : Promise.resolve(),
        activeTab === "findings" ? loadFindings(findingsFilter) : Promise.resolve(),
        activeTab === "reports" ? loadReports() : Promise.resolve(),
        activeTab === "programs" ? loadPrograms() : Promise.resolve(),
      ]);
    } catch (err) {
      if (!err?.isAuthError) {
        showToast("error", "Swarm Tick Failed", err?.message || "Unexpected error");
      }
    } finally {
      setTickRunning(false);
    }
  };

  const handleToggleAgent = async (agentName, enabled) => {
    setTogglingAgent(agentName);
    try {
      await api.toggleAgent(agentName, enabled);
      await loadOverviewAndAgents();
      showToast(
        "success",
        `${agentName} ${enabled ? "Enabled" : "Disabled"}`,
        "Updated swarm_config in MongoDB.",
      );
    } catch (err) {
      if (!err?.isAuthError) {
        setOverviewError(err);
        showToast("error", "Toggle Failed", err?.message || "Unexpected error");
      }
    } finally {
      setTogglingAgent(null);
    }
  };

  const handleUpdateFindingStatus = async (findingId, status) => {
    setUpdatingFindingId(findingId);
    try {
      await api.updateFindingStatus(findingId, status);
      await Promise.all([loadFindings(findingsFilter), loadOverviewAndAgents()]);
      showToast("success", "Finding Updated", `Status changed to ${status}.`);
    } catch (err) {
      if (!err?.isAuthError) {
        setFindingsError(err);
        showToast("error", "Update Failed", err?.message || "Unexpected error");
      }
    } finally {
      setUpdatingFindingId(null);
    }
  };

  const handleUpdateReportStatus = async (reportId, status) => {
    setUpdatingReportId(reportId);
    try {
      await api.updateReportStatus(reportId, status);
      await loadReports();
      showToast("success", "Report Status Updated", `Report marked as ${status}.`);
    } catch (err) {
      if (!err?.isAuthError) {
        setReportsError(err);
        showToast("error", "Update Failed", err?.message || "Unexpected error");
      }
    } finally {
      setUpdatingReportId(null);
    }
  };

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];
  const isConnected = health.db === "connected";

  return (
    <AnimatePresence mode="wait">
      {!authToken ? (
        <LoginPage
          key="login-view"
          notice={loginNotice}
          onLoginSuccess={(res) => {
            setLoginNotice("");
            setAuthTokenState(res.access_token);
            setAuthUsername(res.username || "admin");
          }}
        />
      ) : (
        <motion.div
          key="mission-control"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="min-h-screen bg-[#04060A] text-slate-100 flex relative"
        >
          <AtmosphericBackdrop />

          {/* Mobile Sidebar Backdrop */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-40 bg-black/75 backdrop-blur-xs lg:hidden"
                onClick={() => setMobileMenuOpen(false)}
                aria-hidden="true"
              />
            )}
          </AnimatePresence>

          {/* Left Sidebar Navigation */}
          <aside
            className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-[#0B1018]/85 backdrop-blur-xl border-r border-white/[0.07] flex flex-col transition-transform duration-200 lg:translate-x-0 ${
              mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
            }`}
          >
            <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-300 shadow-[0_0_16px_rgba(6,182,212,0.2)]">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold tracking-tight text-slate-100">
                    PhantomSwarm
                  </div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-cyan-400">
                    Mission Control
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="lg:hidden p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      active ? "text-cyan-200" : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="activeNavPill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-gradient-to-r from-cyan-500/18 to-emerald-500/10 border border-cyan-400/35 shadow-[0_0_20px_rgba(6,182,212,0.14)]"
                      />
                    )}
                    <Icon
                      className={`relative z-10 w-4 h-4 transition-colors ${
                        active ? "text-cyan-300" : "text-slate-500"
                      }`}
                    />
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-white/[0.07] space-y-2 text-[11px] font-mono text-slate-500">
              <div className="flex items-center justify-between">
                <span>POSTURE</span>
                <span className="text-emerald-400">100% PASSIVE</span>
              </div>
              <div className="flex items-center justify-between">
                <span>TOPOLOGY</span>
                <span className="text-slate-300 tabular-nums">4 SQUADS · 16 AGENTS</span>
              </div>
            </div>
          </aside>

          {/* Main Content Shell */}
          <div className="relative z-10 flex-1 flex flex-col min-w-0">
            {/* Sticky Frosted Top Status Bar */}
            <header className="sticky top-0 z-30 bg-[#04060A]/80 backdrop-blur-xl border-b border-white/[0.07] px-4 lg:px-6 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(true)}
                    className="lg:hidden p-1.5 rounded-lg border border-white/[0.08] bg-[#0B1018] text-slate-300 cursor-pointer"
                    aria-label="Open navigation"
                  >
                    <Menu className="w-4 h-4" />
                  </button>

                  <h1 className="text-base font-semibold text-slate-100 tracking-tight">
                    {activeNav.label}
                  </h1>

                  {/* Swarm Heartbeat Indicator */}
                  <div
                    className={`hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-[11px] font-mono tabular-nums ${
                      isConnected
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.14)]"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.16)]"
                    }`}
                  >
                    <span className="relative flex h-2 w-2">
                      {isConnected && (
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      )}
                      <span
                        className={`relative inline-flex rounded-full h-2 w-2 ${
                          isConnected ? "bg-emerald-400" : "bg-rose-400"
                        }`}
                      />
                    </span>
                    <span>{isConnected ? "SWARM HEARTBEAT" : "DB OFFLINE"}</span>
                    {isConnected && health.latencyMs !== null && (
                      <span className="border-l border-emerald-500/25 pl-2 text-emerald-400/90">
                        {health.latencyMs}ms
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* Pill-Segmented Polling Control */}
                  <div className="hidden md:inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-white/[0.08] bg-[#0B1018]/90">
                    {POLL_OPTIONS.map((opt) => {
                      const active = pollInterval === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setStoredPollInterval(opt.value);
                            setPollInterval(opt.value);
                          }}
                          className={`relative px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums transition-colors cursor-pointer ${
                            active ? "text-cyan-200" : "text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="pollingActivePill"
                              transition={{ type: "spring", stiffness: 450, damping: 32 }}
                              className="absolute inset-0 rounded-md bg-cyan-500/18 border border-cyan-500/35"
                            />
                          )}
                          <span className="relative z-10">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={refreshActiveTab}
                    title="Refresh current view"
                    className="p-2 rounded-lg border border-white/[0.08] bg-[#0B1018]/90 text-slate-400 hover:text-cyan-300 hover:border-cyan-500/35 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </motion.button>

                  {/* High-Contrast "Run Swarm Tick" Button with Conic Shimmer Border when Running */}
                  <div className="relative rounded-lg p-[1.5px] overflow-hidden bg-cyan-400/40 shadow-[0_0_20px_rgba(6,182,212,0.18)]">
                    {tickRunning && (
                      <span
                        className="tick-conic-spinner absolute top-1/2 left-1/2 w-[220%] h-[420%] pointer-events-none"
                        style={{
                          background:
                            "conic-gradient(from 0deg, transparent 0deg, #06B6D4 85deg, #10B981 170deg, transparent 250deg)",
                        }}
                      />
                    )}
                    <motion.button
                      type="button"
                      disabled={tickRunning}
                      whileTap={{ scale: 0.97 }}
                      onClick={handleRunTick}
                      className="relative z-10 inline-flex items-center gap-2 px-4 py-1.5 rounded-[6.5px] bg-[#0B1420] hover:bg-[#0F1B2B] text-cyan-100 text-xs font-semibold tracking-wide transition-colors disabled:opacity-90 cursor-pointer"
                    >
                      {tickRunning ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                          <span className="font-mono">Running Tick...</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current text-cyan-300" />
                          <span>Run Swarm Tick</span>
                        </>
                      )}
                    </motion.button>
                  </div>

                  {/* Operator Badge & Logout */}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => handleLogout("")}
                    title={`Signed in as ${authUsername}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.08] bg-[#0B1018]/90 hover:border-rose-500/40 hover:text-rose-300 text-slate-300 text-xs font-mono transition-colors cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5 text-cyan-400 hidden sm:inline" />
                    <span className="hidden sm:inline">{authUsername}</span>
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Logout</span>
                  </motion.button>
                </div>
              </div>
            </header>

            {/* Main View Area with Crisp Spring + Fade Transitions */}
            <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  {activeTab === "overview" && (
                    <CommandCenter
                      overview={overview}
                      agentsData={agentsData}
                      loading={overviewLoading}
                      error={overviewError}
                      togglingAgent={togglingAgent}
                      tickRunning={tickRunning}
                      onToggleAgent={handleToggleAgent}
                      onRetry={loadOverviewAndAgents}
                    />
                  )}

                  {activeTab === "assets" && (
                    <AssetsView
                      data={assetsData}
                      loading={assetsLoading}
                      error={assetsError}
                      page={assetsPage}
                      onPageChange={(nextPage) => setAssetsPage(nextPage)}
                      onRetry={() => loadAssets(assetsPage)}
                    />
                  )}

                  {activeTab === "findings" && (
                    <TriageQueue
                      data={findingsData}
                      statusFilter={findingsFilter}
                      onStatusFilterChange={(next) => setFindingsFilter(next)}
                      loading={findingsLoading}
                      error={findingsError}
                      updatingId={updatingFindingId}
                      onUpdateStatus={handleUpdateFindingStatus}
                      onRetry={() => loadFindings(findingsFilter)}
                    />
                  )}

                  {activeTab === "reports" && (
                    <ReportStudio
                      data={reportsData}
                      loading={reportsLoading}
                      error={reportsError}
                      updatingId={updatingReportId}
                      onUpdateStatus={handleUpdateReportStatus}
                      onRetry={loadReports}
                    />
                  )}

                  {activeTab === "programs" && (
                    <ProgramsView
                      data={programsData}
                      loading={programsLoading}
                      error={programsError}
                      onRetry={loadPrograms}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </main>
          </div>

          {/* Floating Glass Toast Stack with Countdown Progress Bar */}
          <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
            <AnimatePresence initial={false}>
              {toasts.map((item) => {
                const isSuccess = item.type === "success";
                return (
                  <motion.div
                    key={item.id}
                    layout
                    initial={{ opacity: 0, y: 18, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, x: 24, scale: 0.95 }}
                    transition={{ type: "spring", stiffness: 400, damping: 28 }}
                    className="pointer-events-auto relative overflow-hidden bg-[#0B1018]/92 backdrop-blur-xl border border-white/[0.1] rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.75)] p-3.5 flex items-start gap-3"
                  >
                    {isSuccess ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-100">{item.title}</p>
                      {item.detail && (
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5 break-words">
                          {item.detail}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => dismissToast(item.id)}
                      className="text-slate-500 hover:text-slate-200 transition-colors cursor-pointer"
                      aria-label="Dismiss notification"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>

                    <motion.div
                      initial={{ scaleX: 1 }}
                      animate={{ scaleX: 0 }}
                      transition={{ duration: TOAST_TTL_MS / 1000, ease: "linear" }}
                      style={{ transformOrigin: "left" }}
                      className={`absolute bottom-0 left-0 right-0 h-[2px] ${
                        isSuccess
                          ? "bg-gradient-to-r from-cyan-400 to-emerald-400"
                          : "bg-rose-500"
                      }`}
                    />
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
