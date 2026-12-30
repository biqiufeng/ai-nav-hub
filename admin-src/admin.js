import {
  initThemeToggle,
  initTopBarScrollHide,
  createToast,
  setRefreshBusy,
} from "../nav.js?v=13";

const SOURCE_URLS = {
  "ai-bot": "https://ai-bot.cn/",
  "aibase": "https://www.aibase.com/zh/tools",
  "yupi-ai": "https://ai.codefather.cn/",
  "ai-zhiku": "https://ai-zhiku.com/",
  "waytoagi": "https://www.waytoagi.com/zh",
  "baoboxs": "https://www.baoboxs.com/",
  "novatools": "https://www.novatools.cn/",
  "producthunt": "https://www.producthunt.com/",
  "futuretools": "https://www.futuretools.io/",
  "futurepedia": "https://www.futurepedia.io/",
  "hf-spaces": "https://huggingface.co/spaces",
  "awesome-mcp": "https://github.com/wong2/awesome-mcp-servers",
};

const PARTNER_TYPE_LABELS = {
  fast_track: "极速通道 + VS 页 (¥49)",
  geo_mcp: "GEO / MCP 认证包 (¥129)",
  featured_slot: "早鸟精选赞助位 (¥99/周)",
  affiliate_cps: "25% 推荐分成直签",
  review_mcp: "深度评测 / MCP",
  white_label: "私有化定制部署",
  deep_review: "深度评测",
  whitelabel: "私有化部署",
  mcp_pro: "MCP Pro",
  other: "其他合作",
};

const CHANNEL_LABELS = {
  home: "首页",
  tool: "SEO 工具页",
  vs: "SEO VS对比",
  category: "SEO 分类榜",
  scene: "SEO 场景页",
  daily_news: "早报/资讯",
  mcp: "GEO MCP",
  go: "/go/ 合作",
  other: "其他页面",
};

const VALID_CATEGORIES = [
  "对话写作",
  "编程开发",
  "图像设计",
  "视频音频",
  "办公效率",
  "Agent与自动化",
  "学习知识库",
  "新品速递",
  "其他工具",
];

const els = {
  topBar: document.getElementById("topBar"),
  themeToggle: document.getElementById("themeToggle"),
  themeToggleLabel: document.getElementById("themeToggleLabel"),
  lockOpsBtn: document.getElementById("lockOpsBtn"),
  refreshBtn: document.getElementById("refreshBtn"),
  adminSubtitle: document.getElementById("adminSubtitle"),
  kpiTotal: document.getElementById("kpiTotal"),
  kpiTotalHint: document.getElementById("kpiTotalHint"),
  kpiCoverage: document.getElementById("kpiCoverage"),
  kpiCoverageHint: document.getElementById("kpiCoverageHint"),
  kpiIcons: document.getElementById("kpiIcons"),
  kpiIconsHint: document.getElementById("kpiIconsHint"),
  kpiSync: document.getElementById("kpiSync"),
  kpiSchedule: document.getElementById("kpiSchedule"),
  sourcesTableBody: document.getElementById("sourcesTableBody"),
  catStatsHeading: document.getElementById("catStatsHeading"),
  categoryStats: document.getElementById("categoryStats"),
  d1SummaryDesc: document.getElementById("d1SummaryDesc"),
  d1FilterBar: document.getElementById("d1FilterBar"),
  triggerSyncBtn: document.getElementById("triggerSyncBtn"),
  triggerSyncLink: document.getElementById("triggerSyncLink"),
  d1SubmissionsBody: document.getElementById("d1SubmissionsBody"),
  partnerLeadsDesc: document.getElementById("partnerLeadsDesc"),
  partnerLeadsBody: document.getElementById("partnerLeadsBody"),
  analyticsPanel: document.getElementById("analyticsPanel"),
  analyticsDesc: document.getElementById("analyticsDesc"),
  analyticsSpinner: document.getElementById("analyticsSpinner"),
  analyticsDaysBar: document.getElementById("analyticsDaysBar"),
  statTodayClicks: document.getElementById("statTodayClicks"),
  statYesterdayHint: document.getElementById("statYesterdayHint"),
  statRangeClicks: document.getElementById("statRangeClicks"),
  statUniqueToolsHint: document.getElementById("statUniqueToolsHint"),
  statMcpCalls: document.getElementById("statMcpCalls"),
  statMcpHint: document.getElementById("statMcpHint"),
  statGoClicks: document.getElementById("statGoClicks"),
  statChannelHint: document.getElementById("statChannelHint"),
  analyticsDailyBars: document.getElementById("analyticsDailyBars"),
  analyticsTopToolsBody: document.getElementById("analyticsTopToolsBody"),
  analyticsSourcesBody: document.getElementById("analyticsSourcesBody"),
  toast: document.getElementById("toast"),
};

const showToast = createToast(els.toast);

const d1State = {
  filter: "all",
  analyticsDays: 14,
  analyticsReqSeq: 0,
  analytics: null,
  catalogById: new Map(),
  submissions: [],
  reports: [],
  inquiries: [],
  counts: { pending: 0, approved: 0, rejected: 0, broken: 0 },
  clicks7d: 0,
  autoPublishEnabled: false,
  unlocked: false,
  busyKeys: new Set(),
};

function formatDateTime(isoStr) {
  const dt = isoStr ? new Date(isoStr) : null;
  if (!dt || Number.isNaN(dt.getTime())) return isoStr || "未知";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(dt);
}

function renderSourcesTable(sources) {
  const frag = document.createDocumentFragment();
  for (const s of sources) {
    const tr = document.createElement("tr");

    const th = document.createElement("th");
    th.scope = "row";
    const srcUrl = SOURCE_URLS[s.id];
    if (srcUrl) {
      const a = document.createElement("a");
      a.className = "source-link";
      a.href = srcUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = s.name || s.id;
      th.appendChild(a);
    } else {
      th.textContent = s.name || s.id;
    }

    const tdRegion = document.createElement("td");
    tdRegion.textContent = s.region === "domestic" ? "国内主流" : "海外主流";

    const tdStatus = document.createElement("td");
    const pill = document.createElement("span");
    if (s.status === "ok") {
      pill.className = "status-pill status-pill--ok";
      pill.textContent = "正常";
    } else if (s.status === "ref_only") {
      pill.className = "status-pill status-pill--ref";
      pill.textContent = "友链参考";
    } else {
      pill.className = "status-pill status-pill--error";
      pill.textContent = s.status || "异常";
    }
    tdStatus.appendChild(pill);

    const tdCount = document.createElement("td");
    tdCount.textContent = typeof s.count === "number" ? `${s.count.toLocaleString("zh-CN")} 条` : "—";

    const tdElapsed = document.createElement("td");
    tdElapsed.textContent = typeof s.elapsed_s === "number" ? `${s.elapsed_s}s` : "—";

    const tdNote = document.createElement("td");
    tdNote.textContent = s.note || (s.status === "ok" ? "全量并发抓取完成" : "—");

    tr.append(th, tdRegion, tdStatus, tdCount, tdElapsed, tdNote);
    frag.appendChild(tr);
  }
  els.sourcesTableBody.replaceChildren(frag);
}

function renderSourcesErrorRow() {
  const tr = document.createElement("tr");
  const th = document.createElement("th");
  th.scope = "row";
  th.textContent = "加载失败";
  const td = document.createElement("td");
  td.colSpan = 5;
  td.textContent = "无法读取 catalog.json ";
  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = "btn-secondary admin-nav-btn";
  retryBtn.textContent = "重试";
  retryBtn.style.marginLeft = "8px";
  retryBtn.addEventListener("click", () => loadAdminData(true));
  td.appendChild(retryBtn);
  tr.append(th, td);
  els.sourcesTableBody.replaceChildren(tr);
}

function renderCategoryStats(byCategory, total) {
  const entries = Object.entries(byCategory || {}).sort((a, b) => b[1] - a[1]);
  els.catStatsHeading.textContent = `${entries.length} 大分类分布统计`;
  const frag = document.createDocumentFragment();
  const safeTotal = Math.max(total || 1, 1);

  for (const [cat, count] of entries) {
    const row = document.createElement("div");
    row.className = "cat-bar-row";

    const top = document.createElement("div");
    top.className = "cat-bar-row__top";
    const nameEl = document.createElement("span");
    nameEl.textContent = cat;
    const valEl = document.createElement("span");
    const pct = ((count / safeTotal) * 100).toFixed(1);
    valEl.textContent = `${count.toLocaleString("zh-CN")} (${pct}%)`;
    top.append(nameEl, valEl);

    const track = document.createElement("div");
    track.className = "cat-bar-row__track";
    const fill = document.createElement("div");
    fill.className = "cat-bar-row__fill";
    fill.style.setProperty("--bar-ratio", String(Math.max(0.02, count / safeTotal)));
    track.appendChild(fill);

    row.append(top, track);
    frag.appendChild(row);
  }

  els.categoryStats.replaceChildren(frag);
}

async function loadAdminData(showFeedback = false) {
  setRefreshBusy(els.refreshBtn, true, "刷新数据", "刷新中…");
  try {
    const res = await fetch(`../data/catalog.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const catalog = await res.json();
    d1State.catalogById.clear();
    for (const it of catalog.items || []) {
      if (it?.id) d1State.catalogById.set(it.id, it);
    }
    const stats = catalog.stats || {};
    const total = stats.total ?? (catalog.items?.length || 0);
    const domestic = stats.domestic ?? 0;
    const overseas = stats.overseas ?? 0;
    const withIcon = stats.with_icon ?? 0;
    const stripped = stats.placeholder_stripped ?? 0;
    const sources = Array.isArray(catalog.sources_summary) ? catalog.sources_summary : [];
    const activeSources = sources.filter((s) => s.status === "ok").length;

    els.adminSubtitle.textContent = `最近同步：${formatDateTime(catalog.generated_at)} · ${catalog.schedule || "每日 04:00 自动爬取更新"}`;
    els.kpiTotal.textContent = total.toLocaleString("zh-CN");
    els.kpiTotalHint.textContent = `已接入 ${activeSources} 个正常数据源`;
    els.kpiCoverage.textContent = `${domestic.toLocaleString("zh-CN")} / ${overseas.toLocaleString("zh-CN")}`;
    els.kpiCoverageHint.textContent = "国内主流覆盖 / 海外主流覆盖";
    const iconPct = total > 0 ? ((withIcon / total) * 100).toFixed(1) : "0.0";
    els.kpiIcons.textContent = `${withIcon.toLocaleString("zh-CN")} (${iconPct}%)`;
    els.kpiIconsHint.textContent = `已自动过滤 ${stripped} 个站内占位图`;
    els.kpiSync.textContent = formatDateTime(catalog.generated_at);
    els.kpiSchedule.textContent = catalog.schedule || "每日 04:00 自动爬取更新";

    renderSourcesTable(sources);
    renderCategoryStats(stats.by_category, total);
    loadD1OpsData();
    if (showFeedback) showToast("后台数据已刷新");
  } catch (err) {
    els.adminSubtitle.textContent = `数据加载失败（${err?.message || "未知错误"}）`;
    renderSourcesErrorRow();
    if (showFeedback) showToast("数据刷新失败，请稍后重试");
  } finally {
    setRefreshBusy(els.refreshBtn, false, "刷新数据", "刷新中…");
  }
}

const ADMIN_TOKEN_KEY = "admin_token";
let ephemeralAdminToken = "";

function extractOneTimeBootstrapToken() {
  try {
    if (location.hash && location.hash.includes("token=")) {
      const hashParams = new URLSearchParams(location.hash.replace(/^#/, ""));
      const hashToken = (hashParams.get("token") || "").trim();
      history.replaceState(null, "", location.pathname + location.search);
      if (hashToken) return hashToken;
    }
    const legacy = (sessionStorage.getItem(ADMIN_TOKEN_KEY) || "").trim();
    if (legacy) {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      return legacy;
    }
  } catch {}
  return "";
}

async function establishOpsSession(token) {
  const clean = String(token || "").trim();
  if (!clean) return { ok: false, status: 400 };
  try {
    const res = await fetch("../api/ops-session", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "X-Admin-Token": clean },
    });
    if (res.ok) {
      // Keep ephemeral memory fallback only for non-HTTPS local preview where Secure cookie isn't persisted
      ephemeralAdminToken = location.protocol === "https:" ? "" : clean;
      return { ok: true, status: res.status };
    }
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

function buildAdminFetchOpts(extra = {}) {
  const headers = { ...(extra.headers || {}) };
  if (ephemeralAdminToken) {
    headers["X-Admin-Token"] = ephemeralAdminToken;
  }
  return {
    credentials: "same-origin",
    cache: "no-store",
    ...extra,
    headers,
  };
}

function syncLockButton() {
  if (els.lockOpsBtn) {
    els.lockOpsBtn.hidden = !d1State.unlocked;
  }
}

async function handleLockOps() {
  ephemeralAdminToken = "";
  try {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {}
  try {
    await fetch("../api/ops-session", {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {}
  d1State.unlocked = false;
  syncLockButton();
  if (els.triggerSyncBtn) els.triggerSyncBtn.hidden = true;
  if (els.triggerSyncLink) els.triggerSyncLink.hidden = true;
  renderD1AuthGateRow(false);
  showToast("已退出并锁定运维后台");
}

function makeActionBtn(label, ariaLabel, variant, busyKey, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = variant ? `ops-btn ops-btn--${variant}` : "ops-btn";
  btn.textContent = label;
  btn.setAttribute("aria-label", ariaLabel);
  if (d1State.busyKeys.has(busyKey)) {
    btn.setAttribute("aria-disabled", "true");
  }
  btn.addEventListener("click", () => {
    if (btn.getAttribute("aria-disabled") === "true" || d1State.busyKeys.has(busyKey)) return;
    onClick(btn);
  });
  return btn;
}

function renderD1AuthGateRow(hadToken) {
  const tr = document.createElement("tr");
  const th = document.createElement("th");
  th.scope = "row";
  th.textContent = "需要鉴权";

  const td = document.createElement("td");
  td.colSpan = 6;

  const form = document.createElement("form");
  form.style.display = "flex";
  form.style.flexWrap = "wrap";
  form.style.alignItems = "center";
  form.style.gap = "8px";

  const label = document.createElement("label");
  label.htmlFor = "d1AdminTokenInput";
  label.textContent = hadToken
    ? "Token 无效或已过期，请重新输入运维 Token 解锁 D1 审核队列："
    : "输入运维 Token 解锁 D1 审核队列：";

  const input = document.createElement("input");
  input.id = "d1AdminTokenInput";
  input.type = "password";
  input.autocomplete = "off";
  input.placeholder = "输入 X-Admin-Token";
  input.style.padding = "6px 10px";
  input.style.borderRadius = "8px";
  input.style.border = "1px solid var(--border-strong)";
  input.style.background = "var(--bg)";
  input.style.color = "var(--text-primary)";
  input.style.font = "inherit";
  input.style.minWidth = "200px";

  const btn = document.createElement("button");
  btn.type = "submit";
  btn.className = "btn-secondary";
  btn.textContent = "解锁队列";

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) {
      input.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = "解锁中…";
    const sess = await establishOpsSession(val);
    btn.disabled = false;
    btn.textContent = "解锁队列";
    if (!sess.ok) {
      renderD1AuthGateRow(true);
      showToast("Token 无效，请核对后重试");
      return;
    }
    showToast("已解锁并自动保持 30 天免密登录");
    await loadD1OpsData();
  });

  form.append(label, input, btn);
  td.appendChild(form);
  tr.append(th, td);
  els.d1SubmissionsBody.replaceChildren(tr);

  if (els.partnerLeadsBody) {
    const ptr = document.createElement("tr");
    const pth = document.createElement("th");
    pth.scope = "row";
    pth.textContent = "已锁定";
    const ptd = document.createElement("td");
    ptd.colSpan = 5;
    ptd.textContent = "请在上方输入运维 Token 后自动加载商务合作线索。";
    ptr.append(pth, ptd);
    els.partnerLeadsBody.replaceChildren(ptr);
  }
  renderAnalyticsLocked();
}

function renderAnalyticsLocked() {
  if (els.analyticsDesc) {
    els.analyticsDesc.textContent = "请在下方 D1 队列中输入运维 Token 解锁，即可查看今日/近14日点击趋势、SEO 落地页来源与 GEO MCP 调用统计。";
  }
  if (els.statTodayClicks) els.statTodayClicks.textContent = "—";
  if (els.statYesterdayHint) els.statYesterdayHint.textContent = "已锁定";
  if (els.statRangeClicks) els.statRangeClicks.textContent = "—";
  if (els.statUniqueToolsHint) els.statUniqueToolsHint.textContent = "需要运维 Token";
  if (els.statMcpCalls) els.statMcpCalls.textContent = "—";
  if (els.statMcpHint) els.statMcpHint.textContent = "1/10 采样估算";
  if (els.statGoClicks) els.statGoClicks.textContent = "—";
  if (els.statChannelHint) els.statChannelHint.textContent = "SEO 子页占比 —";
  if (els.analyticsDailyBars) els.analyticsDailyBars.replaceChildren();
  for (const tbody of [els.analyticsTopToolsBody, els.analyticsSourcesBody]) {
    if (!tbody) continue;
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = "已锁定";
    const td = document.createElement("td");
    td.colSpan = 3;
    td.textContent = "解锁运维 Token 后自动加载 D1 点击与 GEO 统计。";
    tr.append(th, td);
    tbody.replaceChildren(tr);
  }
}

function renderAnalyticsPanel(data) {
  if (!data || !data.ok) return;
  const s = data.summary || {};
  const days = Number(data.days || d1State.analyticsDays || 14);
  const daily = Array.isArray(data.daily_clicks) ? data.daily_clicks : [];
  const topTools = Array.isArray(data.top_tools) ? data.top_tools : [];
  const channels = Array.isArray(data.channels) ? data.channels : [];
  const topSources = Array.isArray(data.top_sources) ? data.top_sources : [];
  const mcpByTool = Array.isArray(data.mcp_by_tool) ? data.mcp_by_tool : [];
  const goClicks = Array.isArray(data.go_clicks) ? data.go_clicks : [];

  const matchedTools = topTools.filter((t) => d1State.catalogById.has(t.id)).length;
  const orphanTools = topTools.length - matchedTools;
  const totalSourceClicks = channels.reduce((sum, c) => sum + Number(c.clicks || 0), 0);
  const seoSubpageClicks = channels
    .filter((c) => ["tool", "vs", "category", "scene", "daily_news"].includes(c.channel))
    .reduce((sum, c) => sum + Number(c.clicks || 0), 0);
  const seoPct = totalSourceClicks > 0 ? ((seoSubpageClicks / totalSourceClicks) * 100).toFixed(0) : "0";

  if (els.analyticsDesc) {
    const orphanNote = orphanTools > 0 ? `（含 ${orphanTools} 个历史/已清洗 ID）` : "";
    els.analyticsDesc.textContent = `统计口径：近 ${days} 日（截至 ${data.today || "今日"} CST） · 活跃点击工具 ${topTools.length} 款${orphanNote} · 来源归因已按 IP+日期原子去重。`;
  }
  if (els.statTodayClicks) els.statTodayClicks.textContent = Number(s.today_clicks || 0).toLocaleString("zh-CN");
  if (els.statYesterdayHint) els.statYesterdayHint.textContent = `昨日 ${Number(s.yesterday_clicks || 0).toLocaleString("zh-CN")} 次`;
  if (els.statRangeClicks) {
    els.statRangeClicks.textContent = `${Number(s.clicks_7d || 0).toLocaleString("zh-CN")} / ${Number(s.clicks_range || 0).toLocaleString("zh-CN")}`;
  }
  if (els.statUniqueToolsHint) els.statUniqueToolsHint.textContent = `近 ${days} 日命中现库 ${matchedTools} 款`;
  if (els.statMcpCalls) els.statMcpCalls.textContent = Number(s.mcp_est_calls_range || 0).toLocaleString("zh-CN");
  if (els.statMcpHint) {
    els.statMcpHint.textContent = mcpByTool.length > 0
      ? `活跃工具 ${mcpByTool.length} 个（1/10 采样估算）`
      : "暂无 MCP 采样命中（低频调用未触发 1/10 采样）";
  }
  if (els.statGoClicks) els.statGoClicks.textContent = Number(s.go_clicks_range || 0).toLocaleString("zh-CN");
  if (els.statChannelHint) {
    els.statChannelHint.textContent = totalSourceClicks > 0
      ? `SEO 落地页占比 ${seoPct}% (${seoSubpageClicks}/${totalSourceClicks})`
      : "暂无带来源标记的点击";
  }

  // Daily bar chart
  if (els.analyticsDailyBars) {
    const maxVal = Math.max(1, ...daily.map((d) => Number(d.clicks || 0)));
    const frag = document.createDocumentFragment();
    for (const row of daily) {
      const cnt = Number(row.clicks || 0);
      const col = document.createElement("div");
      col.className = "trend-col";
      col.title = `${row.day}：${cnt} 次点击（${row.tools || 0} 款工具）`;

      const val = document.createElement("span");
      val.className = "trend-col__val";
      val.textContent = cnt > 0 ? String(cnt) : "";

      const wrap = document.createElement("div");
      wrap.className = "trend-col__bar-wrap";
      const bar = document.createElement("div");
      bar.className = cnt > 0 ? "trend-col__bar" : "trend-col__bar trend-col__bar--zero";
      bar.style.setProperty("--bar-h", cnt > 0 ? String(Math.max(0.12, cnt / maxVal)) : "0.06");
      wrap.appendChild(bar);

      const dayEl = document.createElement("span");
      dayEl.className = "trend-col__day";
      dayEl.textContent = String(row.day || "").slice(5);

      col.append(val, wrap, dayEl);
      frag.appendChild(col);
    }
    els.analyticsDailyBars.replaceChildren(frag);
  }

  // Table 1: Top clicked tools
  if (els.analyticsTopToolsBody) {
    const frag = document.createDocumentFragment();
    if (topTools.length === 0) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = "暂无点击";
      const td = document.createElement("td");
      td.colSpan = 3;
      td.textContent = `近 ${days} 日暂无外链点击记录。`;
      tr.append(th, td);
      frag.appendChild(tr);
    } else {
      for (const row of topTools.slice(0, 15)) {
        const item = d1State.catalogById.get(row.id);
        const tr = document.createElement("tr");
        const th = document.createElement("th");
        th.scope = "row";
        if (item?.slug) {
          const a = document.createElement("a");
          a.className = "source-link";
          a.href = `../tool/${item.slug}/`;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = item.name || item.domain;
          th.appendChild(a);
        } else if (item) {
          th.textContent = item.name || item.domain;
        } else {
          th.textContent = `历史/已清洗 (${row.id})`;
        }

        const tdCat = document.createElement("td");
        if (item) {
          tdCat.textContent = item.category || "—";
        } else {
          const pill = document.createElement("span");
          pill.className = "status-pill status-pill--ref";
          pill.textContent = "历史 ID";
          tdCat.appendChild(pill);
        }

        const tdCnt = document.createElement("td");
        tdCnt.textContent = `${Number(row.clicks || 0).toLocaleString("zh-CN")} 次`;

        const tdDay = document.createElement("td");
        tdDay.textContent = row.last_day || "—";

        tr.append(th, tdCat, tdCnt, tdDay);
        frag.appendChild(tr);
      }
    }
    els.analyticsTopToolsBody.replaceChildren(frag);
  }

  // Table 2: SEO landing sources + GEO MCP tools + /go/ clicks
  if (els.analyticsSourcesBody) {
    const frag = document.createDocumentFragment();
    const combined = [];
    for (const src of topSources.slice(0, 14)) {
      combined.push({
        label: src.source,
        channel: src.channel,
        countText: `${Number(src.clicks || 0).toLocaleString("zh-CN")} 次`,
        lastDay: src.last_day || "—",
      });
    }
    for (const m of mcpByTool) {
      combined.push({
        label: `MCP · ${m.tool}`,
        channel: "mcp",
        countText: `~${Number(m.est_calls || 0).toLocaleString("zh-CN")} 次`,
        lastDay: m.last_day || "—",
      });
    }
    for (const g of goClicks.slice(0, 6)) {
      combined.push({
        label: `/go/${g.slug} (${g.source})`,
        channel: "go",
        countText: `${Number(g.clicks || 0).toLocaleString("zh-CN")} 次`,
        lastDay: g.last_day || "—",
      });
    }

    if (combined.length === 0) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = "暂无明细";
      const td = document.createElement("td");
      td.colSpan = 3;
      td.textContent = "新点击产生后将自动按首页 / SEO 落地页 / GEO MCP 归因展示。";
      tr.append(th, td);
      frag.appendChild(tr);
    } else {
      for (const row of combined) {
        const tr = document.createElement("tr");
        const th = document.createElement("th");
        th.scope = "row";
        th.textContent = row.label;

        const tdCh = document.createElement("td");
        const pill = document.createElement("span");
        pill.className = row.channel === "mcp" || row.channel === "go"
          ? "status-pill status-pill--ok"
          : "status-pill status-pill--ref";
        pill.textContent = CHANNEL_LABELS[row.channel] || row.channel;
        tdCh.appendChild(pill);

        const tdCnt = document.createElement("td");
        tdCnt.textContent = row.countText;

        const tdDay = document.createElement("td");
        tdDay.textContent = row.lastDay;

        tr.append(th, tdCh, tdCnt, tdDay);
        frag.appendChild(tr);
      }
    }
    els.analyticsSourcesBody.replaceChildren(frag);
  }
}

function updateFilterBarCounts() {
  if (!els.d1FilterBar) return;
  const totalAll = d1State.counts.pending + d1State.counts.approved + d1State.counts.rejected + d1State.counts.broken;
  const labels = {
    all: `全部 (${totalAll})`,
    pending: `待审核 (${d1State.counts.pending})`,
    approved: `已收录 (${d1State.counts.approved})`,
    rejected: `已忽略 (${d1State.counts.rejected})`,
  };
  for (const btn of els.d1FilterBar.querySelectorAll(".ops-filter-btn")) {
    const f = btn.dataset.filter || "all";
    btn.textContent = labels[f] || f;
    btn.setAttribute("aria-pressed", String(f === d1State.filter));
  }
}

function updateSummaryHeader() {
  const clicks7dText = Number(d1State.clicks7d || 0).toLocaleString("zh-CN");
  if (els.d1SummaryDesc) {
    els.d1SummaryDesc.textContent =
      `待审 ${d1State.counts.pending} 款 · 已收录动态维护 ${d1State.counts.approved} 款 · 死链反馈 ${d1State.counts.broken} 条 · 近 7 日真实访客点击 ${clicks7dText} 次`;
  }
  updateFilterBarCounts();
  if (els.triggerSyncBtn && els.triggerSyncLink) {
    els.triggerSyncBtn.hidden = !(d1State.unlocked && d1State.autoPublishEnabled);
    els.triggerSyncLink.hidden = !(d1State.unlocked && !d1State.autoPublishEnabled);
  }
}

function statusPillFor(status) {
  const pill = document.createElement("span");
  if (status === "approved") {
    pill.className = "status-pill status-pill--ok";
    pill.textContent = "已收录 · 动态维护";
  } else if (status === "rejected") {
    pill.className = "status-pill status-pill--ref";
    pill.textContent = "已忽略";
  } else {
    pill.className = "status-pill status-pill--error";
    pill.textContent = "待审核";
  }
  return pill;
}

async function handleSubmissionCategoryChange(sub, nextCategory, selectEl, saveBtn) {
  if (!d1State.unlocked) {
    showToast("请先输入运维 Token 解锁后台");
    return;
  }
  const cleanCat = String(nextCategory || "").trim();
  const prevCat = String(sub.category || "");
  if (!cleanCat || cleanCat === prevCat) {
    if (saveBtn) saveBtn.hidden = true;
    return;
  }
  const busyKey = `sub:${sub.id}`;
  d1State.busyKeys.add(busyKey);
  if (selectEl) selectEl.disabled = true;
  if (saveBtn) {
    saveBtn.setAttribute("aria-disabled", "true");
    saveBtn.textContent = "保存中…";
  }

  try {
    const res = await fetch(
      "../api/submit",
      buildAdminFetchOpts({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: "submission",
          id: sub.id,
          action: "update_category",
          category: cleanCat,
        }),
      })
    );
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      ephemeralAdminToken = "";
      d1State.unlocked = false;
      syncLockButton();
      renderD1AuthGateRow(true);
      showToast("运维会话已失效，请重新解锁");
      return;
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    showToast(data.message || `已将「${sub.name}」归类调整为「${cleanCat}」`);
    await loadD1OpsData(`ops-cat-${sub.id}`);
  } catch (err) {
    if (selectEl) selectEl.value = prevCat;
    if (saveBtn) saveBtn.hidden = true;
    showToast(`修改分类失败：${err?.message || "网络异常"}`);
  } finally {
    d1State.busyKeys.delete(busyKey);
    if (selectEl) selectEl.disabled = false;
    if (saveBtn) {
      saveBtn.removeAttribute("aria-disabled");
      saveBtn.textContent = "保存";
    }
    if (d1State.unlocked) renderD1QueueTable(`ops-cat-${sub.id}`);
  }
}

async function handleSubmissionAction(sub, action) {
  if (!d1State.unlocked) {
    showToast("请先输入运维 Token 解锁后台");
    return;
  }
  const busyKey = `sub:${sub.id}`;
  d1State.busyKeys.add(busyKey);
  renderD1QueueTable();

  try {
    const res = await fetch(
      "../api/submit",
      buildAdminFetchOpts({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "submission", id: sub.id, action }),
      })
    );
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      ephemeralAdminToken = "";
      d1State.unlocked = false;
      syncLockButton();
      renderD1AuthGateRow(true);
      showToast("运维会话已失效，请重新解锁");
      return;
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    showToast(data.message || "审核状态已更新");
    await loadD1OpsData(`sub-row-${sub.id}`);
  } catch (err) {
    showToast(`操作失败：${err?.message || "网络异常"}`);
  } finally {
    d1State.busyKeys.delete(busyKey);
    if (d1State.unlocked) renderD1QueueTable();
  }
}

async function handleReportResolve(rep) {
  if (!d1State.unlocked) {
    showToast("请先输入运维 Token 解锁后台");
    return;
  }
  const busyKey = `rep:${rep.id}`;
  d1State.busyKeys.add(busyKey);
  renderD1QueueTable();

  try {
    const res = await fetch(
      "../api/submit",
      buildAdminFetchOpts({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "report", id: rep.id, action: "resolve" }),
      })
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    showToast(data.message || "死链反馈已归档");
    await loadD1OpsData();
  } catch (err) {
    showToast(`操作失败：${err?.message || "网络异常"}`);
  } finally {
    d1State.busyKeys.delete(busyKey);
    if (d1State.unlocked) renderD1QueueTable();
  }
}

async function handleManualSync() {
  if (!d1State.unlocked) return;
  if (els.triggerSyncBtn.getAttribute("aria-disabled") === "true") return;
  els.triggerSyncBtn.setAttribute("aria-disabled", "true");
  const prevLabel = els.triggerSyncBtn.textContent;
  els.triggerSyncBtn.textContent = "触发中…";
  try {
    const res = await fetch(
      "../api/submit",
      buildAdminFetchOpts({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: "sync" }),
      })
    );
    const data = await res.json().catch(() => ({}));
    showToast(data.message || (res.ok ? "已触发同步上线" : "触发同步失败"));
  } catch (err) {
    showToast(`同步触发失败：${err?.message || "网络异常"}`);
  } finally {
    els.triggerSyncBtn.removeAttribute("aria-disabled");
    els.triggerSyncBtn.textContent = prevLabel;
  }
}

function renderD1QueueTable(focusRowId = "") {
  const frag = document.createDocumentFragment();
  const filter = d1State.filter;
  const subs = d1State.submissions.filter((s) => {
    const st = String(s.status || "pending").toLowerCase();
    return filter === "all" ? true : st === filter;
  });
  const reps = filter === "all" || filter === "pending" ? d1State.reports : [];

  if (subs.length === 0 && reps.length === 0) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = "暂无记录";
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = filter === "all"
      ? "当前 D1 队列暂无新的用户提交或死链反馈记录。"
      : "当前筛选条件下暂无工具提交记录。";
    tr.append(th, td);
    frag.appendChild(tr);
  } else {
    for (const s of subs) {
      const status = String(s.status || "pending").toLowerCase();
      const tr = document.createElement("tr");
      tr.id = `sub-row-${s.id}`;

      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = s.name || "未命名工具";

      const busyKey = `sub:${s.id}`;
      const labelName = s.name || s.domain || `#${s.id}`;

      const tdCat = document.createElement("td");
      const catStack = document.createElement("div");
      catStack.className = "ops-cell-stack";

      const catForm = document.createElement("form");
      catForm.className = "ops-cat-form";
      const currentCat = String(s.category || "其他工具").trim();
      const catSelectId = `ops-cat-${s.id}`;
      const catLabel = document.createElement("label");
      catLabel.className = "sr-only";
      catLabel.htmlFor = catSelectId;
      catLabel.textContent = `修改「${labelName}」所属分类`;

      const catSelect = document.createElement("select");
      catSelect.id = catSelectId;
      catSelect.name = "category";
      catSelect.className = "ops-cat-select";
      const catOptions = VALID_CATEGORIES.includes(currentCat)
        ? VALID_CATEGORIES
        : [currentCat, ...VALID_CATEGORIES];
      for (const c of catOptions) {
        const opt = document.createElement("option");
        opt.value = c;
        opt.textContent = c;
        if (c === currentCat) opt.selected = true;
        catSelect.appendChild(opt);
      }
      if (d1State.busyKeys.has(busyKey)) {
        catSelect.disabled = true;
      }

      const saveCatBtn = document.createElement("button");
      saveCatBtn.type = "submit";
      saveCatBtn.className = "ops-btn ops-btn--approve ops-cat-save";
      saveCatBtn.textContent = "保存";
      saveCatBtn.setAttribute("aria-label", `保存 ${labelName} 的分类修改`);
      saveCatBtn.hidden = true;

      catSelect.addEventListener("change", () => {
        saveCatBtn.hidden = catSelect.value === currentCat;
      });
      catForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (saveCatBtn.getAttribute("aria-disabled") === "true" || d1State.busyKeys.has(busyKey)) return;
        handleSubmissionCategoryChange(s, catSelect.value, catSelect, saveCatBtn);
      });

      catForm.append(catLabel, catSelect, saveCatBtn);
      catStack.append(catForm, statusPillFor(status));
      tdCat.appendChild(catStack);

      const tdBadge = document.createElement("td");
      const badgeStack = document.createElement("div");
      badgeStack.className = "ops-cell-stack";
      const planCode = String(s.plan || "free").toLowerCase();
      const pill = document.createElement("span");
      if (planCode === "geo_mcp") {
        pill.className = "status-pill status-pill--ok";
        pill.textContent = "GEO/MCP 认证单 (¥129)";
      } else if (planCode === "fast_track") {
        pill.className = "status-pill status-pill--ok";
        pill.textContent = "极速通道单 (¥49)";
      } else if (s.has_badge) {
        pill.className = "status-pill status-pill--ok";
        pill.textContent = "已挂徽章置顶";
      } else if (planCode === "badge") {
        pill.className = "status-pill status-pill--ref";
        pill.textContent = "徽章待检出";
      } else {
        pill.className = "status-pill status-pill--ref";
        pill.textContent = "普通提交";
      }
      badgeStack.appendChild(pill);
      if (s.has_badge && (planCode === "fast_track" || planCode === "geo_mcp")) {
        const subPill = document.createElement("span");
        subPill.className = "ops-submeta";
        subPill.textContent = "+ 已检出官网徽章";
        badgeStack.appendChild(subPill);
      }
      tdBadge.appendChild(badgeStack);

      const tdUrl = document.createElement("td");
      const urlStack = document.createElement("div");
      urlStack.className = "ops-cell-stack";
      const a = document.createElement("a");
      a.className = "source-link";
      a.href = s.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = s.domain || s.url;
      urlStack.appendChild(a);
      if (s.contact) {
        const contactEl = document.createElement("span");
        contactEl.className = "ops-submeta";
        contactEl.textContent = `联系：${s.contact}`;
        urlStack.appendChild(contactEl);
      }
      tdUrl.appendChild(urlStack);

      const tdDesc = document.createElement("td");
      tdDesc.textContent = s.description || "—";

      const tdTime = document.createElement("td");
      tdTime.textContent = formatDateTime(s.created_at);

      const tdAct = document.createElement("td");
      const actBox = document.createElement("div");
      actBox.className = "ops-actions";

      if (status === "approved") {
        actBox.append(
          makeActionBtn("撤回", `撤回 ${labelName}`, "", busyKey, () => handleSubmissionAction(s, "pending")),
          makeActionBtn("移出", `移出 ${labelName}`, "reject", busyKey, () => handleSubmissionAction(s, "reject"))
        );
      } else if (status === "rejected") {
        actBox.append(
          makeActionBtn("收录", `收录 ${labelName}`, "approve", busyKey, () => handleSubmissionAction(s, "approve")),
          makeActionBtn("恢复待审", `恢复待审 ${labelName}`, "", busyKey, () => handleSubmissionAction(s, "pending"))
        );
      } else {
        actBox.append(
          makeActionBtn("收录", `收录 ${labelName}`, "approve", busyKey, () => handleSubmissionAction(s, "approve")),
          makeActionBtn("忽略", `忽略 ${labelName}`, "reject", busyKey, () => handleSubmissionAction(s, "reject"))
        );
      }
      tdAct.appendChild(actBox);

      tr.append(th, tdCat, tdBadge, tdUrl, tdDesc, tdTime, tdAct);
      frag.appendChild(tr);
    }

    for (const r of reps) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = `[失效反馈] ${r.tool_name}`;

      const tdCat = document.createElement("td");
      const catStack = document.createElement("div");
      catStack.className = "ops-cell-stack";
      const catTxt = document.createElement("span");
      catTxt.textContent = "死链复核";
      const pill = document.createElement("span");
      pill.className = "status-pill status-pill--error";
      pill.textContent = "待巡检";
      catStack.append(catTxt, pill);
      tdCat.appendChild(catStack);

      const tdBadge = document.createElement("td");
      tdBadge.textContent = "—";

      const tdUrl = document.createElement("td");
      if (r.url && /^https?:\/\//i.test(r.url)) {
        const a = document.createElement("a");
        a.className = "source-link";
        a.href = r.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = r.url;
        tdUrl.appendChild(a);
      } else {
        tdUrl.textContent = r.url || "—";
      }

      const tdDesc = document.createElement("td");
      tdDesc.textContent = r.reason || "用户上报无法打开";

      const tdTime = document.createElement("td");
      tdTime.textContent = formatDateTime(r.created_at);

      const tdAct = document.createElement("td");
      const actBox = document.createElement("div");
      actBox.className = "ops-actions";
      actBox.append(
        makeActionBtn(
          "已处理",
          `标记死链反馈 ${r.tool_name || r.id} 已处理`,
          "",
          `rep:${r.id}`,
          () => handleReportResolve(r)
        )
      );
      tdAct.appendChild(actBox);

      tr.append(th, tdCat, tdBadge, tdUrl, tdDesc, tdTime, tdAct);
      frag.appendChild(tr);
    }
  }

  els.d1SubmissionsBody.replaceChildren(frag);
  if (focusRowId) {
    const target = document.getElementById(focusRowId);
    if (target) {
      if (target.matches("select, button, input, a")) {
        target.focus();
      } else {
        const firstBtn = target.querySelector(".ops-btn");
        if (firstBtn) firstBtn.focus();
      }
    }
  }
}

async function handlePartnerStatus(item, status) {
  if (!d1State.unlocked) return;
  const busyKey = `inq:${item.id}`;
  d1State.busyKeys.add(busyKey);
  renderPartnerLeadsTable();
  try {
    const res = await fetch(
      "../api/partner-inquiry",
      buildAdminFetchOpts({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, status }),
      })
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    showToast(data.message || "已更新合作意向状态");
    await loadD1OpsData();
  } catch (err) {
    showToast(`更新失败：${err?.message || "网络异常"}`);
  } finally {
    d1State.busyKeys.delete(busyKey);
    if (d1State.unlocked) renderPartnerLeadsTable();
  }
}

function renderPartnerLeadsTable() {
  if (!els.partnerLeadsBody) return;
  const list = d1State.inquiries || [];
  if (els.partnerLeadsDesc) {
    const newCnt = list.filter((x) => (x.status || "new") === "new").length;
    els.partnerLeadsDesc.textContent = `共收到 ${list.length} 条商务合作意向（待跟进 ${newCnt} 条）；仅运维 Token 解锁可见。`;
  }

  const frag = document.createDocumentFragment();
  if (list.length === 0) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = "暂无线索";
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "目前尚未收到新的 /partner/ 商务合作表单提交。";
    tr.append(th, td);
    frag.appendChild(tr);
  } else {
    for (const item of list) {
      const st = String(item.status || "new").toLowerCase();
      const tr = document.createElement("tr");

      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = item.name || "未署名";

      const tdType = document.createElement("td");
      tdType.textContent = PARTNER_TYPE_LABELS[item.type] || item.type || "其他合作";

      const tdContact = document.createElement("td");
      tdContact.textContent = item.contact || "—";

      const tdMsg = document.createElement("td");
      const msgStack = document.createElement("div");
      msgStack.className = "ops-cell-stack";
      if (item.url && /^https?:\/\//i.test(item.url)) {
        const a = document.createElement("a");
        a.className = "source-link";
        a.href = item.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = item.url;
        msgStack.appendChild(a);
      }
      const msgTxt = document.createElement("span");
      msgTxt.textContent = item.message || "—";
      msgStack.appendChild(msgTxt);
      tdMsg.appendChild(msgStack);

      const tdStatus = document.createElement("td");
      const stStack = document.createElement("div");
      stStack.className = "ops-cell-stack";
      const pill = document.createElement("span");
      if (st === "contacted") {
        pill.className = "status-pill status-pill--ok";
        pill.textContent = "已联系";
      } else if (st === "closed") {
        pill.className = "status-pill status-pill--ref";
        pill.textContent = "已结单";
      } else {
        pill.className = "status-pill status-pill--error";
        pill.textContent = "待跟进";
      }
      const tEl = document.createElement("span");
      tEl.className = "ops-submeta";
      tEl.textContent = formatDateTime(item.created_at);
      stStack.append(pill, tEl);
      tdStatus.appendChild(stStack);

      const tdAct = document.createElement("td");
      const actBox = document.createElement("div");
      actBox.className = "ops-actions";
      const busyKey = `inq:${item.id}`;
      const labelName = item.name || `#${item.id}`;
      if (st === "new") {
        actBox.append(
          makeActionBtn("已联系", `标记 ${labelName} 已联系`, "approve", busyKey, () => handlePartnerStatus(item, "contacted")),
          makeActionBtn("结单", `标记 ${labelName} 结单`, "", busyKey, () => handlePartnerStatus(item, "closed"))
        );
      } else if (st === "contacted") {
        actBox.append(
          makeActionBtn("结单", `标记 ${labelName} 结单`, "", busyKey, () => handlePartnerStatus(item, "closed"))
        );
      } else {
        actBox.append(
          makeActionBtn("重开", `重开 ${labelName} 合作线索`, "", busyKey, () => handlePartnerStatus(item, "new"))
        );
      }
      tdAct.appendChild(actBox);

      tr.append(th, tdType, tdContact, tdMsg, tdStatus, tdAct);
      frag.appendChild(tr);
    }
  }
  els.partnerLeadsBody.replaceChildren(frag);
}

async function loadD1OpsData(focusRowId = "") {
  if (!els.d1SubmissionsBody) return;
  try {
    const bootstrapToken = extractOneTimeBootstrapToken();
    let bootstrapFailed = false;
    if (bootstrapToken) {
      const sess = await establishOpsSession(bootstrapToken);
      bootstrapFailed = !sess.ok;
    }

    const authOpts = buildAdminFetchOpts({ priority: "low" });
    const [subRes, trendRes, inqRes, analyticsRes] = await Promise.all([
      fetch(`../api/submit?t=${Date.now()}`, authOpts),
      fetch(`../api/trending?t=${Date.now()}`, { cache: "no-store", priority: "low" }),
      fetch(`../api/partner-inquiry?t=${Date.now()}`, authOpts),
      fetch(`../api/analytics?days=${d1State.analyticsDays}&t=${Date.now()}`, authOpts),
    ]);
    const trendData = trendRes.ok ? await trendRes.json() : { total_clicks_7d: 0, items: [] };
    d1State.clicks7d = Number(trendData.total_clicks_7d || 0);
    const clicks7dText = d1State.clicks7d.toLocaleString("zh-CN");

    if (subRes.status === 401 || subRes.status === 403) {
      d1State.unlocked = false;
      ephemeralAdminToken = "";
      syncLockButton();
      if (els.d1SummaryDesc) {
        els.d1SummaryDesc.textContent = `D1 审核队列已锁定（首次输入 Token 后自动免密 30 天） · 近 7 日真实访客点击 ${clicks7dText} 次`;
      }
      if (els.triggerSyncBtn) els.triggerSyncBtn.hidden = true;
      if (els.triggerSyncLink) els.triggerSyncLink.hidden = true;
      renderD1AuthGateRow(bootstrapFailed);
      return;
    }

    const subData = subRes.ok ? await subRes.json() : { submissions: [], reports: [] };
    const inqData = inqRes && inqRes.ok ? await inqRes.json() : { inquiries: [] };
    const analyticsData = analyticsRes && analyticsRes.ok ? await analyticsRes.json() : null;

    d1State.unlocked = true;
    syncLockButton();
    d1State.analytics = analyticsData;
    d1State.submissions = Array.isArray(subData.submissions) ? subData.submissions : [];
    d1State.reports = Array.isArray(subData.reports) ? subData.reports : [];
    d1State.inquiries = Array.isArray(inqData.inquiries) ? inqData.inquiries : [];
    d1State.counts = {
      pending: Number(subData.pending_count ?? d1State.submissions.filter((x) => (x.status || "pending") === "pending").length),
      approved: Number(subData.approved_count ?? d1State.submissions.filter((x) => x.status === "approved").length),
      rejected: Number(subData.rejected_count ?? d1State.submissions.filter((x) => x.status === "rejected").length),
      broken: Number(subData.broken_count ?? d1State.reports.length),
    };
    d1State.autoPublishEnabled = Boolean(subData.auto_publish_enabled);

    updateSummaryHeader();
    renderAnalyticsPanel(analyticsData);
    renderD1QueueTable(focusRowId);
    renderPartnerLeadsTable();
  } catch {
    if (els.d1SummaryDesc) els.d1SummaryDesc.textContent = "D1 实时队列暂未返回数据";
  }
}

async function loadAnalyticsOnly(nextDays) {
  const reqId = ++d1State.analyticsReqSeq;
  if (els.analyticsPanel) {
    els.analyticsPanel.setAttribute("aria-busy", "true");
    els.analyticsPanel.dataset.loading = "true";
  }
  if (els.analyticsSpinner) els.analyticsSpinner.hidden = false;
  if (els.analyticsDesc) {
    els.analyticsDesc.textContent = `正在切换至近 ${nextDays} 日统计口径…`;
  }
  try {
    const res = await fetch(
      `../api/analytics?days=${nextDays}&t=${Date.now()}`,
      buildAdminFetchOpts({ priority: "low" })
    );
    if (reqId !== d1State.analyticsReqSeq) return;
    if (res.status === 401 || res.status === 403) {
      d1State.unlocked = false;
      ephemeralAdminToken = "";
      syncLockButton();
      renderD1AuthGateRow(true);
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (reqId !== d1State.analyticsReqSeq) return;
    d1State.analytics = data;
    renderAnalyticsPanel(data);
  } catch {
    if (reqId === d1State.analyticsReqSeq) {
      showToast("切换统计周期失败，请稍后重试");
      if (d1State.analytics) renderAnalyticsPanel(d1State.analytics);
    }
  } finally {
    if (reqId === d1State.analyticsReqSeq) {
      if (els.analyticsPanel) {
        els.analyticsPanel.removeAttribute("aria-busy");
        delete els.analyticsPanel.dataset.loading;
      }
      if (els.analyticsSpinner) els.analyticsSpinner.hidden = true;
    }
  }
}

if (els.analyticsDaysBar) {
  els.analyticsDaysBar.addEventListener("click", (e) => {
    const btn = e.target.closest(".ops-filter-btn[data-days]");
    if (!btn) return;
    const nextDays = Number.parseInt(btn.dataset.days || "14", 10);
    if (!Number.isFinite(nextDays) || nextDays === d1State.analyticsDays) return;
    d1State.analyticsDays = nextDays;
    for (const b of els.analyticsDaysBar.querySelectorAll(".ops-filter-btn")) {
      b.setAttribute("aria-pressed", String(Number(b.dataset.days) === nextDays));
    }
    if (d1State.unlocked) loadAnalyticsOnly(nextDays);
  });
}

if (els.d1FilterBar) {
  els.d1FilterBar.addEventListener("click", (e) => {
    const btn = e.target.closest(".ops-filter-btn");
    if (!btn) return;
    const next = btn.dataset.filter || "all";
    if (next === d1State.filter) return;
    d1State.filter = next;
    updateFilterBarCounts();
    if (d1State.unlocked) renderD1QueueTable();
  });
}

if (els.triggerSyncBtn) {
  els.triggerSyncBtn.addEventListener("click", handleManualSync);
}

if (els.lockOpsBtn) {
  els.lockOpsBtn.addEventListener("click", handleLockOps);
}

els.refreshBtn.addEventListener("click", () => loadAdminData(true));

initTopBarScrollHide(els.topBar);
initThemeToggle(els.themeToggle, els.themeToggleLabel, showToast);
loadAdminData(false);
