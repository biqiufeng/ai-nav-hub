/**
 * Shared zero-dependency stateless search core for AI Nav Hub.
 * Single source of truth imported by both browser (web/search-engine.js, web/app.js)
 * and Cloudflare Edge Functions (edge-lib/catalog-runtime.js).
 *
 * Strictly stateless: NEVER builds inverted n-gram indexes here so Cloudflare Workers
 * Free Tier cold-start stays well below the 10ms CPU ceiling.
 */

export const CATEGORY_META = [
  { cat: "对话写作", display: "对话写作", slug: "chat-writing", appCat: "BusinessApplication", shortDesc: "通用大模型对话、AI 搜索引擎、长文公文写作、学术润色与 AI 检测工具" },
  { cat: "编程开发", display: "编程开发", slug: "coding", appCat: "DeveloperApplication", shortDesc: "AI 代码编辑器（IDE）、终端编程 Agent、代码补全审查、开源模型与开发者平台" },
  { cat: "图像设计", display: "图像设计", slug: "image-design", appCat: "DesignApplication", shortDesc: "AI 文生图绘画、电商海报生成、智能抠图修图、无损放大、Logo 与 UI/3D 设计工具" },
  { cat: "视频音频", display: "视频音频", slug: "video-audio", appCat: "MultimediaApplication", shortDesc: "AI 文生视频、图生视频、数字人口播、TTS 真人配音、语音克隆、AI 音乐与字幕剪辑工具" },
  { cat: "办公效率", display: "办公效率", slug: "office-productivity", appCat: "BusinessApplication", shortDesc: "一键生成 PPT、AI 表格公式分析、音视频会议纪要、PDF 文档总结、思维导图与协同效率工具" },
  { cat: "Agent与自动化", display: "Agent与自动化", slug: "agents-automation", appCat: "BusinessApplication", shortDesc: "多智能体开发平台、MCP 服务生态、自动化工作流编排与无代码机器人" },
  { cat: "学习知识库", display: "学习知识库", slug: "learning-knowledge", appCat: "EducationalApplication", shortDesc: "RAG 个人与企业知识库、科研文献语义检索、Prompt 提示词工程指南与 AI 公开课教程" },
  { cat: "新品速递", display: "新品速递", slug: "new-releases", appCat: "WebApplication", shortDesc: "每日同步 Product Hunt 及国内外最新发布的创新 AI 原生应用与独立开发者新产品" },
  { cat: "其他工具", display: "其他工具", slug: "other-tools", appCat: "UtilitiesApplication", shortDesc: "垂直行业 AI 解决方案、翻译测评、数据工具与跨领域实用效率百宝箱" },
];

export const CAT_BY_RAW = Object.fromEntries(CATEGORY_META.map((c) => [c.cat, c]));
export const DEV_CATEGORIES = new Set(["编程开发", "办公效率", "图像设计", "Agent与自动化"]);

export const SYNONYM_MAP = [
  [["ppt", "slides", "幻灯片", "演示", "演示文稿"], ["ppt", "幻灯片", "演示文稿", "slides", "presentations"]],
  [["生图", "画图", "绘画", "文生图", "draw"], ["文生图", "绘画", "图像生成", "text-to-image"]],
  [["抠图", "去背景", "koutu"], ["抠图", "去背景", "背景替换", "remove background"]],
  [["配音", "语音合成", "tts", "声音克隆", "peiyin"], ["配音", "语音合成", "tts", "声音克隆", "text-to-speech", "speech"]],
  [["字幕", "转写", "录音转文字", "asr"], ["字幕", "语音转文字", "转写", "会议纪要", "transcri"]],
  [["论文", "文献", "学术", "科研", "lunwen"], ["论文", "文献", "学术", "科研", "research", "consensus"]],
  [["简历", "面试", "求职", "jianli"], ["简历", "面试", "求职", "招聘", "resume", "interview"]],
  [["翻译", "互译", "fanyi"], ["翻译", "多语种", "本地化", "translat"]],
  [["编程", "代码", "ide", "biancheng"], ["编程", "代码", "ide", "cursor", "copilot"]],
  [["智能体", "agent", "mcp", "工作流"], ["智能体", "agent", "mcp", "工作流", "自动化"]],
  [["免费", "白嫖", "free"], ["完全免费", "开源免费"]],
  [["开源", "本地部署", "opensource"], ["开源免费", "github", "本地部署"]],
  [["国内", "国产", "免翻墙", "直连"], ["国内直连", "cn_native"]],
];

const SYNONYM_LOOKUP = new Map();
for (const [triggers, expansions] of SYNONYM_MAP) {
  const lowerExp = expansions.map((e) => e.toLowerCase());
  for (const tr of triggers) {
    SYNONYM_LOOKUP.set(tr.toLowerCase(), lowerExp);
  }
}

export function isDomesticTool(item) {
  if (!item) return false;
  if (item.region) return item.region === "domestic";
  if (item.access_mode) return item.access_mode === "cn_native";
  return Array.isArray(item.regions) && item.regions.includes("domestic");
}

export function formatAccessLabel(item, compact = false) {
  const am = item?.access_mode || "";
  if (am === "cn_native" || isDomesticTool(item)) return "国内直连";
  if (am === "intl_network") return compact ? "需国际网络" : "海外主流 · 需国际网络";
  if (item?.cn_featured) return compact ? "海外直连" : "海外直连 · 国内热推";
  return "海外直连";
}

export function expandTermGroup(term) {
  const t = String(term || "").toLowerCase();
  if (!t) return [];
  const extra = SYNONYM_LOOKUP.get(t);
  if (!extra) return [t];
  const out = [t];
  for (let i = 0; i < extra.length; i++) {
    if (extra[i] !== t && !out.includes(extra[i])) out.push(extra[i]);
  }
  return out;
}

export function expandSearchQuery(rawQuery) {
  const trimmed = String(rawQuery || "").trim().toLowerCase();
  if (!trimmed) return { groups: [], highlightTerms: [] };
  const tokens = trimmed.split(/\s+/).filter(Boolean).slice(0, 6);
  return {
    groups: tokens.map(expandTermGroup),
    highlightTerms: tokens,
  };
}

function buildAccessHaystack(accessMode, domFlag, cnFeatured) {
  if (domFlag || accessMode === "cn_native") {
    return "cn_native 国内直连";
  }
  if (accessMode === "intl_network") {
    return "intl_network 海外主流 · 需国际网络 海外";
  }
  return cnFeatured
    ? "overseas_direct 海外直连 海外可直连 海外直连 · 国内热推 海外"
    : "overseas_direct 海外直连 海外可直连 海外";
}

export function buildSearchDoc(item, rank = 0) {
  const nameL = (item.name || "").toLowerCase();
  const domL = (item.domain || "").toLowerCase();
  const cat = item.category || "其他工具";
  const catL = cat.toLowerCase();
  const pricing = item.pricing || "免费额度";
  const priceL = pricing.toLowerCase();
  const domFlag = isDomesticTool(item);
  const accessL = buildAccessHaystack(item.access_mode || "", domFlag, Boolean(item.cn_featured));
  const descL = (item.description || "").toLowerCase();
  const hay = `${nameL} ${domL} ${catL} ${priceL} ${accessL} ${descL}`;
  const srcCount = typeof item.sources_count === "number" ? item.sources_count : (item.sources?.length || 0);
  return {
    it: item,
    rank,
    nameL,
    domL,
    catL,
    priceL,
    accessL,
    descL,
    hay,
    domFlag,
    isHot: srcCount >= 2,
    isDev: DEV_CATEGORIES.has(cat),
  };
}

export function scoreDoc(doc, groups) {
  if (!groups || groups.length === 0) return doc.it.score || 0;
  let rel = 0;
  for (let g = 0; g < groups.length; g++) {
    const alts = groups[g];
    let matched = false;
    let best = 0;
    for (let a = 0; a < alts.length; a++) {
      const term = alts[a];
      if (!term) continue;
      // Exact-bound pruning: skip scanning long fields that cannot beat current `best`
      if (best >= 380) {
        if (doc.nameL === term) {
          best = 1200;
          matched = true;
          break;
        }
        if (best < 650 && doc.nameL.startsWith(term)) {
          best = 650;
          matched = true;
        }
        continue;
      }
      if (best >= 220) {
        if (doc.nameL === term) {
          best = 1200;
          matched = true;
          break;
        }
        if (doc.nameL.startsWith(term)) {
          best = 650;
          matched = true;
        } else if (doc.nameL.includes(term)) {
          best = 380;
          matched = true;
        } else if (best < 340 && (doc.domL === term || doc.domL.startsWith(term))) {
          best = 340;
          matched = true;
        }
        continue;
      }
      if (doc.nameL === term) {
        best = 1200;
        matched = true;
        break;
      }
      if (doc.nameL.startsWith(term)) {
        if (650 > best) best = 650;
        matched = true;
        continue;
      }
      if (doc.nameL.includes(term)) {
        if (380 > best) best = 380;
        matched = true;
        continue;
      }
      if (doc.domL === term || doc.domL.startsWith(term)) {
        if (340 > best) best = 340;
        matched = true;
        continue;
      }
      if (doc.priceL.includes(term) || doc.catL.includes(term) || doc.accessL.includes(term)) {
        if (220 > best) best = 220;
        matched = true;
        continue;
      }
      if (best >= 90) continue;
      if (doc.descL.includes(term)) {
        best = 90;
        matched = true;
        continue;
      }
      if (!matched) {
        const crossMatch = doc.hay
          ? doc.hay.includes(term)
          : doc.domL.includes(term) ||
            (term.includes(" ") && `${doc.nameL} ${doc.domL} ${doc.catL} ${doc.priceL} ${doc.accessL} ${doc.descL}`.includes(term));
        if (crossMatch) {
          if (40 > best) best = 40;
          matched = true;
        }
      }
    }
    if (!matched) return -1;
    rel += best;
  }
  return rel + (doc.it.score || 0) * 0.25;
}

// Pre-allocated frozen length-matched placeholders so `it.sources.length` works with 0 per-item array allocations
const SHARED_SOURCES_PLACEHOLDER = Array.from({ length: 16 }, (_, len) =>
  Object.freeze(Array.from({ length: len }, (__, idx) => `s${idx}`))
);
const DOMESTIC_REGIONS = Object.freeze(["domestic"]);
const OVERSEAS_REGIONS = Object.freeze(["overseas"]);

/**
 * Zero-allocation Columnar SoA Edge Pack view (`web/data/catalog-edge.json`).
 * Keeps columnar arrays in-place for sub-millisecond cold-start searches on Cloudflare Workers,
 * materializing full item objects only for the final matched slice (or lazily on `.items`/`.docs`).
 */
export function decodeEdgePack(pack) {
  const cols = pack?.cols || {};
  const ids = cols.id || [];
  const n = typeof pack?.count === "number" ? pack.count : ids.length;
  const slugs = cols.slug || [];
  const names = cols.name || [];
  const nameLs = cols.nameL || [];
  const urls = cols.url || [];
  const domains = cols.domain || [];
  const domLs = cols.domL || [];
  const descs = cols.desc || [];
  const descLs = cols.descL || [];
  const catIdxs = cols.cat || [];
  const priceIdxs = cols.pricing || [];
  const accessIdxs = cols.access || [];
  const regionIdxs = cols.region || [];
  const scores = cols.score || [];
  const srcCounts = cols.srcCount || [];

  const categories = pack?.categories || CATEGORY_META.map((c) => c.cat);
  const catLow = categories.map((c) => String(c || "其他工具").toLowerCase());
  const catIsDev = categories.map((c) => DEV_CATEGORIES.has(c));
  const pricings = pack?.pricings || ["完全免费", "免费额度", "付费订阅", "开源免费"];
  const priceLow = pricings.map((p) => String(p || "免费额度").toLowerCase());
  const accessModes = pack?.access_modes || ["cn_native", "overseas_direct", "intl_network"];
  const accessHay = accessModes.map((am) => buildAccessHaystack(am, am === "cn_native", false));

  const itemCache = new Array(n);
  let _allItems = null;
  let _allDocs = null;
  let _bySlug = null;
  let _byId = null;
  let _byCategory = null;

  function getItem(i) {
    let it = itemCache[i];
    if (it) return it;
    const domain = domains[i] || "";
    const rawUrl = urls[i] || "";
    const url = rawUrl
      ? (rawUrl.charCodeAt(0) === 47 ? `https://${domain}${rawUrl}` : rawUrl)
      : (domain ? `https://${domain}` : "");
    const ci = catIdxs[i] ?? 8;
    const pi = priceIdxs[i] ?? 1;
    const ai = accessIdxs[i] ?? 1;
    const access_mode = accessModes[ai] || "overseas_direct";
    const domFlag = regionIdxs[i] === 0 || access_mode === "cn_native";
    const srcCount = srcCounts[i] || 1;
    it = {
      id: ids[i] || "",
      slug: slugs[i] || "",
      name: names[i] || "",
      url,
      domain,
      description: descs[i] || "",
      category: categories[ci] || "其他工具",
      pricing: pricings[pi] || "免费额度",
      access_mode,
      region: domFlag ? "domestic" : "overseas",
      regions: domFlag ? DOMESTIC_REGIONS : OVERSEAS_REGIONS,
      score: scores[i] || 0,
      sources_count: srcCount,
      sources: SHARED_SOURCES_PLACEHOLDER[srcCount < 16 ? srcCount : 15],
    };
    itemCache[i] = it;
    return it;
  }

  function ensureAllItems() {
    if (!_allItems) {
      const arr = new Array(n);
      for (let i = 0; i < n; i++) arr[i] = getItem(i);
      _allItems = arr;
    }
    return _allItems;
  }

  const _soa = {
    n,
    names,
    nameLs,
    domains,
    domLs,
    descs,
    descLs,
    catIdxs,
    priceIdxs,
    accessIdxs,
    regionIdxs,
    scores,
    srcCounts,
    categories,
    catLow,
    catIsDev,
    pricings,
    priceLow,
    accessModes,
    accessHay,
    getItem,
  };

  return {
    _soa,
    getItem,
    get items() {
      return ensureAllItems();
    },
    get docs() {
      if (!_allDocs) {
        const arr = new Array(n);
        for (let i = 0; i < n; i++) {
          const it = getItem(i);
          const ci = catIdxs[i] ?? 8;
          const pi = priceIdxs[i] ?? 1;
          const ai = accessIdxs[i] ?? 1;
          const domFlag = it.region === "domestic";
          arr[i] = {
            it,
            rank: i,
            nameL: nameLs[i] !== undefined ? nameLs[i] : it.name.toLowerCase(),
            domL: domLs[i] !== undefined ? domLs[i] : it.domain.toLowerCase(),
            catL: catLow[ci] || "其他工具",
            priceL: priceLow[pi] || "免费额度",
            accessL: accessHay[ai] || buildAccessHaystack(it.access_mode, domFlag, false),
            descL: descLs[i] !== undefined ? descLs[i] : it.description.toLowerCase(),
            hay: "",
            domFlag,
            isHot: (srcCounts[i] || 1) >= 2,
            isDev: Boolean(catIsDev[ci]),
          };
        }
        _allDocs = arr;
      }
      return _allDocs;
    },
    get bySlug() {
      if (!_bySlug) {
        _bySlug = new Map();
        for (let i = 0; i < n; i++) {
          const s = slugs[i];
          if (s) _bySlug.set(s, getItem(i));
        }
      }
      return _bySlug;
    },
    get byId() {
      if (!_byId) {
        _byId = new Map();
        for (let i = 0; i < n; i++) {
          const id = ids[i];
          if (id) _byId.set(id, getItem(i));
        }
      }
      return _byId;
    },
    get byCategory() {
      if (!_byCategory) {
        const items = ensureAllItems();
        _byCategory = new Map();
        for (let i = 0; i < n; i++) {
          const it = items[i];
          let bucket = _byCategory.get(it.category);
          if (!bucket) {
            bucket = [];
            _byCategory.set(it.category, bucket);
          }
          bucket.push(it);
        }
        for (const [, arr] of _byCategory.entries()) {
          let unsorted = false;
          for (let i = 1; i < arr.length; i++) {
            if ((arr[i].score || 0) > (arr[i - 1].score || 0)) {
              unsorted = true;
              break;
            }
          }
          if (unsorted) {
            arr.sort((a, b) => (b.score || 0) - (a.score || 0) || (b.sources_count || 0) - (a.sources_count || 0));
          }
        }
      }
      return _byCategory;
    },
  };
}
