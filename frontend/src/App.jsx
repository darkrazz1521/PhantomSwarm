import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  BrainCircuit,
  CheckCircle2,
  Download,
  FileText,
  Home,
  Layers,
  LogOut,
  Menu,
  Play,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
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
import CommandPalette from "./components/CommandPalette";
import HomePage from "./components/HomePage";
import LoginPage from "./components/LoginPage";
import NeuralBrainView from "./components/NeuralBrainView";
import ProgramsView from "./components/ProgramsView";
import ReportStudio from "./components/ReportStudio";
import TriageQueue from "./components/TriageQueue";
import {
  AtmosphericBackdrop,
  ButterflyEmblem,
  formatDurationMs,
} from "./components/ui";

const NAV_ITEMS = [
  { id: "brain", label: "Neural Brain", icon: BrainCircuit },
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
  const [publicScreen, setPublicScreen] = useState("home");
  const [viewingHome, setViewingHome] = useState(false);

  const [activeTab, setActiveTab] = useState("brain");
  const [selectedAgentName, setSelectedAgentName] = useState(null);
  const [assetsInitialSearch, setAssetsInitialSearch] = useState("");
  const [cinemaMode, setCinemaMode] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pollInterval, setPollInterval] = useState(() => getStoredPollInterval());

  // PWA install prompt state
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);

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
    setSelectedAgentName(null);
    setAssetsInitialSearch("");
    setCinemaMode(false);
    setPaletteOpen(false);
    setViewingHome(false);
    setToasts([]);
  }, []);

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

  const handleLogout = useCallback(
    (targetPublicScreen = "home") => {
      clearAuthToken();
      setAuthTokenState("");
      setAuthUsername("admin");
      setPublicScreen(targetPublicScreen);
      resetDashboardState();
    },
    [resetDashboardState],
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      handleLogout("login");
    });
    return () => setUnauthorizedHandler(null);
  }, [handleLogout]);

  // Capture PWA beforeinstallprompt
  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    const onInstalled = () => {
      setDeferredInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!deferredInstallPrompt) return;
    try {
      await deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
    } finally {
      setDeferredInstallPrompt(null);
    }
  };

  // Global keyboard shortcuts: Ctrl+K / Cmd+K for Command Palette, Escape for Cinema Mode
  useEffect(() => {
    if (!authToken || viewingHome) return undefined;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === "Escape" && cinemaMode && !paletteOpen) {
        setCinemaMode(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authToken, viewingHome, cinemaMode, paletteOpen]);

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

  // Poll public health for HomePage & header
  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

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
        const res = await api.fetchAssets(page, 100);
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
        const res = await api.fetchFindings(status, 1, 100);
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
      const res = await api.fetchReports(null, 1, 100);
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
      const res = await api.fetchPrograms(1, 100);
      setProgramsData(res);
    } catch (err) {
      setProgramsError(err);
    } finally {
      setProgramsLoading(false);
    }
  }, []);

  // Initial authenticated preload so Hot Targets & Command Palette always have data
  useEffect(() => {
    if (!authToken) return;
    loadOverviewAndAgents();
    loadAssets(1);
    loadFindings("all");
    loadPrograms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken]);

  const refreshActiveTab = useCallback(() => {
    if (!authToken) return undefined;
    loadHealth();
    if (activeTab === "brain" || activeTab === "overview") return loadOverviewAndAgents();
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
    if (!authToken) return;
    if (activeTab === "reports" && !reportsData) {
      loadReports();
    } else if (activeTab === "assets" && !assetsData) {
      loadAssets(assetsPage);
    } else if (activeTab === "findings" && !findingsData) {
      loadFindings(findingsFilter);
    } else if (activeTab === "programs" && !programsData) {
      loadPrograms();
    }
  }, [
    authToken,
    activeTab,
    reportsData,
    assetsData,
    findingsData,
    programsData,
    assetsPage,
    findingsFilter,
    loadReports,
    loadAssets,
    loadFindings,
    loadPrograms,
  ]);

  useEffect(() => {
    if (!authToken || !pollInterval) return undefined;
    const id = setInterval(() => {
      refreshActiveTab();
    }, pollInterval);
    return () => clearInterval(id);
  }, [authToken, pollInterval, refreshActiveTab]);

  const handleNavigateTab = useCallback((tabId, optionalAssetQuery = "") => {
    setViewingHome(false);
    if (tabId !== "brain") setCinemaMode(false);
    setActiveTab(tabId);
    if (tabId === "assets" && optionalAssetQuery) {
      setAssetsInitialSearch(optionalAssetQuery);
    }
    setMobileMenuOpen(false);
  }, []);

  const handleInspectAgent = useCallback((agentName) => {
    setViewingHome(false);
    setActiveTab("brain");
    setSelectedAgentName(agentName);
    setMobileMenuOpen(false);
  }, []);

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
        loadAssets(assetsPage),
        loadFindings(findingsFilter),
        reportsData ? loadReports() : Promise.resolve(),
        loadPrograms(),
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
        showToast("error", "Failed to Update Finding", err?.message || "Unexpected error");
      }
    } finally {
      setUpdatingFindingId(null);
    }
  };

  const handleUpdateReportStatus = async (reportId, status) => {
    setUpdatingReportId(reportId);
    try {
      await api.updateReportStatus(reportId, status);
      await Promise.all([loadReports(), loadOverviewAndAgents()]);
      showToast("success", "Report Updated", `Report marked as ${status}.`);
    } catch (err) {
      if (!err?.isAuthError) {
        showToast("error", "Failed to Update Report", err?.message || "Unexpected error");
      }
    } finally {
      setUpdatingReportId(null);
    }
  };

  const handlePollChange = (val) => {
    setPollInterval(val);
    setStoredPollInterval(val);
  };

  const handleLoginSuccess = (token, username) => {
    setAuthTokenState(token);
    setAuthUsername(username || "admin");
    setViewingHome(false);
    setActiveTab("brain");
    showToast("success", "Authenticated", `Operator ${username || "admin"} connected.`);
  };

  // Unauthenticated Public Flow: HomePage <-> LoginPage
  if (!authToken) {
    if (publicScreen === "login") {
      return (
        <LoginPage
          onLoginSuccess={handleLoginSuccess}
          onBackHome={() => setPublicScreen("home")}
        />
      );
    }
    return (
      <HomePage
        health={health}
        isAuthenticated={false}
        onOpenLogin={() => setPublicScreen("login")}
        onEnterMissionControl={() => setPublicScreen("login")}
        canInstall={Boolean(deferredInstallPrompt)}
        onInstallApp={handleInstallApp}
      />
    );
  }

  // Authenticated operator temporarily viewing Home Showcase
  if (viewingHome) {
    return (
      <HomePage
        health={health}
        isAuthenticated
        onOpenLogin={() => setViewingHome(false)}
        onEnterMissionControl={() => setViewingHome(false)}
        canInstall={Boolean(deferredInstallPrompt)}
        onInstallApp={handleInstallApp}
      />
    );
  }

  const currentTabMeta = NAV_ITEMS.find((t) => t.id === activeTab) || NAV_ITEMS[0];
  const isHealthy = health.status === "ok" && health.db === "connected";

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Brand Header (clicks through to Chrysalis Home) */}
      <button
        type="button"
        onClick={() => {
          setCinemaMode(false);
          setViewingHome(true);
          setMobileMenuOpen(false);
        }}
        className="h-16 px-5 flex items-center gap-3 border-b border-rose-200/12 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
      >
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500/20 via-purple-500/20 to-sky-400/20 border border-rose-300/25 flex items-center justify-center shadow-[0_0_20px_rgba(244,63,94,0.22)]">
          <ButterflyEmblem className="w-5 h-5" />
        </div>
        <div>
          <span className="font-display font-bold tracking-tight text-sm block bg-gradient-to-r from-rose-200 via-purple-200 to-sky-200 bg-clip-text text-transparent">
            PhantomSwarm
          </span>
          <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-rose-200/55">
            Chrysalis OS
          </span>
        </div>
      </button>

      {/* Navigation with Smooth Rose-Orchid layoutId Pill */}
      <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigateTab(item.id)}
              className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                active ? "text-white" : "text-rose-100/65 hover:text-white"
              }`}
            >
              {active && (
                <motion.div
                  layoutId="activeNavPill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-rose-500/20 via-purple-500/18 to-sky-400/12 border border-rose-300/35 shadow-[0_0_24px_rgba(244,63,94,0.18)]"
                />
              )}
              <Icon
                className={`w-4 h-4 relative z-10 ${
                  active ? "text-rose-300" : "text-rose-200/50"
                }`}
              />
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}

        <div className="pt-3 mt-3 border-t border-rose-200/10">
          <button
            type="button"
            onClick={() => {
              setCinemaMode(false);
              setViewingHome(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-mono text-rose-200/60 hover:text-white hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            <Home className="w-3.5 h-3.5 text-rose-300/70" />
            <span>Home Showcase</span>
          </button>
        </div>
      </nav>

      {/* Bottom Operator & Status Card */}
      <div className="p-4 border-t border-rose-200/12 space-y-2.5">
        <div className="p-3 rounded-xl bg-[#07040C]/85 border border-rose-200/12 text-[11px] font-mono space-y-1.5">
          <div className="flex items-center justify-between text-rose-200/70">
            <span>Swarm Mode</span>
            <span className="text-sky-300">PASSIVE</span>
          </div>
          <div className="flex items-center justify-between text-rose-200/70">
            <span>Operator</span>
            <span className="text-rose-100 truncate max-w-[115px]">{authUsername}</span>
          </div>
          <div className="flex items-center justify-between text-rose-200/70">
            <span>Telemetry</span>
            <span className={isHealthy ? "text-emerald-300" : "text-amber-300"}>
              {isHealthy ? "ONLINE" : "DEGRADED"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen relative text-[#FDF2F8] flex selection:bg-rose-500/30">
      <AtmosphericBackdrop />

      {/* Global Command Palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        agentsData={agentsData}
        assetsData={assetsData}
        programsData={programsData}
        cinemaMode={cinemaMode}
        onNavigateTab={handleNavigateTab}
        onInspectAgent={handleInspectAgent}
        onGoHome={() => {
          setCinemaMode(false);
          setViewingHome(true);
        }}
        onRunTick={handleRunTick}
        onToggleCinemaMode={() => {
          setViewingHome(false);
          setActiveTab("brain");
          setCinemaMode((prev) => !prev);
        }}
        onLogout={() => handleLogout("home")}
      />

      {/* Desktop Sidebar (hidden during Zen Cinema Mode) */}
      {!cinemaMode && (
        <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-rose-200/12 bg-[#0D0716]/80 backdrop-blur-2xl sticky top-0 h-screen z-20">
          {sidebarContent}
        </aside>
      )}

      {/* Mobile Sidebar Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && !cinemaMode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-40 lg:hidden flex bg-[#07040C]/80 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          >
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ type: "spring", stiffness: 380, damping: 35 }}
              onClick={(e) => e.stopPropagation()}
              className="w-64 h-full bg-[#120B1C] border-r border-rose-200/15"
            >
              {sidebarContent}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Sticky Top Status Bar (hidden during Zen Cinema Mode) */}
        {!cinemaMode && (
          <header className="sticky top-0 z-20 h-16 px-4 lg:px-6 border-b border-rose-200/12 bg-[#07040C]/75 backdrop-blur-2xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-xl border border-rose-200/15 bg-[#120B1C] text-rose-100 cursor-pointer"
                aria-label="Open menu"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="min-w-0">
                <h1 className="font-display text-sm sm:text-base font-bold text-rose-50 truncate">
                  {currentTabMeta.label}
                </h1>
              </div>

              {/* Swarm Heartbeat + Latency Pill */}
              <div
                className={`hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-[11px] font-mono tabular-nums ${
                  isHealthy
                    ? "bg-emerald-500/10 border-emerald-400/35 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.14)]"
                    : "bg-rose-500/12 border-rose-400/35 text-rose-200"
                }`}
              >
                <span className="relative flex h-2 w-2">
                  {isHealthy && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      isHealthy ? "bg-emerald-400" : "bg-rose-400"
                    }`}
                  />
                </span>
                <span>{isHealthy ? "API LIVE" : health.status.toUpperCase()}</span>
                {health.latencyMs !== null && (
                  <span className="text-rose-200/60 border-l border-white/10 pl-1.5">
                    {health.latencyMs}ms
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Ctrl+K Palette Trigger */}
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                title="Open Command Palette (Ctrl+K)"
                className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#120B1C]/85 hover:bg-[#191026] border border-rose-200/15 text-xs font-mono text-rose-200/75 hover:text-white transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-rose-300" />
                <span>Jump</span>
                <kbd className="px-1.5 py-0.5 rounded bg-[#07040C] border border-rose-200/15 text-[10px] text-rose-200/65">
                  Ctrl+K
                </kbd>
              </button>

              {/* PWA Install App Button */}
              {deferredInstallPrompt && (
                <button
                  type="button"
                  onClick={handleInstallApp}
                  className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#120B1C]/85 hover:bg-[#191026] border border-rose-200/20 text-xs font-medium text-rose-100 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-rose-300" />
                  <span>Install App</span>
                </button>
              )}

              {/* Segmented Polling Toggle */}
              <div className="hidden md:inline-flex items-center p-0.5 rounded-xl bg-[#120B1C]/90 border border-rose-200/12">
                {POLL_OPTIONS.map((opt) => {
                  const selected = pollInterval === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => handlePollChange(opt.value)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono transition-colors cursor-pointer ${
                        selected
                          ? "bg-rose-500/25 text-rose-200 border border-rose-400/35"
                          : "text-rose-200/55 hover:text-rose-100 border border-transparent"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={refreshActiveTab}
                title="Refresh current view"
                className="p-2 rounded-xl border border-rose-200/15 bg-[#120B1C] hover:bg-[#1A1028] text-rose-200/80 hover:text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              {/* Run Swarm Tick Primary Button */}
              <button
                type="button"
                onClick={handleRunTick}
                disabled={tickRunning}
                className="relative overflow-hidden group inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-rose-500 via-fuchsia-500 to-purple-500 hover:brightness-110 disabled:opacity-80 text-white text-xs font-semibold shadow-[0_0_24px_rgba(244,63,94,0.34)] transition-all cursor-pointer"
              >
                {tickRunning ? (
                  <>
                    <span className="w-3.5 h-3.5 rounded-full tick-conic-spinner shrink-0" />
                    <span>Running...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Run Swarm Tick</span>
                  </>
                )}
              </button>

              {/* Operator Chip + Logout */}
              <div className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-rose-200/12 bg-[#120B1C] text-[11px] font-mono text-rose-200/80">
                <User className="w-3 h-3 text-rose-300" />
                <span>{authUsername}</span>
              </div>

              <button
                type="button"
                onClick={() => handleLogout("home")}
                title="Sign Out"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-rose-200/15 bg-[#120B1C] hover:border-rose-400/45 hover:bg-rose-500/12 text-rose-200/80 hover:text-rose-200 text-xs font-medium transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </header>
        )}

        {/* Active View Content */}
        <main className={cinemaMode ? "flex-1" : "flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto"}>
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              {activeTab === "brain" && (
                <NeuralBrainView
                  agentsData={agentsData}
                  overview={overview}
                  loading={overviewLoading}
                  tickRunning={tickRunning}
                  togglingAgent={togglingAgent}
                  cinemaMode={cinemaMode}
                  onToggleCinemaMode={() => setCinemaMode((prev) => !prev)}
                  onRunTick={handleRunTick}
                  onToggleAgent={handleToggleAgent}
                  selectedAgentName={selectedAgentName}
                  onSelectAgent={setSelectedAgentName}
                />
              )}

              {activeTab === "overview" && (
                <CommandCenter
                  overview={overview}
                  agentsData={agentsData}
                  assetsData={assetsData}
                  findingsData={findingsData}
                  loading={overviewLoading}
                  error={overviewError}
                  togglingAgent={togglingAgent}
                  tickRunning={tickRunning}
                  onToggleAgent={handleToggleAgent}
                  onNavigateTab={handleNavigateTab}
                  onInspectAgent={handleInspectAgent}
                  onRetry={loadOverviewAndAgents}
                />
              )}

              {activeTab === "assets" && (
                <AssetsView
                  data={assetsData}
                  loading={assetsLoading}
                  error={assetsError}
                  page={assetsPage}
                  initialSearch={assetsInitialSearch}
                  onClearInitialSearch={() => setAssetsInitialSearch("")}
                  onPageChange={(nextPage) => setAssetsPage(nextPage)}
                  onRetry={() => loadAssets(assetsPage)}
                />
              )}

              {activeTab === "findings" && (
                <TriageQueue
                  data={findingsData}
                  statusFilter={findingsFilter}
                  onStatusFilterChange={(st) => setFindingsFilter(st)}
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

      {/* Animated Toast Notification Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, x: 40, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 30, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className={`pointer-events-auto rounded-2xl border p-3.5 shadow-2xl backdrop-blur-2xl flex items-start justify-between gap-3 ${
                toast.type === "error"
                  ? "bg-[#190B1A]/95 border-rose-400/45 text-rose-100"
                  : "bg-[#120B1C]/95 border-purple-400/40 text-rose-50"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    toast.type === "error" ? "text-rose-400" : "text-emerald-300"
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{toast.title}</p>
                  {toast.detail && (
                    <p className="text-[11px] font-mono text-rose-200/70 mt-0.5 break-words">
                      {toast.detail}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-rose-200/50 hover:text-white cursor-pointer"
                aria-label="Dismiss toast"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
