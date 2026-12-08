/**
 * Cloudflare Pages Function: GET /api/trending
 * Returns 7-day real visitor click counts from Cloudflare D1 in a SINGLE indexed scan,
 * cached at Edge for 30 minutes (s-maxage=1800, stale-while-revalidate=3600).
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

let indexEnsured = false;

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const reqUrl = new URL(request.url);
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`${reqUrl.origin}/api/trending`, { method: "GET" });
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  if (!env?.DB) {
    return Response.json(
      { updated_at: new Date().toISOString(), total_clicks_7d: 0, items: [] },
      { headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=300, s-maxage=1800" } }
    );
  }

  const sinceDate = new Date(Date.now() + 8 * 3600 * 1000 - 7 * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  try {
    if (!indexEnsured) {
      try {
        await env.DB.prepare(
          "CREATE INDEX IF NOT EXISTS idx_tool_clicks_day ON tool_clicks(day, tool_id)"
        ).run();
      } catch {
        // Ignore if index creation is unavailable on read replica / mock
      }
      indexEnsured = true;
    }

    // Single query scan: compute total_clicks_7d in JS and return top 60
    const res = await env.DB.prepare(
      "SELECT tool_id AS id, SUM(clicks) AS clicks FROM tool_clicks WHERE day >= ?1 GROUP BY tool_id ORDER BY clicks DESC"
    )
      .bind(sinceDate)
      .all();

    const rows = res?.results || [];
    let totalClicks = 0;
    const items = [];
    for (let i = 0; i < rows.length; i++) {
      const clicks = Number(rows[i].clicks || 0);
      totalClicks += clicks;
      if (items.length < 60) {
        items.push({ id: rows[i].id, clicks });
      }
    }

    const out = new Response(
      JSON.stringify({
        updated_at: new Date().toISOString(),
        since: sinceDate,
        total_clicks_7d: totalClicks,
        items,
      }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600",
        },
      }
    );
    if (cache) {
      if (typeof context.waitUntil === "function") {
        context.waitUntil(cache.put(cacheKey, out.clone()));
      } else {
        await cache.put(cacheKey, out.clone());
      }
    }
    return out;
  } catch (err) {
    return Response.json(
      {
        updated_at: new Date().toISOString(),
        total_clicks_7d: 0,
        items: [],
        warning: String(err?.message || err),
      },
      { status: 200, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }
}
