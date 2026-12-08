import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  Home,
  Layers,
  LogOut,
  MoreHorizontal,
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
  MagneticButton,
  formatDurationMs,
} from "./components/ui";
import { useSwarmTelemetry } from "./hooks/useSwarmTelemetry";

const NAV_ITEMS = [
  { id: "brain", label: "Neural Brain", mobileLabel: "Brain", icon: BrainCircuit },
  { id: "overview", label: "Command Center", mobileLabel: "Ops", icon: Activity },
  { id: "assets", label: "Assets", mobileLabel: "Assets", icon: Radar },
  { id: "findings", label: "Triage Queue", mobileLabel: "Triage", icon: ShieldAlert },
  { id: "reports", label: "Report Studio", mobileLabel: "Reports", icon: FileText },
  { id: "programs", label: "Programs", mobileLabel: "Programs", icon: Layers },
];

const MOBILE_DOCK_TABS = NAV_ITEMS.slice(0, 5);

const POLL_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "30s", value: 30000 },
  { label: "60s", value: 60000 },
];

const TOAST_TTL_MS = 5500;

function normalizeRoutePath(pathname) {
  const clean = String(pathname || "/").replace(/\/+$/, "") || "/";
  if (clean === "/workspace" || clean.startsWith("/workspace/")) return "/workspace";
  if (clean === "/login") return "/login";
  return "/";
}

export default function App() {
  const [authToken, setAuthTokenState] = useState(() => getAuthToken());
  const [authUsername, setAuthUsername] = useState(() => getStoredUsername());
  const [routePath, setRoutePath] = useState(() =>
    normalizeRoutePath(typeof window !== "undefined" ? window.location.pathname : "/"),
  );

  const [activeTab, setActiveTab] = useState("brain");
  const [selectedAgentName, setSelectedAgentName] = useState(null);
  const [assetsInitialSearch, setAssetsInitialSearch] = useState("");
  const [cinemaMode, setCinemaMode] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [operatorMenuOpen, setOperatorMenuOpen] = useState(false);
  const [refreshSpinning, setRefreshSpinning] = useState(false);
  const [pollInterval, setPollInterval] = useState(() => getStoredPollInterval());
  const operatorMenuRef = useRef(null);

  // PWA install prompt state
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);

  // System health & telemetry state
  const [health, setHealth] = useState({ status: "checking", db: "unknown", latencyMs: null });
  const [toasts, setToasts] = useState([]);

  // Data per view
  const [overview, setOverview] = useState(null);
  const [agentsData, setAgentsData] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState(null);
  const [togglingAgent, setTogglingAgent] = useState(null);

  const [assetsData, setAssetsData] = useState(null);
  const [assetsPool, setAssetsPool] = useState(null);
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

  const [huntingPreferences, setHuntingPreferences] = useState({
    bounty_only_mode: true,
    enable_low_value_header_findings: false,
    enable_deep_recon_probes: true,
  });
  const [updatingPreference, setUpdatingPreference] = useState(null);

  const resetDashboardState = useCallback(() => {
    setOverview(null);
    setAgentsData(null);
    setAssetsData(null);
    setAssetsPool(null);
    setFindingsData(null);
    setReportsData(null);
    setProgramsData(null);
    setOverviewError(null);
    setAssetsError(null);
    setFindingsError(null);
    setReportsError(null);
    setProgramsError(null);
    setHuntingPreferences({
      bounty_only_mode: true,
      enable_low_value_header_findings: false,
      enable_deep_recon_probes: true,
    });
    setUpdatingPreference(null);
    setSelectedAgentName(null);
    setAssetsInitialSearch("");
    setCinemaMode(false);
    setPaletteOpen(false);
    setMobileSheetOpen(false);
    setOperatorMenuOpen(false);
    setToasts([]);
  }, []);

  const navigatePath = useCallback((nextPath, replace = false) => {
    const normalized = normalizeRoutePath(nextPath);
    setRoutePath(normalized);
    if (typeof window !== "undefined" && window.location.pathname !== normalized) {
      if (replace) {
        window.history.replaceState(null, "", normalized);
      } else {
        window.history.pushState(null, "", normalized);
      }
    }
  }, []);

  // Sync browser back/forward navigation cleanly
  useEffect(() => {
    const onPopState = () => {
      setRoutePath(normalizeRoutePath(window.location.pathname));
      setCinemaMode(false);
      setMobileSheetOpen(false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Auto-redirect /login -> /workspace if already authenticated
  useEffect(() => {
    if (authToken && routePath === "/login") {
      navigatePath("/workspace", true);
    }
  }, [authToken, routePath, navigatePath]);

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
    (targetPath = "/") => {
      clearAuthToken();
      setAuthTokenState("");
      setAuthUsername("admin");
      navigatePath(targetPath);
      resetDashboardState();
    },
    [navigatePath, resetDashboardState],
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      handleLogout("/login");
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

  // Global keyboard shortcuts & click-outside for Operator Popover
  useEffect(() => {
    const onDocMouseDown = (e) => {
      if (operatorMenuRef.current && !operatorMenuRef.current.contains(e.target)) {
        setOperatorMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  useEffect(() => {
    if (!authToken || routePath !== "/workspace") return undefined;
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
  }, [authToken, routePath, cinemaMode, paletteOpen]);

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
        const res = await api.fetchAssets(page, 12);
        setAssetsData(res);
      } catch (err) {
        setAssetsError(err);
      } finally {
        setAssetsLoading(false);
      }
    },
    [assetsPage],
  );

  const loadAssetsPool = useCallback(async () => {
    try {
      const pool = await api.fetchAssets(1, 100);
      setAssetsPool(pool);
    } catch {
      // Optional pool for Spotlight & instant filtering
    }
  }, []);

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

  const loadHuntingPreferences = useCallback(async () => {
    try {
      const prefs = await api.fetchHuntingPreferences();
      if (prefs && typeof prefs === "object") {
        setHuntingPreferences({
          bounty_only_mode: Boolean(prefs.bounty_only_mode),
          enable_low_value_header_findings: Boolean(prefs.enable_low_value_header_findings),
          enable_deep_recon_probes: Boolean(prefs.enable_deep_recon_probes ?? true),
        });
      }
    } catch {
      // Fall back to safe defaults if preferences endpoint is unavailable
    }
  }, []);

  // Hook real-time SSE + live polling telemetry when authenticated
  const handleTickComplete = useCallback(
    async (finishData) => {
      showToast(
        "success",
        `Swarm Tick Complete (${formatDurationMs(finishData?.duration_ms)})`,
        "All 16 agents finished execution.",
      );
      await Promise.all([
        loadHealth(),
        loadOverviewAndAgents(),
        loadAssets(assetsPage),
        loadAssetsPool(),
        loadFindings(findingsFilter),
        reportsData ? loadReports() : Promise.resolve(),
        loadPrograms(),
      ]);
    },
    [
      assetsPage,
      findingsFilter,
      loadAssets,
      loadAssetsPool,
      loadFindings,
      loadHealth,
      loadOverviewAndAgents,
      loadPrograms,
      loadReports,
      reportsData,
      showToast,
    ],
  );

  const inWorkspace = Boolean(authToken) && routePath === "/workspace";

  const telemetry = useSwarmTelemetry({
    enabled: inWorkspace,
    onTickComplete: handleTickComplete,
    onUnauthorized: () => handleLogout("/login"),
  });

  const tickRunning = telemetry.mode === "live";

  // Initial authenticated preload (only when entering /workspace)
  useEffect(() => {
    if (!inWorkspace) return;
    loadOverviewAndAgents();
    loadAssets(1);
    loadAssetsPool();
    loadFindings("all");
    loadPrograms();
    loadHuntingPreferences();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inWorkspace]);

  const refreshActiveTab = useCallback(async () => {
    if (!inWorkspace) return undefined;
    setRefreshSpinning(true);
    try {
      await Promise.all([
        loadHealth(),
        activeTab === "brain" || activeTab === "overview"
          ? loadOverviewAndAgents()
          : activeTab === "assets"
          ? Promise.all([loadAssets(assetsPage), loadAssetsPool()])
          : activeTab === "findings"
          ? loadFindings(findingsFilter)
          : activeTab === "reports"
          ? loadReports()
          : activeTab === "programs"
          ? loadPrograms()
          : Promise.resolve(),
      ]);
    } finally {
      setTimeout(() => setRefreshSpinning(false), 320);
    }
    return undefined;
  }, [
    inWorkspace,
    activeTab,
    assetsPage,
    findingsFilter,
    loadAssets,
    loadAssetsPool,
    loadFindings,
    loadHealth,
    loadOverviewAndAgents,
    loadPrograms,
    loadReports,
  ]);

  useEffect(() => {
    if (!inWorkspace) return;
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
    inWorkspace,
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
    if (!inWorkspace || !pollInterval) return undefined;
    const id = setInterval(() => {
      refreshActiveTab();
    }, pollInterval);
    return () => clearInterval(id);
  }, [inWorkspace, pollInterval, refreshActiveTab]);

  const handleNavigateTab = useCallback(
    (tabId, optionalAssetQuery = "") => {
      navigatePath("/workspace");
      if (tabId !== "brain") setCinemaMode(false);
      setActiveTab(tabId);
      if (tabId === "assets" && optionalAssetQuery) {
        setAssetsInitialSearch(optionalAssetQuery);
      }
      setMobileSheetOpen(false);
    },
    [navigatePath],
  );

  const handleInspectAgent = useCallback(
    (agentName) => {
      navigatePath("/workspace");
      setActiveTab("brain");
      setSelectedAgentName(agentName);
      setMobileSheetOpen(false);
    },
    [navigatePath],
  );

  const handleRunTick = async () => {
    if (telemetry.mode === "live") return;
    try {
      await telemetry.startLiveTick();
      showToast(
        "success",
        "Swarm Tick Dispatched",
        "Live SSE telemetry connected across 16 agents.",
      );
    } catch (err) {
      if (!err?.isAuthError) {
        showToast("error", "Swarm Tick Failed", err?.message || "Unexpected error");
      }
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

  const handleUpdateHuntingPreferences = async (patch) => {
    const key = Object.keys(patch || {})[0] || "preferences";
    setUpdatingPreference(key);
    try {
      const updated = await api.updateHuntingPreferences(patch);
      setHuntingPreferences({
        bounty_only_mode: Boolean(updated?.bounty_only_mode),
        enable_low_value_header_findings: Boolean(updated?.enable_low_value_header_findings),
        enable_deep_recon_probes: Boolean(updated?.enable_deep_recon_probes ?? true),
      });
      const detail =
        key === "bounty_only_mode"
          ? `Paid Bounties Only ${updated?.bounty_only_mode ? "enabled" : "disabled"}.`
          : key === "enable_deep_recon_probes"
          ? `Deep Recon Probes ${updated?.enable_deep_recon_probes ? "enabled" : "disabled"}.`
          : `Low Header Noise ${updated?.enable_low_value_header_findings ? "enabled" : "silenced"}.`;
      showToast("success", "Hunting Preferences Updated", detail);
    } catch (err) {
      if (!err?.isAuthError) {
        showToast("error", "Preference Update Failed", err?.message || "Unexpected error");
      }
    } finally {
      setUpdatingPreference(null);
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
    setActiveTab("brain");
    navigatePath("/workspace");
    showToast("success", "Authenticated", `Operator ${username || "admin"} connected.`);
  };

  // Root (/) ALWAYS renders HomePage first even if token exists in localStorage
  if (routePath === "/") {
    return (
      <HomePage
        health={health}
        isAuthenticated={Boolean(authToken)}
        onOpenLogin={() => navigatePath(authToken ? "/workspace" : "/login")}
        onEnterMissionControl={() => navigatePath(authToken ? "/workspace" : "/login")}
        canInstall={Boolean(deferredInstallPrompt)}
        onInstallApp={handleInstallApp}
      />
    );
  }

  // Dedicated /login or /workspace while unauthenticated -> LoginPage
  if (!authToken || routePath === "/login") {
    return (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        onBackHome={() => navigatePath("/")}
      />
    );
  }

  const currentTabMeta = NAV_ITEMS.find((t) => t.id === activeTab) || NAV_ITEMS[0];
  const isHealthy = health.status === "ok" && health.db === "connected";

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full">
      <div>
        <button
          type="button"
          onClick={() => {
            setCinemaMode(false);
            navigatePath("/");
          }}
          className="w-full h-16 px-5 flex items-center gap-3 border-b border-[#9D2E57]/[0.12] text-left hover:bg-[#F8ECF0] transition-colors cursor-pointer"
        >
          <div className="w-9 h-9 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/[0.12] flex items-center justify-center">
            <ButterflyEmblem className="w-5 h-5" />
          </div>
          <div>
            <span className="font-display font-bold tracking-tight text-sm block text-[#24141D]">
              PhantomSwarm
            </span>
            <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#886F7E]">
              Chrysalis OS
            </span>
          </div>
        </button>

        <nav className="px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigateTab(item.id)}
                className={`group relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? "text-[#24141D] bg-[#C84B70]/10 font-semibold"
                    : "text-[#4F3B47] hover:text-[#24141D] hover:bg-[#F8ECF0]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebarActiveBeam"
                    transition={{ type: "spring", stiffness: 460, damping: 32 }}
                    className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-[#C84B70]"
                  />
                )}
                <Icon
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    active
                      ? "text-[#C84B70]"
                      : "text-[#886F7E] group-hover:text-[#4F3B47]"
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-3 mt-3 border-t border-[#9D2E57]/[0.12]">
            <button
              type="button"
              onClick={() => {
                setCinemaMode(false);
                navigatePath("/");
              }}
              className="w-full flex items-center gap-3 px-3.5 py-2 rounded-lg text-xs font-mono text-[#886F7E] hover:text-[#24141D] hover:bg-[#F8ECF0] transition-colors cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 text-[#C84B70]" />
              <span>Home Showcase</span>
            </button>
          </div>
        </nav>
      </div>

      <div className="mt-auto px-5 py-4 border-t border-[#9D2E57]/[0.12] text-[11px] font-mono space-y-2 bg-[#FFFAFB]/60">
        <div className="flex items-center justify-between text-[#886F7E]">
          <span>Swarm Mode</span>
          <span className="text-[#2668A8] font-semibold">PASSIVE</span>
        </div>
        <div className="flex items-center justify-between text-[#886F7E]">
          <span>Operator</span>
          <span className="text-[#24141D] truncate max-w-[115px]">{authUsername}</span>
        </div>
        <div className="flex items-center justify-between text-[#886F7E]">
          <span>Telemetry</span>
          <span className={isHealthy ? "text-[#197B58] font-semibold" : "text-[#A86416] font-semibold"}>
            {isHealthy ? "ONLINE" : "DEGRADED"}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh relative text-[#24141D] flex selection:bg-[#C84B70]/18">
      <AtmosphericBackdrop />

      {/* Global Command Palette (Ctrl+K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        agentsData={agentsData}
        assetsData={assetsPool || assetsData}
        programsData={programsData}
        cinemaMode={cinemaMode}
        onNavigateTab={handleNavigateTab}
        onInspectAgent={handleInspectAgent}
        onGoHome={() => {
          setCinemaMode(false);
          navigatePath("/");
        }}
        onRunTick={handleRunTick}
        onToggleCinemaMode={() => {
          navigatePath("/workspace");
          setActiveTab("brain");
          setCinemaMode((prev) => !prev);
        }}
        onLogout={() => handleLogout("/")}
      />

      {/* Desktop Sidebar (lg and above, sticky full-height viewport, hidden during Zen Cinema Mode) */}
      {!cinemaMode && (
        <aside className="hidden lg:flex lg:flex-col lg:justify-between w-64 shrink-0 border-r border-[#9D2E57]/[0.12] bg-[#FFFAFB]/85 backdrop-blur-2xl sticky top-0 h-dvh overflow-y-auto z-20">
          {sidebarContent}
        </aside>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Sticky Top Header (Mobile Compact Header + Decluttered Desktop Top Bar) */}
        {!cinemaMode && (
          <header className="sticky top-0 z-30 h-14 lg:h-16 px-4 lg:px-7 border-b border-[#9D2E57]/[0.12] bg-[#FFFAFB]/85 backdrop-blur-2xl flex items-center justify-between gap-3 pt-[env(safe-area-inset-top)]">
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-[#24141D] truncate">
                {currentTabMeta.label}
              </h1>

              {/* Minimal inline live telemetry status (no enclosing box) */}
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#886F7E] shrink-0">
                <span className="relative flex h-2 w-2">
                  {isHealthy && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#197B58] opacity-60" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      isHealthy ? "bg-[#197B58]" : "bg-[#B8324F]"
                    }`}
                  />
                </span>
                <span className={isHealthy ? "text-[#197B58] font-medium" : "text-[#B8324F] font-medium"}>
                  {isHealthy ? "Live" : health.status}
                </span>
                {health.latencyMs !== null && (
                  <span className="hidden sm:inline text-[#886F7E]">
                    · {health.latencyMs}ms
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Compact Command Palette Trigger (Desktop) */}
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                title="Command Palette (Ctrl+K)"
                className="hidden lg:inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[#9D2E57]/15 bg-white/80 hover:bg-[#F6E6EC] text-xs font-mono text-[#3E2735] hover:text-[#24141D] transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 text-[#C84B70]" />
                <kbd className="text-[10px] tracking-wider text-[#886F7E]">⌘K</kbd>
              </button>

              {/* Refresh Button with smooth spin feedback */}
              <button
                type="button"
                onClick={refreshActiveTab}
                title="Refresh current view"
                aria-label="Refresh telemetry"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#9D2E57]/15 bg-white/80 hover:bg-[#F6E6EC] text-[#3E2735] hover:text-[#24141D] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 transition-transform ${
                    refreshSpinning ? "animate-spin text-[#C84B70]" : ""
                  }`}
                />
              </button>

              {/* Primary CTA: Magnetic Run Swarm Tick (Velvet Rose Gradient) */}
              <MagneticButton
                onClick={handleRunTick}
                disabled={tickRunning}
                aria-label="Run Swarm Tick"
                className="relative overflow-hidden group inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 sm:px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#C84B70] to-[#A63D6E] hover:from-[#B83E63] hover:to-[#953160] disabled:opacity-75 text-[#FFFDFD] text-xs font-semibold shadow-[0_6px_20px_-6px_rgba(200,75,112,0.45)] transition-all cursor-pointer"
              >
                {tickRunning ? (
                  <>
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-[#FFFDFD]/30 border-t-[#FFFDFD] animate-spin shrink-0" />
                    <span className="hidden sm:inline">Running...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span className="hidden sm:inline">Run Swarm Tick</span>
                  </>
                )}
              </MagneticButton>

              {/* Mobile Overflow / Options Sheet Trigger */}
              <button
                type="button"
                onClick={() => setMobileSheetOpen(true)}
                aria-label="More options"
                className="lg:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#9D2E57]/15 bg-white/80 hover:bg-[#F6E6EC] text-[#3E2735] cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {/* Desktop Operator Popover (Polling / Install App / Home Showcase / Logout) */}
              <div ref={operatorMenuRef} className="relative hidden lg:block">
                <button
                  type="button"
                  onClick={() => setOperatorMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[#9D2E57]/15 bg-white/80 hover:bg-[#F6E6EC] text-xs font-mono text-[#3E2735] hover:text-[#24141D] transition-colors cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-[#C84B70]" />
                  <span className="max-w-[100px] truncate">{authUsername}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#886F7E] transition-transform duration-200 ${
                      operatorMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                <AnimatePresence>
                  {operatorMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute right-0 mt-2 w-60 rounded-xl border border-[#9D2E57]/[0.12] bg-[#FFFAFB]/95 backdrop-blur-2xl shadow-[0_20px_50px_-12px_rgba(36,20,29,0.16)] p-3 space-y-3 z-50"
                    >
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#886F7E]">
                          Auto-Refresh Polling
                        </p>
                        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#F5E7EC] border border-[#9D2E57]/[0.12]">
                          {POLL_OPTIONS.map((opt) => {
                            const selected = pollInterval === opt.value;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() => handlePollChange(opt.value)}
                                className={`py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                                  selected
                                    ? "bg-[#C84B70]/12 text-[#24141D] border border-[#C84B70]/35 font-semibold"
                                    : "text-[#886F7E] hover:text-[#24141D] border border-transparent"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="border-t border-[#9D2E57]/[0.12] pt-2 space-y-1">
                        {deferredInstallPrompt && (
                          <button
                            type="button"
                            onClick={() => {
                              setOperatorMenuOpen(false);
                              handleInstallApp();
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#24141D] hover:bg-[#F8ECF0] transition-colors cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5 text-[#C84B70]" />
                            <span>Install App</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setOperatorMenuOpen(false);
                            setCinemaMode(false);
                            navigatePath("/");
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#4F3B47] hover:text-[#24141D] hover:bg-[#F8ECF0] transition-colors cursor-pointer"
                        >
                          <Home className="w-3.5 h-3.5 text-[#2668A8]" />
                          <span>Home Showcase</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setOperatorMenuOpen(false);
                            handleLogout("/");
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#B8324F] hover:bg-[#FCEBEF] transition-colors cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </header>
        )}

        {/* Active View Content (with safe bottom padding for mobile floating dock) */}
        <main
          className={
            cinemaMode
              ? "flex-1"
              : "flex-1 px-3.5 sm:px-5 lg:px-7 pt-4 pb-24 lg:pb-6 max-w-[1600px] w-full mx-auto"
          }
        >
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
                  telemetry={telemetry}
                  loading={overviewLoading}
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
                  assetsData={assetsPool || assetsData}
                  findingsData={findingsData}
                  telemetry={telemetry}
                  loading={overviewLoading}
                  error={overviewError}
                  togglingAgent={togglingAgent}
                  tickRunning={tickRunning}
                  huntingPreferences={huntingPreferences}
                  updatingPreference={updatingPreference}
                  onUpdatePreferences={handleUpdateHuntingPreferences}
                  onToggleAgent={handleToggleAgent}
                  onNavigateTab={handleNavigateTab}
                  onInspectAgent={handleInspectAgent}
                  onRetry={loadOverviewAndAgents}
                />
              )}

              {activeTab === "assets" && (
                <AssetsView
                  data={assetsData}
                  searchPool={assetsPool}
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

      {/* Mobile Floating Bottom Navigation Dock (< lg screens, hidden in Cinema Mode) */}
      {!cinemaMode && (
        <nav
          aria-label="Mobile Navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#9D2E57]/[0.12] bg-[#FFFAFB]/90 backdrop-blur-2xl pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_30px_-8px_rgba(157,46,87,0.10)]"
        >
          <div className="grid grid-cols-5 max-w-lg mx-auto px-1.5 py-1.5">
            {MOBILE_DOCK_TABS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigateTab(item.id)}
                  className="relative flex flex-col items-center justify-center min-h-[50px] rounded-xl py-1 px-1 cursor-pointer transition-colors"
                >
                  {active && (
                    <motion.span
                      layoutId="mobileNavIndicator"
                      transition={{ type: "spring", stiffness: 450, damping: 34 }}
                      className="absolute inset-x-2 top-0 h-[2px] rounded-full bg-[#C84B70]"
                    />
                  )}
                  <Icon
                    className={`w-4.5 h-4.5 mb-1 transition-colors ${
                      active ? "text-[#C84B70]" : "text-[#886F7E]"
                    }`}
                  />
                  <span
                    className={`text-[10px] font-mono tracking-tight leading-none ${
                      active ? "text-[#24141D] font-semibold" : "text-[#886F7E]"
                    }`}
                  >
                    {item.mobileLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Mobile Compact Menu Bottom Sheet (Programs, Polling, Search, Home, Install, Logout) */}
      <AnimatePresence>
        {mobileSheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setMobileSheetOpen(false)}
            className="fixed inset-0 z-50 lg:hidden flex items-end bg-[#24141D]/25 backdrop-blur-sm"
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 360, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-t-3xl bg-[#FFFAFB]/95 backdrop-blur-2xl border-t border-[#9D2E57]/[0.14] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-5 shadow-2xl max-h-[85dvh] overflow-y-auto"
            >
              <div className="w-10 h-1 rounded-full bg-[#9D2E57]/20 mx-auto -mt-1" />

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#F5E7EC] border border-[#9D2E57]/[0.12] flex items-center justify-center">
                    <ButterflyEmblem className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-display text-sm font-bold text-[#24141D]">
                      PhantomSwarm Controls
                    </p>
                    <p className="text-[11px] font-mono text-[#886F7E]">
                      Operator: {authUsername} · {isHealthy ? "API Online" : "Offline"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(false)}
                  aria-label="Close options"
                  className="p-2 rounded-xl text-[#886F7E] hover:text-[#24141D] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Navigation & Actions */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleNavigateTab("programs")}
                  className={`flex items-center gap-2.5 p-3.5 rounded-2xl border text-left text-xs font-medium cursor-pointer ${
                    activeTab === "programs"
                      ? "bg-[#C84B70]/10 border-[#C84B70]/35 text-[#24141D] font-semibold"
                      : "bg-[#F5E7EC] border-[#9D2E57]/[0.12] text-[#4F3B47]"
                  }`}
                >
                  <Layers className="w-4 h-4 text-[#C84B70] shrink-0" />
                  <span>Programs Scope</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileSheetOpen(false);
                    setPaletteOpen(true);
                  }}
                  className="flex items-center gap-2.5 p-3.5 rounded-2xl border bg-[#F5E7EC] border-[#9D2E57]/[0.12] text-[#4F3B47] text-left text-xs font-medium cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#7B4EC9] shrink-0" />
                  <span>Quick Search</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileSheetOpen(false);
                    navigatePath("/");
                  }}
                  className="flex items-center gap-2.5 p-3.5 rounded-2xl border bg-[#F5E7EC] border-[#9D2E57]/[0.12] text-[#4F3B47] text-left text-xs font-medium cursor-pointer"
                >
                  <Home className="w-4 h-4 text-[#2668A8] shrink-0" />
                  <span>Home Showcase</span>
                </button>

                {deferredInstallPrompt ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSheetOpen(false);
                      handleInstallApp();
                    }}
                    className="flex items-center gap-2.5 p-3.5 rounded-2xl border bg-[#C84B70]/10 border-[#C84B70]/30 text-[#24141D] text-left text-xs font-medium cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#C84B70] shrink-0" />
                    <span>Install PWA</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleLogout("/")}
                    className="flex items-center gap-2.5 p-3.5 rounded-2xl border bg-[#FCEBEF] border-[#F3C4CF] text-[#B8324F] text-left text-xs font-medium cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 text-[#B8324F] shrink-0" />
                    <span>Sign Out</span>
                  </button>
                )}
              </div>

              {/* Auto-Poll Interval Picker */}
              <div className="space-y-2">
                <span className="block text-[10px] font-mono uppercase tracking-wider text-[#886F7E]">
                  Auto-Refresh Telemetry
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {POLL_OPTIONS.map((opt) => {
                    const selected = pollInterval === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => handlePollChange(opt.value)}
                        className={`min-h-[42px] rounded-xl text-xs font-mono border transition-colors cursor-pointer ${
                          selected
                            ? "bg-[#C84B70]/12 border-[#C84B70]/35 text-[#24141D] font-semibold"
                            : "bg-[#F5E7EC] border-[#9D2E57]/[0.12] text-[#886F7E]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {deferredInstallPrompt && (
                <button
                  type="button"
                  onClick={() => handleLogout("/")}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-2xl border border-[#F3C4CF] bg-[#FCEBEF] text-[#B8324F] text-xs font-semibold cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out ({authUsername})</span>
                </button>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Responsive Toast Stack (Top-center on Mobile above content, Bottom-right on Desktop) */}
      <div className="fixed top-16 left-1/2 -translate-x-1/2 lg:translate-x-0 lg:left-auto lg:top-auto lg:bottom-4 lg:right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        <AnimatePresence>
          {toasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 420, damping: 32 }}
              className={`pointer-events-auto rounded-2xl border p-3.5 shadow-[0_14px_34px_-10px_rgba(36,20,29,0.16)] backdrop-blur-2xl flex items-start justify-between gap-3 ${
                toast.type === "error"
                  ? "bg-[#FCEBEF]/95 border-[#F3C4CF] text-[#24141D]"
                  : "bg-[#FFFAFB]/95 border-[#BBE6D4] text-[#24141D]"
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    toast.type === "error" ? "text-[#B8324F]" : "text-[#197B58]"
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{toast.title}</p>
                  {toast.detail && (
                    <p className="text-[11px] font-mono text-[#4F3B47] mt-0.5 break-words">
                      {toast.detail}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="text-[#886F7E] hover:text-[#24141D] cursor-pointer"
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
