/**
 * Cloudflare Pages Function: GET /api/search
 * Zero-auth, CORS-enabled AI Tool Discovery API for AI Agents, LLM Tool Use, and Frontend Search.
 * Uses stateless shared search core (`searchEdgeCatalog`) + Edge `caches.default` (s-maxage=300).
 */

import {
  ensureRuntimeIndex,
  isDomestic,
  searchEdgeCatalog,
} from "../../edge-lib/catalog-runtime.js";
import { SITE_CONFIG } from "../../edge-lib/site-config.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const rawQ = (url.searchParams.get("q") || "").trim().slice(0, 80);
  const category = (url.searchParams.get("category") || "").trim();
  const region = (url.searchParams.get("region") || "all").trim().toLowerCase();
  const pricing = (url.searchParams.get("pricing") || "").trim();
  const rawLimit = parseInt(url.searchParams.get("limit") || "20", 10);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, rawLimit)) : 20;

  const originBase = `${url.protocol}//${url.host}`;
  const cache = globalThis.caches?.default;
  const canonicalCacheUrl = new URL("/api/search", originBase);
  canonicalCacheUrl.searchParams.set("q", rawQ.toLowerCase());
  canonicalCacheUrl.searchParams.set("category", category);
  canonicalCacheUrl.searchParams.set("region", region);
  canonicalCacheUrl.searchParams.set("pricing", pricing);
  canonicalCacheUrl.searchParams.set("limit", String(limit));
  const cacheKey = new Request(canonicalCacheUrl.toString(), { method: "GET" });

  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  let index;
  try {
    index = await ensureRuntimeIndex(request, env);
  } catch (err) {
    return Response.json(
      { error: "catalog_unavailable", detail: String(err?.message || err) },
      { status: 502, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  const { totalMatches, items } = searchEdgeCatalog(index, {
    q: rawQ,
    category,
    region,
    pricing,
    limit,
  });

  const slice = items.map((it) => ({
    id: it.id,
    slug: it.slug,
    name: it.name,
    url: it.url,
    domain: it.domain,
    category: it.category || "其他工具",
    pricing: it.pricing || "免费额度",
    access_mode: it.access_mode || (isDomestic(it) ? "cn_native" : "overseas_direct"),
    description: it.description,
    consensus_sources_count: typeof it.sources_count === "number" ? it.sources_count : (it.sources || []).length,
    detail_url: `${originBase}/tool/${it.slug}/`,
  }));

  const out = new Response(
    JSON.stringify({
      site: SITE_CONFIG.brandName,
      site_url: `${originBase}/`,
      mcp_endpoint: `${originBase}/api/mcp`,
      openapi_spec: `${originBase}/openapi.json`,
      query: { q: rawQ, category: category || "all", region, pricing: pricing || "all", limit },
      total_catalog_size: index.items.length,
      total_matches: totalMatches,
      returned: slice.length,
      items: slice,
    }),
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=120, s-maxage=300, stale-while-revalidate=600",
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
}
