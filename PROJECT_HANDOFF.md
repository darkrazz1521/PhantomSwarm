# PhantomSwarm — Project Architecture & AI Handoff Guide

> Single-file context brief for any AI assistant taking over this repository. Every path, symbol, endpoint, color token, and git state below is verified directly against the workspace.

---

## 1. High-Level Overview

**PhantomSwarm** is a passive bug-bounty OSINT, surface intelligence, vulnerability correlation, triage, and Markdown advisory platform structured around a **16-agent / 4-squad sequential pipeline**:

- **Backend (`backend/`)**: Python 3.12+, **FastAPI `0.3.0`**, async **MongoDB** via Motor (`motor`), async HTTP via `httpx`, DNS via `dnspython`, config via `pydantic-settings`. Designed for Render Free Tier (`render.yaml`, `--workers 1`, 512 MB RAM).
- **Frontend (`frontend/`)**: **React 19**, **Vite 6.2**, **Tailwind CSS v4** (`@tailwindcss/vite`), **Framer Motion 15**, `lucide-react`. PWA-enabled (`manifest.webmanifest`, `sw.js`) and deployed on Vercel (`frontend/vercel.json` SPA rewrites).
- **Automation (`.github/workflows/swarm-tick.yml`)**: Runs every 30 minutes (`*/30 * * * *`), sending `POST ${RENDER_URL}/api/tick` with `X-Cron-Secret`.
- **Core Constraint**: 100% passive reconnaissance & stored-metadata auditing. Do not introduce active exploitation/fuzzing or bypass origin/auth controls.

---

## 2. Repository Structure

```text
PhantomSwarm/
├── .github/workflows/swarm-tick.yml   # 30-min cron calling POST /api/tick
├── render.yaml                        # Render Free Tier web service config (--workers 1)
├── README.md                          # Original Phase 1-3A setup notes
├── PROJECT_HANDOFF.md                 # This AI context file
├── backend/
│   ├── .env.example
│   ├── pyproject.toml                 # pytest config (asyncio_mode = "auto")
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py                    # FastAPI routes, JWT/cron deps, SSE /api/tick/stream
│   │   ├── orchestrator.py            # SwarmOrchestrator + SwarmLiveTracker (16 agents)
│   │   ├── auth.py                    # Stdlib HS256 JWT + constant-time credential check
│   │   ├── config.py                  # Pydantic Settings (Groq, Mongo, Squad 1-4 limits)
│   │   ├── db.py                      # Motor AsyncIOMotorClient + index provisioning
│   │   └── agents/
│   │       ├── base.py                # BaseAgent, strip_think_blocks, build_groq_chat_payload
│   │       ├── domain_utils.py / finding_utils.py
│   │       ├── program_watcher.py         # Agent 01 (Squad 1)
│   │       ├── scope_parser.py            # Agent 02 (Squad 1)
│   │       ├── subdomain_collector.py     # Agent 03 (Squad 1)
│   │       ├── asset_deduplicator.py      # Agent 04 (Squad 1)
│   │       ├── http_metadata_reader.py    # Agent 05 (Squad 2)
│   │       ├── tech_fingerprinter.py      # Agent 06 (Squad 2)
│   │       ├── archive_url_collector.py   # Agent 07 (Squad 2)
│   │       ├── change_detector.py         # Agent 08 (Squad 2)
│   │       ├── cve_feed_watcher.py        # Agent 09 (Squad 3)
│   │       ├── tech_cve_matcher.py        # Agent 10 (Squad 3)
│   │       ├── security_posture_auditor.py# Agent 11 (Squad 3)
│   │       ├── false_positive_killer.py   # Agent 12 (Squad 3)
│   │       ├── severity_estimator.py      # Agent 13 (Squad 4)
│   │       ├── remediation_advisor.py     # Agent 14 (Squad 4)
│   │       ├── report_formatter.py        # Agent 15 (Squad 4)
│   │       └── telegram_dispatcher.py     # Agent 16 (Squad 4)
│   └── tests/                         # fakes.py + test_*.py
└── frontend/
    ├── index.html                     # theme-color #0F1117, viewport-fit=cover, PWA meta
    ├── package.json
    ├── vercel.json                    # Catch-all rewrite /(.*) -> /index.html
    ├── vite.config.js
    ├── public/
    │   ├── manifest.webmanifest       # #0F1117 theme/bg, standalone PWA
    │   ├── sw.js
    │   ├── icon-192.svg / icon-512.svg
    └── src/
        ├── main.jsx
        ├── index.css                  # Tailwind v4 + matte-graphite scrollbars/animations
        ├── api.js                     # Fetch wrapper, Bearer JWT, API_BASE_URL
        ├── App.jsx                    # Home-first router (/ /workspace /login), shell, polling
        ├── hooks/useSwarmTelemetry.js # Real-time SSE client + Replay Last Real Run engine
        └── components/
            ├── ui.jsx                 # AtmosphericBackdrop, StaggerList, EditorialRow, badges
            ├── HomePage.jsx           # Public showcase + 4-squad interactive SVG hologram
            ├── ChrysalisCanvas.jsx    # 3D parametric butterfly particle canvas
            ├── LoginPage.jsx          # Single-admin operator auth screen
            ├── NeuralBrainView.jsx    # 16-node live SVG constellation + mobile nerve spine
            ├── CommandCenter.jsx      # KPI ribbon, hot targets, squad toggles, log stream
            ├── AssetsView.jsx         # Assets table/cards, search, server pagination, drawer
            ├── TriageQueue.jsx        # Findings queue, Verify/Dismiss, accordion remediation
            ├── ReportStudio.jsx       # Responsive split Markdown/Raw report reader + CVSS gauge
            ├── MarkdownPreview.jsx    # Markdown + code block + checkbox renderer
            ├── ProgramsView.jsx       # Bounty program directory + quick filters + scope bars
            └── CommandPalette.jsx     # Global Ctrl+K / Cmd+K quick navigation & actions
```

---

## 3. Sequential 16-Agent Swarm Pipeline (`backend/app/orchestrator.py`)

`SwarmOrchestrator.run()` executes `AGENT_REGISTRY` sequentially (`Squad 1 -> 2 -> 3 -> 4`) inside an `asyncio.Lock` (`app.state.tick_lock`) with a shared `httpx.AsyncClient` and runs `gc.collect()` in `finally`:

| Step | Squad | Agent Name (`cls.name`) | Uses Shared `http_client` |
| --- | --- | --- | --- |
| 1 | `squad_1` | `program_watcher` | `True` |
| 2 | `squad_1` | `scope_parser` | `False` |
| 3 | `squad_1` | `subdomain_collector` | `True` |
| 4 | `squad_1` | `asset_deduplicator` | `False` |
| 5 | `squad_2` | `http_metadata_reader` | `True` |
| 6 | `squad_2` | `tech_fingerprinter` | `False` |
| 7 | `squad_2` | `archive_url_collector` | `True` |
| 8 | `squad_2` | `change_detector` | `False` |
| 9 | `squad_3` | `cve_feed_watcher` | `True` |
| 10 | `squad_3` | `tech_cve_matcher` | `False` |
| 11 | `squad_3` | `security_posture_auditor` | `False` |
| 12 | `squad_3` | `false_positive_killer` | `True` |
| 13 | `squad_4` | `severity_estimator` | `False` |
| 14 | `squad_4` | `remediation_advisor` | `True` |
| 15 | `squad_4` | `report_formatter` | `False` |
| 16 | `squad_4` | `telegram_dispatcher` | `True` |

Disabled agents stored in MongoDB `swarm_state` (`_id: "swarm_config"`, field `disabled_agents`) are logged as `status: "skipped"` and skipped cleanly.

### Current Agent Workflow and Data Contracts

The current backend remains passive-only. Ownership is represented by active `asset_scopes` records, rather than treating `assets.program_id` as authoritative. This is essential when one hostname belongs to multiple programs.

1. **Program Watcher** — refreshes public program sources with cache state, content limits, retry/backoff, eligibility evaluation, and scope deactivation.
2. **Scope Parser** — turns eligible scope into canonical root/wildcard records and rejects path-only or excluded entries as enumeration scope.
3. **Subdomain Collector** — collects passive names from HackerTarget and crt.sh, deduplicates them, and records source evidence under the program/root context.
4. **Asset Deduplicator** — validates and observes domains, maintains multi-program owner arrays, and upserts per-owner `asset_scopes` mappings.
5. **HTTP Metadata Reader** — probes only DNS-safe targets; bounds bodies, strips sensitive headers/secrets, controls redirects, and marks transient failures retryable.
6. **Tech Fingerprinter** — stores `tech_fingerprints` with `name`, `category`, `confidence`, `version`, evidence, metadata hash, and rule version.
7. **Archive URL Collector** — collects only matching HTTP(S) Wayback paths, redacts sensitive query parameters, applies retry/refresh schedules, and uses an asset lease.
8. **Change Detector** — compares canonical snapshots (`http_status`, scheme, safe final URL, title, tech, relevant headers, optional body hash), with confirmation/debounce and bounded history.
9. **CVE Feed Watcher** — uses GitHub conditional requests/pagination/retries, stores advisory lifecycle, CVSS, CWE, references, and affected-version ranges.
10. **Tech CVE Matcher** — matches exact technology aliases, excludes edge-only signals, honors active owners, evaluates advisory version ranges, and invalidates raw findings after withdrawal.
11. **Security Posture Auditor** — audits successful HTTPS responses, treats CSP `frame-ancestors` as clickjacking protection, makes credentialed wildcard CORS high priority, and closes resolved raw findings.
12. **False Positive Killer** — performs deterministic/Groq triage with untrusted-data prompt isolation, redaction, retry/fallback, and conditional state updates.
13. **Severity Estimator** — retains authoritative advisory CVSS; its heuristic scores carry method/confidence metadata and cap unconfirmed version matches.
14. **Remediation Advisor** — produces concise, evidence-aware remediation with deterministic fallback, redacted LLM context, and conditional persistence.
15. **Report Formatter** — creates a sanitized, bounded Markdown report with score provenance, pre-submission validation gates, content hash, and report schema version.
16. **Telegram Dispatcher** — claims draft reports with a lease, delivers with retry/backoff, records Telegram IDs/errors, and skips unconfirmed CVE alerts unless configured otherwise.

Useful state fields include `*_lease_until`, `*_next_retry_at`, `*_attempts`, `score_method`, `score_confidence`, `report_content_hash`, and delivery metadata. Queue/index definitions are centralized in `backend/app/db.py`; limits and behavior switches are centralized in `backend/app/config.py`.

---

## 4. API Contract, Auth & Live Telemetry (`backend/app/main.py` & `frontend/src/api.js`)

### Authentication (`backend/app/auth.py`)
- Single-admin credentials configured via `ADMIN_USERNAME` (default `"admin"`), `ADMIN_PASSWORD`, and `CRON_SECRET`.
- `POST /api/auth/login` verifies credentials in constant time and issues an HMAC-SHA256 JWT (`sub`, `iat`, `exp`) signed with `CRON_SECRET` (`JWT_EXPIRE_HOURS = 168`).
- Frontend stores JWT in `localStorage` under `phantomswarm_token` (plus `phantomswarm_username` and `phantomswarm_poll_interval`) and clears/redirects on HTTP `401`.

### Endpoints
| Method & Path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/health`, `HEAD /api/health` | Public | Returns Mongo connectivity (`{"status": "ok", "db": "connected"}` or `503`). |
| `POST /api/auth/login` | Public | Exchanges `{"username", "password"}` for HS256 Bearer token. |
| `POST /api/tick` | `Bearer JWT` OR `X-Cron-Secret` | Runs full sequential 16-agent pass synchronously (`409` if tick active). |
| `POST /api/tick/start` | `Bearer JWT` | Acquires `tick_lock`, spawns background `asyncio.Task`, returns `{run_id, status: "started"}` (`409` if busy). |
| `GET /api/tick/live` | `Bearer JWT` | Returns `SwarmLiveTracker` snapshot + `last_completed_trace` (falls back to `swarm_state._id="live_run"` on cold start). |
| `GET /api/tick/stream` | `Bearer JWT` | SSE (`text/event-stream`): emits `snapshot`, then live `tick_started`, `agent_started`, `agent_completed`, `tick_finished` (`?once=true` & 15s keepalives supported). |
| `GET /api/overview` | `Bearer JWT` | Dashboard KPI counts + last 20 `agent_logs`. |
| `GET /api/programs` | `Bearer JWT` | Paginated (`page`, `limit` `1..100`) tracked programs + computed `domain_count`. |
| `GET /api/assets` | `Bearer JWT` | Paginated (`page`, `limit` `1..100`) assets ordered newest-first (**no server-side search/status params**). |
| `GET /api/findings` | `Bearer JWT` | Paginated findings (`page`, `limit`), optional `?status=raw\|triaged\|dismissed\|verified`. |
| `PATCH /api/findings/{finding_id}` | `Bearer JWT` | Updates finding status (`triaged \| dismissed \| verified`). |
| `GET /api/reports` / `GET /api/reports/{id}` | `Bearer JWT` | Paginated/single Markdown reports (`?status=draft\|reviewed\|submitted`). |
| `PATCH /api/reports/{report_id}` | `Bearer JWT` | Updates report status (`draft \| reviewed \| submitted`). |
| `GET /api/agents` | `Bearer JWT` | All 16 agents grouped by squad (`squad_1..4`) with `enabled` + latest log metadata. |
| `PATCH /api/agents/{agent_name}` | `Bearer JWT` | Enables/disables an agent in `swarm_state._id="swarm_config"`. |

### MongoDB Collections (`backend/app/db.py`)
`programs`, `scope_domains`, `assets`, `asset_scopes`, `source_state`, `cves`, `findings`, `reports`, `agent_logs`, `swarm_state`.

### Groq Model & Config Notes (`backend/app/config.py`, `backend/app/agents/base.py`)
- Updated default model from deprecated `llama-3.1-8b-instant` to **`openai/gpt-oss-20b`** (`LLM_API_URL = "https://api.groq.com/openai/v1/chat/completions"`).
- `build_groq_chat_payload()` forces `reasoning_effort: "low"` (and `reasoning_format: "hidden"` outside JSON mode) on `gpt-oss` models so reasoning tokens do not starve JSON/Markdown outputs, and `strip_think_blocks()` removes any `<think>...</think>` blocks.
- Optional `GITHUB_TOKEN` in `Settings` prevents GitHub Advisory API rate-limiting during `cve_feed_watcher`.

---

## 5. Frontend Architecture & Design System

### Routing (`frontend/src/App.jsx`)
Uses `window.history.pushState` + `popstate` (backed by `frontend/vercel.json`):
- `/` -> **Always renders `HomePage` first**, even if `phantomswarm_token` already exists in `localStorage`.
- `/workspace` -> Authenticated Mission Control shell (or `LoginPage` if unauthenticated).
- `/login` -> `LoginPage` (auto-redirects to `/workspace` if already authenticated).

### Workspace Views
1. **`NeuralBrainView.jsx`**: Event-driven live constellation (`lg+`) and vertical nerve spine (`< lg`). Zero fake looping animations — nodes/wires only animate during live `/api/tick/stream` events or explicit `"Replay Last Run"` playback from `last_completed_trace`. Supports `Cinema Mode` fullscreen toggle.
2. **`CommandCenter.jsx`**: Borderless KPI metric ribbon (`CountUpNumber`), Priority Signals (`CVSS >= 7.0` findings + `dev|stage|hml|admin|api` target chips), tabbed 4-squad agent control runway with spring toggle switches, and filterable accordion execution stream.
3. **`AssetsView.jsx`**: Unified pagination at `12` rows/page (`loadAssets(page, 12)` in `App.jsx`). Because `GET /api/assets` has no search/filter params, `App.jsx` also maintains `assetsPool` (`limit=100`); when a search term or status tab (`all | discovered | inspected`) is active, `AssetsView` filters & paginates client-side cleanly over `searchPool`. `HttpStatusPill` renders `Queued · —` for `"discovered"`, `Retrying · —` for `"retry_pending"`, and `UNREACHABLE` only when `status === "inspected"` with null `http_status`. Includes slide-up mobile sheet / right desktop inspector drawer.
4. **`TriageQueue.jsx`**: Filter tabs (`all | triaged | raw | verified | dismissed`), `8` items/page pagination, domain copy button, `AnimatePresence mode="popLayout"` exit transitions, CVSS 2px bar, and `SmoothAccordion` containing `MarkdownPreview` remediation + Raw Evidence JSON.
5. **`ReportStudio.jsx`**: Mobile `< lg` master->detail flow and desktop `lg+` viewport-locked independent split panes (`lg:grid-rows-[minmax(0,1fr)] lg:h-[calc(100dvh-6.5rem)] lg:overflow-hidden`) with `min-h-0` on both columns so long reports never clip. Uses `MarkdownPreview.jsx` (`break-words` inline code chips).
6. **`ProgramsView.jsx`**: Quick filter tabs (`All | With Scope | Bounty | VDP`), inline expandable `+N more` domain pills, and `w-20` scope coverage meter.

### Eye-Comfort UI Theme: "Linear / Cursor Matte Graphite"
Do **not** reintroduce neon rose/pink/magenta colors or `#06030B`/`#07040C` pitch-black backgrounds.
- **Canvas**: `#0F1117` (root backdrop via fixed `-z-10` `AtmosphericBackdrop` without tiling dot-grid/SVG noise stripes).
- **Elevated Surfaces (Popovers, Code Blocks, Bottom Sheets, Mobile Dock)**: `#161922` (hover `#1C202B` / `bg-white/[0.03]`).
- **Dividers**: Neutral `border-white/[0.08]`.
- **Typography**: Headings/Domains `#ECEEF2`, Prose `#B4BCCB`, Code/Markdown `#D8DEE9` (inside `#161922` / `#0F1117` blocks), Metadata/Timestamps `#7D8699`.
- **Primary CTAs** (`Run Swarm Tick`, `Launch Neural Brain`, `Sign In`): `bg-[#ECEEF2] hover:bg-[#FFFFFF] text-[#0F1117]`.
- **Accents & Semantics** (matte fills `10%–12%`, hairline borders, no heavy neon glow shadows):
  - Active Focus / Beam / Switch / Squad 1: `#7C8CF8` / `#5B6AD0`
  - Success / Live / 2xx / Verified: `#4DC496`
  - Info / Inspected / 3xx / Squad 2: `#67B3E8`
  - Warning / Medium / 4xx / Draft / Squad 4: `#E2B35A`
  - Error / High / Critical / 5xx: `#E06C75`
  - Advisory / Triaged / Squad 3: `#A78BFA`
- **Motion Primitives (`frontend/src/components/ui.jsx`)**: `StaggerList`, `EditorialRow`, `SmoothAccordion`, `MagneticButton`, `MirrorGlassCard`, `CountUpNumber`, `CopyButton`.

---

## 6. Chronological Work Completed (Git History + Workspace State)

### Chronological Work Summary (Latest First):
- **Squads 2–4 Hardening & Docs Sync (`backend/`, `README.md`, `PROJECT_HANDOFF.md`)** — Hardened active `asset_scopes` ownership, bounded/DNS-safe probing, archive query redaction, canonical change snapshots, advisory alias/version correlation with withdrawn-CVE cleanup, sanitized/versioned report drafts, and leased retryable Telegram dispatch across `backend/app/agents/`, `backend/app/config.py`, `backend/app/db.py`, and `backend/tests/test_squad2.py`–`test_squad4.py`.
- **`777143d`** — Added `PROJECT_HANDOFF.md` at repo root for fast AI onboarding.
- **`5e8b692`** — Switched entire `frontend/` UI (`16` files including `ChrysalisCanvas.jsx`, `HomePage.jsx`, `NeuralBrainView.jsx`, `ui.jsx`, `App.jsx`, all views, `index.html`, `index.css`, `manifest.webmanifest`) from Chrysalis Iridescent Rose to **Matte Graphite** eye-comfort palette. Verified with regex audit + `npm run build` (`5.59s`, exit `0`).
- **`1b62f1a`** — Master UI polish & bugfix pass across `frontend/`: fixed background stripe banding (`AtmosphericBackdrop` fixed `#06030B`), locked desktop sidebar (`sticky top-0 h-dvh`) with `layoutId="sidebarActiveBeam"`, decluttered topbar with Operator Popover, fixed `ReportStudio` desktop split-scroll clipping, unified `AssetsView` single server-backed pagination + `Updated`/`Queued · —` semantics, collapsed `TriageQueue` remediation under `MarkdownPreview` accordion (`8`/page), added quick filters & expandable domain pills to `ProgramsView`, and exported shared Framer Motion primitives in `ui.jsx`.
- **`1f88785`** — Unified `AssetsView`, `TriageQueue`, `ReportStudio`, and `ProgramsView` to borderless hairline editorial styling.
- **`5cc79a4`** — Implemented home-first URL routing (`/`, `/workspace`, `/login`), borderless `CommandCenter`, and optional `GITHUB_TOKEN` header support for GitHub advisories.
- **`cb50dc1`** — Replaced fake continuous Neural Brain animations with real-time SSE telemetry (`SwarmLiveTracker`, `POST /api/tick/start`, `GET /api/tick/live`, `GET /api/tick/stream`, `useSwarmTelemetry.js`), mobile live nerve spine, Replay Last Real Run, Groq model upgrade to `openai/gpt-oss-20b` + `reasoning_effort: "low"` + `<think>` stripping.
- **`a0c6a77` & `930c70f` & `2492e51`** — Mobile-first PWA shell (`overflow-x: clip`, `h-dvh`, fixed bottom dock, bottom sheet drawers), 3D particle `ChrysalisCanvas`, and initial Chrysalis design overhaul.

---

## 7. Quick Commands & Deployment Gotchas

```powershell
# Frontend build check
Set-Location frontend; npm run build

# Backend tests
Set-Location backend; pytest
```

**Watch out for:**
1. **Single Render Worker Required**: `render.yaml` sets `--workers 1` intentionally — `SwarmLiveTracker` SSE queues and `tick_lock` are in-memory per process.
2. **Backend `backend/.env` & `frontend/.env`**: Never commit `.env` files (use `.env.example`).
3. **Frontend Search vs Server Pagination**: Keep `loadAssetsPool()` (`limit=100`) synced with `loadAssets(page, 12)` if changing asset pagination endpoints unless server-side filtering is added to `GET /api/assets`.
