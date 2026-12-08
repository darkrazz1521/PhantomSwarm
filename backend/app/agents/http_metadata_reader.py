"""Agent 5: Passive HTTP metadata reader for newly discovered assets."""

from __future__ import annotations

import asyncio
import html
import ipaddress
import re
import socket
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any

import httpx
from urllib.parse import urlsplit

from app.agents.base import BaseAgent, get_hunting_preferences
from app.agents.domain_utils import is_valid_domain
from app.config import Settings
from app.utils.artifact_probes import run_artifact_probes
from app.utils.js_intel import collect_js_intel

DEFAULT_USER_AGENT = "PhantomSwarm/1.0 (passive-osint)"
_BODY_EXCERPT_LIMIT = 4096
_DOH_MAX_HOPS = 3
_DOH_CLOUDFLARE_URL = "https://cloudflare-dns.com/dns-query"
_DOH_GOOGLE_URL = "https://dns.google/resolve"
_CORS_TEST_ORIGIN = "https://cors-verify.invalid"
_SENSITIVE_HEADERS = frozenset({"set-cookie", "authorization", "proxy-authorization", "cookie"})
_SECRET_RE = re.compile(r"(?i)(api[_-]?key|token|secret|password)\s*[=:]\s*[^\s<>'\"]+")


class _HeadMetadataParser(HTMLParser):
    """Lightweight stdlib HTML parser extracting title and meta tags."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._in_title = False
        self._title_parts: list[str] = []
        self.meta_tags: dict[str, str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        if tag_lower == "title":
            self._in_title = True
        elif tag_lower == "meta" and len(self.meta_tags) < 40:
            attr_map = {k.lower(): (v or "") for k, v in attrs if k}
            key = (attr_map.get("name") or attr_map.get("property") or "").strip().lower()
            content = attr_map.get("content", "").strip()
            if key and content and key not in self.meta_tags:
                self.meta_tags[key] = content[:512]

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_parts.append(data)

    @property
    def title(self) -> str | None:
        joined = " ".join("".join(self._title_parts).split())
        cleaned = html.unescape(joined).strip()
        return cleaned[:256] if cleaned else None


def parse_html_metadata(raw_html: str) -> tuple[str | None, dict[str, str], str]:
    """Extract page title, meta tags, and a compact excerpt from HTML text."""
    parser = _HeadMetadataParser()
    try:
        parser.feed(raw_html)
        parser.close()
    except Exception:
        pass
    excerpt = raw_html[:_BODY_EXCERPT_LIMIT]
    return parser.title, parser.meta_tags, excerpt


def _normalize_headers(headers: httpx.Headers) -> dict[str, str]:
    normalized: dict[str, str] = {}
    for key, value in headers.items():
        k_lower = key.lower()
        if k_lower in _SENSITIVE_HEADERS:
            continue
        val = value[:1024]
        if k_lower in normalized:
            combined = f"{normalized[k_lower]}, {val}"
            normalized[k_lower] = combined[:1024]
        else:
            normalized[k_lower] = val
    return normalized


class HttpMetadataReaderAgent(BaseAgent):
    """Probes up to 5 discovered assets via HTTPS (fallback HTTP) with an 8s timeout."""

    name = "http_metadata_reader"
    squad = "squad_2"

    def __init__(
        self,
        db: Any,
        settings: Settings | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(db=db, settings=settings)
        self._http_client = http_client

    async def _fetch_limited(
        self,
        client: httpx.AsyncClient,
        url: str,
    ) -> tuple[int, dict[str, str], str | None, dict[str, str], str, str, str]:
        max_bytes = max(1024, self.settings.MAX_PROBE_BYTES)
        timeout = httpx.Timeout(self.settings.HTTP_PROBE_TIMEOUT_SECONDS)

        async with client.stream(
            "GET",
            url,
            timeout=timeout,
            headers={"User-Agent": DEFAULT_USER_AGENT},
            follow_redirects=False,
        ) as response:
            chunks = bytearray()
            async for chunk in response.aiter_bytes(chunk_size=16384):
                remaining = max_bytes - len(chunks)
                if remaining <= 0:
                    break
                chunks.extend(chunk[:remaining])

            raw_bytes = bytes(chunks)
            encoding = response.encoding or "utf-8"
            content_type = response.headers.get("content-type", "").lower()
            body_text = (
                raw_bytes.decode(encoding, errors="replace")
                if (
                    "text/" in content_type
                    or "html" in content_type
                    or "json" in content_type
                    or "xml" in content_type
                    or not content_type
                )
                else ""
            )
            headers = _normalize_headers(response.headers)
            title, meta_tags, excerpt = parse_html_metadata(body_text)
            excerpt = _SECRET_RE.sub("[REDACTED]", excerpt)
            return (
                response.status_code,
                headers,
                title,
                meta_tags,
                excerpt,
                str(response.url),
                body_text,
            )

    async def _is_safe_host(self, host: str) -> bool:
        if not self.settings.HTTP_ENFORCE_DNS_SAFETY:
            return True
        try:
            records = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
            addresses = {row[4][0] for row in records}
            return bool(addresses) and all(not (ipaddress.ip_address(address).is_private or ipaddress.ip_address(address).is_loopback or ipaddress.ip_address(address).is_link_local or ipaddress.ip_address(address).is_multicast or ipaddress.ip_address(address).is_reserved) for address in addresses)
        except (socket.gaierror, ValueError):
            return False

    async def _query_doh_cname_once(
        self,
        client: httpx.AsyncClient,
        name: str,
    ) -> dict[str, Any] | None:
        timeout = httpx.Timeout(max(1.0, self.settings.DOH_TIMEOUT_SECONDS))
        headers = {"Accept": "application/dns-json", "User-Agent": DEFAULT_USER_AGENT}
        for endpoint in (_DOH_CLOUDFLARE_URL, _DOH_GOOGLE_URL):
            try:
                resp = await client.get(
                    endpoint,
                    params={"name": name, "type": "CNAME"},
                    headers=headers,
                    timeout=timeout,
                )
                if resp.status_code != 200:
                    continue
                payload = resp.json()
                if isinstance(payload, dict) and ("Status" in payload or "Answer" in payload):
                    return payload
            except Exception:
                continue
        return None

    async def _resolve_doh_cname(
        self,
        client: httpx.AsyncClient,
        domain: str,
    ) -> tuple[list[str], int | None]:
        """Resolve up to 3 CNAME hops via Cloudflare DoH (Google DNS JSON fallback)."""
        chain: list[str] = []
        target_dns_status: int | None = None
        visited: set[str] = {domain.strip().lower().rstrip(".")}
        current = domain.strip().lower().rstrip(".")

        for _ in range(_DOH_MAX_HOPS):
            payload = await self._query_doh_cname_once(client, current)
            if payload is None:
                break
            raw_status = payload.get("Status")
            if isinstance(raw_status, int):
                target_dns_status = raw_status

            answers = [
                ans
                for ans in (payload.get("Answer") or [])
                if isinstance(ans, dict) and ans.get("type") == 5 and ans.get("data")
            ]
            if not answers:
                break

            hop_added = False
            for ans in answers:
                target = str(ans["data"]).strip().lower().rstrip(".")
                if not target or target in visited:
                    continue
                chain.append(target)
                visited.add(target)
                current = target
                hop_added = True
                if len(chain) >= _DOH_MAX_HOPS:
                    break
            if not hop_added or len(chain) >= _DOH_MAX_HOPS:
                break

        return chain[:_DOH_MAX_HOPS], target_dns_status

    async def _single_cors_get(
        self,
        client: httpx.AsyncClient,
        url: str,
        origin: str,
    ) -> tuple[str, bool]:
        timeout = httpx.Timeout(max(1.0, self.settings.CORS_PROBE_TIMEOUT_SECONDS))
        try:
            async with client.stream(
                "GET",
                url,
                timeout=timeout,
                headers={"User-Agent": DEFAULT_USER_AGENT, "Origin": origin},
                follow_redirects=False,
            ) as response:
                acao = str(response.headers.get("access-control-allow-origin") or "").strip()[:512]
                acac = (
                    str(response.headers.get("access-control-allow-credentials") or "")
                    .strip()
                    .lower()
                    == "true"
                )
                return acao, acac
        except Exception:
            return "", False

    async def _probe_cors(
        self,
        client: httpx.AsyncClient,
        url: str,
    ) -> dict[str, Any]:
        """Run up to 2 read-only GET probes for exploitable credentialed CORS reflection."""
        acao_arb, acac_arb = await self._single_cors_get(client, url, _CORS_TEST_ORIGIN)
        arbitrary_reflected = acao_arb.lower() == _CORS_TEST_ORIGIN
        arbitrary_creds = arbitrary_reflected and acac_arb

        if arbitrary_creds:
            return {
                "tested_origin": _CORS_TEST_ORIGIN,
                "acao": acao_arb,
                "acac": acac_arb,
                "arbitrary_origin_reflected": arbitrary_reflected,
                "arbitrary_origin_credentials": True,
                "null_origin_reflected": False,
                "null_origin_credentials": False,
            }

        acao_null, acac_null = await self._single_cors_get(client, url, "null")
        null_reflected = acao_null.lower() == "null"
        null_creds = null_reflected and acac_null
        return {
            "tested_origin": "null" if null_creds else _CORS_TEST_ORIGIN,
            "acao": acao_null if null_creds else acao_arb,
            "acac": acac_null if null_creds else acac_arb,
            "arbitrary_origin_reflected": arbitrary_reflected,
            "arbitrary_origin_credentials": False,
            "null_origin_reflected": null_reflected,
            "null_origin_credentials": null_creds,
        }

    async def _probe_http_only(
        self,
        client: httpx.AsyncClient,
        domain: str,
        *,
        enable_deep_recon: bool = True,
    ) -> dict[str, Any]:
        last_error: str | None = None
        for scheme in ("https", "http"):
            url = f"{scheme}://{domain}"
            try:
                if not await self._is_safe_host(domain):
                    raise httpx.RequestError("Unsafe or unresolvable DNS target")
                full_body_text = ""
                for _ in range(max(0, self.settings.HTTP_PROBE_MAX_REDIRECTS) + 1):
                    status_code, headers, title, meta_tags, excerpt, final_url, full_body_text = await self._fetch_limited(client, url)
                    if status_code not in {301, 302, 303, 307, 308} or "location" not in headers:
                        break
                    next_url = httpx.URL(url).join(headers["location"])
                    if next_url.host != domain or not await self._is_safe_host(next_url.host):
                        raise httpx.RequestError("Redirect leaves authorized safe host")
                    url = str(next_url)

                cors_probe = await self._probe_cors(client, url) if status_code < 500 else None
                js_intel = None
                artifact_probes = None
                recon_intel = None
                if enable_deep_recon and status_code < 500:
                    origin_url = f"{scheme}://{domain}"
                    artifact_probes, recon_intel = await run_artifact_probes(
                        client,
                        origin_url,
                        timeout_seconds=self.settings.ARTIFACT_PROBE_TIMEOUT_SECONDS,
                    )
                    if 200 <= status_code < 400 and full_body_text:
                        js_intel = await collect_js_intel(
                            client,
                            html_text=full_body_text,
                            base_url=final_url or url,
                            domain=domain,
                            max_js_files=self.settings.MAX_JS_FILES_PER_ASSET,
                            max_js_bytes=self.settings.MAX_JS_BYTES,
                            probe_timeout=self.settings.ARTIFACT_PROBE_TIMEOUT_SECONDS,
                            is_safe_host_cb=self._is_safe_host,
                        )
                return {
                    "domain": domain,
                    "http_status": status_code,
                    "headers": headers,
                    "title": title,
                    "meta_tags": meta_tags,
                    "body_excerpt": excerpt,
                    "final_url": final_url,
                    "scheme_used": scheme,
                    "probe_error": None,
                    "cors_probe": cors_probe,
                    "js_intel": js_intel,
                    "artifact_probes": artifact_probes,
                    "recon_intel": recon_intel,
                }
            except httpx.RequestError as exc:
                last_error = f"{scheme}: {type(exc).__name__}: {exc}"
            except Exception as exc:
                last_error = f"{scheme}: {type(exc).__name__}: {exc}"
                break

        return {
            "domain": domain,
            "http_status": None,
            "headers": {},
            "title": None,
            "meta_tags": {},
            "body_excerpt": "",
            "final_url": None,
            "scheme_used": None,
            "probe_error": last_error,
            "cors_probe": None,
            "js_intel": None,
            "artifact_probes": None,
            "recon_intel": None,
        }

    async def _probe_domain(
        self,
        client: httpx.AsyncClient,
        domain: str,
        *,
        enable_deep_recon: bool = True,
    ) -> dict[str, Any]:
        if not is_valid_domain(domain):
            return {
                "domain": domain,
                "http_status": None,
                "headers": {},
                "title": None,
                "meta_tags": {},
                "body_excerpt": "",
                "final_url": None,
                "scheme_used": None,
                "probe_error": "Invalid or disallowed domain target",
                "dns_cname_chain": [],
                "dns_status": None,
                "cors_probe": None,
                "js_intel": None,
                "artifact_probes": None,
                "recon_intel": None,
            }

        http_res, (cname_chain, dns_status) = await asyncio.gather(
            self._probe_http_only(client, domain, enable_deep_recon=enable_deep_recon),
            self._resolve_doh_cname(client, domain),
        )
        http_res["dns_cname_chain"] = cname_chain
        http_res["dns_status"] = dns_status
        return http_res

    async def run(self, context: dict[str, Any] | None = None) -> dict[str, Any]:
        ctx = context if context is not None else {}
        limit = max(1, self.settings.MAX_ASSETS_PER_TICK)
        prefs = await get_hunting_preferences(self.db, self.settings)

        query: dict[str, Any] = {"status": {"$in": ["discovered", "retry_pending"]}}
        if prefs["bounty_only_mode"] and await self.db["assets"].count_documents(
            {"offers_bounties": True}
        ) > 0:
            query["offers_bounties"] = True

        cursor = (
            self.db["assets"]
            .find(query)
            .sort([("discovered_at", 1)])
            .limit(limit)
        )
        assets = await cursor.to_list(length=limit)

        if not assets:
            ctx["inspected_domains"] = []
            return {
                "assets_probed": 0,
                "assets_reachable": 0,
                "assets_failed": 0,
                "summary": "No discovered assets queued for HTTP metadata reading",
            }

        client = self._http_client or ctx.get("http_client")
        owns_client = client is None
        if owns_client:
            client = httpx.AsyncClient(
                timeout=httpx.Timeout(self.settings.HTTP_PROBE_TIMEOUT_SECONDS),
                follow_redirects=True,
                headers={"User-Agent": DEFAULT_USER_AGENT},
            )

        enable_deep_recon = prefs["enable_deep_recon_probes"]
        prev_by_domain = {str(a.get("domain")): a for a in assets if a.get("domain")}
        try:
            semaphore = asyncio.Semaphore(max(1, self.settings.MAX_CONCURRENT_PROBES))
            async def bounded(asset: dict[str, Any]) -> dict[str, Any]:
                async with semaphore:
                    return await self._probe_domain(
                        client,
                        asset["domain"],
                        enable_deep_recon=enable_deep_recon,
                    )
            probe_results = await asyncio.gather(*(bounded(asset) for asset in assets))
        finally:
            if owns_client:
                await client.aclose()

        now = datetime.now(timezone.utc)
        reachable = 0
        failed = 0
        inspected_domains: list[str] = []

        for result in probe_results:
            domain = result["domain"]
            prev_asset = prev_by_domain.get(domain) or {}
            inspected_domains.append(domain)
            if result["http_status"] is not None:
                reachable += 1
            else:
                failed += 1

            has_dangling_cname = bool(result["dns_cname_chain"] and result["dns_status"] == 3)
            is_inspectable = result["http_status"] is not None or has_dangling_cname
            update_fields: dict[str, Any] = {
                "http_status": result["http_status"],
                "prev_http_status": prev_asset.get("http_status"),
                "prev_probe_status": prev_asset.get("status"),
                "headers": result["headers"],
                "title": result["title"],
                "meta_tags": result["meta_tags"],
                "body_excerpt": result["body_excerpt"],
                "final_url": result["final_url"],
                "scheme_used": result["scheme_used"],
                "probe_error": result["probe_error"],
                "dns_cname_chain": result["dns_cname_chain"],
                "dns_status": result["dns_status"],
                "cors_probe": result["cors_probe"],
                "status": "inspected" if is_inspectable else "retry_pending",
                "inspected_at": now,
                "updated_at": now,
            }
            if result.get("js_intel") is not None:
                update_fields["js_intel"] = result["js_intel"]
            if result.get("artifact_probes") is not None:
                update_fields["artifact_probes"] = result["artifact_probes"]
            if result.get("recon_intel") is not None:
                update_fields["recon_intel"] = result["recon_intel"]

            await self.db["assets"].update_one(
                {"domain": domain},
                {
                    "$set": update_fields,
                    "$inc": {"probe_attempts": 1},
                },
            )

        ctx["inspected_domains"] = inspected_domains

        return {
            "assets_probed": len(probe_results),
            "assets_reachable": reachable,
            "assets_failed": failed,
            "inspected_domains": inspected_domains,
            "summary": (
                f"Inspected {len(probe_results)} assets "
                f"(reachable={reachable}, unreachable={failed})"
            ),
        }
