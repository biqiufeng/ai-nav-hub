/**
 * Cloudflare Pages Function: /api/submit
 * - POST /api/submit: Zero-login AI tool submission directly into Cloudflare D1 with honeypot spam guard,
 *   per-IP rate limit, optional submitter contact (email/WeChat), and automatic backlink badge detection.
 * - GET /api/submit: Protected admin endpoint requiring valid `X-Admin-Token` header matching `env.ADMIN_TOKEN`
 *   (fails closed with 401 Unauthorized to prevent public PII disclosure). Supports optional `?status=approved|pending|rejected`.
 * - PATCH /api/submit: Protected admin review endpoint (`approve` / `reject` / `pending` for submissions,
 *   `resolve` for broken reports, `sync` to trigger immediate catalog rebuild when `env.GH_DISPATCH_TOKEN` is set).
 */

import { isAuthorizedAdmin, sha256Short, todayCstDate } from "../../edge-lib/catalog-runtime.js";
import { SITE_CONFIG } from "../../edge-lib/site-config.js";

const VALID_CATEGORIES = new Set([
  "对话写作",
  "编程开发",
  "图像设计",
  "视频音频",
  "办公效率",
  "Agent与自动化",
  "学习知识库",
  "新品速递",
  "其他工具",
]);

const VALID_STATUS_FILTERS = new Set(["pending", "approved", "rejected"]);
const ACTION_TO_STATUS = {
  approve: "approved",
  reject: "rejected",
  pending: "pending",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, X-Admin-Token",
};

const DEFAULT_GH_REPO = "biqiufeng/ai-nav-hub";
const DEFAULT_GH_WORKFLOW = "scheduled-cloudflare-deploy.yml";

async function triggerCatalogSyncWorkflow(env) {
  const token = String(env?.GH_DISPATCH_TOKEN || "").trim();
  if (!token) return { configured: false, triggered: false };
  const repo = String(env?.GH_DISPATCH_REPO || DEFAULT_GH_REPO).trim();
  const workflow = String(env?.GH_DISPATCH_WORKFLOW || DEFAULT_GH_WORKFLOW).trim();
  const ref = String(env?.GH_DISPATCH_REF || "main").trim();
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "AI-Nav-Hub-Ops/1.0",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref, inputs: { mode: "hotlist" } }),
        signal: AbortSignal.timeout(4000),
      }
    );
    return { configured: true, triggered: res.status === 204 || res.ok, status: res.status };
  } catch (err) {
    return { configured: true, triggered: false, error: String(err?.message || err) };
  }
}

const PRIVATE_HOST_RE =
  /^(?:localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?|.*\.(?:local|internal|localhost))$/i;

// Reject obvious non-AI bulk-submitted spam sites (game cheats, media rippers, non-AI calculators/utilities)
const NON_AI_SPAM_RE =
  /\b(?:gta\s*(?:v|5|6)?\s*cheats?|cheat\s*codes?|bah\s+calculators?|housing\s+allowance\s+calculators?|printable\s+(?:lined|graph|dot)\s+paper|multiplication\s+chart|color\s*invert(?:er)?|negative\s+photo\s+converter|stories\s*download(?:er)?|instagram\s+story\s+saver|reels\s+hd\s+mp4\s+downloader|soundcloud\s+(?:track|playlist|mp3|downloader)|tiktok\s+(?:video\s+)?downloader|mp3\s+downloader)\b/i;

function isSafeExternalHostname(hostname) {
  const h = String(hostname || "").trim().toLowerCase();
  if (!h || !h.includes(".")) return false;
  if (PRIVATE_HOST_RE.test(h)) return false;
  return true;
}

async function detectBacklinkBadge(targetUrl, originBase, currentHost) {
  try {
    const parsed = new URL(targetUrl);
    if (!isSafeExternalHostname(parsed.hostname)) return false;
  } catch {
    return false;
  }
  const markers = [
    currentHost,
    ...(SITE_CONFIG.legacyHosts || []),
    SITE_CONFIG.brandName,
    SITE_CONFIG.brandEn,
  ].filter(Boolean);
  const hasMarker = (text) => markers.some((m) => text.includes(m));
  try {
    const res = await fetch(targetUrl, {
      headers: {
        "User-Agent": `Mozilla/5.0 (compatible; AI-Nav-Hub-BadgeVerifier/1.0; +${originBase}/)`,
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return false;
    const reader = res.body?.getReader();
    if (!reader) return false;
    const decoder = new TextDecoder();
    let scanned = 0;
    let snippet = "";
    while (scanned < 131072) {
      const { done, value } = await reader.read();
      if (done) break;
      scanned += value.byteLength;
      snippet += decoder.decode(value, { stream: true });
      if (hasMarker(snippet)) {
        await reader.cancel().catch(() => {});
        return true;
      }
    }
    return hasMarker(snippet);
  } catch {
    return false;
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet({ request, env }) {
  // P0 Security Gate: never expose D1 submission records / founder contact PII publicly
  if (!(await isAuthorizedAdmin(request, env))) {
    return Response.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  const autoPublishEnabled = Boolean(String(env?.GH_DISPATCH_TOKEN || "").trim());

  if (!env?.DB) {
    return Response.json(
      {
        ok: true,
        pending_count: 0,
        approved_count: 0,
        rejected_count: 0,
        broken_count: 0,
        auto_publish_enabled: autoPublishEnabled,
        submissions: [],
        reports: [],
      },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  const reqUrl = new URL(request.url);
  const rawStatus = (reqUrl.searchParams.get("status") || "").trim().toLowerCase();
  const statusFilter = VALID_STATUS_FILTERS.has(rawStatus) ? rawStatus : "";

  try {
    let subRes;
    const selectColsWithContact =
      "SELECT id, name, url, domain, category, description, contact, has_badge, status, created_at FROM tool_submissions";
    const selectColsLegacy =
      "SELECT id, name, url, domain, category, description, has_badge, status, created_at FROM tool_submissions";
    const whereClause = statusFilter ? " WHERE status = ?1" : "";
    const orderLimit = statusFilter
      ? " ORDER BY has_badge DESC, id DESC LIMIT 500"
      : " ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, has_badge DESC, id DESC LIMIT 100";

    const runSubQuery = async (prefix) => {
      const stmt = env.DB.prepare(`${prefix}${whereClause}${orderLimit}`);
      return statusFilter ? stmt.bind(statusFilter).all() : stmt.all();
    };

    try {
      subRes = await runSubQuery(selectColsWithContact);
    } catch {
      subRes = await runSubQuery(selectColsLegacy);
    }

    const [repRes, statusCountsRes, cntRep] = await Promise.all([
      env.DB.prepare(
        "SELECT id, tool_id, tool_name, url, reason, created_at FROM broken_reports ORDER BY id DESC LIMIT 50"
      ).all(),
      env.DB.prepare("SELECT status, COUNT(*) AS cnt FROM tool_submissions GROUP BY status").all(),
      env.DB.prepare("SELECT COUNT(*) AS cnt FROM broken_reports").first(),
    ]);

    const countsByStatus = { pending: 0, approved: 0, rejected: 0 };
    for (const row of statusCountsRes?.results || []) {
      const key = String(row?.status || "").toLowerCase();
      if (key in countsByStatus) countsByStatus[key] = Number(row?.cnt || 0);
    }

    return Response.json(
      {
        ok: true,
        pending_count: countsByStatus.pending,
        approved_count: countsByStatus.approved,
        rejected_count: countsByStatus.rejected,
        broken_count: Number(cntRep?.cnt || 0),
        auto_publish_enabled: autoPublishEnabled,
        submissions: subRes?.results || [],
        reports: repRes?.results || [],
      },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: String(err?.message || err), submissions: [], reports: [] },
      { status: 500, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }
}

export async function onRequestPatch({ request, env }) {
  // P0 Security Gate: require valid X-Admin-Token before mutating D1 queue or triggering rebuild
  if (!(await isAuthorizedAdmin(request, env))) {
    return Response.json(
      { ok: false, error: "Unauthorized" },
      { status: 401, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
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

  const target = String(body?.target || "submission").trim().toLowerCase();
  const action = String(body?.action || "").trim().toLowerCase();

  if (target === "sync") {
    const dispatch = await triggerCatalogSyncWorkflow(env);
    if (!dispatch.configured) {
      return Response.json(
        {
          ok: true,
          triggered: false,
          configured: false,
          message: "未配置 GH_DISPATCH_TOKEN：已收录工具将在每日 04:00 自动同步上线，也可前往 GitHub Actions 手动运行同步。",
        },
        { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }
    return Response.json(
      {
        ok: dispatch.triggered,
        triggered: dispatch.triggered,
        configured: true,
        message: dispatch.triggered
          ? "已触发全站动态同步构建，约 1 分钟后自动生效上线！"
          : `触发同步失败（HTTP ${dispatch.status || "err"}），请稍后重试。`,
      },
      { status: dispatch.triggered ? 200 : 502, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  if (!env?.DB) {
    return Response.json(
      { ok: false, error: "D1 数据库未绑定" },
      { status: 503, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json(
      { ok: false, error: "缺少有效的记录 ID" },
      { status: 400, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    );
  }

  try {
    if (target === "report") {
      if (action !== "resolve" && action !== "dismiss") {
        return Response.json(
          { ok: false, error: "死链反馈仅支持 resolve 操作" },
          { status: 400, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
        );
      }
      const res = await env.DB.prepare("DELETE FROM broken_reports WHERE id = ?1").bind(id).run();
      if (!res?.meta?.changes) {
        return Response.json(
          { ok: false, error: "未找到该失效反馈记录" },
          { status: 404, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
        );
      }
      return Response.json(
        { ok: true, target: "report", id, resolved: true, message: "已标记该死链反馈为已处理" },
        { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }

    if (target !== "submission") {
      return Response.json(
        { ok: false, error: "不支持的操作目标" },
        { status: 400, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }

    if (action === "update_category") {
      const nextCategory = String(body?.category || "").trim();
      if (!VALID_CATEGORIES.has(nextCategory)) {
        return Response.json(
          { ok: false, error: "请选择有效的标准分类" },
          { status: 400, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
        );
      }

      const existing = await env.DB.prepare("SELECT id, name, category, status FROM tool_submissions WHERE id = ?1")
        .bind(id)
        .first();
      if (!existing) {
        return Response.json(
          { ok: false, error: "未找到该工具提交记录" },
          { status: 404, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
        );
      }

      const prevCategory = String(existing.category || "");
      await env.DB.prepare("UPDATE tool_submissions SET category = ?1 WHERE id = ?2")
        .bind(nextCategory, id)
        .run();

      const isApproved = String(existing.status || "").toLowerCase() === "approved";
      const categoryChanged = prevCategory !== nextCategory;
      const shouldAutoTrigger = isApproved && categoryChanged && body?.trigger_sync !== false;
      const dispatch = shouldAutoTrigger
        ? await triggerCatalogSyncWorkflow(env)
        : { configured: Boolean(String(env?.GH_DISPATCH_TOKEN || "").trim()), triggered: false };

      let message = `已将「${existing.name}」归类调整为「${nextCategory}」`;
      if (isApproved && categoryChanged) {
        message += dispatch.triggered
          ? "，并已自动触发全站同步构建（约 1 分钟上线）！"
          : "（每日 04:00 自动同步生效，或点击「手动触发同步」立即发布）。";
      } else {
        message += "。";
      }

      return Response.json(
        {
          ok: true,
          target: "submission",
          id,
          name: existing.name,
          prev_category: prevCategory,
          category: nextCategory,
          status: existing.status,
          publish_triggered: Boolean(dispatch.triggered),
          auto_publish_enabled: Boolean(dispatch.configured),
          message,
        },
        { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }

    const nextStatus = ACTION_TO_STATUS[action];
    if (!nextStatus) {
      return Response.json(
        { ok: false, error: "不支持的审核操作（仅允许 approve / reject / pending / update_category）" },
        { status: 400, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }

    const existing = await env.DB.prepare("SELECT id, name, status FROM tool_submissions WHERE id = ?1")
      .bind(id)
      .first();
    if (!existing) {
      return Response.json(
        { ok: false, error: "未找到该工具提交记录" },
        { status: 404, headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
      );
    }

    const prevStatus = String(existing.status || "pending");
    await env.DB.prepare("UPDATE tool_submissions SET status = ?1 WHERE id = ?2")
      .bind(nextStatus, id)
      .run();

    const catalogChanged = prevStatus !== nextStatus && (prevStatus === "approved" || nextStatus === "approved");
    const shouldAutoTrigger = catalogChanged && body?.trigger_sync !== false;
    const dispatch = shouldAutoTrigger
      ? await triggerCatalogSyncWorkflow(env)
      : { configured: Boolean(String(env?.GH_DISPATCH_TOKEN || "").trim()), triggered: false };

    let message = "";
    if (nextStatus === "approved") {
      message = dispatch.triggered
        ? `已收录「${existing.name}」，并已自动触发全站同步构建（约 1 分钟上线）！`
        : `已收录「${existing.name}」并纳入动态维护队列（每日 04:00 自动同步，或点击「同步上线」立即发布）。`;
    } else if (nextStatus === "rejected") {
      message =
        prevStatus === "approved"
          ? `已将「${existing.name}」移出收录列表并标记忽略。`
          : `已忽略「${existing.name}」的收录申请。`;
    } else {
      message = `已将「${existing.name}」撤回至待审核队列。`;
    }

    return Response.json(
      {
        ok: true,
        target: "submission",
        id,
        name: existing.name,
        prev_status: prevStatus,
        status: nextStatus,
        publish_triggered: Boolean(dispatch.triggered),
        auto_publish_enabled: Boolean(dispatch.configured),
        message,
      },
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

  // Honeypot anti-spam trap (hidden from screen readers & keyboard users)
  if (String(data.website_hp || "").trim() !== "") {
    return Response.json({ ok: true, message: "已收到提交，感谢推荐！" }, { status: 200, headers: CORS_HEADERS });
  }

  const name = String(data.name || "").trim().slice(0, 60);
  const rawUrl = String(data.url || "").trim().slice(0, 300);
  const rawCat = String(data.category || "对话写作").trim();
  const category = VALID_CATEGORIES.has(rawCat) ? rawCat : "其他工具";
  const description = String(data.description || "").trim().slice(0, 240);
  const contact = String(data.contact || "").replace(/[\r\n]+/g, " ").trim().slice(0, 80);

  if (!name || name.length < 2) {
    return Response.json({ ok: false, error: "请填写有效的 AI 工具名称（至少 2 个字符）。" }, { status: 400, headers: CORS_HEADERS });
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("protocol");
    }
    if (!isSafeExternalHostname(parsedUrl.hostname)) {
      throw new Error("hostname");
    }
  } catch {
    return Response.json({ ok: false, error: "请输入以 https:// 开头的有效工具官网地址。" }, { status: 400, headers: CORS_HEADERS });
  }

  if (!description || description.length < 6) {
    return Response.json({ ok: false, error: "请填写至少 6 个字的核心亮点与功能说明。" }, { status: 400, headers: CORS_HEADERS });
  }

  const cleanDomain = parsedUrl.hostname.toLowerCase().replace(/^www\./, "");
  const cleanUrl = parsedUrl.toString();

  if (NON_AI_SPAM_RE.test(`${name} ${cleanDomain} ${description}`)) {
    return Response.json(
      { ok: false, error: "本站仅收录 AI 工具、大模型应用、Agent 与开发者基础设施，暂不收录非 AI 通用小工具、下载器或游戏作弊码站。" },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (!env?.DB) {
    return Response.json({ ok: false, error: "存储服务暂未就绪，请稍后重试。" }, { status: 503, headers: CORS_HEADERS });
  }

  const ip = request.headers.get("cf-connecting-ip") || "0.0.0.0";
  const day = todayCstDate();
  const ipHash = await sha256Short(`sub:${day}:${ip}`);

  const rateCheck = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM tool_submissions WHERE ip_hash = ?1"
  )
    .bind(ipHash)
    .first();
  if (Number(rateCheck?.cnt || 0) >= 3) {
    return Response.json(
      { ok: false, error: "今日提交次数已达上限（每日最多 3 款），请明日再试。" },
      { status: 429, headers: CORS_HEADERS }
    );
  }

  const dupCheck = await env.DB.prepare(
    "SELECT id, has_badge FROM tool_submissions WHERE domain = ?1 LIMIT 1"
  )
    .bind(cleanDomain)
    .first();

  const reqUrl = new URL(request.url);
  const originBase = `${reqUrl.protocol}//${reqUrl.host}`;
  const hasBadge = (await detectBacklinkBadge(cleanUrl, originBase, reqUrl.hostname)) ? 1 : 0;
  const createdAt = new Date().toISOString();

  if (dupCheck?.id) {
    if (hasBadge && !dupCheck.has_badge) {
      await env.DB.prepare("UPDATE tool_submissions SET has_badge = 1 WHERE id = ?1").bind(dupCheck.id).run();
    }
    if (contact) {
      try {
        await env.DB.prepare("UPDATE tool_submissions SET contact = ?1 WHERE id = ?2 AND (contact IS NULL OR contact = '')")
          .bind(contact, dupCheck.id)
          .run();
      } catch {
        // Ignore if legacy schema lacks contact column
      }
    }
    return Response.json(
      {
        ok: true,
        duplicate: true,
        has_badge: Boolean(hasBadge || dupCheck.has_badge),
        message: hasBadge
          ? "已检测到贵站友链徽章，该工具已在优先审核队列置顶！"
          : "该域名已在待审收录队列中，无需重复提交。",
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  let ins;
  try {
    ins = await env.DB.prepare(
      "INSERT INTO tool_submissions (name, url, domain, category, description, contact, has_badge, status, ip_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?9)"
    )
      .bind(name, cleanUrl, cleanDomain, category, description, contact, hasBadge, ipHash, createdAt)
      .run();
  } catch (err) {
    const msg = String(err?.message || "");
    if (msg.includes("no such column") || msg.includes("has no column")) {
      try {
        await env.DB.prepare("ALTER TABLE tool_submissions ADD COLUMN contact TEXT DEFAULT ''").run();
        ins = await env.DB.prepare(
          "INSERT INTO tool_submissions (name, url, domain, category, description, contact, has_badge, status, ip_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?9)"
        )
          .bind(name, cleanUrl, cleanDomain, category, description, contact, hasBadge, ipHash, createdAt)
          .run();
      } catch {
        ins = await env.DB.prepare(
          "INSERT INTO tool_submissions (name, url, domain, category, description, has_badge, status, ip_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7, ?8)"
        )
          .bind(name, cleanUrl, cleanDomain, category, description, hasBadge, ipHash, createdAt)
          .run();
      }
    } else {
      throw err;
    }
  }

  if (isFormPost) {
    return Response.redirect(`${new URL(request.url).origin}/?submitted=1`, 303);
  }

  return Response.json(
    {
      ok: true,
      id: ins?.meta?.last_row_id || null,
      has_badge: Boolean(hasBadge),
      message: hasBadge
        ? "提交成功！已自动检测到贵站嵌入友链徽章，已为您置顶优先收录审核！"
        : "提交成功！已进入站长收录审核队列，无需跳转登录 GitHub。",
    },
    { status: 200, headers: CORS_HEADERS }
  );
}
