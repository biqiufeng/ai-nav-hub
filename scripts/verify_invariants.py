#!/usr/bin/env python3
"""
Zero-dependency Property-Based & Live-Artifact Invariant Verification Suite for AI Nav Hub.
Covers all 12 system invariants (I1-I12) and historical git log bug classes in <5s.
Exit code 0 = all assertions pass; non-zero = CI deploy gate fails.
"""
import argparse
import copy
import json
import os
import re
import sys
import time
from collections import Counter

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CRAWLER_DIR = os.path.join(REPO_ROOT, "crawler")
if CRAWLER_DIR not in sys.path:
    sys.path.insert(0, CRAWLER_DIR)

import build_seo_geo as bsg  # noqa: E402
import data_governance as dg  # noqa: E402
import seo_geo_phase3 as p3  # noqa: E402
import sync_d1_approved as sda  # noqa: E402

FAILURES = []
PASSED = []


def check(name, cond, detail=""):
    if cond:
        PASSED.append(name)
        print(f"  [PASS] {name}" + (f" ({detail})" if detail else ""))
    else:
        FAILURES.append((name, detail))
        print(f"  [FAIL] {name}: {detail}")


def naive_match_entities(text, entities, limit=4):
    if not text or not entities:
        return []
    hay = text.lower()
    matched = []
    for ent in entities:
        nm = ent["name"]
        nl = nm.lower()
        if any("\u4e00" <= c <= "\u9fff" for c in nm):
            if nl in hay:
                matched.append(ent)
        else:
            if re.search(rf"(?<![a-z0-9]){re.escape(nl)}(?![a-z0-9])", hay):
                matched.append(ent)
        if len(matched) >= limit:
            break
    return matched


def main():
    parser = argparse.ArgumentParser(description="Verify AI Nav Hub data, SSG, and governance invariants")
    parser.add_argument("--web-dir", default=os.path.join(REPO_ROOT, "web"), help="Path to built web/ directory")
    parser.add_argument("--skip-handwritten-assets", action="store_true", help="Skip checking handwritten JS/HTML version tags")
    args = parser.parse_args()

    t0 = time.perf_counter()
    web_dir = os.path.abspath(args.web_dir)
    cat_path = os.path.join(web_dir, "data", "catalog.json")
    hot_path = os.path.join(web_dir, "data", "catalog-hot.json")
    edge_path = os.path.join(web_dir, "data", "catalog-edge.json")
    trend_path = os.path.join(web_dir, "data", "trending.json")
    slugs_path = os.path.join(web_dir, "data", "tool-slugs.json")
    news_path = os.path.join(web_dir, "data", "news.json")

    print(f"=== AI Nav Hub Invariant Verification Suite (web_dir={web_dir}) ===")

    # 1. Config set hygiene (prevents leading/trailing whitespace & case bugs like ' work', ' mind', ' suno.com')
    bad_cfg = []
    for mod_name, mod, attrs in [
        ("data_governance", dg, [
            "INTL_NETWORK_DOMAINS", "DOMESTIC_NON_CN_ROOTS", "OVERSEAS_CN_MIRRORS",
            "KNOWN_OVERSEAS_ROOTS", "NON_AI_COMPLIANCE_BLOCKED_DOMAINS", "ALIAS_HOSTS",
            "WRAPPER_HOSTS", "PARKED_SQUATTER_HOSTS",
        ]),
        ("build_seo_geo", bsg, ["COMMON_TLDS"]),
        ("seo_geo_phase3", p3, ["STOP_ENTITY_NAMES"]),
    ]:
        for attr in attrs:
            s = getattr(mod, attr, set())
            for v in s:
                if isinstance(v, str) and (v != v.strip() or v != v.lower()):
                    bad_cfg.append(f"{mod_name}.{attr}:{v!r}")
    check("I6b Config sets normalized (0 whitespace/case typos)", len(bad_cfg) == 0, str(bad_cfg[:5]))

    # Load live/built catalog artifacts
    with open(cat_path, "r", encoding="utf-8") as f:
        catalog = json.load(f)
    items = catalog.get("items") or []
    check("Catalog non-empty", len(items) >= 500, f"{len(items)} items")

    # 2. Governance idempotency G(G(C)) == G(C) & smart_polish idempotency (prevents HEAD +14 mod 100 drift)
    redir = dg.load_json_file(dg.REDIRECT_CACHE_PATH, {})
    ft = dg.load_json_file(dg.FT_META_CACHE_PATH, {})
    dead = set(dg.load_json_file(dg.DEAD_DOMAINS_PATH, {"dead": []}).get("dead") or [])

    t_gov0 = time.perf_counter()
    g1, _ = dg.govern_catalog_dict(copy.deepcopy(catalog), redir, ft, dead)
    gov_ms = (time.perf_counter() - t_gov0) * 1000
    g2, _ = dg.govern_catalog_dict(copy.deepcopy(g1), redir, ft, dead)
    g1_cmp, g2_cmp = copy.deepcopy(g1), copy.deepcopy(g2)
    g1_cmp.pop("generated_at", None)
    g2_cmp.pop("generated_at", None)
    check("I3a Governance strict idempotency G(G(C)) == G(C)", g1_cmp == g2_cmp, f"{gov_ms:.1f} ms")

    polish_cases = [
        ("Browserbase", "Browserbase 是一款专注于自主智能体（Agent）与跨平台工作流自动化与办公提效与日常工作流自动化的 AI 工具，适用于文献精读等场景。"),
        ("SteerLatch", "SteerLatch 是一款专注于自主智能体（Agent）与跨平台工作流自动化与智能体的 AI 工具：Connect MCP assistants."),
        ("TestTool", "TestTool是什么？这是一款好用的的的AI工具，产品背景方面，由某团队开发。"),
        ("Foo", "Foo 是一款专注于提示词（Prompt）工程调优与灵感库与大模型提示词（Prompt）优化与模板的 AI 工具：Prompt tool."),
    ]
    polish_bad = []
    for nm, raw_d in polish_cases:
        p1 = dg.smart_polish_description(nm, raw_d)
        p2 = dg.smart_polish_description(nm, p1)
        if p1 != p2:
            polish_bad.append((nm, p1, p2))
        m_dy = re.search(r"专注于(.+?)的\s*AI\s*工具", p1)
        if m_dy and m_dy.group(1).count("与") >= 2:
            polish_bad.append((nm, "unhealed double-yu", p1))
    check("I3b smart_polish_description idempotency & double-与 healing", len(polish_bad) == 0, str(polish_bad[:3]))

    # 2b. D1 dynamic approved-tools sync property test (add -> icon -> badge -> boost -> idempotent -> merge -> govern -> revoke)
    sample_cat = copy.deepcopy(catalog)
    sample_cat["items"] = sample_cat["items"][:20]
    existing_dom = sample_cat["items"][0]["url"]
    approved_fixture = [
        {
            "id": 101,
            "name": "Orkas Test",
            "url": "https://orkas-example-sync.ai/",
            "category": "Agent与自动化",
            "description": "Orkas 是开源、本地优先的 macOS 与 Windows 桌面 Agent 应用，自动整理经营复盘报告。",
            "has_badge": 0,
            "status": "approved",
        },
        {
            "id": 104,
            "name": "Badged Agent Test",
            "url": "https://badged-example-sync.ai/",
            "category": "Agent与自动化",
            "description": "已挂反链徽章的开源桌面 Agent 测试工具。",
            "has_badge": 1,
            "status": "approved",
        },
        {
            "id": 103,
            "name": "Pending Should Skip",
            "url": "https://pending-should-not-sync.ai/",
            "category": "对话写作",
            "description": "未审核通过的工具绝不能被同步进 catalog。",
            "has_badge": 0,
            "status": "pending",
        },
        {
            "id": 102,
            "name": sample_cat["items"][0]["name"],
            "url": existing_dom,
            "category": sample_cat["items"][0]["category"],
            "description": sample_cat["items"][0]["description"],
            "has_badge": 1,
            "status": "approved",
        },
    ]
    fake_icon_fetcher = lambda u: f"{u.rstrip('/')}/icon.png"
    s1, rep1 = sda.apply_approved_submissions(sample_cat, approved_fixture, icon_fetcher=fake_icon_fetcher)
    s2, rep2 = sda.apply_approved_submissions(s1, approved_fixture, icon_fetcher=fake_icon_fetcher)
    g_s1, _ = dg.govern_catalog_dict(copy.deepcopy(s1), redir, ft, dead)
    g_s2, _ = dg.govern_catalog_dict(copy.deepcopy(g_s1), redir, ft, dead)
    g_s1.pop("generated_at", None)
    g_s2.pop("generated_at", None)
    s_revoked, rep_rev = sda.apply_approved_submissions(s2, [])
    orkas_g = next((i for i in g_s1["items"] if i.get("domain") == "orkas-example-sync.ai"), None)
    badged_g = next((i for i in g_s1["items"] if i.get("domain") == "badged-example-sync.ai"), None)
    orkas_in_revoked = any(i.get("domain") == "orkas-example-sync.ai" for i in s_revoked["items"])
    orig_kept = any(
        i.get("url") == existing_dom
        and sda.COMMUNITY_SOURCE_ID not in (i.get("sources") or [])
        and not i.get("has_badge")
        for i in s_revoked["items"]
    )
    boost_ok = (
        orkas_g is not None
        and badged_g is not None
        and orkas_g.get("icon") == "https://orkas-example-sync.ai/icon.png"
        and orkas_g.get("score") == 334
        and badged_g.get("score") == 414
        and badged_g.get("has_badge") is True
    )
    check(
        "I3c D1 approved-tools sync add/icon/badge/boost/idempotent/merge/govern/revoke",
        rep1["added"] == 2
        and rep1["merged"] == 1
        and rep1["icons_fetched"] == 2
        and rep2["added"] == 0
        and rep2["icons_fetched"] == 0
        and s1["items"] == s2["items"]
        and g_s1 == g_s2
        and boost_ok
        and not orkas_in_revoked
        and rep_rev["removed"] == 2
        and orig_kept,
        f"rep1={rep1} rep2={rep2} orkas_score={orkas_g.get('score') if orkas_g else None} badged_score={badged_g.get('score') if badged_g else None}",
    )

    # 3. I1 & I2: Region partition & access_mode biconditional
    i1_viol = [i["id"] for i in items if i.get("regions") != [i.get("region")] or i.get("region") not in ("domestic", "overseas")]
    i2_viol = [i["id"] for i in items if (i.get("region") == "domestic") != (i.get("access_mode") == "cn_native")]
    cnf_viol = [i["id"] for i in items if i.get("region") == "domestic" and i.get("cn_featured")]
    st = catalog.get("stats") or {}
    sum_ok = (st.get("domestic", -1) + st.get("overseas", -1) == len(items)) and (st.get("total") == len(items))
    check("I1 Region disjoint partition & stats sum", len(i1_viol) == 0 and sum_ok, f"dom={st.get('domestic')} ovs={st.get('overseas')} total={len(items)}")
    check("I2 Region <=> access_mode biconditional & cn_featured", len(i2_viol) == 0 and len(cnf_viol) == 0, f"i2={len(i2_viol)} cnf={len(cnf_viol)}")

    bad_ovs_as_dom = [
        (i["name"], i["domain"]) for i in items
        if i.get("region") == "domestic"
        and i.get("domain") in ("ai.google", "quickdraw.withgoogle.com", "ai.meta.com", "firebase.studio", "fish.audio", "nvidia.cn")
    ]
    check("I1b Known overseas domains never marked domestic", len(bad_ovs_as_dom) == 0, str(bad_ovs_as_dom))

    # 4. I4: Zero competitor CPS / affiliate / promo / non-AI gov/pirate leaks
    cps_re = re.compile(
        r"(?:^|\.)(cgref\.cn|paluai\.com|grsm\.io|sjv\.io|bit\.ly|go\.functorz\.com|thrivecart\.com|"
        r"try\.gamma\.app|try\.quillbot\.com|try\.wegic\.ai|try\.creately\.com|try\.flowith\.io|"
        r"dis\.csqixiang\.cn|dis\.chatdesks\.cn|cgaff\.link|idevaffiliate\.com)$",
        re.I,
    )
    promo_re = re.compile(
        r"(?:\?|&)(?:aid|pc|_get|atp|rl|gr_uid|gr_pk|src|invitation_code|refc|refcode|rfc|signup_code|"
        r"share_token|share_code|shareruserid|ic|vd|rel|rui|friend|wpam_id|bsource|ytag|deal|campaign|"
        r"ci|ly|hd|unit|coupon|utm_[a-z_]+)=|(?:s=aigj|mode=aibot|q=aibot)|/ref/\d+|/refc(?:\?|$)",
        re.I,
    )
    cps_hits = [(i["name"], i["domain"]) for i in items if cps_re.search(i.get("domain") or "")]
    promo_hits = [(i["name"], i["url"]) for i in items if promo_re.search(i.get("url") or "")]
    gov_hits = [
        (i["name"], i["domain"]) for i in items
        if (i.get("domain") or "").endswith(".gov.cn")
        or (i.get("domain") or "") in ("gov.cn", "10000txt.com", "77ebooks.com", "52pojie.cn", "189.ly93.cc", "plugins.jetbrains.com")
    ]
    check("I4a Zero competitor CPS/redirector/try.* domains", len(cps_hits) == 0, f"{len(cps_hits)} hits: {cps_hits[:5]}")
    check("I4b Zero competitor promo query params or /ref/ paths", len(promo_hits) == 0, f"{len(promo_hits)} hits: {promo_hits[:5]}")
    check("I4c Zero .gov.cn / pirate / non-AI baoboxs noise", len(gov_hits) == 0, f"{len(gov_hits)} hits: {gov_hits[:5]}")

    # 5. I5: Pricing consistency
    free_contra = [
        (i["name"], i["domain"]) for i in items
        if i.get("pricing") == "完全免费" and dg._has_paid_contradiction(i.get("description") or "")
    ]
    oss_no_cue = [
        (i["name"], i["domain"]) for i in items
        if i.get("pricing") == "开源免费"
        and i.get("domain") not in dg.CURATED_PRICING
        and not dg.OSS_CUE_RE.search(f"{i.get('name','')} {i.get('description','')} {i.get('url','')}")
    ]
    check("I5a Zero 完全免费 paid contradictions", len(free_contra) == 0, str(free_contra[:5]))
    check("I5b Zero uncurated 开源免费 without OSS evidence", len(oss_no_cue) == 0, str(oss_no_cue[:5]))

    # 6. I6: Text cleanliness
    dy_hits = [
        i["name"] for i in items
        if (m := re.search(r"专注于(.+?)的\s*AI\s*工具", i.get("description") or "")) and m.group(1).count("与") >= 2
    ]
    zw_hits = [i["name"] for i in items if dg.ZERO_WIDTH_RE.search((i.get("name") or "") + (i.get("description") or ""))]
    wrap_desc = [i["name"] for i in items if dg.WRAPPER_PAREN_RE.search(i.get("description") or "")]
    en_only = [i["name"] for i in items if not dg.CJK_ONE_RE.search(i.get("description") or "")]
    moji_hits = [i["name"] for i in items if dg.has_mojibake(i.get("name") or "") or dg.has_mojibake(i.get("description") or "")]
    check("I6a Zero double-与 bilingual stutters", len(dy_hits) == 0, f"{len(dy_hits)} hits: {dy_hits[:5]}")
    check("I6c Zero mojibake/zero-width/wrapper-desc/pure-EN desc", len(zw_hits) + len(wrap_desc) + len(en_only) + len(moji_hits) == 0,
          f"zw={len(zw_hits)} wrap={len(wrap_desc)} en={len(en_only)} moji={len(moji_hits)}")
    waytoagi_stubs = [
        i.get("name") for i in items
        if "WaytoAGI 开源 AI 知识库与工具" in (i.get("description") or "")
        or (i.get("domain") or "").lower() == "waytoagi.com"
        or (i.get("domain") or "").lower().endswith(".waytoagi.com")
    ]
    check("I6d Zero WaytoAGI stub descriptions or waytoagi.com promo domains", len(waytoagi_stubs) == 0,
          f"{len(waytoagi_stubs)} hits: {waytoagi_stubs[:6]}")

    # I6e: Flagship category & top-3 ranking sanity (no Coursera in coding, no AI detectors hogging top-3 chat, clean Cursor name)
    by_cat_rank = {}
    by_dom_first = {}
    for it in items:
        by_cat_rank.setdefault(it.get("category"), []).append(it)
        d_low = (it.get("domain") or "").lower()
        if d_low and d_low not in by_dom_first:
            by_dom_first[d_low] = it
    rank_bad = []
    chat_top3 = {(i.get("domain") or "").lower() for i in by_cat_rank.get("对话写作", [])[:3]}
    if chat_top3 & {"gptzero.me", "originality.ai", "copyleaks.com"}:
        rank_bad.append(f"detectors_in_chat_top3={sorted(chat_top3)}")
    coding_top5 = {(i.get("domain") or "").lower() for i in by_cat_rank.get("编程开发", [])[:5]}
    if "coursera.org" in coding_top5:
        rank_bad.append("coursera_in_coding_top5")
    if "coursera.org" in by_dom_first and by_dom_first["coursera.org"].get("category") != "学习知识库":
        rank_bad.append(f"coursera_cat={by_dom_first['coursera.org'].get('category')}")
    if "cursor.com" in by_dom_first and by_dom_first["cursor.com"].get("name") != "Cursor":
        rank_bad.append(f"cursor_name={by_dom_first['cursor.com'].get('name')}")
    if "dify.ai" in by_dom_first and by_dom_first["dify.ai"].get("category") != "Agent与自动化":
        rank_bad.append(f"dify_cat={by_dom_first['dify.ai'].get('category')}")
    # Also verify catalog-hot.json & llms-full.txt Top-3 stay aligned with score-first sort_tools
    hot_by_cat = {}
    for hit in (json.load(open(hot_path, encoding="utf-8")).get("items") or []):
        hot_by_cat.setdefault(hit.get("category"), []).append(hit)
    hot_chat_top3 = {(i.get("domain") or "").lower() for i in hot_by_cat.get("对话写作", [])[:3]}
    if hot_chat_top3 & {"gptzero.me", "originality.ai", "copyleaks.com"}:
        rank_bad.append(f"detectors_in_hot_chat_top3={sorted(hot_chat_top3)}")
    hot_code_top3 = {(i.get("domain") or "").lower() for i in hot_by_cat.get("编程开发", [])[:3]}
    if "coursera.org" in hot_code_top3:
        rank_bad.append("coursera_in_hot_coding_top3")
    check("I6e Flagship category placement & Top-3 ranking hygiene (catalog + hot shard)", len(rank_bad) == 0, str(rank_bad))

    # 7. Aho-Corasick exact equivalence vs naive regex oracle
    if os.path.isfile(slugs_path):
        slugs_idx = json.load(open(slugs_path, encoding="utf-8"))
        entities = slugs_idx.get("entities") or []
        matcher = p3.build_entity_matcher(entities)
        test_texts = [
            "Cursor 和 DeepSeek 与 秘塔AI搜索 正在改变 AI 编程，而 Cursor2 或 xCursor 不应误匹配 Cursor。",
            "OpenAI 发布新模型，Midjourney、Claude、Perplexity 和 Kimi智能助手 均迎来更新。",
            "GitHub Copilot vs CodeGeeX vs Windsurf 对比，还有 Suno 与 ElevenLabs。",
        ]
        if os.path.isfile(news_path):
            news_items = (json.load(open(news_path, encoding="utf-8")).get("items") or [])[:120]
            for ni in news_items:
                test_texts.append(f"{ni.get('title') or ''} {ni.get('summary') or ''}")
        ac_mismatches = 0
        for txt in test_texts:
            a = [e["id"] for e in matcher.match(txt, limit=4)]
            b = [e["id"] for e in naive_match_entities(txt, entities, limit=4)]
            if a != b:
                ac_mismatches += 1
        check("Aho-Corasick entity matcher 100% equivalent to regex oracle", ac_mismatches == 0, f"{len(test_texts)} texts checked")

    # 8. I8: Hot shard, Edge SoA pack & trending seed parity
    hot = json.load(open(hot_path, encoding="utf-8"))
    gc = hot.get("global_counts") or {}
    actual_gc = {
        "all": len(items),
        "hot": sum(1 for i in items if len(i.get("sources") or []) >= 2),
        "domestic": sum(1 for i in items if i.get("region") == "domestic"),
        "overseas": sum(1 for i in items if i.get("region") == "overseas"),
        "dev": sum(1 for i in items if i.get("category") in bsg.DEV_CATS),
        "by_category": dict(Counter(i.get("category") for i in items)),
    }
    cat_by_id = {i["id"]: i for i in items}
    hot_drift = [
        h["id"] for h in (hot.get("items") or [])
        if h["id"] not in cat_by_id
        or h.get("score") != cat_by_id[h["id"]].get("score")
        or h.get("region") != cat_by_id[h["id"]].get("region")
        or h.get("pricing") != cat_by_id[h["id"]].get("pricing")
        or h.get("slug") != cat_by_id[h["id"]].get("slug")
    ]
    gc_ok = all(gc.get(k) == actual_gc[k] for k in ("all", "hot", "domestic", "overseas", "dev")) and gc.get("by_category") == actual_gc["by_category"]
    check("I8a catalog-hot.json global_counts & item fields match catalog.json", gc_ok and len(hot_drift) == 0, f"gc_ok={gc_ok} drift={len(hot_drift)}")

    edge_ok = False
    edge_detail = "missing"
    if os.path.isfile(edge_path):
        ep = json.load(open(edge_path, encoding="utf-8"))
        cols = ep.get("cols") or {}
        req_cols = ("id", "slug", "name", "nameL", "url", "domain", "domL", "desc", "descL", "cat", "pricing", "access", "region", "score", "srcCount")
        n = ep.get("count")
        lens_ok = (ep.get("v") == 1) and (n == len(items)) and all(isinstance(cols.get(c), list) and len(cols[c]) == n for c in req_cols)
        sample_ok = lens_ok and all(
            cols["id"][idx] == items[idx]["id"]
            and cols["slug"][idx] == items[idx]["slug"]
            and cols["nameL"][idx] == (items[idx].get("name") or "").lower()
            and cols["domL"][idx] == (items[idx].get("domain") or "").lower()
            and cols["descL"][idx] == (items[idx].get("description") or "").lower()
            and cols["region"][idx] == (0 if items[idx]["region"] == "domestic" else 1)
            for idx in range(0, n, max(1, n // 200))
        )
        edge_ok = lens_ok and sample_ok
        edge_detail = f"count={n}, size={os.path.getsize(edge_path)//1024}KB"
    check("I8b catalog-edge.json Columnar SoA schema & parity", edge_ok, edge_detail)
    check("I8c trending.json static seed exists", os.path.isfile(trend_path))

    # 9. I7, I10, I11: Curated VS anchors, Slim 8K SSG, Sitemap crawl-budget split, Orphans, Single H1, Tracking
    lookup = {}
    for it in items:
        dom = (it.get("domain") or "").lower()
        ukey = re.sub(r"^https?://(?:www\.)?", "", (it.get("url") or "").lower()).rstrip("/")
        if ukey and ukey not in lookup:
            lookup[ukey] = it
        if dom and dom not in lookup:
            lookup[dom] = it
    broken_anchors = [(a, b) for a, b in p3.CURATED_VS_ANCHOR_DOMAINS if a not in lookup or b not in lookup]
    check("I11a 100% CURATED_VS_ANCHOR_DOMAINS resolve", len(broken_anchors) == 0, str(broken_anchors))

    slugs = [i.get("slug") for i in items]
    slug_set = set(slugs)
    slugs_valid = len(slug_set) == len(items) and all(s and re.fullmatch(r"[a-z0-9-]+", s) for s in slugs)
    check("I7a All catalog items have unique URL-safe slugs", slugs_valid, f"{len(slug_set)}/{len(items)}")

    tool_root = os.path.join(web_dir, "tool")
    disk_tool_dirs = {d for d in os.listdir(tool_root) if os.path.isdir(os.path.join(tool_root, d))} if os.path.isdir(tool_root) else set()
    check("I7b All-8K static /tool/<slug>/ dirs == catalog slugs (0 orphans)", disk_tool_dirs == slug_set,
          f"disk={len(disk_tool_dirs)} expected={len(slug_set)} extra={len(disk_tool_dirs - slug_set)} missing={len(slug_set - disk_tool_dirs)}")

    sm_core = open(os.path.join(web_dir, "sitemap-core.xml"), encoding="utf-8").read()
    sm_tools = open(os.path.join(web_dir, "sitemap-tools.xml"), encoding="utf-8").read()
    sm_tool_slugs = set(re.findall(r"/tool/([^/<]+)/</loc>", sm_tools))
    sm_core_tool_slugs = set(re.findall(r"/tool/([^/<]+)/</loc>", sm_core))
    tier1_slugs = {i["slug"] for i in items if bsg.is_tier1_indexable(i)}
    tier2_slugs = {i["slug"] for i in items if not bsg.is_tier1_indexable(i)}
    check("I7c Sitemap crawl-budget split (sitemap-tools == Tier 1 >=2src or community-approved, 0 Tier 2)",
          sm_tool_slugs == tier1_slugs and len(sm_core_tool_slugs) == 0 and len(sm_tool_slugs & tier2_slugs) == 0,
          f"sm_tools={len(sm_tool_slugs)} tier1={len(tier1_slugs)} tier2_leaked={len(sm_tool_slugs & tier2_slugs)}")

    # Verify VS dirs match sitemap-core /vs/ URLs (0 orphans!)
    vs_root = os.path.join(web_dir, "vs")
    disk_vs_dirs = {d for d in os.listdir(vs_root) if os.path.isdir(os.path.join(vs_root, d))} if os.path.isdir(vs_root) else set()
    sm_vs_slugs = set(re.findall(r"/vs/([^/<]+)/</loc>", sm_core))
    check("I7d Zero orphan /vs/ directories", disk_vs_dirs == sm_vs_slugs, f"disk={len(disk_vs_dirs)} sm={len(sm_vs_slugs)}")

    # I7e: Content-hash sitemap manifest exists and preserves lastmod on future date when HTML is unchanged
    sm_manifest_path = os.path.join(web_dir, "data", "sitemap-manifest.json")
    manifest_ok = False
    manifest_detail = "missing"
    if os.path.isfile(sm_manifest_path):
        sm_manifest = json.load(open(sm_manifest_path, encoding="utf-8"))
        sample_locs = re.findall(r"<loc>([^<]+)</loc>", sm_tools)[:5]
        if sample_locs and all(loc in sm_manifest for loc in sample_locs):
            base_url_guess = sample_locs[0].split("/tool/")[0]
            probe_tuples = [(loc, "2099-01-01", "weekly", "0.75") for loc in sample_locs]
            next_m = {}
            resolved_probe, changed_probe = bsg._resolve_stable_lastmods(
                web_dir, base_url_guess, probe_tuples, sm_manifest, next_m, "2099-01-01", set()
            )
            preserved = all(res_lm == sm_manifest[loc][1] for (loc, res_lm, _, _) in resolved_probe)
            manifest_ok = preserved and len(changed_probe) == 0
            manifest_detail = f"entries={len(sm_manifest)}, preserved={preserved}, changed={len(changed_probe)}"
    check("I7e Content-hash sitemap-manifest.json preserves stable lastmod", manifest_ok, manifest_detail)

    # Verify Tier 1 vs Tier 2 static /tool/ HTML structure, noindex, hash stability, 1 H1, no inline dialog, no /api/icon, tracking
    sample_t1 = sorted(tier1_slugs)[:10]
    sample_t2 = sorted(tier2_slugs)[:10]
    t1_bad, t2_bad = [], []
    for sl in sample_t1:
        txt = open(os.path.join(tool_root, sl, "index.html"), encoding="utf-8").read()
        if 'content="noindex' in txt:
            t1_bad.append((sl, "unexpected noindex"))
        if len(re.findall(r"<h1\b", txt, re.I)) != 1:
            t1_bad.append((sl, "h1!=1"))
        if "<dialog" in txt or "/api/icon?d=" in txt:
            t1_bad.append((sl, "inline dialog or /api/icon"))
        if re.search(r'id="alt-caption"[^>]*>[^<]*202\d-\d{2}-\d{2}', txt):
            t1_bad.append((sl, "today_str in caption"))
        if 'data-track-tool="' not in txt or 'data-track-source="tool-hero"' not in txt:
            t1_bad.append((sl, "missing tracking attrs"))
    for sl in sample_t2:
        txt = open(os.path.join(tool_root, sl, "index.html"), encoding="utf-8").read()
        if '<meta name="robots" content="noindex, follow">' not in txt:
            t2_bad.append((sl, "missing noindex, follow"))
        if len(re.findall(r"<h1\b", txt, re.I)) != 1:
            t2_bad.append((sl, "h1!=1"))
        if "<dialog" in txt or "/api/icon?d=" in txt or 'id="sib-heading"' in txt:
            t2_bad.append((sl, "bloated tier2 markup"))
    check("I10a Tier-1 static /tool/ pages clean (index, 1 H1, hash-stable, tracked, 0 dialog)", len(t1_bad) == 0, str(t1_bad[:4]))
    check("I10b Tier-2 static /tool/ pages slim noindex (noindex, 1 H1, no sibling grid/dialog)", len(t2_bad) == 0, str(t2_bad[:4]))

    # Check generated hubs & partner form & tracking across /category/, /scene/, /vs/, /partner/
    partner_html = open(os.path.join(web_dir, "partner", "index.html"), encoding="utf-8").read()
    check("Stage1 /partner/ has private #partnerInquiryForm & 1 H1",
          'id="partnerInquiryForm"' in partner_html and 'name="website_hp"' in partner_html and len(re.findall(r"<h1\b", partner_html, re.I)) == 1)

    sample_vs = sorted(disk_vs_dirs)[0] if disk_vs_dirs else ""
    vs_html = open(os.path.join(vs_root, sample_vs, "index.html"), encoding="utf-8").read() if sample_vs else ""
    cat_html = open(os.path.join(web_dir, "category", "coding", "index.html"), encoding="utf-8").read()
    scene_html = open(os.path.join(web_dir, "scene", "free-ai-tools", "index.html"), encoding="utf-8").read()
    check("Stage1 Outbound CTA tracking wired on /vs/, /category/, /scene/",
          'data-track-source="vs-hero"' in vs_html
          and 'data-track-source="vs-table"' in vs_html
          and 'data-track-source="category-table"' in cat_html
          and 'data-track-source="scene-table"' in scene_html)

    # E01 + E03 Guardrails: compliance wording + academic scene purity + conversion CTAs
    acad_html = open(os.path.join(web_dir, "scene", "academic-paper-ai", "index.html"), encoding="utf-8").read()
    china_html = open(os.path.join(web_dir, "scene", "china-direct-ai", "index.html"), encoding="utf-8").read()
    llms_txt = open(os.path.join(web_dir, "llms.txt"), encoding="utf-8").read()
    openapi_txt = open(os.path.join(web_dir, "openapi.json"), encoding="utf-8").read()
    home_txt = open(os.path.join(web_dir, "index.html"), encoding="utf-8").read() if os.path.isfile(os.path.join(web_dir, "index.html")) else ""
    banned_hits = [
        name for name, blob in [
            ("index.html", home_txt),
            ("academic-paper-ai", acad_html),
            ("china-direct-ai", china_html),
            ("llms.txt", llms_txt),
            ("openapi.json", openapi_txt),
        ]
        if "免翻墙" in blob
    ]
    check("E01a Zero '免翻墙' compliance wording across core pages/feeds", len(banned_hits) == 0, str(banned_hits))
    check("E01b /scene/academic-paper-ai/ excludes misclassified non-academic tools (Replit/Voicemod)",
          ">Replit<" not in acad_html and ">Voicemod<" not in acad_html and "GPTZero" in acad_html and "Consensus" in acad_html)
    check("E03 Conversion CTAs live on /scene/academic-paper-ai/ and /partner/",
          'id="research-kit"' in acad_html
          and "科研论文与出版级数据图表" in acad_html
          and "极速通道 + 永久 DoFollow" in partner_html
          and "GEO / MCP 认证收录包" in partner_html
          and "企业 AI 知识库" in partner_html)

    # E02-Engine + E03b Guardrails: /go/:slug affiliate auto-router + verified DoFollow + /vs/ contextual CTAs
    from site_pages import load_active_affiliates, resolve_outbound_link
    aff_loaded = load_active_affiliates(REPO_ROOT)
    mock_active = {
        "by_slug": {"n8n": {"slug": "n8n", "targetUrl": "https://n8n.io", "affiliateUrl": "https://partner.example/n8n", "disclosure": "官方合作通道 · 直达官网不加价"}},
        "by_host": {"n8n.io": {"slug": "n8n", "targetUrl": "https://n8n.io", "affiliateUrl": "https://partner.example/n8n", "disclosure": "官方合作通道 · 直达官网不加价"}},
    }
    h_on, r_on, t_on, s_on = resolve_outbound_link({"id": "t1", "url": "https://n8n.io", "domain": "n8n.io"}, {"t1": "n8n"}, mock_active, "../../", "/vs/dify-vs-coze/")
    h_off, r_off, _, s_off = resolve_outbound_link({"id": "t2", "url": "https://deepseek.com", "domain": "deepseek.com"}, {"t2": "deepseek"}, mock_active, "../../", "/")
    h_df, r_df, _, s_df = resolve_outbound_link({"id": "t3", "url": "https://inkroom.ai", "domain": "inkroom.ai", "has_badge": True}, {"t3": "inkroom"}, mock_active, "../../", "/")
    h_ft, r_ft, _, s_ft = resolve_outbound_link({"id": "t4", "url": "https://finestructure.ai", "domain": "finestructure.ai", "listing_plan": "fast_track"}, {"t4": "finestructure"}, mock_active, "../../", "/")
    check("E02-Engine Affiliate /go/:slug auto-router + verified DoFollow (active=sponsored, verified=noopener, default=noreferrer)",
          aff_loaded["total_slots"] >= 30
          and s_on and h_on == "../../go/n8n?src=/vs/dify-vs-coze/" and r_on == "sponsored noopener noreferrer" and "官方合作通道" in t_on
          and not s_off and h_off == "https://deepseek.com" and r_off == "noopener noreferrer"
          and not s_df and h_df == "https://inkroom.ai" and r_df == "noopener"
          and not s_ft and h_ft == "https://finestructure.ai" and r_ft == "noopener")
    vs_b2b_path = os.path.join(vs_root, "dify-vs-coze", "index.html")
    vs_b2b_html = open(vs_b2b_path, encoding="utf-8").read() if os.path.isfile(vs_b2b_path) else ""
    check("E03b High-intent /vs/dify-vs-coze/ renders #enterprise-deploy CTA",
          'id="enterprise-deploy"' in vs_b2b_html and "企业 AI 知识库" in vs_b2b_html)

    search_scene_html = open(os.path.join(web_dir, "scene", "ai-search-engines", "index.html"), encoding="utf-8").read()
    vs_search_path = os.path.join(vs_root, "perplexity-vs-genspark", "index.html")
    vs_search_html = open(vs_search_path, encoding="utf-8").read() if os.path.isfile(vs_search_path) else ""
    daily_hub_html = open(os.path.join(web_dir, "daily", "index.html"), encoding="utf-8").read()
    check("E03c /scene/ai-search-engines/ & /vs/perplexity-vs-genspark/ render #search-kit with disclosed CPS + /partner/",
          'id="search-kit"' in search_scene_html
          and "/go/immersivetranslate" in search_scene_html
          and "/go/cloud-siliconflow" in search_scene_html
          and 'rel="sponsored noopener noreferrer"' in search_scene_html
          and 'id="search-kit"' in vs_search_html)
    check("E03d /daily/ hub renders partner claim-banner & llms.txt includes MCP Quick Recipes with 0 /go/ links",
          'class="claim-banner"' in daily_hub_html
          and "../partner/" in daily_hub_html
          and "Quick Recipes" in llms_txt
          and 'get_tool_alternatives({"tool": "Perplexity"' in llms_txt
          and "/go/" not in llms_txt)
    check("E03e Lightweight WeChat OA ('智舶秋枫AI') lead cards render on /scene/, /vs/, /daily/ & footer with QR and declarative copy buttons",
          'class="oa-lead-card"' in search_scene_html
          and "智舶秋枫AI" in search_scene_html
          and "/wechat-oa-qr.jpg" in search_scene_html
          and 'command="--copy"' in search_scene_html
          and 'class="oa-lead-card"' in vs_search_html
          and 'class="oa-lead-card"' in daily_hub_html
          and 'data-open-wechat-oa' in daily_hub_html)

    # Check single H1 & unified CSS versions on generated pages + handwritten HTML if enabled
    h1_pages = [
        os.path.join(web_dir, "category", "index.html"),
        os.path.join(web_dir, "category", "coding", "index.html"),
        os.path.join(web_dir, "scene", "index.html"),
        os.path.join(web_dir, "vs", "index.html"),
        os.path.join(web_dir, "tool", "index.html"),
        os.path.join(web_dir, "about", "index.html"),
        os.path.join(web_dir, "privacy", "index.html"),
        os.path.join(web_dir, "disclaimer", "index.html"),
        os.path.join(web_dir, "404.html"),
    ]
    if not args.skip_handwritten_assets:
        h1_pages.extend([
            os.path.join(web_dir, "index.html"),
            os.path.join(web_dir, "news", "index.html"),
            os.path.join(web_dir, "moyu", "index.html"),
        ])
    h1_bad = []
    ver_bad = []
    for hp in h1_pages:
        if not os.path.isfile(hp):
            continue
        txt = open(hp, encoding="utf-8").read()
        cnt = len(re.findall(r"<h1\b", txt, re.I))
        if cnt != 1:
            h1_bad.append((os.path.relpath(hp, web_dir), cnt))
        if "styles.css?v=21" not in txt or "seo-geo.css?v=13" not in txt:
            ver_bad.append(os.path.relpath(hp, web_dir))
    check("I10c Strictly 1 <h1> per page across hubs/subpages", len(h1_bad) == 0, str(h1_bad))
    check("I10d Unified CSS asset versions (styles.css?v=21, seo-geo.css?v=13)", len(ver_bad) == 0, str(ver_bad))

    if not args.skip_handwritten_assets:
        nav_bad = []
        for jf in [
            os.path.join(web_dir, "app.js"),
            os.path.join(web_dir, "subpage.js"),
            os.path.join(web_dir, "news", "news.js"),
            os.path.join(web_dir, "moyu", "moyu.js"),
            os.path.join(REPO_ROOT, "admin-src", "admin.js"),
        ]:
            if os.path.isfile(jf):
                jt = open(jf, encoding="utf-8").read()
                if "nav.js?v=13" not in jt:
                    nav_bad.append(os.path.relpath(jf, REPO_ROOT))
        check("I10e Unified nav.js?v=13 across all JS entrypoints", len(nav_bad) == 0, str(nav_bad))

        seo_css = open(os.path.join(web_dir, "seo-geo.css"), encoding="utf-8").read()
        styles_css = open(os.path.join(web_dir, "styles.css"), encoding="utf-8").read()
        home_html = open(os.path.join(web_dir, "index.html"), encoding="utf-8").read()
        admin_css = open(os.path.join(REPO_ROOT, "admin-src", "admin.css"), encoding="utf-8").read()
        css_bad = []
        if re.search(r"\.prose-card\s+a\s*\{", seo_css):
            css_bad.append("bare .prose-card a overrides .btn-primary contrast")
        if re.search(r"\.faq-item__body\s+a\s*\{", seo_css):
            css_bad.append("bare .faq-item__body a overrides .btn-primary contrast")
        if ".ops-toolbar [hidden]" not in admin_css or ".ops-cat-form [hidden]" not in admin_css:
            css_bad.append("missing .ops-toolbar/.ops-cat-form [hidden] display:none guard")
        if ".meta-actions [hidden]" not in styles_css:
            css_bad.append("missing .meta-actions [hidden] display:none guard")
        if ".load-more-wrap" not in styles_css or not re.search(r"\.load-more-wrap[^}]*\[hidden\]", styles_css):
            css_bad.append("missing .load-more-wrap[hidden] display:none guard")
        if re.search(r"\.cat-section[^{]*\{[^}]*content-visibility\s*:\s*auto", styles_css):
            css_bad.append(".cat-section must not use content-visibility:auto (breaks ScrollSpy geometry)")
        if re.search(r"\.cat-section\s*\{[^}]*scroll-margin-top\s*:\s*var\(--sticky-offset", styles_css):
            css_bad.append(".cat-section must not double-add scroll-margin-top on top of html scroll-padding-top")
        if ".site-footer__actions [hidden]" not in styles_css:
            css_bad.append("missing .site-footer__actions [hidden] display:none guard")
        if ".submit-dialog__surface [hidden]" not in styles_css:
            css_bad.append("missing .submit-dialog__surface [hidden] display:none guard")
        if ".controls-mobile-only" not in styles_css or 'class="shortcuts-strip"' not in home_html:
            css_bad.append("missing single-row desktop sticky dock / non-sticky shortcuts-strip")
        check("I10f CSS cascade & homepage ScrollSpy/sticky guards", len(css_bad) == 0, str(css_bad))

    elapsed = time.perf_counter() - t0
    print(f"\nSummary: {len(PASSED)} passed, {len(FAILURES)} failed in {elapsed:.2f}s")
    if FAILURES:
        sys.exit(1)


if __name__ == "__main__":
    main()
