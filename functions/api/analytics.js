/**
 * Cloudflare Pages Function: GET /api/analytics
 * Protected admin-only SEO/GEO/Click telemetry summary endpoint (requires valid `X-Admin-Token`).
 * Reads Cloudflare D1 tables (`tool_clicks`, `click_sources`, `mcp_daily_stats`, `go_clicks`)
 * and returns daily click trends, top clicked tools, landing-page/channel attribution, and GEO MCP stats.
 */

import { isAuthorizedAdmin, todayCstDate } from "../../edge-lib/catalog-runtime.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, X-Admin-Token",
};

function cstDateOffset(daysAgo) {
  return new Date(Date.now() + 8 * 3600 * 1000 - daysAgo * 86400 * 1000).toISOString().slice(0, 10);
}

function classifyChannel(sourcePath) {
  const s = String(sourcePath || "").toLowerCase();
  if (!s || s === "/" || s.startsWith("home")) return "home";
  if (s.startsWith("tool") || s.includes("/tool/")) return "tool";
  if (s.startsWith("vs") || s.includes("/vs/")) return "vs";
  if (s.startsWith("category") || s.includes("/category/")) return "category";
  if (s.startsWith("scene") || s.includes("/scene/")) return "scene";
  if (s.includes("/daily/") || s.includes("/news/")) return "daily_news";
  return "other";
}

async function safeAll(db, sql, binds = []) {
  try {
    const stmt = binds.length > 0 ? db.prepare(sql).bind(...binds) : db.prepare(sql);
    const res = await stmt.all();
    return Array.isArray(res?.results) ? res.results : [];
  } catch {
    return [];
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request, env } = context;

  if (!(await isAuthorizedAdmin(request, env))) {
    return Response.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  const reqUrl = new URL(request.url);
  const rawDays = Number.parseInt(reqUrl.searchParams.get("days") || "14", 10);
  const days = Number.isFinite(rawDays) ? Math.min(30, Math.max(7, rawDays)) : 14;

  const today = todayCstDate();
  const yesterday = cstDateOffset(1);
  const since7d = cstDateOffset(6);
  const sinceRange = cstDateOffset(days - 1);

  if (!env?.DB) {
    return Response.json(
      {
        ok: true,
        updated_at: new Date().toISOString(),
        days,
        today,
        summary: {
          today_clicks: 0,
          yesterday_clicks: 0,
          clicks_7d: 0,
          clicks_range: 0,
          unique_tools_range: 0,
          mcp_est_calls_range: 0,
          go_clicks_range: 0,
        },
        daily_clicks: [],
        top_tools: [],
        channels: [],
        top_sources: [],
        mcp_by_tool: [],
        mcp_daily: [],
        go_clicks: [],
      },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  const [dailyRows, topToolRows, sourceRows, mcpToolRows, mcpDailyRows, goRows] = await Promise.all([
    safeAll(
      env.DB,
      "SELECT day, SUM(clicks) AS clicks, COUNT(DISTINCT tool_id) AS tools FROM tool_clicks WHERE day >= ?1 GROUP BY day ORDER BY day ASC",
      [sinceRange]
    ),
    safeAll(
      env.DB,
      "SELECT tool_id AS id, SUM(clicks) AS clicks, MAX(day) AS last_day FROM tool_clicks WHERE day >= ?1 GROUP BY tool_id ORDER BY clicks DESC, last_day DESC LIMIT 20",
      [sinceRange]
    ),
    safeAll(
      env.DB,
      "SELECT source_path AS source, SUM(clicks) AS clicks, MAX(day) AS last_day FROM click_sources WHERE day >= ?1 GROUP BY source_path ORDER BY clicks DESC, last_day DESC LIMIT 30",
      [sinceRange]
    ),
    safeAll(
      env.DB,
      "SELECT tool_name AS tool, SUM(est_calls) AS est_calls, MAX(day) AS last_day FROM mcp_daily_stats WHERE day >= ?1 GROUP BY tool_name ORDER BY est_calls DESC",
      [sinceRange]
    ),
    safeAll(
      env.DB,
      "SELECT day, SUM(est_calls) AS est_calls FROM mcp_daily_stats WHERE day >= ?1 GROUP BY day ORDER BY day ASC",
      [sinceRange]
    ),
    safeAll(
      env.DB,
      "SELECT slug, source_path AS source, SUM(clicks) AS clicks, MAX(day) AS last_day FROM go_clicks WHERE day >= ?1 GROUP BY slug, source_path ORDER BY clicks DESC LIMIT 20",
      [sinceRange]
    ),
  ]);

  // Fill complete continuous day series (today - (days-1) .. today)
  const dailyMap = new Map();
  for (const r of dailyRows) {
    dailyMap.set(String(r.day || ""), {
      clicks: Number(r.clicks || 0),
      tools: Number(r.tools || 0),
    });
  }
  const dailyClicks = [];
  let todayClicks = 0;
  let yesterdayClicks = 0;
  let clicks7d = 0;
  let clicksRange = 0;
  for (let i = days - 1; i >= 0; i--) {
    const d = cstDateOffset(i);
    const entry = dailyMap.get(d) || { clicks: 0, tools: 0 };
    dailyClicks.push({ day: d, clicks: entry.clicks, tools: entry.tools });
    clicksRange += entry.clicks;
    if (d === today) todayClicks = entry.clicks;
    if (d === yesterday) yesterdayClicks = entry.clicks;
    if (d >= since7d) clicks7d += entry.clicks;
  }

  const channelTotals = new Map();
  const topSources = sourceRows.map((r) => {
    const source = String(r.source || "/");
    const clicks = Number(r.clicks || 0);
    const channel = classifyChannel(source);
    channelTotals.set(channel, (channelTotals.get(channel) || 0) + clicks);
    return { source, channel, clicks, last_day: String(r.last_day || "") };
  });

  const channels = [...channelTotals.entries()]
    .map(([channel, clicks]) => ({ channel, clicks }))
    .sort((a, b) => b.clicks - a.clicks);

  const topTools = topToolRows.map((r) => ({
    id: String(r.id || ""),
    clicks: Number(r.clicks || 0),
    last_day: String(r.last_day || ""),
  }));

  const mcpByTool = mcpToolRows.map((r) => ({
    tool: String(r.tool || ""),
    est_calls: Number(r.est_calls || 0),
    last_day: String(r.last_day || ""),
  }));
  const mcpEstCallsRange = mcpByTool.reduce((sum, x) => sum + x.est_calls, 0);

  const mcpDaily = mcpDailyRows.map((r) => ({
    day: String(r.day || ""),
    est_calls: Number(r.est_calls || 0),
  }));

  const goClicks = goRows.map((r) => ({
    slug: String(r.slug || ""),
    source: String(r.source || "/"),
    clicks: Number(r.clicks || 0),
    last_day: String(r.last_day || ""),
  }));
  const goClicksRange = goClicks.reduce((sum, x) => sum + x.clicks, 0);

  return Response.json(
    {
      ok: true,
      updated_at: new Date().toISOString(),
      days,
      today,
      summary: {
        today_clicks: todayClicks,
        yesterday_clicks: yesterdayClicks,
        clicks_7d: clicks7d,
        clicks_range: clicksRange,
        unique_tools_range: topTools.length,
        mcp_est_calls_range: mcpEstCallsRange,
        go_clicks_range: goClicksRange,
      },
      daily_clicks: dailyClicks,
      top_tools: topTools,
      channels,
      top_sources: topSources,
      mcp_by_tool: mcpByTool,
      mcp_daily: mcpDaily,
      go_clicks: goClicks,
    },
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Cache-Control": "no-store",
      },
    }
  );
}
