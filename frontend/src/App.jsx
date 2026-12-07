import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Clock,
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
import { formatDurationMs } from "./components/ui";

const NAV_ITEMS = [
  { id: "overview", label: "Command Center", icon: Activity },
  { id: "assets", label: "Assets", icon: Radar },
  { id: "findings", label: "Triage Queue", icon: ShieldAlert },
  { id: "reports", label: "Report Studio", icon: FileText },
  { id: "programs", label: "Programs", icon: Layers },
];

export default function App() {
  const [authToken, setAuthTokenState] = useState(() => getAuthToken());
  const [authUsername, setAuthUsername] = useState(() => getStoredUsername());
  const [loginNotice, setLoginNotice] = useState("");

  const [activeTab, setActiveTab] = useState("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pollInterval, setPollInterval] = useState(() => getStoredPollInterval());

  // System health & tick state
  const [health, setHealth] = useState({ status: "checking", db: "unknown" });
  const [tickRunning, setTickRunning] = useState(false);
  const [toast, setToast] = useState(null);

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
    setToast(null);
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

  const showToast = useCallback((type, title, detail = "") => {
    setToast({ id: Date.now(), type, title, detail });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6500);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadHealth = useCallback(async () => {
    try {
      const res = await api.fetchHealth();
      setHealth({ status: res.status || "ok", db: res.db || "connected" });
    } catch {
      setHealth({ status: "error", db: "disconnected" });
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

  if (!authToken) {
    return (
      <LoginPage
        notice={loginNotice}
        onLoginSuccess={(res) => {
          setLoginNotice("");
          setAuthTokenState(res.access_token);
          setAuthUsername(res.username || "admin");
        }}
      />
    );
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];
  const isConnected = health.db === "connected";

  return (
    <div className="min-h-screen bg-[#070A0F] text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-[#0D131C] border-r border-[#1E293B] flex flex-col transition-transform lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="px-5 py-4 border-b border-[#1E293B] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-400">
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
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60 border border-transparent"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-cyan-400" : "text-slate-500"}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1E293B] space-y-2 text-[11px] font-mono text-slate-500">
          <div className="flex items-center justify-between">
            <span>MODE</span>
            <span className="text-emerald-400">100% PASSIVE</span>
          </div>
          <div className="flex items-center justify-between">
            <span>SQUADS</span>
            <span className="text-slate-300">16 AGENTS</span>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Status Bar */}
        <header className="sticky top-0 z-30 bg-[#070A0F]/90 backdrop-blur-md border-b border-[#1E293B] px-4 lg:px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-[#1E293B] bg-[#0D131C] text-slate-300 cursor-pointer"
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div>
                <h1 className="text-base font-semibold text-slate-100">{activeNav.label}</h1>
              </div>

              <div
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono ${
                  isConnected
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                    : "bg-rose-500/10 border-rose-500/30 text-rose-400"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isConnected ? "bg-emerald-400 animate-pulse" : "bg-rose-400"
                  }`}
                />
                <span>{isConnected ? "DB CONNECTED" : "DB OFFLINE"}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#1E293B] bg-[#0D131C] text-xs font-mono text-slate-400">
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                <select
                  aria-label="Auto-refresh interval"
                  value={pollInterval}
                  onChange={(e) => {
                    const nextMs = Number(e.target.value);
                    setStoredPollInterval(nextMs);
                    setPollInterval(nextMs);
                  }}
                  className="bg-transparent text-xs font-mono text-slate-200 focus:outline-none cursor-pointer"
                >
                  <option value={0} className="bg-[#0D131C]">Poll: Off</option>
                  <option value={30000} className="bg-[#0D131C]">Poll: 30s</option>
                  <option value={60000} className="bg-[#0D131C]">Poll: 60s</option>
                </select>
              </div>

              <button
                type="button"
                onClick={refreshActiveTab}
                title="Refresh current view"
                className="p-2 rounded-lg border border-[#1E293B] bg-[#0D131C] text-slate-400 hover:text-cyan-300 hover:border-slate-700 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={tickRunning}
                onClick={handleRunTick}
                className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold tracking-wide transition-colors disabled:opacity-60 cursor-pointer"
              >
                {tickRunning ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                    <span>Running Tick...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current text-cyan-300" />
                    <span>Run Swarm Tick</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleLogout("")}
                title={`Signed in as ${authUsername}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1E293B] bg-[#0D131C] hover:border-rose-500/40 hover:text-rose-300 text-slate-300 text-xs font-mono transition-colors cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-cyan-400 hidden sm:inline" />
                <span className="hidden sm:inline">{authUsername}</span>
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main View Area */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {activeTab === "overview" && (
            <CommandCenter
              overview={overview}
              agentsData={agentsData}
              loading={overviewLoading}
              error={overviewError}
              togglingAgent={togglingAgent}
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
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#0D131C] border border-[#1E293B] rounded-xl shadow-2xl p-4 flex items-start gap-3">
          {toast.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-100">{toast.title}</p>
            {toast.detail && (
              <p className="text-[11px] font-mono text-slate-400 mt-0.5 break-words">
                {toast.detail}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-500 hover:text-slate-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
