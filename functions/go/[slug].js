/**
 * Cloudflare Pages Function: GET /go/:slug
 * Strict whitelist disclosed outbound partner redirector (<0.5 ms CPU, zero catalog.json load).
 *
 * Security & Compliance invariants:
 * - Lookup ONLY against static whitelist edge-lib/affiliate-map.js (NEVER an open redirect).
 * - Unknown / disabled slug -> 404 Not Found with X-Robots-Tag: noindex, nofollow.
 * - Valid enabled slug -> 302 Temporary Redirect with X-Robots-Tag: noindex, nofollow,
 *   Cache-Control: private, no-store, Referrer-Policy: no-referrer-when-downgrade.
 * - Non-blocking D1 attribution logging via context.waitUntil() (graceful no-op when env.DB unset).
 */

import { resolveAffiliateTarget } from "../../edge-lib/affiliate-map.js";

const BOT_UA_RE =
  /bot|spider|crawler|headless|webdriver|phantom|playwright|puppeteer|selenium|curl|wget|python|node-fetch|axios|undici|go-http-client|okhttp|apache-httpclient|java\/|libwww|scrapy|lighthouse|bingpreview|preview|checker|monitor|uptime|facebookexternalhit|whatsapp|slackbot|telegrambot|discordbot|ahrefs|semrush|mj12bot|dotbot|petalbot|yandex|gptbot|claudebot|perplexity|amazonbot|meta-externalagent|deepseekbot|applebot|duckassistbot|mistralai-user/i;
const PREFETCH_RE = /prefetch|prerender|preview/i;
const SAFE_PATH_RE = /^\/[a-z0-9/_\-.]{0,79}$/i;

function isLikelyNonHumanOrPrefetch(request) {
  if (request.method && request.method.toUpperCase() !== "GET") return true;
  const ua = (request.headers.get("user-agent") || "").slice(0, 160);
  if (!ua || BOT_UA_RE.test(ua)) return true;

  for (const h of ["sec-purpose", "purpose", "x-purpose", "x-moz"]) {
    const v = request.headers.get(h) || "";
    if (v && PREFETCH_RE.test(v)) return true;
  }

  const fetchMode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (fetchMode && fetchMode !== "navigate") return true;

  const fetchDest = (request.headers.get("sec-fetch-dest") || "").toLowerCase();
  if (fetchDest && fetchDest !== "document") return true;

  // Require real browser document navigation headers (Sec-Fetch-Mode: navigate + Sec-Fetch-Dest: document)
  // OR a same-origin Referer (covers legacy WebViews lacking Sec-Fetch-*).
  // Crawlers with spoofed browser UA following static ?src= links omit both and are excluded from D1 telemetry.
  const hasBrowserNavHeaders = fetchMode === "navigate" && fetchDest === "document";
  let hasSameOriginReferer = false;
  const referer = (request.headers.get("referer") || "").trim();
  if (referer) {
    try {
      const reqUrl = new URL(request.url);
      const refUrl = new URL(referer);
      hasSameOriginReferer = refUrl.host === reqUrl.host;
    } catch {}
  }
  if (!hasBrowserNavHeaders && !hasSameOriginReferer) return true;

  return false;
}

function todayCstDate() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function sanitizeSourcePath(request) {
  const reqUrl = new URL(request.url);
  const explicit = (reqUrl.searchParams.get("src") || "").trim().slice(0, 80);
  if (explicit && SAFE_PATH_RE.test(explicit)) return explicit;

  const referer = request.headers.get("referer") || "";
  if (referer) {
    try {
      const refUrl = new URL(referer);
      if (refUrl.host === reqUrl.host) {
        const p = refUrl.pathname.slice(0, 80);
        if (SAFE_PATH_RE.test(p)) return p;
      }
    } catch {}
  }
  return "(direct)";
}

let goTableEnsured = false;

async function logGoClick(db, slug, sourcePath, day) {
  try {
    if (!goTableEnsured) {
      await db
        .prepare(
          "CREATE TABLE IF NOT EXISTS go_clicks (slug TEXT NOT NULL, source_path TEXT NOT NULL, channel TEXT NOT NULL, day TEXT NOT NULL, clicks INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (slug, source_path, channel, day))"
        )
        .run();
      goTableEnsured = true;
    }
    await db
      .prepare(
        "INSERT INTO go_clicks (slug, source_path, channel, day, clicks) VALUES (?1, ?2, 'go', ?3, 1) ON CONFLICT(slug, source_path, channel, day) DO UPDATE SET clicks = clicks + 1"
      )
      .bind(slug, sourcePath, day)
      .run();
  } catch {
    // Non-blocking attribution telemetry — never break redirect
  }
}

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const resolved = resolveAffiliateTarget(params?.slug);

  if (!resolved) {
    return new Response("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow",
        "Cache-Control": "private, no-store",
      },
    });
  }

  if (env?.DB && !isLikelyNonHumanOrPrefetch(request)) {
    const sourcePath = sanitizeSourcePath(request);
    const day = todayCstDate();
    const task = logGoClick(env.DB, resolved.slug, sourcePath, day);
    if (typeof context.waitUntil === "function") {
      context.waitUntil(task);
    } else {
      await task;
    }
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: resolved.url,
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer-when-downgrade",
    },
  });
}
