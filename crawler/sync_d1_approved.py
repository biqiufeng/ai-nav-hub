#!/usr/bin/env python3
"""
Dynamically syncs admin-approved tool submissions from Cloudflare D1 (/api/submit?status=approved)
into web/data/catalog.json right before data_governance.py & build_seo_geo.py run.

Guarantees:
- Newly approved tools in D1 enter catalog.json, data_governance (region/pricing/dead-link/polish),
  static /tool/<slug>/ pages, catalog-edge.json (/api/search & /api/mcp), and IndexNow automatically.
- If a tool is also discovered by any of the 9 upstream directories, it merges cleanly with zero duplicates.
- If an admin later revokes/rejects a previously approved tool, "community-approved" is stripped and
  exclusive community-approved entries are dynamically pruned (along with their /tool/<slug>/ dir).
- Strict idempotency & fail-safe degradation (missing token or transient error never aborts deploys).
"""
import argparse
import hashlib
from html.parser import HTMLParser
import ipaddress
import json
import os
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

CRAWLER_DIR = os.path.dirname(os.path.abspath(__file__))
if CRAWLER_DIR not in sys.path:
    sys.path.insert(0, CRAWLER_DIR)

from fetch_all import (  # noqa: E402
    CATEGORIES,
    SKIP_DOMAINS,
    dedupe_key,
    domain_of,
    map_category,
    normalize_url,
)

COMMUNITY_SOURCE_ID = "community-approved"
COMMUNITY_SOURCE_NAME = "站长审核直录（D1）"
VALID_CATEGORIES_SET = set(CATEGORIES)
ICON_FETCH_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
ICON_EXT_RE = re.compile(r"\.(?:png|svg|ico|webp|jpg|jpeg)(?:\?|$)", re.I)


FAKE_IP_NET = ipaddress.ip_network("198.18.0.0/15")


def _is_safe_public_url(url):
    try:
        parsed = urllib.parse.urlsplit(str(url or "").strip())
    except Exception:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").strip().lower()
    if not host or "." not in host or host in ("localhost",) or host.endswith((".local", ".internal", ".localhost")):
        return False
    # Reject any direct non-public IP literal unconditionally
    try:
        lit_ip = ipaddress.ip_address(host.strip("[]"))
        if (
            lit_ip.is_private
            or lit_ip.is_loopback
            or lit_ip.is_link_local
            or lit_ip.is_multicast
            or lit_ip.is_reserved
            or lit_ip.is_unspecified
        ):
            return False
        return True
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        return False
    if not infos:
        return False
    has_proxy = bool(
        os.environ.get("HTTPS_PROXY")
        or os.environ.get("https_proxy")
        or os.environ.get("HTTP_PROXY")
        or os.environ.get("http_proxy")
    )
    for info in infos:
        ip_str = info[4][0]
        try:
            ip = ipaddress.ip_address(ip_str)
        except ValueError:
            return False
        if has_proxy and ip.version == 4 and ip in FAKE_IP_NET:
            continue
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            return False
    return True


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        if not _is_safe_public_url(resolved):
            raise urllib.error.URLError(f"Blocked redirect to unsafe host: {resolved}")
        return super().redirect_request(req, fp, code, msg, headers, resolved)


class _IconLinkParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.candidates = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() != "link":
            return
        amap = {str(k or "").lower(): str(v or "").strip() for k, v in attrs}
        href = amap.get("href", "")
        if not href or href.lower().startswith(("data:", "javascript:")):
            return
        rel_tokens = set(re.split(r"\s+", amap.get("rel", "").lower()))
        if not (rel_tokens & {"icon", "apple-touch-icon", "apple-touch-icon-precomposed"}):
            return
        sizes = amap.get("sizes", "").lower()
        mime = amap.get("type", "").lower()
        score = 60
        if "apple-touch-icon" in rel_tokens or "apple-touch-icon-precomposed" in rel_tokens:
            score = 100
        elif "svg" in mime or href.lower().endswith(".svg"):
            score = 92
        elif "png" in mime or ".png" in href.lower() or "webp" in mime or ".webp" in href.lower():
            score = 88
        m_size = re.search(r"(\d+)\s*x\s*(\d+)", sizes)
        if m_size:
            px = min(int(m_size.group(1)), 512)
            score += min(px // 6, 40)
        self.candidates.append((score, href))


def _verify_image_url(opener, candidate_url, timeout=5):
    if not _is_safe_public_url(candidate_url):
        return False
    headers = {"User-Agent": ICON_FETCH_UA, "Accept": "image/avif,image/webp,image/png,image/svg+xml,image/*,*/*;q=0.8"}
    for method in ("HEAD", "GET"):
        try:
            req_headers = dict(headers)
            if method == "GET":
                req_headers["Range"] = "bytes=0-64"
            req = urllib.request.Request(candidate_url, headers=req_headers, method=method)
            with opener.open(req, timeout=timeout) as resp:
                if getattr(resp, "status", 200) >= 400:
                    return False
                ct = (resp.headers.get("Content-Type") or "").lower()
                if ct.startswith("image/"):
                    return True
                if "octet-stream" in ct and ICON_EXT_RE.search(candidate_url):
                    return True
                return False
        except urllib.error.HTTPError as err:
            if method == "HEAD" and err.code in (403, 405, 501):
                continue
            return False
        except Exception:
            return False
    return False


def fetch_site_icon_url(url, timeout=6):
    """SSRF-safe favicon / apple-touch-icon discovery for D1 admin-approved tools."""
    clean = normalize_url(str(url or "").strip())
    if not clean or not _is_safe_public_url(clean):
        return ""
    opener = urllib.request.build_opener(_SafeRedirectHandler())
    candidates = []
    final_url = clean
    try:
        req = urllib.request.Request(
            clean,
            headers={
                "User-Agent": ICON_FETCH_UA,
                "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            },
            method="GET",
        )
        with opener.open(req, timeout=timeout) as resp:
            final_url = resp.geturl() or clean
            ct = (resp.headers.get("Content-Type") or "").lower()
            if "html" in ct or not ct:
                raw_html = resp.read(65536).decode("utf-8", "replace")
                parser = _IconLinkParser()
                parser.feed(raw_html)
                candidates = parser.candidates
    except Exception:
        candidates = []

    seen = set()
    ordered = []
    for _score, href in sorted(candidates, key=lambda x: -x[0]):
        resolved = urllib.parse.urljoin(final_url, href).strip()
        if resolved and resolved not in seen:
            seen.add(resolved)
            ordered.append(resolved)

    parsed_final = urllib.parse.urlsplit(final_url)
    if parsed_final.scheme in ("http", "https") and parsed_final.netloc:
        fallback_ico = f"{parsed_final.scheme}://{parsed_final.netloc}/favicon.ico"
        if fallback_ico not in seen:
            ordered.append(fallback_ico)

    for cand in ordered[:5]:
        if _verify_image_url(opener, cand, timeout=min(timeout, 4)):
            return cand
    return ""


def fetch_approved_from_live(live_url, admin_token, timeout=15, retries=2):
    base = (live_url or "").strip().rstrip("/")
    if not base:
        raise ValueError("Missing live_url")
    endpoint = f"{base}/api/submit?status=approved"
    headers = {
        "X-Admin-Token": admin_token,
        "Accept": "application/json",
        "User-Agent": "AI-Nav-Hub-D1-Sync/1.0",
    }
    last_err = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(endpoint, headers=headers, method="GET")
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", "replace")
                data = json.loads(raw)
                if not data.get("ok"):
                    raise RuntimeError(data.get("error") or "API returned ok=false")
                return list(data.get("submissions") or [])
        except Exception as err:
            last_err = err
            if attempt < retries:
                time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"Failed fetching approved tools from {endpoint}: {last_err}")


def _normalize_approved_row(row):
    if not isinstance(row, dict):
        return None
    # Defense in depth: if status field is present, strictly require 'approved'
    if "status" in row and str(row.get("status") or "").strip().lower() != "approved":
        return None
    raw_url = str(row.get("url") or "").strip()
    clean_url = normalize_url(raw_url)
    if not clean_url:
        return None
    dom = domain_of(clean_url)
    if not dom or dom in SKIP_DOMAINS:
        return None
    name = str(row.get("name") or "").strip()[:60]
    if len(name) < 2:
        return None
    desc = str(row.get("description") or "").strip()[:180]
    raw_cat = str(row.get("category") or "").strip()
    cat = raw_cat if raw_cat in VALID_CATEGORIES_SET else map_category(raw_cat, name, desc)
    key = dedupe_key(clean_url)
    raw_plan = str(row.get("plan") or "").strip().lower()
    listing_plan = raw_plan if raw_plan in ("fast_track", "geo_mcp") else ""
    return {
        "key": key,
        "id": hashlib.sha1(key.encode("utf-8")).hexdigest()[:12],
        "name": name,
        "url": clean_url,
        "domain": dom,
        "description": desc or f"{name}（{dom}）是一款面向「{cat}」场景的 AI 工具。",
        "category": cat,
        "has_badge": bool(row.get("has_badge")),
        "listing_plan": listing_plan,
    }


def apply_approved_submissions(catalog, approved_rows, elapsed_s=0.0, icon_fetcher=None):
    """Pure, idempotent reconciliation of D1 approved submissions into a catalog dict."""
    approved_by_key = {}
    for raw in approved_rows or []:
        norm = _normalize_approved_row(raw)
        if norm and norm["key"] not in approved_by_key:
            approved_by_key[norm["key"]] = norm

    existing_items = list(catalog.get("items") or [])
    kept_items = []
    matched_keys = set()
    merged_count = 0
    removed_count = 0
    icons_fetched = 0

    for orig in existing_items:
        it = dict(orig)
        norm_u = normalize_url(it.get("url") or "") or (it.get("url") or "")
        key = dedupe_key(norm_u) if norm_u else ""
        srcs = list(dict.fromkeys(it.get("sources") or []))

        if COMMUNITY_SOURCE_ID in srcs and key not in approved_by_key:
            srcs = [s for s in srcs if s != COMMUNITY_SOURCE_ID]
            if not srcs:
                removed_count += 1
                continue
            it["sources"] = srcs
            it.pop("has_badge", None)
            it.pop("listing_plan", None)
            kept_items.append(it)
            continue

        if key and key in approved_by_key:
            matched_keys.add(key)
            row = approved_by_key[key]
            if COMMUNITY_SOURCE_ID not in srcs:
                srcs.append(COMMUNITY_SOURCE_ID)
                merged_count += 1
            it["sources"] = srcs
            it["category"] = row["category"]
            if row["has_badge"]:
                it["has_badge"] = True
            else:
                it.pop("has_badge", None)
            if row.get("listing_plan"):
                it["listing_plan"] = row["listing_plan"]
            else:
                it.pop("listing_plan", None)
            # If this entry is maintained exclusively from D1, mirror the latest D1 fields cleanly
            if srcs == [COMMUNITY_SOURCE_ID]:
                it["name"] = row["name"]
                it["url"] = row["url"]
                it["domain"] = row["domain"]
                it["description"] = row["description"]
            if not it.get("icon") and icon_fetcher:
                fetched_icon = (icon_fetcher(row["url"]) or "").strip()
                if fetched_icon:
                    it["icon"] = fetched_icon
                    icons_fetched += 1
            kept_items.append(it)
            continue

        kept_items.append(it)

    added_count = 0
    for key, row in approved_by_key.items():
        if key in matched_keys:
            continue
        added_count += 1
        fetched_icon = (icon_fetcher(row["url"]) or "").strip() if icon_fetcher else ""
        if fetched_icon:
            icons_fetched += 1
        new_item = {
            "id": row["id"],
            "name": row["name"],
            "url": row["url"],
            "domain": row["domain"],
            "description": row["description"],
            "icon": fetched_icon,
            "category": row["category"],
            "region": "overseas",
            "regions": ["overseas"],
            "sources": [COMMUNITY_SOURCE_ID],
            "score": 110,
        }
        if row["has_badge"]:
            new_item["has_badge"] = True
        if row.get("listing_plan"):
            new_item["listing_plan"] = row["listing_plan"]
        kept_items.append(new_item)

    out = dict(catalog)
    out["items"] = kept_items

    # Upsert transparent source summary row
    prev_summary = [
        s for s in (catalog.get("sources_summary") or [])
        if isinstance(s, dict) and s.get("id") != COMMUNITY_SOURCE_ID
    ]
    prev_summary.append({
        "id": COMMUNITY_SOURCE_ID,
        "name": COMMUNITY_SOURCE_NAME,
        "region": "domestic",
        "status": "ok",
        "count": len(approved_by_key),
        "elapsed_s": round(float(elapsed_s or 0.0), 2),
        "note": f"D1 动态维护：有效已收录 {len(approved_by_key)} 款（新增 {added_count} / 合并 {merged_count} / 撤回 {removed_count}）",
    })
    out["sources_summary"] = prev_summary

    stats = dict(catalog.get("stats") or {})
    stats["total"] = len(kept_items)
    out["stats"] = stats

    report = {
        "approved_total": len(approved_by_key),
        "added": added_count,
        "merged": merged_count,
        "removed": removed_count,
        "icons_fetched": icons_fetched,
        "catalog_total": len(kept_items),
    }
    return out, report


def save_json_atomic(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def main():
    parser = argparse.ArgumentParser(description="Dynamically sync D1 approved tool submissions into catalog.json")
    parser.add_argument("--catalog", default="web/data/catalog.json", help="Path to catalog.json")
    parser.add_argument("--live-url", default=os.environ.get("CF_LIVE_URL", "https://dlzbkj-ai.pages.dev"))
    parser.add_argument("--token-env", default="ADMIN_TOKEN", help="Env var holding X-Admin-Token")
    parser.add_argument("--approved-json", default="", help="Optional local JSON file (for offline testing)")
    parser.add_argument("--no-fetch-icons", action="store_true", help="Skip live website favicon/apple-touch-icon discovery")
    args = parser.parse_args()

    cat_path = os.path.abspath(args.catalog)
    if not os.path.isfile(cat_path):
        raise SystemExit(f"[D1-Sync] Catalog not found: {cat_path}")

    t0 = time.time()
    if args.approved_json:
        with open(args.approved_json, "r", encoding="utf-8") as f:
            payload = json.load(f)
        approved_rows = payload.get("submissions", payload) if isinstance(payload, dict) else list(payload)
    else:
        token = (os.environ.get(args.token_env) or "").strip()
        if not token:
            print(f"[D1-Sync] {args.token_env} not set; skipping remote D1 approved-tools sync.")
            return
        try:
            approved_rows = fetch_approved_from_live(args.live_url, token)
        except Exception as err:
            print(f"[D1-Sync][WARN] {err} — keeping existing catalog intact.")
            return

    elapsed = time.time() - t0
    with open(cat_path, "r", encoding="utf-8") as f:
        catalog = json.load(f)

    fetcher = None if (args.approved_json or args.no_fetch_icons) else fetch_site_icon_url
    updated, report = apply_approved_submissions(catalog, approved_rows, elapsed_s=elapsed, icon_fetcher=fetcher)
    save_json_atomic(cat_path, updated)
    print("[D1-Sync] Complete:", json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
