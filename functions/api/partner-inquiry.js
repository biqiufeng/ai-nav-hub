/**
 * Cloudflare Pages Function: /api/partner-inquiry
 * Private B2B sponsorship, fast-track review, white-label deployment, and MCP Pro inquiry intake.
 *
 * Security invariants:
 * - POST: Honeypot anti-spam (`website_hp`), strict input validation, per-IP daily D1 rate limit (5/day).
 * - GET: Strictly private — returns 401 Unauthorized unless `X-Admin-Token` matches `env.ADMIN_TOKEN`.
 */

import { isAuthorizedAdmin, sha256Short, todayCstDate } from "../../edge-lib/catalog-runtime.js";

const VALID_TYPES = new Set([
  "fast_track",
  "geo_mcp",
  "featured_slot",
  "affiliate_cps",
  "review_mcp",
  "white_label",
  "deep_review",
  "whitelabel",
  "mcp_pro",
  "other",
]);

const VALID_INQUIRY_STATUSES = new Set(["new", "contacted", "closed"]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, X-Admin-Token",
};

let tableEnsured = false;

async function ensurePartnerTable(db) {
  if (tableEnsured) return;
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS partner_inquiries (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, contact TEXT NOT NULL, type TEXT NOT NULL, url TEXT DEFAULT '', message TEXT NOT NULL, ip_hash TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL)"
    )
    .run();
  tableEnsured = true;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet({ request, env }) {
  // P0 Security Gate: never expose private B2B leads publicly
  if (!(await isAuthorizedAdmin(request, env))) {
    return Response.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  if (!env?.DB) {
    return Response.json(
      { ok: true, count: 0, inquiries: [] },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  try {
    await ensurePartnerTable(env.DB);
    const [listRes, cntRes] = await Promise.all([
      env.DB.prepare(
        "SELECT id, name, contact, type, url, message, status, created_at FROM partner_inquiries ORDER BY id DESC LIMIT 50"
      ).all(),
      env.DB.prepare("SELECT COUNT(*) AS cnt FROM partner_inquiries").first(),
    ]);
    return Response.json(
      {
        ok: true,
        count: Number(cntRes?.cnt || 0),
        inquiries: listRes?.results || [],
      },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: String(err?.message || err), inquiries: [] },
      { status: 500, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }
}

export async function onRequestPatch({ request, env }) {
  // P0 Security Gate: require valid X-Admin-Token before updating B2B inquiry status
  if (!(await isAuthorizedAdmin(request, env))) {
    return Response.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  if (!env?.DB) {
    return Response.json(
      { ok: false, error: "D1 数据库未绑定" },
      { status: 503, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: "请求体须为有效 JSON" },
      { status: 400, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  const id = Number(body?.id);
  const nextStatus = String(body?.status || "").trim().toLowerCase();
  if (!Number.isInteger(id) || id <= 0 || !VALID_INQUIRY_STATUSES.has(nextStatus)) {
    return Response.json(
      { ok: false, error: "参数无效（需要合法 id 与 status: new|contacted|closed）" },
      { status: 400, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  try {
    await ensurePartnerTable(env.DB);
    const res = await env.DB.prepare("UPDATE partner_inquiries SET status = ?1 WHERE id = ?2")
      .bind(nextStatus, id)
      .run();
    if (!res?.meta?.changes) {
      return Response.json(
        { ok: false, error: "未找到该合作意向记录" },
        { status: 404, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }
    return Response.json(
      { ok: true, id, status: nextStatus, message: "已更新合作意向跟进状态" },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: String(err?.message || err) },
      { status: 500, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }
}

export async function onRequestPost({ request, env }) {
  const ct = (request.headers.get("content-type") || "").toLowerCase();
  const isFormPost = ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data");

  const len = Number(request.headers.get("content-length") || 0);
  if (len > 16384) {
    return Response.json({ ok: false, error: "提交内容过长" }, { status: 413, headers: CORS_HEADERS });
  }

  let data = {};
  try {
    if (isFormPost) {
      const fd = await request.formData();
      data = Object.fromEntries(fd.entries());
    } else {
      data = await request.json();
    }
  } catch {
    return Response.json({ ok: false, error: "请求格式无效" }, { status: 400, headers: CORS_HEADERS });
  }

  // Honeypot anti-spam trap
  if (String(data.website_hp || "").trim() !== "") {
    return Response.json(
      { ok: true, message: "已收到您的合作意向，我们将尽快与您联系！" },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  const name = String(data.name || "").replace(/[\r\n]+/g, " ").trim().slice(0, 80);
  const contact = String(data.contact || "").replace(/[\r\n]+/g, " ").trim().slice(0, 100);
  const rawType = String(data.type || "other").trim().toLowerCase();
  const type = VALID_TYPES.has(rawType) ? rawType : "other";
  const rawUrl = String(data.url || "").trim().slice(0, 300);
  const message = String(data.message || "").trim().slice(0, 600);

  if (!name || name.length < 2) {
    return Response.json(
      { ok: false, error: "请填写产品、公司或您的称呼（至少 2 个字符）。" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (!contact || contact.length < 4) {
    return Response.json(
      { ok: false, error: "请填写有效的联系邮箱或微信号（至少 4 个字符）。" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  let cleanUrl = "";
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("protocol");
      }
      if (!parsed.hostname.includes(".") || parsed.hostname === "localhost") {
        throw new Error("hostname");
      }
      cleanUrl = parsed.toString();
    } catch {
      return Response.json(
        { ok: false, error: "官网链接格式无效，请输入以 https:// 开头的有效地址或留空。" },
        { status: 400, headers: CORS_HEADERS }
      );
    }
  }

  if (!message || message.length < 4) {
    return Response.json(
      { ok: false, error: "请简述合作方向、期望周期或需求说明（至少 4 个字）。" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (!env?.DB) {
    return Response.json(
      { ok: false, error: "合作登记服务暂未就绪，请稍后重试。" },
      { status: 503, headers: CORS_HEADERS }
    );
  }

  const ip = request.headers.get("cf-connecting-ip") || "0.0.0.0";
  const day = todayCstDate();
  const ipHash = await sha256Short(`inq:${day}:${ip}`);

  try {
    await ensurePartnerTable(env.DB);

    const rateCheck = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM partner_inquiries WHERE ip_hash = ?1 AND day = ?2"
    )
      .bind(ipHash, day)
      .first();

    if (Number(rateCheck?.cnt || 0) >= 5) {
      return Response.json(
        { ok: false, error: "今日合作意向提交次数已达上限，请明日再试。" },
        { status: 429, headers: CORS_HEADERS }
      );
    }

    const createdAt = new Date().toISOString();
    const ins = await env.DB.prepare(
      "INSERT INTO partner_inquiries (name, contact, type, url, message, ip_hash, day, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'new', ?8)"
    )
      .bind(name, contact, type, cleanUrl, message, ipHash, day, createdAt)
      .run();

    return Response.json(
      {
        ok: true,
        id: ins?.meta?.last_row_id || null,
        message: "已收到您的私密合作意向，我们将在 24 小时内通过您留下的联系方式回复！",
      },
      { status: 200, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: `提交失败，请稍后重试（${String(err?.message || "db_error")}）` },
      { status: 500, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }
}
