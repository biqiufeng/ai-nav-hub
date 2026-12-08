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
import json
import os
import sys
import time
import urllib.error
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
    return {
        "key": key,
        "id": hashlib.sha1(key.encode("utf-8")).hexdigest()[:12],
        "name": name,
        "url": clean_url,
        "domain": dom,
        "description": desc or f"{name}（{dom}）是一款面向「{cat}」场景的 AI 工具。",
        "category": cat,
        "has_badge": bool(row.get("has_badge")),
    }


def apply_approved_submissions(catalog, approved_rows, elapsed_s=0.0):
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
            kept_items.append(it)
            continue

        if key and key in approved_by_key:
            matched_keys.add(key)
            row = approved_by_key[key]
            if COMMUNITY_SOURCE_ID not in srcs:
                srcs.append(COMMUNITY_SOURCE_ID)
                merged_count += 1
            it["sources"] = srcs
            # If this entry is maintained exclusively from D1, mirror the latest D1 fields cleanly
            if srcs == [COMMUNITY_SOURCE_ID]:
                it["name"] = row["name"]
                it["url"] = row["url"]
                it["domain"] = row["domain"]
                it["category"] = row["category"]
                it["description"] = row["description"]
            kept_items.append(it)
            continue

        kept_items.append(it)

    added_count = 0
    for key, row in approved_by_key.items():
        if key in matched_keys:
            continue
        added_count += 1
        kept_items.append({
            "id": row["id"],
            "name": row["name"],
            "url": row["url"],
            "domain": row["domain"],
            "description": row["description"],
            "icon": "",
            "category": row["category"],
            "region": "overseas",
            "regions": ["overseas"],
            "sources": [COMMUNITY_SOURCE_ID],
            "score": 110,
        })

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

    updated, report = apply_approved_submissions(catalog, approved_rows, elapsed_s=elapsed)
    save_json_atomic(cat_path, updated)
    print("[D1-Sync] Complete:", json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
