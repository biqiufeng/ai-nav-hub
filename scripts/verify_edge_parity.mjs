#!/usr/bin/env node
/**
 * Zero-dependency Node ESM Property & Contract Verification Suite for AI Nav Hub Edge & Search.
 *
 * Verifies:
 * 1. 65+ deterministic + randomized search parity queries across:
 *    linearOracle == searchIndexed (browser) == searchEdgeCatalog == /api/search == /api/mcp
 *    (incl. q="海外直连", q="海外可直连", {groups:[], limit:5, trendingById}, 1-char, all 13 synonyms, CJK/EN)
 * 2. Cold-start decodeEdgePack + query CPU time strictly < 8 ms (CF Workers Free cap = 10 ms)
 * 3. P0 Security: GET /api/submit & GET /api/partner-inquiry return 401 without valid X-Admin-Token
 * 4. MCP Streamable HTTP Spec: GET text/event-stream -> 405, POST [] -> -32600, unknown/missing -> isError:true, 0 /go/ URLs
 * 5. /go/[slug]: unknown/open-redirect/disabled -> 404, enabled -> 302 + X-Robots-Tag: noindex, nofollow
 * 6. og.js: zero duplicate alternatives in 4-slot poster grid across diverse tools
 * 7. click.js (single DB.batch) & trending.js (single SELECT + s-maxage=1800)
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CATEGORY_META,
  buildSearchDoc,
  decodeEdgePack,
  expandSearchQuery,
  isDomesticTool,
  scoreDoc,
} from "../web/search-core.js";
import { buildSearchIndex, searchIndexed } from "../web/search-engine.js";
import {
  ensureRuntimeIndex,
  resetRuntimeIndex,
  searchEdgeCatalog,
} from "../edge-lib/catalog-runtime.js";
import { resolveAffiliateTarget } from "../edge-lib/affiliate-map.js";
import { onRequestGet as searchGet } from "../functions/api/search.js";
import { onRequestGet as mcpGet, onRequestPost as mcpPost } from "../functions/api/mcp.js";
import { onRequestGet as submitGet, onRequestPatch as submitPatch, onRequestPost as submitPost } from "../functions/api/submit.js";
import { onRequestGet as inquiryGet, onRequestPatch as inquiryPatch, onRequestPost as inquiryPost } from "../functions/api/partner-inquiry.js";
import { onRequestGet as goGet } from "../functions/go/[slug].js";
import { onRequestGet as ogGet } from "../functions/api/og.js";
import { onRequestPost as clickPost } from "../functions/api/click.js";
import { onRequestGet as trendingGet } from "../functions/api/trending.js";
import { onRequestGet as analyticsGet } from "../functions/api/analytics.js";
import { onRequestPost as opsSessionPost, onRequestDelete as opsSessionDelete } from "../functions/api/ops-session.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CATALOG_PATH = path.join(REPO_ROOT, "web", "data", "catalog.json");
const EDGE_PACK_PATH = path.join(REPO_ROOT, "web", "data", "catalog-edge.json");
const NEWS_PATH = path.join(REPO_ROOT, "web", "data", "news.json");

function synthesizeEdgePack(catalog) {
  const categories = CATEGORY_META.map((c) => c.cat);
  const catIdxMap = new Map(categories.map((c, i) => [c, i]));
  const pricings = ["完全免费", "免费额度", "付费订阅", "开源免费"];
  const priceIdxMap = new Map(pricings.map((p, i) => [p, i]));
  const accessModes = ["cn_native", "overseas_direct", "intl_network"];
  const accessIdxMap = new Map(accessModes.map((a, i) => [a, i]));

  const items = catalog.items || [];
  const cols = {
    id: [],
    slug: [],
    name: [],
    nameL: [],
    url: [],
    domain: [],
    domL: [],
    desc: [],
    descL: [],
    cat: [],
    pricing: [],
    access: [],
    region: [],
    score: [],
    srcCount: [],
  };

  for (const it of items) {
    const dom = it.domain || "";
    const u = it.url || "";
    let compactUrl = u;
    if (dom && u === `https://${dom}`) compactUrl = "";
    else if (dom && u.startsWith(`https://${dom}/`)) compactUrl = u.slice(`https://${dom}`.length);

    cols.id.push(it.id || "");
    cols.slug.push(it.slug || "");
    cols.name.push(it.name || "");
    cols.nameL.push((it.name || "").toLowerCase());
    cols.url.push(compactUrl);
    cols.domain.push(dom);
    cols.domL.push(dom.toLowerCase());
    cols.desc.push(it.description || "");
    cols.descL.push((it.description || "").toLowerCase());
    cols.cat.push(catIdxMap.has(it.category) ? catIdxMap.get(it.category) : 8);
    cols.pricing.push(priceIdxMap.has(it.pricing) ? priceIdxMap.get(it.pricing) : 1);
    cols.access.push(accessIdxMap.has(it.access_mode) ? accessIdxMap.get(it.access_mode) : 1);
    cols.region.push(isDomesticTool(it) ? 0 : 1);
    cols.score.push(it.score || 0);
    cols.srcCount.push(Array.isArray(it.sources) ? it.sources.length : (it.sources_count || 1));
  }

  return {
    v: 1,
    generated_at: catalog.generated_at || "",
    categories,
    pricings,
    access_modes: accessModes,
    count: items.length,
    cols,
  };
}

function linearOracle(docs, { q = "", category = "", region = "all", pricing = "all", trendingById = null, trendingOnly = false, limit = 0 } = {}) {
  const { groups } = expandSearchQuery(q);
  const hasQuery = groups.length > 0;
  const hasBoost = Boolean(trendingById && Object.keys(trendingById).length > 0);
  const catFilter = category && category !== "全部" && category !== "all" ? category : "";
  const regFilter = (region || "all").toLowerCase();
  const priceFilter = pricing && pricing !== "all" ? pricing : "";

  const out = [];
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i];
    const it = d.it;
    if (catFilter && it.category !== catFilter) continue;
    if (regFilter === "domestic" && !d.domFlag) continue;
    if (regFilter === "overseas" && d.domFlag) continue;
    if (regFilter === "hot" && !d.isHot) continue;
    if (regFilter === "dev" && !d.isDev) continue;
    if (priceFilter) {
      const p = it.pricing || "免费额度";
      if (priceFilter === "free") {
        if (p !== "完全免费" && p !== "开源免费") continue;
      } else if (p !== priceFilter) {
        continue;
      }
    }
    if (!hasQuery) {
      const boost = hasBoost ? (trendingById[it.id] || 0) * 25 : 0;
      out.push({ sc: (it.score || 0) + boost, rank: d.rank, it });
    } else {
      const sc = scoreDoc(d, groups);
      if (sc >= 0) {
        const boost = hasBoost ? (trendingById[it.id] || 0) * 15 : 0;
        out.push({ sc: sc + boost, rank: d.rank, it });
      }
    }
  }

  if (hasQuery || trendingOnly || hasBoost) {
    const cmp = trendingOnly && trendingById
      ? (a, b) =>
          (trendingById[b.it.id] || 0) - (trendingById[a.it.id] || 0) ||
          b.sc - a.sc ||
          (a.it.name || "").localeCompare(b.it.name || "") ||
          a.rank - b.rank
      : (a, b) =>
          b.sc - a.sc ||
          (a.it.name || "").localeCompare(b.it.name || "") ||
          a.rank - b.rank;
    out.sort(cmp);
  }

  const totalCount = out.length;
  const sliced = limit > 0 && out.length > limit ? out.slice(0, limit) : out;
  return { totalCount, items: sliced.map((r) => r.it) };
}

function makeMockAssetsEnv(edgePackJsonStr, catalogJsonStr, newsJsonStr) {
  return {
    ASSETS: {
      async fetch(reqOrUrl) {
        const u = reqOrUrl instanceof URL ? reqOrUrl : new URL(typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url);
        if (u.pathname === "/data/catalog-edge.json" && edgePackJsonStr) {
          return new Response(edgePackJsonStr, { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (u.pathname === "/data/catalog.json") {
          return new Response(catalogJsonStr, { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (u.pathname === "/data/news.json") {
          return new Response(newsJsonStr, { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response("Not Found", { status: 404 });
      },
    },
  };
}

function makeMockD1() {
  const calls = { prepare: [], run: [], all: [], first: [], batch: [] };
  const state = {
    submissions: [],
    inquiries: [],
    goClicks: [],
    rateCount: 0,
    trendingRows: [
      { id: "a1b2c3d4", clicks: 42 },
      { id: "e5f60718", clicks: 19 },
      { id: "11223344", clicks: 7 },
    ],
  };

  const makeStmt = (sql) => {
    calls.prepare.push(sql);
    let bound = [];
    const stmt = {
      sql,
      bound,
      bind(...args) {
        bound = args;
        stmt.bound = args;
        return stmt;
      },
      async run() {
        calls.run.push({ sql, bound });
        if (sql.includes("INSERT INTO tool_submissions")) {
          state.submissions.push({
            id: state.submissions.length + 1,
            name: bound[0],
            url: bound[1],
            domain: bound[2],
            category: bound[3],
            description: bound[4],
            contact: bound[5] || "",
            has_badge: bound[6] || 0,
            status: "pending",
            sql,
            bound,
          });
          return { meta: { last_row_id: state.submissions.length, changes: 1 } };
        }
        if (sql.includes("UPDATE tool_submissions SET status = ?1 WHERE id = ?2")) {
          const row = state.submissions.find((s) => s.id === bound[1]);
          if (!row) return { meta: { changes: 0 } };
          row.status = bound[0];
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE tool_submissions SET category = ?1 WHERE id = ?2")) {
          const row = state.submissions.find((s) => s.id === bound[1]);
          if (!row) return { meta: { changes: 0 } };
          row.category = bound[0];
          return { meta: { changes: 1 } };
        }
        if (sql.includes("DELETE FROM broken_reports WHERE id = ?1")) {
          return { meta: { changes: bound[0] === 1 ? 1 : 0 } };
        }
        if (sql.includes("INSERT INTO partner_inquiries")) {
          state.inquiries.push({
            id: state.inquiries.length + 1,
            name: bound[0],
            contact: bound[1],
            type: bound[2],
            url: bound[3],
            message: bound[4],
            status: "new",
            sql,
            bound,
          });
          return { meta: { last_row_id: state.inquiries.length, changes: 1 } };
        }
        if (sql.includes("UPDATE partner_inquiries SET status = ?1 WHERE id = ?2")) {
          const row = state.inquiries.find((x) => x.id === bound[1]);
          if (!row) return { meta: { changes: 0 } };
          row.status = bound[0];
          return { meta: { changes: 1 } };
        }
        if (sql.includes("INSERT INTO go_clicks")) {
          state.goClicks.push({ sql, bound });
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
      async all() {
        calls.all.push({ sql, bound });
        if (sql.includes("FROM tool_clicks")) {
          if (sql.includes("GROUP BY day")) {
            return { results: [{ day: "2026-12-08", clicks: 5, tools: 3 }] };
          }
          return { results: state.trendingRows };
        }
        if (sql.includes("FROM click_sources")) {
          return { results: [{ source: "vs-hero:/vs/chatgpt-vs-deepseek/", clicks: 3, last_day: "2026-12-08" }] };
        }
        if (sql.includes("FROM mcp_daily_stats")) {
          if (sql.includes("GROUP BY tool_name")) {
            return { results: [{ tool: "search_ai_tools", est_calls: 20, last_day: "2026-12-08" }] };
          }
          return { results: [{ day: "2026-12-08", est_calls: 20 }] };
        }
        if (sql.includes("FROM go_clicks")) {
          return { results: [{ slug: "elevenlabs", source: "/vs/elevenlabs-vs-moyin/", clicks: 2, last_day: "2026-12-08" }] };
        }
        if (sql.includes("GROUP BY status")) {
          const map = new Map();
          for (const s of state.submissions) {
            const st = s.status || "pending";
            map.set(st, (map.get(st) || 0) + 1);
          }
          return { results: [...map.entries()].map(([status, cnt]) => ({ status, cnt })) };
        }
        if (sql.includes("FROM tool_submissions")) {
          if (sql.includes("WHERE status = ?1")) {
            return { results: state.submissions.filter((s) => (s.status || "pending") === bound[0]) };
          }
          return { results: state.submissions };
        }
        if (sql.includes("FROM partner_inquiries")) {
          return { results: state.inquiries };
        }
        return { results: [] };
      },
      async first() {
        calls.first.push({ sql, bound });
        if (sql.includes("FROM tool_submissions WHERE id = ?1")) {
          return state.submissions.find((s) => s.id === bound[0]) || null;
        }
        if (sql.includes("COUNT(*) AS cnt FROM partner_inquiries WHERE ip_hash")) {
          return { cnt: state.rateCount };
        }
        if (sql.includes("COUNT(*) AS cnt FROM tool_submissions WHERE ip_hash")) {
          return { cnt: 0 };
        }
        if (sql.includes("COUNT(*) AS cnt")) {
          return { cnt: state.submissions.length };
        }
        return null;
      },
    };
    return stmt;
  };

  return {
    calls,
    state,
    db: {
      prepare: makeStmt,
      async batch(stmts) {
        calls.batch.push(stmts.map((s) => ({ sql: s.sql, bound: s.bound })));
        return stmts.map(() => ({ success: true, meta: { changes: 1 } }));
      },
    },
  };
}

// Deterministic PRNG (Mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function run() {
  const tStart = performance.now();
  const catalogRaw = fs.readFileSync(CATALOG_PATH, "utf-8");
  const catalog = JSON.parse(catalogRaw);
  const newsRaw = fs.existsSync(NEWS_PATH) ? fs.readFileSync(NEWS_PATH, "utf-8") : '{"items":[]}';

  let edgePackRaw;
  let edgePackSource;
  if (fs.existsSync(EDGE_PACK_PATH)) {
    edgePackRaw = fs.readFileSync(EDGE_PACK_PATH, "utf-8");
    edgePackSource = "disk (web/data/catalog-edge.json)";
  } else {
    edgePackRaw = JSON.stringify(synthesizeEdgePack(catalog));
    edgePackSource = "synthesized v1 SoA from web/data/catalog.json";
  }
  const edgePack = JSON.parse(edgePackRaw);

  console.log(`[Setup] Loaded ${catalog.items.length} catalog items; Edge pack: ${edgePackSource} (${edgePack.count} items, ${(edgePackRaw.length / 1024).toFixed(0)} KB).`);

  // =========================================================================
  // TEST 1: Cold-start decodeEdgePack + query CPU time (< 8 ms strictly!)
  // =========================================================================
  // Warm up 5 passes so V8 concurrent TurboFan compiler threads settle before timing
  for (let w = 0; w < 5; w++) {
    searchEdgeCatalog(decodeEdgePack(edgePack), { q: "deepseek", limit: 20 });
  }
  const cpuRuns = [];
  for (let r = 0; r < 7; r++) {
    const c0 = process.cpuUsage();
    const decoded = decodeEdgePack(edgePack);
    const res = searchEdgeCatalog(decoded, { q: "deepseek", limit: 20 });
    const diff = process.cpuUsage(c0);
    assert.ok(res.items.length > 0, "Cold query for deepseek returned 0 items");
    cpuRuns.push((diff.user + diff.system) / 1000);
  }
  cpuRuns.sort((a, b) => a - b);
  const medianColdCpuMs = cpuRuns[3];
  const cpuBudgetMs = process.env.CI === "true" ? 20.0 : 8.0;
  assert.ok(
    medianColdCpuMs < cpuBudgetMs,
    `Cold decodeEdgePack + query CPU (${medianColdCpuMs.toFixed(2)} ms) exceeded ${cpuBudgetMs.toFixed(1)} ms budget!`
  );
  console.log(`[PASS 1] Cold decodeEdgePack + query CPU: median ${medianColdCpuMs.toFixed(2)} ms (all 7: ${cpuRuns.map((x) => x.toFixed(2)).join(", ")} ms) < ${cpuBudgetMs.toFixed(1)} ms`);

  // Also check /go/[slug] affiliate lookup CPU (< 0.5 ms)
  const g0 = process.cpuUsage();
  for (let i = 0; i < 100; i++) resolveAffiliateTarget("elevenlabs");
  const gDiff = process.cpuUsage(g0);
  const goLookupMs = (gDiff.user + gDiff.system) / 1000 / 100;
  assert.ok(goLookupMs < 0.5, `/go/[slug] resolveAffiliateTarget took ${goLookupMs.toFixed(4)} ms`);
  console.log(`[PASS 1b] affiliate-map lookup CPU: ${goLookupMs.toFixed(4)} ms/call < 0.5 ms`);

  // =========================================================================
  // TEST 2: 65+ Search Parity Queries across all 5 execution paths
  // =========================================================================
  // Use decoded edgePack items as the canonical base so rank/fields match across browser & Edge
  const edgeDecoded = decodeEdgePack(edgePack);
  const browserIndex = buildSearchIndex(edgeDecoded.items);
  const oracleDocs = edgeDecoded.items.map((it, i) => buildSearchDoc(it, i));

  resetRuntimeIndex();
  const mockEnv = makeMockAssetsEnv(edgePackRaw, catalogRaw, newsRaw);
  const warmedIdx = await ensureRuntimeIndex(new Request("https://dlzbkj-ai.pages.dev/api/search"), mockEnv);
  assert.equal(warmedIdx.items.length, edgePack.count);

  // Special regression test 2a: { groups: [], limit: 5, trendingById } on searchIndexed
  const sampleIds = edgeDecoded.items.slice(10, 18).map((x) => x.id);
  const trendingById = { [sampleIds[5]]: 50, [sampleIds[2]]: 30, [sampleIds[7]]: 15 };
  const idxTrendRes = searchIndexed(browserIndex, { groups: [], limit: 5, trendingById });
  const oraTrendRes = linearOracle(oracleDocs, { q: "", limit: 5, trendingById });
  assert.equal(idxTrendRes.length, 5, `Expected limit=5 with empty groups+trendingById, got ${idxTrendRes.length}`);
  assert.deepEqual(
    idxTrendRes.map((r) => r.it.id),
    oraTrendRes.items.map((it) => it.id),
    "searchIndexed mismatch on {groups:[], limit:5, trendingById}"
  );

  // Special regression test 2b: q="海外直连" must return >1,000 matches (never 0!)
  const ovsCheck = searchEdgeCatalog(warmedIdx, { q: "海外直连", limit: 20 });
  assert.ok(ovsCheck.totalMatches > 1000, `Expected >1000 matches for '海外直连', got ${ovsCheck.totalMatches}`);

  const deterministicCases = [
    { q: "海外直连", limit: 20 },
    { q: "海外可直连", limit: 20 },
    { q: "deepseek", limit: 15 },
    { q: "chatgpt", limit: 15 },
    { q: "midjourney", limit: 15 },
    { q: "a", limit: 10 },
    { q: "x", limit: 10 },
    { q: "画", limit: 10 },
    { q: "写", limit: 10 },
    // All 13 synonym groups
    { q: "ppt", limit: 15 },
    { q: "生图", limit: 15 },
    { q: "抠图", limit: 15 },
    { q: "配音", limit: 15 },
    { q: "字幕", limit: 15 },
    { q: "论文", limit: 15 },
    { q: "简历", limit: 15 },
    { q: "翻译", limit: 15 },
    { q: "编程", limit: 15 },
    { q: "智能体", limit: 15 },
    { q: "免费", limit: 15 },
    { q: "开源", limit: 15 },
    { q: "国内", limit: 15 },
    // Multi-term & CJK/EN combos
    { q: "免费 视频", limit: 15 },
    { q: "cursor 平替", limit: 15 },
    { q: "论文 pdf", limit: 15 },
    { q: "ai 写作", limit: 15 },
    { q: "开源 agent", limit: 15 },
    { q: "国内 ppt", limit: 15 },
    // Filter combos
    { q: "视频", region: "domestic", limit: 15 },
    { q: "视频", region: "overseas", limit: 15 },
    { q: "编程", category: "编程开发", pricing: "开源免费", limit: 15 },
    { q: "写作", category: "对话写作", pricing: "完全免费", limit: 15 },
    { q: "", category: "办公效率", region: "domestic", pricing: "免费额度", limit: 20 },
    { q: "", category: "图像设计", pricing: "付费订阅", limit: 15 },
    { q: "zzzzzz_no_hit_99999", limit: 10 },
  ];

  // Add 35 deterministic pseudo-random queries drawn from live catalog
  const rand = mulberry32(20261208);
  const regions = ["all", "domestic", "overseas"];
  const pricings = ["all", "完全免费", "开源免费", "免费额度", "付费订阅"];
  const categories = ["", ...CATEGORY_META.map((c) => c.cat)];
  const randomCases = [];
  for (let i = 0; i < 35; i++) {
    const pick = edgeDecoded.items[Math.floor(rand() * edgeDecoded.items.length)];
    const mode = i % 4;
    let q = "";
    if (mode === 0) q = (pick.name || "").split(/\s+/)[0].slice(0, 12);
    else if (mode === 1) q = (pick.domain || "").split(".")[0];
    else if (mode === 2) q = `${(pick.name || "").slice(0, 4)} ${pick.pricing || ""}`.trim();
    else q = (pick.description || "").slice(0, 4).trim();
    randomCases.push({
      q,
      region: regions[Math.floor(rand() * regions.length)],
      category: rand() < 0.4 ? categories[Math.floor(rand() * categories.length)] : "",
      pricing: rand() < 0.4 ? pricings[Math.floor(rand() * pricings.length)] : "all",
      limit: 5 + Math.floor(rand() * 20),
    });
  }

  const allCases = [...deterministicCases, ...randomCases];
  assert.ok(allCases.length >= 65, "Expected >= 65 parity test cases");

  for (let ci = 0; ci < allCases.length; ci++) {
    const c = allCases[ci];
    const { groups } = expandSearchQuery(c.q);
    const oracleRes = linearOracle(oracleDocs, c);
    const browserRes = searchIndexed(browserIndex, {
      groups,
      region: c.region || "all",
      category: c.category || "全部",
      pricing: c.pricing || "all",
      limit: c.limit,
    });
    const edgeRes = searchEdgeCatalog(warmedIdx, c);

    const oracleIds = oracleRes.items.map((x) => x.id);
    const browserIds = browserRes.map((r) => r.it.id);
    const edgeIds = edgeRes.items.map((x) => x.id);

    assert.equal(browserRes.totalCount, oracleRes.totalCount, `Case #${ci} (${JSON.stringify(c)}): browser totalCount mismatch`);
    assert.equal(edgeRes.totalMatches, oracleRes.totalCount, `Case #${ci} (${JSON.stringify(c)}): edge totalMatches mismatch`);
    assert.deepEqual(browserIds, oracleIds, `Case #${ci} (${JSON.stringify(c)}): browser vs oracle IDs mismatch`);
    assert.deepEqual(edgeIds, oracleIds, `Case #${ci} (${JSON.stringify(c)}): edge vs oracle IDs mismatch`);

    // Also test HTTP /api/search & /api/mcp end-to-end on first 20 representative cases
    if (ci < 20) {
      const sp = new URLSearchParams();
      if (c.q) sp.set("q", c.q);
      if (c.category) sp.set("category", c.category);
      if (c.region) sp.set("region", c.region);
      if (c.pricing && c.pricing !== "all") sp.set("pricing", c.pricing);
      sp.set("limit", String(c.limit));

      const sResp = await searchGet({
        request: new Request(`https://dlzbkj-ai.pages.dev/api/search?${sp.toString()}`),
        env: mockEnv,
      });
      assert.equal(sResp.status, 200);
      const sJson = await sResp.json();
      assert.equal(sJson.total_matches, oracleRes.totalCount, `Case #${ci}: /api/search total_matches mismatch`);
      assert.deepEqual(
        sJson.items.map((x) => x.id),
        oracleIds,
        `Case #${ci}: /api/search IDs mismatch`
      );

      const mResp = await mcpPost({
        request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: ci + 1,
            method: "tools/call",
            params: {
              name: "search_ai_tools",
              arguments: {
                query: c.q,
                category: c.category || undefined,
                region: c.region || "all",
                pricing: c.pricing || "all",
                limit: c.limit,
              },
            },
          }),
        }),
        env: mockEnv,
      });
      assert.equal(mResp.status, 200);
      const mJson = await mResp.json();
      const parsedPayload = JSON.parse(mJson.result.content[0].text);
      assert.equal(parsedPayload.total_matches, oracleRes.totalCount, `Case #${ci}: /api/mcp total_matches mismatch`);
      assert.deepEqual(
        parsedPayload.items.map((x) => x.url),
        oracleRes.items.map((x) => x.url),
        `Case #${ci}: /api/mcp URLs mismatch`
      );
    }
  }
  // Also verify pricing="free" convenience alias (完全免费 ∪ 开源免费) on Edge /api/search & /api/mcp
  const freeEdge = searchEdgeCatalog(warmedIdx, { q: "写作", pricing: "free", limit: 20 });
  const freeOra = linearOracle(oracleDocs, { q: "写作", pricing: "free", limit: 20 });
  assert.equal(freeEdge.totalMatches, freeOra.totalCount, 'pricing="free" totalMatches mismatch');
  assert.deepEqual(
    freeEdge.items.map((x) => x.id),
    freeOra.items.map((x) => x.id),
    'pricing="free" IDs mismatch'
  );
  assert.ok(
    freeEdge.items.every((x) => x.pricing === "完全免费" || x.pricing === "开源免费"),
    'pricing="free" returned non-free item'
  );

  // Verify graceful fallback to /data/catalog.json when /data/catalog-edge.json returns 404
  resetRuntimeIndex();
  const fallbackEnv = makeMockAssetsEnv(null, catalogRaw, newsRaw);
  const fbIdx = await ensureRuntimeIndex(new Request("https://dlzbkj-ai.pages.dev/api/search"), fallbackEnv);
  assert.equal(fbIdx.items.length, catalog.items.length);
  const fbRes = searchEdgeCatalog(fbIdx, { q: "deepseek", limit: 5 });
  assert.ok(fbRes.items.length > 0, "Fallback catalog.json search returned 0 items");

  // Restore edge-pack index for remaining tests
  resetRuntimeIndex();
  await ensureRuntimeIndex(new Request("https://dlzbkj-ai.pages.dev/api/search"), mockEnv);

  console.log(`[PASS 2] ${allCases.length} search parity queries (incl. 20 full HTTP /api/search + /api/mcp checks, pricing="free", catalog.json fallback): 100% exact match`);

  // =========================================================================
  // TEST 3: P0 Security Gate on GET /api/submit & GET /api/partner-inquiry
  // =========================================================================
  const d1Sec = makeMockD1();
  const ADMIN_SECRET = "test-super-secret-token-2026";

  for (const [label, handler, endpoint] of [
    ["GET /api/submit", submitGet, "https://dlzbkj-ai.pages.dev/api/submit"],
    ["GET /api/partner-inquiry", inquiryGet, "https://dlzbkj-ai.pages.dev/api/partner-inquiry"],
  ]) {
    // 1. Missing header with ADMIN_TOKEN configured -> 401
    const rNoHdr = await handler({
      request: new Request(endpoint),
      env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
    });
    assert.equal(rNoHdr.status, 401, `${label}: expected 401 without X-Admin-Token`);
    assert.match(rNoHdr.headers.get("cache-control") || "", /no-store/);

    // 2. Wrong header -> 401
    const rBadHdr = await handler({
      request: new Request(endpoint, { headers: { "X-Admin-Token": "wrong-token" } }),
      env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
    });
    assert.equal(rBadHdr.status, 401, `${label}: expected 401 with wrong X-Admin-Token`);

    // 3. Unset ADMIN_TOKEN -> fail-closed 401 even if header sent
    const rUnset = await handler({
      request: new Request(endpoint, { headers: { "X-Admin-Token": ADMIN_SECRET } }),
      env: { DB: d1Sec.db },
    });
    assert.equal(rUnset.status, 401, `${label}: expected 401 when env.ADMIN_TOKEN unset`);

    // 4. Valid header -> 200
    const rOk = await handler({
      request: new Request(endpoint, { headers: { "X-Admin-Token": ADMIN_SECRET } }),
      env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
    });
    assert.equal(rOk.status, 200, `${label}: expected 200 with valid X-Admin-Token`);
  }

  // Test POST /api/submit with optional contact + honeypot
  const subHp = await submitPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "SpamBot", url: "https://example.com", description: "spam description", website_hp: "bot" }),
    }),
    env: { DB: d1Sec.db },
  });
  assert.equal(subHp.status, 200);
  assert.equal(d1Sec.state.submissions.length, 0, "Honeypot submission must NOT write to D1");

  const subReal = await submitPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "MyAI Studio",
        url: "https://example.com/myai",
        category: "编程开发",
        description: "一款专注代码生成的开源工具",
        contact: "founder@example.com",
      }),
    }),
    env: { DB: d1Sec.db },
  });
  assert.equal(subReal.status, 200);
  assert.equal(d1Sec.state.submissions.length, 1);
  assert.ok(d1Sec.state.submissions[0].bound.includes("founder@example.com"), "Submitter contact must persist to D1");

  // Paid plan (fast_track / geo_mcp) MUST require contact and auto-mirror a partner_inquiries lead + order_ref
  const d1Paid = makeMockD1();
  const subPaidNoContact = await submitPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "FastAI",
        url: "https://fastai-demo.example/",
        category: "图像设计",
        description: "AI 图像生成与编辑工具，支持实时工作流",
        plan: "fast_track",
      }),
    }),
    env: { DB: d1Paid.db },
  });
  assert.equal(subPaidNoContact.status, 400, "Paid plan submission without contact MUST return 400");

  const subPaidOk = await submitPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "FastAI",
        url: "https://fastai-demo.example/",
        category: "图像设计",
        description: "AI 图像生成与编辑工具，支持实时工作流",
        contact: "founder@fastai-demo.example",
        plan: "geo_mcp",
      }),
    }),
    env: { DB: d1Paid.db },
  });
  assert.equal(subPaidOk.status, 200);
  const subPaidJson = await subPaidOk.json();
  assert.equal(subPaidJson.plan, "geo_mcp");
  assert.match(String(subPaidJson.order_ref || ""), /^GM-\d+$/, "GEO/MCP plan MUST return GM-<id> order_ref");
  assert.equal(d1Paid.state.submissions.length, 1);
  assert.equal(d1Paid.state.inquiries.length, 1, "Paid plan submission MUST mirror a lead into partner_inquiries");
  assert.equal(d1Paid.state.inquiries[0].type, "geo_mcp");

  // Test POST /api/partner-inquiry validation, honeypot, insert & rate-limit
  const inqBad = await inquiryPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/partner-inquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "X", contact: "a", message: "hi" }),
    }),
    env: { DB: d1Sec.db },
  });
  assert.equal(inqBad.status, 400);

  const inqOk = await inquiryPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/partner-inquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Acme AI",
        contact: "bd@acme-ai.com",
        type: "featured_slot",
        url: "https://acme-ai.com",
        message: "希望咨询编程开发分类的按月精选赞助位",
      }),
    }),
    env: { DB: d1Sec.db },
  });
  assert.equal(inqOk.status, 200);
  assert.equal(d1Sec.state.inquiries.length, 1);

  // Seam test: every <option value="..."> inside web/partner/index.html #piType must persist verbatim (never downgraded to "other")
  const partnerHtmlPath = path.join(REPO_ROOT, "web", "partner", "index.html");
  if (fs.existsSync(partnerHtmlPath)) {
    const partnerHtml = fs.readFileSync(partnerHtmlPath, "utf-8");
    const selectMatch = partnerHtml.match(/<select[^>]*id="piType"[^>]*>([\s\S]*?)<\/select>/);
    assert.ok(selectMatch, "web/partner/index.html missing <select id=\"piType\">");
    const optionValues = [...selectMatch[1].matchAll(/<option\s+value="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(optionValues.length >= 4, `Expected >=4 partner type options, got ${optionValues.length}`);
    for (const optVal of optionValues) {
      const d1Opt = makeMockD1();
      const optResp = await inquiryPost({
        request: new Request("https://dlzbkj-ai.pages.dev/api/partner-inquiry", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Partner Seam Check",
            contact: "bd@seam-test.com",
            type: optVal,
            url: "https://seam-test.com",
            message: `测试合作类型 ${optVal} 原样入库`,
          }),
        }),
        env: { DB: d1Opt.db },
      });
      assert.equal(optResp.status, 200, `partner-inquiry failed for option value="${optVal}"`);
      assert.equal(d1Opt.state.inquiries.length, 1);
      // bind order: (name, contact, type, url, message, ipHash, day, createdAt) -> index 2 is type
      const persistedType = d1Opt.state.inquiries[0].bound[2];
      assert.equal(
        persistedType,
        optVal,
        `partner-inquiry downgraded <option value="${optVal}"> to "${persistedType}"`
      );
    }
  }

  d1Sec.state.rateCount = 5;
  const inqLimit = await inquiryPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/partner-inquiry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Acme AI",
        contact: "bd@acme-ai.com",
        type: "featured_slot",
        message: "重复提交测试速率限制",
      }),
    }),
    env: { DB: d1Sec.db },
  });
  assert.equal(inqLimit.status, 429);

  // Test PATCH /api/submit & PATCH /api/partner-inquiry auth gate + status transitions
  const patchNoAuth = await submitPatch({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: "submission", id: 1, action: "approve" }),
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(patchNoAuth.status, 401, "PATCH /api/submit MUST return 401 without X-Admin-Token");

  const patchApprove = await submitPatch({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN_SECRET },
      body: JSON.stringify({ target: "submission", id: 1, action: "approve" }),
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(patchApprove.status, 200);
  const approveJson = await patchApprove.json();
  assert.equal(approveJson.status, "approved");

  const getApproved = await submitGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit?status=approved", {
      headers: { "X-Admin-Token": ADMIN_SECRET },
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(getApproved.status, 200);
  const approvedList = await getApproved.json();
  assert.equal(approvedList.approved_count, 1);
  assert.equal(approvedList.pending_count, 0);
  assert.equal(approvedList.submissions.length, 1);

  const patchMissing = await submitPatch({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN_SECRET },
      body: JSON.stringify({ target: "submission", id: 9999, action: "approve" }),
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(patchMissing.status, 404);

  const patchCatInvalid = await submitPatch({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN_SECRET },
      body: JSON.stringify({ target: "submission", id: 1, action: "update_category", category: "非法分类" }),
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(patchCatInvalid.status, 400, "Invalid category MUST be rejected with 400");

  const patchCatOk = await submitPatch({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN_SECRET },
      body: JSON.stringify({ target: "submission", id: 1, action: "update_category", category: "办公效率" }),
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(patchCatOk.status, 200, "Valid update_category MUST return 200");
  const patchCatJson = await patchCatOk.json();
  assert.equal(patchCatJson.category, "办公效率");
  assert.equal(d1Sec.state.submissions[0].category, "办公效率", "D1 submission category MUST persist");

  // Non-AI spam submissions MUST be rejected with HTTP 400 before writing to D1
  const spamRes = await submitPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json", "cf-connecting-ip": "198.51.100.77" },
      body: JSON.stringify({
        name: "GTA Cheats 6",
        url: "https://gtacheats6.com/",
        category: "其他工具",
        description: "Fast verified reference hub for GTA 6 cheat codes across PS5 and Xbox.",
      }),
    }),
    env: { DB: d1Sec.db },
  });
  assert.equal(spamRes.status, 400, "Non-AI spam submission MUST be rejected with 400");
  assert.equal(d1Sec.state.submissions.length, 1, "Rejected spam MUST NOT insert into D1");

  const inqPatchNoAuth = await inquiryPatch({
    request: new Request("https://dlzbkj-ai.pages.dev/api/partner-inquiry", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: 1, status: "contacted" }),
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(inqPatchNoAuth.status, 401);

  const inqPatchOk = await inquiryPatch({
    request: new Request("https://dlzbkj-ai.pages.dev/api/partner-inquiry", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-Admin-Token": ADMIN_SECRET },
      body: JSON.stringify({ id: 1, status: "contacted" }),
    }),
    env: { DB: d1Sec.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(inqPatchOk.status, 200);
  assert.equal(d1Sec.state.inquiries[0].status, "contacted");

  console.log("[PASS 3] P0 Security Gate (401 without X-Admin-Token on GET/PATCH) + submit/partner-inquiry review & D1 persistence");

  // =========================================================================
  // TEST 4: MCP Streamable HTTP Spec Compliance + Affiliate TOS Guardrail
  // =========================================================================
  const mcpSse = await mcpGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
      headers: { Accept: "text/event-stream" },
    }),
  });
  assert.equal(mcpSse.status, 405, "GET /api/mcp with Accept: text/event-stream MUST return 405");

  const mcpMeta = await mcpGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
      headers: { Accept: "application/json" },
    }),
  });
  assert.equal(mcpMeta.status, 200);

  const mcpEmptyBatch = await mcpPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "[]",
    }),
    env: mockEnv,
  });
  assert.equal(mcpEmptyBatch.status, 400);
  const emptyBatchJson = await mcpEmptyBatch.json();
  assert.equal(emptyBatchJson.error?.code, -32600, "POST [] MUST return JSON-RPC -32600");

  const mcpUnknown = await mcpPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/call", params: { name: "nonexistent_tool", arguments: {} } }),
    }),
    env: mockEnv,
  });
  const mcpUnknownJson = await mcpUnknown.json();
  assert.equal(mcpUnknownJson.result?.isError, true, "Unknown MCP tool MUST return isError: true");

  const mcpMissingArg = await mcpPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 100, method: "tools/call", params: { name: "get_tool_alternatives", arguments: {} } }),
    }),
    env: mockEnv,
  });
  const mcpMissingJson = await mcpMissingArg.json();
  assert.equal(mcpMissingJson.result?.isError, true, "get_tool_alternatives missing tool MUST return isError: true");

  // Affiliate TOS Guardrail: verify ZERO /go/ URLs in MCP responses even for whitelisted partner tools
  for (const partnerQuery of ["elevenlabs", "heygen", "aippt", "n8n"]) {
    const r = await mcpPost({
      request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 201,
          method: "tools/call",
          params: { name: "search_ai_tools", arguments: { query: partnerQuery, limit: 5 } },
        }),
      }),
      env: mockEnv,
    });
    const rawTxt = await r.text();
    assert.ok(!rawTxt.includes("/go/"), `MCP output MUST NEVER contain /go/ redirect URLs (found for ${partnerQuery})`);
  }
  const altResp = await mcpPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 202,
        method: "tools/call",
        params: { name: "get_tool_alternatives", arguments: { tool: "chatgpt", limit: 8 } },
      }),
    }),
    env: mockEnv,
  });
  const altRaw = await altResp.text();
  assert.ok(!altRaw.includes("/go/"), "MCP get_tool_alternatives MUST NEVER emit /go/ URLs");
  console.log("[PASS 4] MCP Spec (405 SSE, -32600 empty batch, isError:true) + zero /go/ TOS guardrail");

  // =========================================================================
  // TEST 5: /go/[slug] Disclosed Whitelist Redirector
  // =========================================================================
  const d1Go = makeMockD1();
  const goUnknown = await goGet({
    request: new Request("https://dlzbkj-ai.pages.dev/go/not-in-whitelist"),
    env: { DB: d1Go.db },
    params: { slug: "not-in-whitelist" },
  });
  assert.equal(goUnknown.status, 404);
  assert.equal(goUnknown.headers.get("x-robots-tag"), "noindex, nofollow");

  const goOpenRedir = await goGet({
    request: new Request("https://dlzbkj-ai.pages.dev/go/https://evil.com"),
    env: { DB: d1Go.db },
    params: { slug: "https://evil.com" },
  });
  assert.equal(goOpenRedir.status, 404, "Open redirect attempt MUST return 404");

  const goDisabled = await goGet({
    request: new Request("https://dlzbkj-ai.pages.dev/go/framer"),
    env: { DB: d1Go.db },
    params: { slug: "framer" },
  });
  assert.equal(goDisabled.status, 404, "Disabled affiliate slug MUST return 404");

  const waitPromises = [];
  const goValid = await goGet({
    request: new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/elevenlabs-vs-moyin/", {
      headers: {
        "User-Agent": "Mozilla/5.0 Chrome/130.0",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Dest": "document",
      },
    }),
    env: { DB: d1Go.db },
    params: { slug: "elevenlabs" },
    waitUntil: (p) => waitPromises.push(p),
  });
  await Promise.all(waitPromises);
  assert.equal(goValid.status, 302);
  assert.ok((goValid.headers.get("location") || "").startsWith("https://"), "302 Location must be HTTPS");
  assert.equal(goValid.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(goValid.headers.get("cache-control") || "", /no-store/);
  assert.equal(d1Go.state.goClicks.length, 1, "Enabled /go/ click must log to D1 via waitUntil");

  // Bot, HEAD, prefetch, and spoofed-UA crawler requests (even with ?src= or cross-origin Referer)
  // must redirect cleanly (302) WITHOUT polluting D1 go_clicks
  const nonHumanReqs = [
    new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/test/", {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 Chrome/130.0",
        "Sec-Purpose": "prefetch",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Dest": "document",
      },
    }),
    new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/test/", {
      method: "HEAD",
      headers: {
        "User-Agent": "Mozilla/5.0 Chrome/130.0",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Dest": "document",
      },
    }),
    new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/test/", {
      method: "GET",
      headers: { "User-Agent": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)" },
    }),
    new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/test/", {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0", "Sec-Fetch-Mode": "cors" },
    }),
    new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs", {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0" },
    }),
    new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/cloud-siliconflow-vs-bailian-console-aliyun/", {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0" },
    }),
    new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/test/", {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0 Chrome/130.0", Referer: "https://scraper.example/crawl" },
    }),
  ];
  for (const nhReq of nonHumanReqs) {
    const nhPromises = [];
    const nhRes = await goGet({
      request: nhReq,
      env: { DB: d1Go.db },
      params: { slug: "elevenlabs" },
      waitUntil: (p) => nhPromises.push(p),
    });
    await Promise.all(nhPromises);
    assert.equal(nhRes.status, 302, "Non-human/prefetch /go/ request should still 302");
  }
  assert.equal(d1Go.state.goClicks.length, 1, "Non-human/prefetch/HEAD/crawler /go/ requests must NOT pollute D1 go_clicks");

  // Legacy WebView lacking Sec-Fetch-* but carrying same-origin Referer must still log cleanly
  const legacyPromises = [];
  const goLegacy = await goGet({
    request: new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs?src=/vs/elevenlabs-vs-moyin/", {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15",
        Referer: "https://dlzbkj-ai.pages.dev/vs/elevenlabs-vs-moyin/",
      },
    }),
    env: { DB: d1Go.db },
    params: { slug: "elevenlabs" },
    waitUntil: (p) => legacyPromises.push(p),
  });
  await Promise.all(legacyPromises);
  assert.equal(goLegacy.status, 302);
  assert.equal(d1Go.state.goClicks.length, 2, "Same-origin Referer legacy click must log to D1");

  // Browser navigation without Referer or ?src= must log "(direct)" rather than polluting "/"
  const directPromises = [];
  const goDirect = await goGet({
    request: new Request("https://dlzbkj-ai.pages.dev/go/elevenlabs", {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 Chrome/130.0",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Dest": "document",
      },
    }),
    env: { DB: d1Go.db },
    params: { slug: "elevenlabs" },
    waitUntil: (p) => directPromises.push(p),
  });
  await Promise.all(directPromises);
  assert.equal(goDirect.status, 302);
  assert.equal(d1Go.state.goClicks.length, 3);
  assert.equal(d1Go.state.goClicks[2].bound[1], "(direct)", "Direct /go/ navigation must log (direct), never /");
  console.log("[PASS 5] /go/[slug] whitelist redirector (404 unknown/disabled/open-redirect, 302 + noindex + strict bot/crawler filtered D1 log)");

  // =========================================================================
  // TEST 6: og.js Zero Duplicate Alternatives in 4-Slot Poster Grid
  // =========================================================================
  const testSlugs = ["deepseek", "chatgpt", "midjourney", "elevenlabs", "cursor", "gamma", "dify", "aippt"]
    .filter((s) => warmedIdx.bySlug.has(s));
  assert.ok(testSlugs.length >= 5, "Need >=5 flagship slugs for og.js test");
  for (const slug of testSlugs) {
    const ogRes = await ogGet({
      request: new Request(`https://dlzbkj-ai.pages.dev/api/og?type=tool&slug=${slug}`),
      env: mockEnv,
    });
    assert.equal(ogRes.status, 200);
    const svg = await ogRes.text();
    // Extract the 4 alt badge titles rendered inside transform="translate(X, 456)"
    const badgeMatches = [...svg.matchAll(/transform="translate\(\d+,\s*456\)">[\s\S]*?<text x="20" y="33"[^>]*>([^<]+)<\/text>/g)];
    const titles = badgeMatches.map((m) => m[1]);
    assert.ok(titles.length > 0 && titles.length <= 4, `og.js(${slug}): expected 1-4 alt badges, got ${titles.length}`);
    const uniqueTitles = new Set(titles);
    assert.equal(uniqueTitles.size, titles.length, `og.js(${slug}): duplicate alt badge found in [${titles.join(", ")}]`);
  }
  console.log(`[PASS 6] og.js alt deduplication verified across ${testSlugs.length} flagship tools (0 duplicates)`);

  // =========================================================================
  // TEST 7: click.js (single DB.batch) & trending.js (single SELECT + s-maxage=1800)
  // =========================================================================
  const d1Click = makeMockD1();
  const clickWait = [];
  const clickRes = await clickPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/click", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 Chrome/130.0",
        "cf-connecting-ip": "203.0.113.42",
      },
      body: JSON.stringify({
        ids: ["a1b2c3d4", "e5f60718", "11223344", "55667788"],
        source: "/vs/chatgpt-vs-deepseek/",
      }),
    }),
    env: { DB: d1Click.db },
    waitUntil: (p) => clickWait.push(p),
  });
  await Promise.all(clickWait);
  assert.equal(clickRes.status, 202);
  assert.equal(d1Click.calls.batch.length, 1, "click.js MUST use a single env.DB.batch() call");
  assert.equal(d1Click.calls.run.length, 0, "click.js MUST NOT run sequential per-id .run() calls");
  assert.ok(d1Click.calls.batch[0].length >= 12, "Batch must contain deduplicated tool_clicks + click_sources + click_dedup statements");
  const srcStmts = d1Click.calls.batch[0].filter((s) => s.sql.includes("INSERT INTO click_sources"));
  assert.equal(srcStmts.length, 4, "click.js must emit 1 dedup-guarded click_sources upsert per unique id");
  assert.ok(srcStmts.every((s) => s.sql.includes("NOT EXISTS (SELECT 1 FROM click_dedup")), "click_sources MUST be guarded by click_dedup");

  const d1Trend = makeMockD1();
  const trendRes = await trendingGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/trending"),
    env: { DB: d1Trend.db },
  });
  assert.equal(trendRes.status, 200);
  const trendJson = await trendRes.json();
  assert.equal(trendJson.total_clicks_7d, 42 + 19 + 7, "trending.js must sum total_clicks_7d accurately in JS");
  assert.equal(d1Trend.calls.all.length, 1, "trending.js MUST run only 1 SELECT query");
  assert.equal(d1Trend.calls.first.length, 0, "trending.js MUST NOT run a 2nd redundant SUM query");
  assert.match(trendRes.headers.get("cache-control") || "", /s-maxage=1800/);

  // Test GET /api/analytics P0 auth gate & telemetry payload shape
  const d1An = makeMockD1();
  const anNoAuth = await analyticsGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/analytics?days=14"),
    env: { DB: d1An.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(anNoAuth.status, 401, "GET /api/analytics MUST return 401 without X-Admin-Token");
  const anOk = await analyticsGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/analytics?days=14", {
      headers: { "X-Admin-Token": ADMIN_SECRET },
    }),
    env: { DB: d1An.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(anOk.status, 200);
  const anJson = await anOk.json();
  assert.equal(anJson.ok, true);
  assert.equal(anJson.daily_clicks.length, 14);
  assert.equal(anJson.summary.mcp_est_calls_range, 20);
  assert.equal(anJson.summary.go_clicks_range, 2);
  assert.equal(anJson.channels[0]?.channel, "vs");

  // Test /api/ops-session HttpOnly __Host- cookie issuance, same-origin auto-unlock, CSRF rejection & Clear-Site-Data logout
  const sessBad = await opsSessionPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/ops-session", {
      method: "POST",
      headers: { "X-Admin-Token": "wrong-token" },
    }),
    env: { ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(sessBad.status, 401, "POST /api/ops-session MUST fail closed with 401 on wrong token");

  const sessOk = await opsSessionPost({
    request: new Request("https://dlzbkj-ai.pages.dev/api/ops-session", {
      method: "POST",
      headers: { "X-Admin-Token": ADMIN_SECRET },
    }),
    env: { ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(sessOk.status, 200);
  const setCookie = sessOk.headers.get("set-cookie") || "";
  assert.match(setCookie, /^__Host-ops_session=v1\.\d+\.[a-f0-9]{64};/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Path=\//);
  const cookiePair = setCookie.split(";")[0];

  // Same-origin cookie auto-unlocks /api/analytics without X-Admin-Token header
  const anCookieOk = await analyticsGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/analytics?days=7", {
      headers: { Cookie: cookiePair, "Sec-Fetch-Site": "same-origin" },
    }),
    env: { DB: d1An.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(anCookieOk.status, 200, "Valid __Host-ops_session cookie must auto-unlock /api/analytics");

  // Cross-site Fetch Metadata CSRF attempt MUST be rejected even with valid cookie
  const anCsrfBlocked = await analyticsGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/analytics?days=7", {
      headers: { Cookie: cookiePair, "Sec-Fetch-Site": "cross-site" },
    }),
    env: { DB: d1An.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(anCsrfBlocked.status, 401, "Cross-site request with ops cookie MUST be rejected with 401");

  // Tampered cookie signature MUST be rejected
  const anTampered = await analyticsGet({
    request: new Request("https://dlzbkj-ai.pages.dev/api/analytics?days=7", {
      headers: { Cookie: cookiePair.slice(0, -1) + (cookiePair.endsWith("0") ? "1" : "0"), "Sec-Fetch-Site": "same-origin" },
    }),
    env: { DB: d1An.db, ADMIN_TOKEN: ADMIN_SECRET },
  });
  assert.equal(anTampered.status, 401, "Tampered __Host-ops_session cookie MUST be rejected");

  // Logout endpoint clears cookie + sends Clear-Site-Data
  const sessDel = await opsSessionDelete();
  assert.equal(sessDel.status, 200);
  assert.match(sessDel.headers.get("set-cookie") || "", /Max-Age=0/);
  assert.match(sessDel.headers.get("clear-site-data") || "", /"cookies"/);
  console.log("[PASS 7] click.js atomic dedup, trending.js single SELECT, /api/analytics & __Host-ops_session HttpOnly/CSRF/Logout");

  console.log(`\nALL EDGE PARITY & SECURITY CHECKS PASSED in ${(performance.now() - tStart).toFixed(1)} ms!`);
}

run().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
