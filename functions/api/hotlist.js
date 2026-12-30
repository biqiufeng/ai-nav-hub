const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const PLATFORMS = [
  { id: "bilibili", name: "哔哩哔哩", short_name: "B站", color: "#00A1D6", icon: "https://www.bilibili.com/favicon.ico", uapis: "bilibili" },
  { id: "weibo", name: "微博", short_name: "微博", color: "#E6162D", icon: "https://weibo.com/favicon.ico", uapis: "weibo" },
  { id: "zhihu", name: "知乎", short_name: "知乎", color: "#0084FF", icon: "https://www.zhihu.com/favicon.ico", uapis: "zhihu" },
  { id: "baidu", name: "百度", short_name: "百度", color: "#2932E1", icon: "https://www.baidu.com/favicon.ico", uapis: "baidu" },
  { id: "douyin", name: "抖音", short_name: "抖音", color: "#FE2C55", icon: "https://img.dkdun.cn/v1/2025/27/9d7a17b101ebf500.png", uapis: "douyin" },
  { id: "doubannew", name: "豆瓣", short_name: "豆瓣", color: "#00B51D", icon: "https://www.douban.com/favicon.ico", uapis: "douban-movie" },
  { id: "tieba", name: "百度贴吧", short_name: "贴吧", color: "#4E6EF2", icon: "https://tieba.baidu.com/favicon.ico", uapis: "tieba" },
  { id: "sspai", name: "少数派", short_name: "少数派", color: "#D23C2E", icon: "https://img.dkdun.cn/v1/2025/27/9e4b36edf0385214.png", uapis: "sspai" },
  { id: "ithome", name: "IT之家", short_name: "IT之家", color: "#D23C2E", icon: "https://www.ithome.com/favicon.ico", uapis: "ithome" },
  { id: "thepaper", name: "澎湃新闻", short_name: "澎湃", color: "#1E88E5", icon: "https://www.thepaper.cn/favicon.ico", uapis: "thepaper" },
  { id: "toutiao", name: "今日头条", short_name: "头条", color: "#FF6600", icon: "https://img.dkdun.cn/v1/2025/27/61d8b1a67798785a.png", uapis: "toutiao" },
  { id: "36kr", name: "36氪", short_name: "36氪", color: "#1890FF", icon: "https://36kr.com/favicon.ico", uapis: "36kr" },
  { id: "juejin", name: "掘金", short_name: "掘金", color: "#007FFF", icon: "https://img.dkdun.cn/v1/2025/27/1e33e734f2dd2a64.png", uapis: "juejin" },
  { id: "csdn", name: "CSDN", short_name: "CSDN", color: "#FC5531", icon: "https://img.dkdun.cn/v1/2025/27/cd1895eca1727062.png", uapis: "csdn" },
];

function decodeEntities(str) {
  return String(str || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&(nbsp|amp|lt|gt|quot|apos|#39|mdash|ndash|hellip);/gi, (m, k) => ({
      nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", mdash: "—", ndash: "–", hellip: "…",
    })[k.toLowerCase()] || m);
}

function cleanText(raw) {
  return decodeEntities(String(raw || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function cleanUrl(raw) {
  const u = decodeEntities(String(raw || "").trim());
  return /^https?:\/\//i.test(u) ? u : "";
}

function nowCstIso() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19) + "+08:00";
}

function nowCstStamp() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
}

function isoToCstStamp(raw) {
  const s = String(raw || "").trim();
  if (!s) return nowCstStamp();
  const ts = Date.parse(s);
  if (!Number.isFinite(ts)) return s.slice(0, 19);
  return new Date(ts + 8 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
}

function mkItem(title, url, hot = "", flags = {}) {
  const t = cleanText(title);
  const u = cleanUrl(url);
  if (!t || !u) return null;
  return {
    title: t,
    url: u,
    hot_value: String(hot ?? ""),
    is_hot: Boolean(flags.hot),
    is_new: Boolean(flags.isNew),
    is_rising: Boolean(flags.rising),
  };
}

async function fetchText(url, { method = "GET", body, headers = {}, forceRefresh = false, timeoutMs = 6000 } = {}) {
  const res = await fetch(url, {
    method,
    body,
    headers: { "User-Agent": UA, Accept: "application/json,text/plain,*/*", ...headers },
    signal: AbortSignal.timeout(timeoutMs),
    cf: { cacheTtl: forceRefresh ? 0 : 180, cacheEverything: !forceRefresh },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchDirect(pid, forceRefresh) {
  const opt = { forceRefresh };
  let updated = nowCstStamp();
  const items = [];
  const push = (row) => { if (row) items.push(row); };

  if (pid === "bilibili") {
    const d = JSON.parse(await fetchText("https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all", { ...opt, headers: { Referer: "https://www.bilibili.com/" } }));
    for (const it of d?.data?.list || []) {
      const bvid = it?.bvid || "";
      push(mkItem(it?.title, bvid ? `https://www.bilibili.com/video/${bvid}` : it?.short_link_v2, it?.stat?.view, { hot: (it?.stat?.his_rank || 99) <= 3 }));
    }
  } else if (pid === "weibo") {
    const d = JSON.parse(await fetchText("https://weibo.com/ajax/side/hotSearch", { ...opt, headers: { Referer: "https://weibo.com/" } }));
    for (const it of d?.data?.realtime || []) {
      if (it?.is_ad || it?.ad_channel) continue;
      const w = cleanText(it?.word || it?.note);
      const lbl = String(it?.icon_desc || it?.label_name || "");
      push(mkItem(it?.note || w, `https://s.weibo.com/weibo?q=${encodeURIComponent(w)}`, it?.num, { hot: lbl === "热" || lbl === "沸" || lbl === "爆", isNew: lbl === "新" }));
    }
  } else if (pid === "zhihu") {
    const d = JSON.parse(await fetchText("https://www.zhihu.com/api/v3/feed/topstory/hot-list-web?limit=30&desktop=true", { ...opt, headers: { Referer: "https://www.zhihu.com/hot" } }));
    for (const it of d?.data || []) {
      const lbl = it?.card_label?.type || "";
      push(mkItem(it?.target?.title_area?.text, it?.target?.link?.url, it?.target?.metrics_area?.text, { hot: lbl === "boiling" || lbl === "hot", isNew: lbl === "new" }));
    }
  } else if (pid === "baidu") {
    const d = JSON.parse(await fetchText("https://top.baidu.com/api/board?platform=wise&tab=realtime", opt));
    for (const it of d?.data?.cards?.[0]?.content?.[0]?.content || []) {
      if (it?.isTop) continue;
      const w = cleanText(it?.word || it?.query);
      const tag = String(it?.hotTag || "");
      push(mkItem(w, it?.url || `https://www.baidu.com/s?wd=${encodeURIComponent(w)}`, it?.hotScore, { hot: tag === "3", isNew: tag === "1" }));
    }
  } else if (pid === "douyin") {
    const d = JSON.parse(await fetchText("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/", opt));
    if (d?.active_time) updated = String(d.active_time).slice(0, 19);
    for (const it of d?.word_list || []) {
      const w = cleanText(it?.word);
      const lbl = Number(it?.label || 0);
      push(mkItem(w, `https://www.douyin.com/search/${encodeURIComponent(w)}`, it?.hot_value, { hot: lbl === 3, isNew: lbl === 1, rising: lbl === 2 }));
    }
  } else if (pid === "doubannew") {
    const d = JSON.parse(await fetchText("https://m.douban.com/rexxar/api/v2/subject_collection/movie_real_time_hotest/items?count=25", { ...opt, headers: { Referer: "https://m.douban.com/movie/" } }));
    for (const it of d?.subject_collection_items || []) {
      const rt = it?.rating || {};
      const hv = rt.value > 0 ? `${rt.value}分` : rt.count > 0 ? `${rt.count}人评价` : "";
      push(mkItem(it?.title, it?.id ? `https://movie.douban.com/subject/${it.id}/` : it?.url, hv));
    }
  } else if (pid === "tieba") {
    const d = JSON.parse(await fetchText("https://tieba.baidu.com/hottopic/browse/topicList", opt));
    for (const it of d?.data?.bang_topic?.topic_list || []) {
      const tag = Number(it?.tag || 0);
      push(mkItem(it?.topic_name, it?.topic_url, it?.discuss_num, { hot: tag === 2, isNew: tag === 1 }));
    }
  } else if (pid === "sspai") {
    const d = JSON.parse(await fetchText("https://sspai.com/api/v1/article/tag/page/get?limit=25&tag=%E7%83%AD%E9%97%A8%E6%96%87%E7%AB%A0", opt));
    for (const it of d?.data || []) {
      push(mkItem(it?.title, it?.id ? `https://sspai.com/post/${it.id}` : "", it?.like_count ? `${it.like_count}赞` : ""));
    }
  } else if (pid === "ithome") {
    const xml = await fetchText("https://www.ithome.com/rss/", opt);
    const re = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<\/item>/gi;
    let m;
    while ((m = re.exec(xml)) !== null && items.length < 30) {
      push(mkItem(m[1], m[2]));
    }
  } else if (pid === "thepaper") {
    const d = JSON.parse(await fetchText("https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar", opt));
    for (const it of d?.data?.hotNews || []) {
      push(mkItem(it?.name, it?.contId ? `https://www.thepaper.cn/newsDetail_forward_${it.contId}` : "", it?.praiseTimes));
    }
  } else if (pid === "toutiao") {
    const d = JSON.parse(await fetchText("https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc", opt));
    for (const it of d?.data || []) {
      const cid = it?.ClusterIdStr || it?.ClusterId || "";
      const lbl = String(it?.Label || "").toLowerCase();
      push(mkItem(it?.Title, cid ? `https://www.toutiao.com/trending/${cid}/` : it?.Url, it?.HotValue, { hot: lbl === "hot" || lbl === "boiling", isNew: lbl === "new" }));
    }
  } else if (pid === "36kr") {
    const body = JSON.stringify({ partner_id: "wap", param: { siteId: 1, platformId: 2 }, timestamp: Date.now() });
    const d = JSON.parse(await fetchText("https://gateway.36kr.com/api/mis/nav/home/nav/rank/hot", {
      method: "POST", body, forceRefresh,
      headers: { "Content-Type": "application/json", Origin: "https://m.36kr.com", Referer: "https://m.36kr.com/" },
    }));
    for (const it of d?.data?.hotRankList || []) {
      const tm = it?.templateMaterial || {};
      const iid = it?.itemId || tm?.itemId;
      push(mkItem(tm?.widgetTitle, iid ? `https://36kr.com/p/${iid}` : "", tm?.statRead));
    }
  } else if (pid === "juejin") {
    const d = JSON.parse(await fetchText("https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot", opt));
    for (const it of d?.data || []) {
      const cid = it?.content?.content_id;
      push(mkItem(it?.content?.title, cid ? `https://juejin.cn/post/${cid}` : "", it?.content_counter?.hot_rank || it?.content_counter?.view));
    }
  } else if (pid === "csdn") {
    const d = JSON.parse(await fetchText("https://blog.csdn.net/phoenix/web/blog/hot-rank?page=0&pageSize=25", opt));
    for (const it of d?.data || []) {
      push(mkItem(it?.articleTitle, it?.articleDetailUrl, it?.pcHotRankScore || it?.hotRankScore));
    }
  }
  return { items: items.slice(0, 30), updated_at: updated };
}

async function fetchUapis(slug, forceRefresh) {
  const d = JSON.parse(await fetchText(`https://uapis.cn/api/v1/misc/hotboard?type=${encodeURIComponent(slug)}`, { forceRefresh, timeoutMs: 5500 }));
  const items = [];
  for (const it of (d?.list || []).slice(0, 30)) {
    const row = mkItem(it?.title, it?.url, it?.hot_value);
    if (row) items.push(row);
  }
  return { items, updated_at: isoToCstStamp(d?.update_time) };
}

export async function onRequestGet({ request }) {
  const reqUrl = new URL(request.url);
  const forceRefresh = reqUrl.searchParams.get("refresh") === "1";

  const settled = await Promise.allSettled(
    PLATFORMS.map(async (meta) => {
      try {
        const res = await fetchDirect(meta.id, forceRefresh);
        if (res.items.length > 0) return { meta, ...res, src: "direct" };
      } catch {}
      return { meta, items: [], updated_at: "", src: "miss" };
    })
  );

  const misses = [];
  const byId = new Map();
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    if (r.value.items.length > 0) byId.set(r.value.meta.id, r.value);
    else misses.push(r.value.meta);
  }

  if (misses.length > 0) {
    const fb = await Promise.allSettled(
      misses.slice(0, 8).map(async (meta) => {
        const res = await fetchUapis(meta.uapis, forceRefresh);
        return res.items.length > 0 ? { meta, ...res, src: "uapis" } : null;
      })
    );
    for (const r of fb) {
      if (r.status === "fulfilled" && r.value) byId.set(r.value.meta.id, r.value);
    }
  }

  const platforms = [];
  for (const meta of PLATFORMS) {
    const hit = byId.get(meta.id);
    if (!hit) continue;
    platforms.push({
      id: meta.id,
      name: meta.name,
      short_name: meta.short_name,
      icon: meta.icon,
      color: meta.color,
      updated_at: hit.updated_at || nowCstStamp(),
      items: hit.items,
    });
  }

  if (platforms.length < 5) {
    return Response.json(
      { error: "hotlist_upstream_unavailable", count: platforms.length },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }

  return new Response(
    JSON.stringify({
      generated_at: nowCstIso(),
      platforms_count: platforms.length,
      platforms,
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": forceRefresh ? "no-store" : "public, max-age=120, s-maxage=300",
        "X-Hotlist-Source": "direct-multi",
      },
    }
  );
}
