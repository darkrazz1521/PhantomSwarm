import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL, api, clearAuthToken, getAuthToken } from "../api";

const INITIAL_AGENTS_ORDER = [
  "program_watcher",
  "scope_parser",
  "subdomain_collector",
  "asset_deduplicator",
  "http_metadata_reader",
  "tech_fingerprinter",
  "archive_url_collector",
  "change_detector",
  "cve_feed_watcher",
  "tech_cve_matcher",
  "security_posture_auditor",
  "false_positive_killer",
  "severity_estimator",
  "remediation_advisor",
  "report_formatter",
  "telegram_dispatcher",
];

function createDormantNodeStates() {
  const map = {};
  for (const name of INITIAL_AGENTS_ORDER) {
    map[name] = {
      state: "dormant",
      durationMs: null,
      metricLabel: null,
      summary: null,
    };
  }
  return map;
}

function formatStepLabel(stepIndex, agentName, statusText) {
  const padded = String(stepIndex || 0).padStart(2, "0");
  const pretty = String(agentName || "")
    .split("_")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
  return `[${padded}/16] ${pretty} · ${statusText}`;
}

export function useSwarmTelemetry({ enabled, onTickComplete, onUnauthorized }) {
  const [mode, setMode] = useState("idle"); // "idle" | "live" | "replaying"
  const [activeAgent, setActiveAgent] = useState(null);
  const [activeEdge, setActiveEdge] = useState(null);
  const [nodeStates, setNodeStates] = useState(() => createDormantNodeStates());
  const [currentStep, setCurrentStep] = useState(0);
  const [completedCount, setCompletedCount] = useState(0);
  const [activeTraceText, setActiveTraceText] = useState("Standby · Awaiting trigger");
  const [lastCompletedTrace, setLastCompletedTrace] = useState([]);
  const [lastRunAt, setLastRunAt] = useState(null);
  const [lastRunDurationMs, setLastRunDurationMs] = useState(null);
  const [tickError, setTickError] = useState(null);

  const modeRef = useRef(mode);
  modeRef.current = mode;

  const processedCursorRef = useRef({ runId: null, count: 0 });
  const lastPacketLabelRef = useRef(null);
  const replayTimerRef = useRef([]);
  const sseConnectedRef = useRef(false);
  const onTickCompleteRef = useRef(onTickComplete);
  onTickCompleteRef.current = onTickComplete;
  const onUnauthorizedRef = useRef(onUnauthorized);
  onUnauthorizedRef.current = onUnauthorized;

  const clearReplayTimers = useCallback(() => {
    for (const id of replayTimerRef.current) {
      clearTimeout(id);
    }
    replayTimerRef.current = [];
  }, []);

  const applyEventFrame = useCallback((frame, targetMode = "live") => {
    if (!frame || !frame.event) return;
    const { event, data = {} } = frame;

    if (event === "tick_started") {
      lastPacketLabelRef.current = null;
      setMode(targetMode);
      setNodeStates(createDormantNodeStates());
      setActiveAgent(null);
      setActiveEdge(null);
      setCurrentStep(0);
      setCompletedCount(0);
      setActiveTraceText("[00/16] Swarm Tick initialized · starting Squad 1...");
      return;
    }

    if (event === "agent_started") {
      const agent = data.agent;
      const stepIndex = Number(data.step_index) || 0;
      const prevAgent = data.prev_agent || null;
      const edgeLabel = lastPacketLabelRef.current || "trigger";

      setMode(targetMode);
      setActiveAgent(agent);
      setCurrentStep(stepIndex);
      setActiveEdge({
        from: prevAgent || "__core__",
        to: agent,
        label: edgeLabel,
      });
      setActiveTraceText(formatStepLabel(stepIndex, agent, "running..."));
      setNodeStates((prev) => ({
        ...prev,
        [agent]: {
          ...(prev[agent] || {}),
          state: "running",
          durationMs: null,
          metricLabel: null,
        },
      }));
      return;
    }

    if (event === "agent_completed") {
      const agent = data.agent;
      const stepIndex = Number(data.step_index) || 0;
      const status = data.status || "success";
      const metricLabel = data.metric_label || status;
      const durationMs = data.duration_ms ?? null;
      const summary = data.summary || "";
      const nextAgent = data.next_agent || null;

      lastPacketLabelRef.current = metricLabel;

      setCompletedCount((prev) => Math.max(prev, stepIndex));
      setNodeStates((prev) => ({
        ...prev,
        [agent]: {
          state:
            status === "error" ? "error" : status === "skipped" ? "skipped" : "success",
          durationMs,
          metricLabel,
          summary,
        },
      }));

      setActiveEdge({
        from: agent,
        to: nextAgent || "__core__",
        label: metricLabel,
      });
      setActiveTraceText(
        formatStepLabel(
          stepIndex,
          agent,
          `${metricLabel}${durationMs !== null ? ` (${Math.round(durationMs)}ms)` : ""}`,
        ),
      );
      return;
    }

    if (event === "tick_finished") {
      const finishedAt = data.finished_at || new Date().toISOString();
      const durationMs = data.duration_ms ?? null;
      setActiveAgent(null);
      setActiveEdge(null);
      setCompletedCount(16);
      setLastRunAt(finishedAt);
      if (durationMs !== null) {
        setLastRunDurationMs(durationMs);
      }
      setActiveTraceText(
        `Complete · 16/16 neurons in ${
          durationMs !== null ? `${(Number(durationMs) / 1000).toFixed(2)}s` : "—"
        }`,
      );
      setMode("idle");

      if (targetMode === "live" && onTickCompleteRef.current) {
        onTickCompleteRef.current(data);
      }
    }
  }, []);

  const hydrateSnapshot = useCallback(
    (snap) => {
      if (!snap || typeof snap !== "object") return;

      if (Array.isArray(snap.last_completed_trace) && snap.last_completed_trace.length > 0) {
        setLastCompletedTrace(snap.last_completed_trace);
        const finishFrame = [...snap.last_completed_trace]
          .reverse()
          .find((f) => f.event === "tick_finished");
        if (finishFrame?.data?.finished_at) {
          setLastRunAt(finishFrame.data.finished_at);
        } else if (snap.finished_at) {
          setLastRunAt(snap.finished_at);
        }
        if (finishFrame?.data?.duration_ms !== undefined) {
          setLastRunDurationMs(finishFrame.data.duration_ms);
        }
      }

      if (snap.is_running) {
        clearReplayTimers();
        const events = Array.isArray(snap.events) ? snap.events : [];
        const sameRun = processedCursorRef.current.runId === snap.run_id;
        const startIdx = sameRun ? processedCursorRef.current.count : 0;

        for (let i = startIdx; i < events.length; i++) {
          applyEventFrame(events[i], "live");
        }
        processedCursorRef.current = {
          runId: snap.run_id || null,
          count: events.length,
        };
        setMode("live");
      } else if (modeRef.current === "live") {
        // Catch any finishing frames missed right before snapshot landed
        const events = Array.isArray(snap.events) ? snap.events : [];
        const sameRun = processedCursorRef.current.runId === snap.run_id;
        const startIdx = sameRun ? processedCursorRef.current.count : 0;
        for (let i = startIdx; i < events.length; i++) {
          applyEventFrame(events[i], "live");
        }
        processedCursorRef.current = {
          runId: snap.run_id || null,
          count: events.length,
        };
        if (modeRef.current === "live") {
          setMode("idle");
          setActiveAgent(null);
          setActiveEdge(null);
        }
      }
    },
    [applyEventFrame, clearReplayTimers],
  );

  // Initial snapshot load & periodic live fallback polling
  useEffect(() => {
    if (!enabled) {
      clearReplayTimers();
      setMode("idle");
      setActiveAgent(null);
      setActiveEdge(null);
      setNodeStates(createDormantNodeStates());
      return undefined;
    }

    let cancelled = false;

    const loadInitial = async () => {
      try {
        const snap = await api.fetchLiveTickState();
        if (!cancelled) hydrateSnapshot(snap);
      } catch {
        // Handled cleanly by api.js auth/network hooks
      }
    };
    loadInitial();

    return () => {
      cancelled = true;
    };
  }, [enabled, clearReplayTimers, hydrateSnapshot]);

  // Persistent fetch-based SSE reader with Authorization: Bearer + reconnect
  useEffect(() => {
    if (!enabled) return undefined;

    let stopped = false;
    let abortController = null;
    let reconnectTimer = null;

    const connectSse = async () => {
      if (stopped) return;
      const token = getAuthToken();
      if (!token) return;

      abortController = new AbortController();
      try {
        const response = await fetch(`${API_BASE_URL}/api/tick/stream`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "text/event-stream",
          },
          signal: abortController.signal,
        });

        if (response.status === 401) {
          clearAuthToken();
          onUnauthorizedRef.current?.("Session expired");
          return;
        }

        if (!response.ok || !response.body) {
          throw new Error(`SSE stream status ${response.status}`);
        }

        sseConnectedRef.current = true;
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";

        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() || "";

          for (const rawBlock of blocks) {
            const trimmed = rawBlock.trim();
            if (!trimmed || trimmed.startsWith(":")) continue;

            let eventType = "message";
            const dataLines = [];
            for (const line of trimmed.split("\n")) {
              if (line.startsWith("event:")) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (!dataLines.length) continue;

            try {
              const payload = JSON.parse(dataLines.join("\n"));
              if (eventType === "snapshot") {
                hydrateSnapshot(payload);
              } else {
                clearReplayTimers();
                const rid = payload?.run_id || null;
                if (processedCursorRef.current.runId !== rid) {
                  processedCursorRef.current = { runId: rid, count: 0 };
                }
                processedCursorRef.current.count += 1;
                applyEventFrame({ event: eventType, data: payload }, "live");

                if (eventType === "tick_finished") {
                  api.fetchLiveTickState().then(hydrateSnapshot).catch(() => {});
                }
              }
            } catch {
              // Ignore malformed partial JSON frame
            }
          }
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
      } finally {
        sseConnectedRef.current = false;
      }

      if (!stopped) {
        reconnectTimer = setTimeout(connectSse, 3000);
      }
    };

    connectSse();

    return () => {
      stopped = true;
      sseConnectedRef.current = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (abortController) abortController.abort();
    };
  }, [enabled, applyEventFrame, clearReplayTimers, hydrateSnapshot]);

  // 900ms fast fallback polling whenever mode === "live" (proxy resilience)
  useEffect(() => {
    if (!enabled || mode !== "live") return undefined;

    let active = true;
    const intervalId = setInterval(async () => {
      try {
        const snap = await api.fetchLiveTickState();
        if (active) hydrateSnapshot(snap);
      } catch {
        // Ignore transient poll glitches while stream runs
      }
    }, 900);

    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [enabled, mode, hydrateSnapshot]);

  const stopReplay = useCallback(() => {
    clearReplayTimers();
    if (modeRef.current === "replaying") {
      setMode("idle");
      setActiveAgent(null);
      setActiveEdge(null);
      setActiveTraceText("Standby · Replay stopped");
    }
  }, [clearReplayTimers]);

  const startLiveTick = useCallback(async () => {
    clearReplayTimers();
    setTickError(null);
    lastPacketLabelRef.current = null;
    setNodeStates(createDormantNodeStates());
    setCurrentStep(0);
    setCompletedCount(0);
    setActiveAgent(null);
    setActiveEdge(null);
    setMode("live");
    setActiveTraceText("[00/16] Dispatching Swarm Tick...");

    try {
      const res = await api.startTick();
      if (res?.run_id) {
        processedCursorRef.current = { runId: res.run_id, count: 0 };
      }
      return res;
    } catch (err) {
      if (err?.status === 409) {
        // A tick is already running — attach immediately to live state
        const snap = await api.fetchLiveTickState();
        hydrateSnapshot(snap);
        return { run_id: snap.run_id, status: "busy_attached" };
      }
      setMode("idle");
      setTickError(err?.message || "Failed to launch swarm tick");
      setActiveTraceText("Error launching swarm tick");
      throw err;
    }
  }, [clearReplayTimers, hydrateSnapshot]);

  const startReplay = useCallback(
    async (explicitTrace = null) => {
      if (modeRef.current === "live") return;

      let trace = Array.isArray(explicitTrace) && explicitTrace.length
        ? explicitTrace
        : lastCompletedTrace;

      if (!trace || trace.length === 0) {
        try {
          const snap = await api.fetchLiveTickState();
          hydrateSnapshot(snap);
          trace = snap?.last_completed_trace || [];
        } catch {
          trace = [];
        }
      }

      if (!trace || trace.length === 0) {
        setActiveTraceText("No recorded run available to replay yet — run a Swarm Tick first.");
        return;
      }

      clearReplayTimers();
      setMode("replaying");
      setNodeStates(createDormantNodeStates());
      setCurrentStep(0);
      setCompletedCount(0);
      setActiveAgent(null);
      setActiveEdge(null);

      // Schedule real events cleanly (~325ms per phase -> ~650ms per real agent hop)
      let offsetMs = 40;
      for (const frame of trace) {
        const delay = offsetMs;
        const timerId = setTimeout(() => {
          applyEventFrame(frame, "replaying");
        }, delay);
        replayTimerRef.current.push(timerId);

        if (frame.event === "tick_started") offsetMs += 220;
        else if (frame.event === "agent_started") offsetMs += 340;
        else if (frame.event === "agent_completed") offsetMs += 310;
        else offsetMs += 150;
      }
    },
    [lastCompletedTrace, clearReplayTimers, applyEventFrame, hydrateSnapshot],
  );

  const progressPct = Math.min(100, Math.round((completedCount / 16) * 100));

  return {
    mode,
    isRunning: mode === "live" || mode === "replaying",
    activeAgent,
    activeEdge,
    nodeStates,
    currentStep,
    completedCount,
    totalSteps: 16,
    progressPct,
    activeTraceText,
    lastRunAt,
    lastRunDurationMs,
    hasReplayTrace: lastCompletedTrace.length > 0,
    tickError,
    startLiveTick,
    startReplay,
    stopReplay,
  };
}
