/**
 * Cloudflare Pages Function: POST /api/click
 * Receives deferred click telemetry (via fetchLater) and records daily deduplicated clicks in D1
 * using ONE atomic `env.DB.batch([...])` round-trip (replacing up to 16 sequential D1 queries),
 * optional sanitized `source` attribution path, and 1% probabilistic pruning of stale `click_dedup` rows.
 */

import { sha256Short, todayCstDate } from "../../edge-lib/catalog-runtime.js";

const ID_RE = /^[a-f0-9]{6,24}$/i;
const SAFE_SOURCE_RE = /^[a-z0-9/_\-.:]{1,80}$/i;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

let sourceTableEnsured = false;

function sanitizeSourcePath(raw) {
  const s = String(raw || "").trim().split("?")[0].split("#")[0].slice(0, 80);
  if (!s || !SAFE_SOURCE_RE.test(s)) return "";
  return s;
}

function cutoffCstDate(daysAgo) {
  return new Date(Date.now() + 8 * 3600 * 1000 - daysAgo * 86400 * 1000).toISOString().slice(0, 10);
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env?.DB) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  const len = Number(request.headers.get("content-length") || 0);
  if (len > 4096) {
    return new Response(null, { status: 413, headers: CORS_HEADERS });
  }

  let payload;
  try {
    const rawText = await request.text();
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    return new Response(null, { status: 400, headers: CORS_HEADERS });
  }

  const rawIds = Array.isArray(payload?.ids)
    ? payload.ids
    : payload?.id
      ? [payload.id]
      : [];
  const validIds = [
    ...new Set(rawIds.map((x) => String(x || "").trim().toLowerCase()).filter((x) => ID_RE.test(x))),
  ].slice(0, 8);

  if (validIds.length === 0) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  const ip = request.headers.get("cf-connecting-ip") || "0.0.0.0";
  const ua = (request.headers.get("user-agent") || "").slice(0, 64);
  if (/bot|spider|crawler|headless|curl|python/i.test(ua)) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  const day = todayCstDate();
  const sourcePath = sanitizeSourcePath(payload?.source);

  const work = (async () => {
    try {
      const dedupKeys = await Promise.all(
        validIds.map((tid) => sha256Short(`clk:${day}:${ip}:${tid}`))
      );

      const stmts = [];
      if (sourcePath && !sourceTableEnsured) {
        stmts.push(
          env.DB.prepare(
            "CREATE TABLE IF NOT EXISTS click_sources (source_path TEXT NOT NULL, day TEXT NOT NULL, clicks INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (source_path, day))"
          )
        );
        sourceTableEnsured = true;
      }

      for (let i = 0; i < validIds.length; i++) {
        const tid = validIds[i];
        const dedupKey = dedupKeys[i];
        // Pure SQLite atomic conditional upserts + dedup insert inside ONE D1 batch transaction
        stmts.push(
          env.DB.prepare(
            "INSERT INTO tool_clicks (tool_id, day, clicks) SELECT ?1, ?2, 1 WHERE NOT EXISTS (SELECT 1 FROM click_dedup WHERE dedup_key = ?3) ON CONFLICT(tool_id, day) DO UPDATE SET clicks = clicks + 1"
          ).bind(tid, day, dedupKey)
        );
        if (sourcePath) {
          stmts.push(
            env.DB.prepare(
              "INSERT INTO click_sources (source_path, day, clicks) SELECT ?1, ?2, 1 WHERE NOT EXISTS (SELECT 1 FROM click_dedup WHERE dedup_key = ?3) ON CONFLICT(source_path, day) DO UPDATE SET clicks = clicks + 1"
            ).bind(sourcePath, day, dedupKey)
          );
        }
        stmts.push(
          env.DB.prepare(
            "INSERT OR IGNORE INTO click_dedup (dedup_key, day) VALUES (?1, ?2)"
          ).bind(dedupKey, day)
        );
      }

      // Probabilistic 1% lightweight prune of click_dedup rows older than 14 days
      if (Math.random() < 0.01) {
        stmts.push(
          env.DB.prepare("DELETE FROM click_dedup WHERE day < ?1").bind(cutoffCstDate(14))
        );
      }

      await env.DB.batch(stmts);
    } catch {
      // Non-blocking telemetry write
    }
  })();

  if (typeof context.waitUntil === "function") {
    context.waitUntil(work);
  } else {
    await work;
  }

  return new Response(null, { status: 202, headers: CORS_HEADERS });
}
