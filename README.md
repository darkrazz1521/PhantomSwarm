# PhantomSwarm (Phases 1–3A)

Ultra-lightweight passive bug bounty OSINT, surface intelligence, advisory triage, and reporting backend built with FastAPI, Motor (async MongoDB), and `httpx` for Render Free Tier (512 MB RAM).

## Architecture

Each `/api/tick` executes Squad 1 -> Squad 2 -> Squad 3 -> Squad 4 (all 16 agents) sequentially in one lightweight async pass via `SwarmOrchestrator`, skipping any agents listed in `swarm_state` (`_id: "swarm_config"`).

### Squad 1 — Passive OSINT
1. **Program Watcher (`app/agents/program_watcher.py`)**: Fetches public program lists from `arkadiyt/bounty-targets-data` and upserts up to 10 programs per tick into `programs`.
2. **Scope Parser (`app/agents/scope_parser.py`)**: Extracts clean wildcard/root domains from `in_scope` while strictly excluding `out_of_scope`, syncing `scope_domains`.
3. **Subdomain Collector (`app/agents/subdomain_collector.py`)**: Queries HackerTarget first (10s timeout) and falls back to `crt.sh` (15s timeout) for the 2 oldest-checked root domains.
4. **Asset Deduplicator (`app/agents/asset_deduplicator.py`)**: Deduplicates subdomains against `assets` and inserts new entries with `is_new: true` and `status: "discovered"`.

### Squad 2 — Surface Intel
5. **HTTP Metadata Reader (`app/agents/http_metadata_reader.py`)**: Probes up to 5 `discovered` assets via `https://` (fallback `http://`, 8s timeout, max 100 KB), storing `http_status`, `headers`, `title`, and setting `status: "inspected"`.
6. **Tech Fingerprinter (`app/agents/tech_fingerprinter.py`)**: Rule-based fingerprinting from stored headers and HTML meta/body signals (Nginx, Apache, Cloudflare, Next.js, React, WordPress, Express, AWS S3/CloudFront).
7. **Archive URL Collector (`app/agents/archive_url_collector.py`)**: Queries Wayback CDX API for up to 2 inspected assets per tick (5s timeout, limit 50) and stores archived URL counts and sample paths.
8. **Change Detector (`app/agents/change_detector.py`)**: Compares current `http_status` and `tech_stack` against `previous_snapshot` and flags `has_changes: true` on drift.

### Squad 3 — Advisory & Triage
9. **CVE Feed Watcher (`app/agents/cve_feed_watcher.py`)**: Syncs latest 20 high/critical advisories from GitHub's public advisories API once every 6 hours into `cves`.
10. **Tech CVE Matcher (`app/agents/tech_cve_matcher.py`)**: Correlates `assets.tech_stack` with `cves.affected_tech` into deduplicated `raw` findings.
11. **Security Posture Auditor (`app/agents/security_posture_auditor.py`)**: Audits stored response headers for missing HSTS/CSP/X-Frame-Options or wildcard CORS (`*`) into deduplicated `raw` findings.
12. **False Positive Killer (`app/agents/false_positive_killer.py`)**: Triages up to 5 `raw` findings per tick using Groq (`llama-3.1-8b-instant`) when `LLM_API_KEY` is configured, or deterministic fallback rules otherwise.

### Squad 4 — Reporting & Alerts
13. **Severity Estimator (`app/agents/severity_estimator.py`)**: Assigns deterministic CVSS v3.1-style base scores (`0.0–10.0`) and normalized severity/priority to scored-pending `triaged` findings.
14. **Remediation Advisor (`app/agents/remediation_advisor.py`)**: Generates developer-ready remediation steps (Groq LLM when `LLM_API_KEY` is set, else deterministic templates).
15. **Report Formatter (`app/agents/report_formatter.py`)**: Formats scored + remediated triaged findings into structured HackerOne/Bugcrowd Markdown drafts and upserts into `reports` (deduplicated by `finding_id`).
16. **Telegram Dispatcher (`app/agents/telegram_dispatcher.py`)**: Sends formatted alerts for unalerted reports meeting `TELEGRAM_MIN_SEVERITY` via Telegram Bot API and stamps `alerted_at` (skips cleanly if unconfigured).

## API Endpoints

- `GET /api/health` & `HEAD /api/health` — Public healthchecks (`GET` returns JSON `{"status": "ok", "db": "connected"}`; `HEAD` returns `200`/`503` for UptimeRobot).
- `POST /api/auth/login` — Public login endpoint (`{"username", "password"}`) returning an HS256 JWT (`{"access_token", "token_type", "username"}`).
- `POST /api/tick` — Accepts either `Authorization: Bearer <token>` or `X-Cron-Secret`; runs Squad 1 -> 2 -> 3 -> 4 sequentially.
- `GET /api/overview` — Bearer-protected counts (`programs_count`, `total_assets`, `new_assets`, `in_scope_domains_count`, `cves_count`, `raw_findings_count`, `triaged_findings_count`, `reports_count`, `active_agents_count`, `total_agents_count`) and the last 20 `agent_logs`.
- `GET /api/programs` — Bearer-protected paginated tracked bounty programs with `domain_count`.
- `GET /api/assets` — Bearer-protected paginated assets (`?page=1&limit=50`, ordered newest-first).
- `GET /api/findings` — Bearer-protected paginated findings filterable by `status` (`raw | triaged | dismissed | verified`).
- `PATCH /api/findings/{finding_id}` — Bearer-protected; updates finding `status` (`triaged | dismissed | verified`).
- `GET /api/reports` & `GET /api/reports/{report_id}` — Bearer-protected Markdown report drafts (`?status=draft|reviewed|submitted`).
- `PATCH /api/reports/{report_id}` — Bearer-protected; updates report `status` (`draft | reviewed | submitted`).
- `GET /api/agents` — Bearer-protected list of all 16 agents grouped by squad with enabled/disabled state and latest run metadata.
- `PATCH /api/agents/{agent_name}` — Bearer-protected; enables/disables an agent in `swarm_state`.

## Project Structure

- `backend/` — FastAPI + Motor + `httpx` passive OSINT & triage service (Render Free Tier)
- `frontend/` — React 19 + Vite + Tailwind CSS Mission Control UI (Vercel)
- `.github/workflows/swarm-tick.yml` — Scheduled 30-minute `/api/tick` GitHub Actions cron

## Local Setup

### Backend (`backend/`, Python 3.11+)

```bash
cd backend
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env with MONGO_URI, CRON_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD, and optional LLM_API_KEY / Telegram credentials
python -m uvicorn app.main:app --reload
```

### Frontend (`frontend/`)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

## GitHub Actions Cron

`.github/workflows/swarm-tick.yml` runs every 30 minutes and sends a `POST` request to `${{ secrets.RENDER_URL }}/api/tick` with the `X-Cron-Secret` header set to `${{ secrets.CRON_SECRET }}`.
