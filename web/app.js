import {
  initSiteNav,
  initThemeToggle,
  initTopBarScrollHide,
  createToast,
  bindSearchBox,
  bindTwoStepConfirm,
  copyWithFeedback,
  prefersReducedMotion,
  canTransitionDisplay,
  safeHttpUrl,
  renderToolAvatar,
  initSubmitToolDialog,
  openWechatOaDialog,
  queueToolClickBeacon,
  yieldToMain,
} from "./nav.js?v=13";
import {
  formatAccessLabel,
  expandSearchQuery,
} from "./search-core.js?v=1";
import {
  buildSearchIndexChunked,
  searchIndexed,
} from "./search-engine.js?v=1";

const CAT_ICONS = {
  "对话写作": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  "编程开发": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  "图像设计": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/></svg>`,
  "视频音频": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  "办公效率": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h8M8 13h5"/></svg>`,
  "Agent与自动化": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>`,
  "学习知识库": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`,
  "新品速递": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>`,
  "其他工具": `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
};

const QUICK_VIEWS = [
  { id: "all", label: "全部精选" },
  { id: "hot", label: "热门推荐" },
  { id: "domestic", label: "国内主流" },
  { id: "overseas", label: "海外主流" },
  { id: "dev", label: "开发效率" },
  { id: "favorites", label: "我的收藏" },
];

function displayCategoryName(cat) {
  return cat || "其他工具";
}

const FAVORITES_KEY = "ai_nav_hub_favorites_v1";
const REGION_KEY = "ai_nav_hub_region_v1";
const TRENDING_CACHE_KEY = "ai_nav_hub_trending_cache_v1";
const TRENDING_CACHE_TTL_MS = 15 * 60 * 1000;
const PAGE_BATCH = 60;
const SECTION_PREVIEW = 12;

const state = {
  catalog: null,
  globalCounts: null,
  isPartialCatalog: false,
  fullFetchPromise: null,
  items: [],
  searchIndex: null,
  itemById: new Map(),
  filtered: [],
  visibleLimit: PAGE_BATCH,
  region: loadRegion(),
  category: "全部",
  pricingFilter: "all",
  trendingOnly: false,
  trendingById: {},
  liveTrendingLoaded: false,
  liveTrendingPromise: null,
  query: "",
  slugById: {},
  favorites: loadFavorites(),
  favVersion: 0,
  lastSidebarKey: "",
  lastCatBarKey: "",
  searchRafId: 0,
  activeTool: null,
  pendingFavoritesRefresh: false,
  loadFailed: false,
  scrollspyObserver: null,
  scrollendHandler: null,
};

const els = {
  topBar: document.getElementById("topBar"),
  heroDock: document.getElementById("heroDock"),
  themeToggle: document.getElementById("themeToggle"),
  themeToggleLabel: document.getElementById("themeToggleLabel"),
  desktopSidebar: document.getElementById("desktopSidebar"),
  mobileSidebarHost: document.getElementById("mobileSidebarHost"),
  mobileDrawer: document.getElementById("mobileDrawer"),
  drawerOpen: document.getElementById("drawerOpen"),
  drawerClose: document.getElementById("drawerClose"),
  searchInput: document.getElementById("searchInput"),
  searchClear: document.getElementById("searchClear"),
  searchBox: document.querySelector(".search-box"),
  regionSegmented: document.getElementById("regionSegmented"),
  segmentedThumb: document.getElementById("segmentedThumb"),
  categoryBar: document.getElementById("categoryBar"),
  subFiltersBar: document.getElementById("subFiltersBar"),
  trendingSortPill: document.getElementById("trendingSortPill"),
  activeCatChip: document.getElementById("activeCatChip"),
  resultCounter: document.getElementById("resultCounter"),
  shareFavBtn: document.getElementById("shareFavBtn"),
  exportFavBtn: document.getElementById("exportFavBtn"),
  clearFavBtn: document.getElementById("clearFavBtn"),
  catalogContainer: document.getElementById("catalogContainer"),
  emptyState: document.getElementById("emptyState"),
  emptyTitle: document.getElementById("emptyTitle"),
  emptyDesc: document.getElementById("emptyDesc"),
  emptyResetBtn: document.getElementById("emptyResetBtn"),
  loadMoreWrap: document.getElementById("loadMoreWrap"),
  loadMoreBtn: document.getElementById("loadMoreBtn"),
  toolDialog: document.getElementById("toolDialog"),
  dialogAvatar: document.getElementById("dialogAvatar"),
  dialogTitle: document.getElementById("dialogTitle"),
  dialogDomain: document.getElementById("dialogDomain"),
  dialogDesc: document.getElementById("dialogDesc"),
  dialogRegionBadge: document.getElementById("dialogRegionBadge"),
  dialogPricingBadge: document.getElementById("dialogPricingBadge"),
  dialogCategoryBadge: document.getElementById("dialogCategoryBadge"),
  dialogAltsWrap: document.getElementById("dialogAltsWrap"),
  dialogAltsList: document.getElementById("dialogAltsList"),
  dialogVisitBtn: document.getElementById("dialogVisitBtn"),
  dialogDetailBtn: document.getElementById("dialogDetailBtn"),
  dialogCopyBtn: document.getElementById("dialogCopyBtn"),
  dialogCopyText: document.getElementById("dialogCopyText"),
  dialogPosterBtn: document.getElementById("dialogPosterBtn"),
  dialogFavBtn: document.getElementById("dialogFavBtn"),
  dialogFavText: document.getElementById("dialogFavText"),
  dialogReportBtn: document.getElementById("dialogReportBtn"),
  dialogCloseBtn: document.getElementById("dialogCloseBtn"),
  toast: document.getElementById("toast"),
};

function catSlug(cat) {
  return "cat-" + encodeURIComponent(cat).replace(/%/g, "_");
}

const showToast = createToast(els.toast);

window.addEventListener("storage", (e) => {
  if (e.key === FAVORITES_KEY) {
    state.favorites = loadFavorites();
    state.favVersion++;
    applyFilters(false);
  }
});

/* ---------- Mobile navigation drawer (modern-web-guidance: navigation-drawer) ---------- */
const drawerScroller = els.mobileDrawer.querySelector(".Drawer-scroller");
const drawerSheet = els.mobileDrawer.querySelector(".Drawer-sheet");

async function openDrawer() {
  els.mobileDrawer.showModal();
  if (!CSS.supports("scroll-initial-target", "nearest")) {
    drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: "instant" });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  drawerScroller.scrollTo({ left: 0, behavior: "auto" });
}

function closeDrawer() {
  if (!els.mobileDrawer.open) return;
  drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: "auto" });
}

if (!CSS.supports("animation-timeline: scroll()")) {
  drawerScroller.addEventListener("scroll", () => {
    const w = drawerSheet.offsetWidth || 1;
    const ratio = Math.max(0, Math.min(1, 1 - drawerScroller.scrollLeft / w));
    els.mobileDrawer.style.setProperty("--drawer-backdrop", String(ratio));
  });
}

const drawerVisibleThreshold = Math.max(0.001, 1 / Math.max(320, window.innerWidth));
const drawerObserver = new IntersectionObserver(
  (entries) => {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    if (entry.intersectionRatio < drawerVisibleThreshold && els.mobileDrawer.open) {
      els.mobileDrawer.close();
      els.drawerOpen.setAttribute("aria-expanded", "false");
    }
    if (entry.intersectionRatio === 1) {
      els.drawerOpen.setAttribute("aria-expanded", "true");
    }
  },
  { root: els.mobileDrawer, threshold: [drawerVisibleThreshold, 1] }
);
drawerObserver.observe(drawerSheet);

els.drawerOpen.addEventListener("click", openDrawer);
els.drawerClose.addEventListener("click", closeDrawer);
els.mobileDrawer.addEventListener("click", (e) => {
  if (!drawerSheet.contains(e.target)) closeDrawer();
});
els.mobileDrawer.addEventListener("cancel", (e) => {
  if (e.cancelable) {
    e.preventDefault();
    closeDrawer();
  }
});

/* ---------- Tool details dialog ---------- */
function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
}

async function closeTopLayer(dialogEl) {
  if (!dialogEl.open) return;
  if (!supportsTopLayerExit()) {
    dialogEl.setAttribute("data-closing", "");
    const animations = dialogEl.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400)),
      ]);
    }
    if (!dialogEl.hasAttribute("data-closing")) return;
    dialogEl.removeAttribute("data-closing");
  }
  dialogEl.close();
}

els.toolDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeTopLayer(els.toolDialog);
});

els.toolDialog.addEventListener("close", () => {
  if (state.pendingFavoritesRefresh) {
    state.pendingFavoritesRefresh = false;
    applyFilters(false);
  }
});

let pointerDownOutside = false;
function isEventOutsideDialog(event) {
  const rect = els.toolDialog.getBoundingClientRect();
  return (
    event.clientY < rect.top ||
    event.clientY > rect.top + rect.height ||
    event.clientX < rect.left ||
    event.clientX > rect.left + rect.width
  );
}

els.toolDialog.addEventListener("pointerdown", (event) => {
  pointerDownOutside = event.target === els.toolDialog && isEventOutsideDialog(event);
});

els.toolDialog.addEventListener("click", (event) => {
  if (event.target !== els.toolDialog) {
    pointerDownOutside = false;
    return;
  }
  const shouldDismiss = pointerDownOutside && isEventOutsideDialog(event);
  pointerDownOutside = false;
  if (!shouldDismiss) return;
  if (!("closedBy" in HTMLDialogElement.prototype) || !supportsTopLayerExit()) {
    closeTopLayer(els.toolDialog);
  }
});

els.dialogCloseBtn.addEventListener("click", () => closeTopLayer(els.toolDialog));

/* ---------- Storage helpers ---------- */
function safeGetStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSetStorage(key, val) {
  try { localStorage.setItem(key, val); } catch {}
}
function safeRemoveStorage(key) {
  try { localStorage.removeItem(key); } catch {}
}

function loadFavorites() {
  try {
    const raw = safeGetStorage(FAVORITES_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveFavorites() {
  safeSetStorage(FAVORITES_KEY, JSON.stringify([...state.favorites]));
}

function loadRegion() {
  const val = safeGetStorage(REGION_KEY);
  return ["all", "hot", "domestic", "overseas", "dev", "favorites"].includes(val) ? val : "all";
}

/* ---------- Segmented control thumb ---------- */
function positionThumb(instant = false) {
  if (!els.regionSegmented || els.regionSegmented.offsetWidth === 0) return;
  const activeBtn = els.regionSegmented.querySelector(".segmented__btn.is-active");
  if (!activeBtn) return;
  if (instant) els.regionSegmented.classList.remove("is-ready");
  els.segmentedThumb.style.width = `${activeBtn.offsetWidth}px`;
  els.segmentedThumb.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
  if (instant) {
    requestAnimationFrame(() => els.regionSegmented.classList.add("is-ready"));
  }
}

new ResizeObserver(() => positionThumb(false)).observe(els.regionSegmented);
document.fonts?.ready?.then(() => positionThumb(false));

/* ---------- Filtering & sidebar rendering ---------- */
function isSectionMode() {
  return (
    state.region === "all" &&
    state.category === "全部" &&
    state.pricingFilter === "all" &&
    !state.trendingOnly &&
    !state.query.trim()
  );
}

function getCategoryCountsForRegion(region) {
  if (state.isPartialCatalog && region === "all" && state.globalCounts?.by_category) {
    const counts = new Map();
    for (const [k, v] of Object.entries(state.globalCounts.by_category)) {
      counts.set(k, v);
    }
    return { counts, total: state.globalCounts.all ?? state.items.length };
  }
  if (region === "favorites") {
    const counts = new Map();
    let total = 0;
    for (const id of state.favorites) {
      const it = state.itemById.get(id);
      if (!it) continue;
      counts.set(it.category, (counts.get(it.category) || 0) + 1);
      total++;
    }
    return { counts, total };
  }
  const counts = state.searchIndex?.catCountsByRegion?.[region] || new Map();
  const total = state.searchIndex?.regionCounts?.[region] ?? 0;
  return { counts, total };
}

/* CSS Custom Highlight API (modern-web-guidance: highlight-text-ranges) */
function updateSearchHighlights(terms) {
  const cleanTerms = (terms || []).filter((t) => t.length >= 2);
  if (typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined") {
    CSS.highlights.clear();
    if (cleanTerms.length === 0 || !els.catalogContainer) return;
    const walker = document.createTreeWalker(els.catalogContainer, NodeFilter.SHOW_TEXT);
    const ranges = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !parent.matches(".tool-card__name, .tool-card__name *, .tool-card__desc, .tool-card__domain")) {
        continue;
      }
      const txt = node.textContent || "";
      const low = txt.toLowerCase();
      for (const term of cleanTerms) {
        let pos = low.indexOf(term);
        while (pos !== -1 && ranges.length < 240) {
          const r = new Range();
          r.setStart(node, pos);
          r.setEnd(node, pos + term.length);
          ranges.push(r);
          pos = low.indexOf(term, pos + term.length);
        }
      }
    }
    if (ranges.length > 0) {
      CSS.highlights.set("search-results", new Highlight(...ranges));
    }
  } else if (els.catalogContainer && cleanTerms.length > 0) {
    // Safe textContent <mark> fallback for older browsers without CSS.highlights
    const walker = document.createTreeWalker(els.catalogContainer, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement?.matches(".tool-card__name, .tool-card__desc")) nodes.push(n);
    }
    const term = cleanTerms[0];
    for (const textNode of nodes) {
      const text = textNode.textContent || "";
      let pos = text.toLowerCase().indexOf(term);
      if (pos === -1) continue;
      const frag = document.createDocumentFragment();
      let last = 0;
      while (pos !== -1) {
        frag.append(text.slice(last, pos));
        const mark = document.createElement("mark");
        mark.className = "search-mark";
        mark.textContent = text.slice(pos, pos + term.length);
        frag.append(mark);
        last = pos + term.length;
        pos = text.toLowerCase().indexOf(term, last);
      }
      frag.append(text.slice(last));
      textNode.replaceWith(frag);
    }
  }
}

function setRegion(nextRegion) {
  if (nextRegion === state.region && state.category === "全部") return;
  if (state.isPartialCatalog) hydrateFullCatalog();
  state.region = nextRegion;
  state.category = "全部";
  state.visibleLimit = PAGE_BATCH;
  safeSetStorage(REGION_KEY, nextRegion);
  els.regionSegmented.querySelectorAll(".segmented__btn").forEach((b) => {
    const active = b.dataset.region === nextRegion;
    b.classList.toggle("is-active", active);
    b.setAttribute("aria-selected", String(active));
  });
  const activeSeg = els.regionSegmented.querySelector(".segmented__btn.is-active");
  activeSeg?.scrollIntoView({
    inline: "nearest",
    block: "nearest",
    container: "nearest",
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
  positionThumb(false);
  applyFilters(true);
}

function computeRegionCounts() {
  let favCount = 0;
  if (state.isPartialCatalog) {
    favCount = state.favorites.size;
  } else {
    for (const id of state.favorites) {
      if (state.itemById.has(id)) favCount++;
    }
  }
  const idxCounts = state.searchIndex?.regionCounts;
  if (state.isPartialCatalog && state.globalCounts) {
    return {
      all: state.globalCounts.all ?? idxCounts?.all ?? state.items.length,
      hot: state.globalCounts.hot ?? idxCounts?.hot ?? 0,
      domestic: state.globalCounts.domestic ?? idxCounts?.domestic ?? 0,
      overseas: state.globalCounts.overseas ?? idxCounts?.overseas ?? 0,
      dev: state.globalCounts.dev ?? idxCounts?.dev ?? 0,
      favorites: favCount,
    };
  }
  return {
    all: idxCounts?.all ?? state.items.length,
    hot: idxCounts?.hot ?? 0,
    domestic: idxCounts?.domestic ?? 0,
    overseas: idxCounts?.overseas ?? 0,
    dev: idxCounts?.dev ?? 0,
    favorites: favCount,
  };
}

function renderSidebarInto(hostEl, isMobile = false, regionCounts = null, catCounts = null) {
  const rCounts = regionCounts || computeRegionCounts();
  const cCounts = catCounts || getCategoryCountsForRegion(state.region).counts;

  const frag = document.createDocumentFragment();

  // 1. Quick views
  const gQuick = document.createElement("div");
  gQuick.className = "sidebar-group";
  gQuick.innerHTML = `<h2 class="sidebar-group__title">快速选择</h2>`;
  const ulQuick = document.createElement("ul");
  ulQuick.className = "sidebar-list";
  for (const qv of QUICK_VIEWS) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sidebar-item" + (state.region === qv.id ? " is-active" : "");
    btn.innerHTML = `<span class="sidebar-item__left"><span class="sidebar-item__label">${qv.label}</span></span><span class="sidebar-item__count">${rCounts[qv.id]}</span>`;
    btn.addEventListener("click", () => {
      setRegion(qv.id);
      if (isMobile) closeDrawer();
    });
    li.appendChild(btn);
    ulQuick.appendChild(li);
  }
  gQuick.appendChild(ulQuick);
  frag.appendChild(gQuick);

  // 2. Categories (Scrollspy anchors in section overview mode, filter buttons otherwise)
  const gCats = document.createElement("div");
  gCats.className = "sidebar-group";
  gCats.innerHTML = `<h2 class="sidebar-group__title">分类导航</h2>`;
  const navCats = document.createElement("nav");
  navCats.className = "sidebar-list sidebar-cat-nav";
  navCats.setAttribute("aria-label", "分类快速导航");

  const sectionMode = isSectionMode();
  const navCategories = state.catalog?.categories || [];
  for (const cat of navCategories) {
    const cnt = cCounts.get(cat) || 0;
    if (cnt === 0) continue;
    const iconSvg = CAT_ICONS[cat] || CAT_ICONS["其他工具"];
    const el = document.createElement(sectionMode ? "a" : "button");
    if (sectionMode) {
      el.href = `#${catSlug(cat)}`;
      el.className = "sidebar-item sidebar-cat-link";
    } else {
      el.type = "button";
      el.className = "sidebar-item" + (state.category === cat ? " is-active" : "");
    }
    el.innerHTML = `<span class="sidebar-item__left"><span class="sidebar-item__icon" aria-hidden="true">${iconSvg}</span><span class="sidebar-item__label">${displayCategoryName(cat)}</span></span><span class="sidebar-item__count">${cnt}</span>`;
    el.addEventListener("click", () => {
      if (!sectionMode) {
        state.category = state.category === cat ? "全部" : cat;
        state.visibleLimit = PAGE_BATCH;
        applyFilters(true);
      }
      if (isMobile) closeDrawer();
    });
    navCats.appendChild(el);
  }
  gCats.appendChild(navCats);
  frag.appendChild(gCats);

  // 3. Compact quick actions (free submit + partner cooperation)
  const gActions = document.createElement("div");
  gActions.className = "sidebar-group";
  gActions.innerHTML = `<h2 class="sidebar-group__title">快捷入口</h2>`;
  const ulActions = document.createElement("ul");
  ulActions.className = "sidebar-list";

  const liSubmit = document.createElement("li");
  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "sidebar-item sidebar-item--action";
  submitBtn.setAttribute("command", "show-modal");
  submitBtn.setAttribute("commandfor", "submitToolDialog");
  submitBtn.innerHTML = `<span class="sidebar-item__left"><span class="sidebar-item__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span><span class="sidebar-item__label">免费提交工具</span></span>`;
  if (isMobile) {
    submitBtn.addEventListener("click", () => closeDrawer());
  }
  liSubmit.appendChild(submitBtn);
  ulActions.appendChild(liSubmit);

  const liPartner = document.createElement("li");
  const partnerLink = document.createElement("a");
  partnerLink.href = "./partner/";
  partnerLink.className = "sidebar-item sidebar-item--action";
  partnerLink.innerHTML = `<span class="sidebar-item__left"><span class="sidebar-item__icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg></span><span class="sidebar-item__label">商务合作与赞助</span></span>`;
  liPartner.appendChild(partnerLink);
  ulActions.appendChild(liPartner);

  gActions.appendChild(ulActions);
  frag.appendChild(gActions);

  hostEl.replaceChildren(frag);
}

function syncSidebars(regionCounts, catCounts, force = false) {
  const key = `${state.region}|${state.category}|${state.isPartialCatalog ? 1 : 0}|${state.items.length}|${state.favVersion}|${isSectionMode() ? 1 : 0}`;
  if (!force && key === state.lastSidebarKey) return;
  state.lastSidebarKey = key;
  renderSidebarInto(els.desktopSidebar, false, regionCounts, catCounts);
  renderSidebarInto(els.mobileSidebarHost, true, regionCounts, catCounts);
}

function setupScrollspy() {
  if (state.scrollspyObserver) {
    state.scrollspyObserver.disconnect();
    state.scrollspyObserver = null;
  }
  if (state.scrollendHandler) {
    document.removeEventListener("scrollend", state.scrollendHandler);
    state.scrollendHandler = null;
  }
  if (!isSectionMode()) return;

  const navLinks = [...document.querySelectorAll(".sidebar-cat-link")];
  const sections = [...document.querySelectorAll(".cat-section")];
  if (navLinks.length === 0 || sections.length === 0) return;

  if (CSS.supports("scroll-target-group: auto")) {
    const syncAriaCurrent = () => {
      navLinks.forEach((link) => {
        link.setAttribute("aria-current", link.matches(":target-current") ? "true" : "false");
      });
    };
    state.scrollendHandler = syncAriaCurrent;
    syncAriaCurrent();
    document.addEventListener("scrollend", state.scrollendHandler, { passive: true });
    return;
  }

  // Fallback for Firefox/Safari: IntersectionObserver aligned with sticky dock offset
  const stickyOffset =
    parseInt(getComputedStyle(document.documentElement).getPropertyValue("--sticky-offset"), 10) || 128;
  state.scrollspyObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          navLinks.forEach((link) => {
            const active = link.getAttribute("href") === `#${id}`;
            link.classList.toggle("target-current", active);
            link.setAttribute("aria-current", String(active));
          });
        }
      }
    },
    { rootMargin: `-${stickyOffset + 4}px 0px -72% 0px`, threshold: 0 }
  );
  sections.forEach((sec) => state.scrollspyObserver.observe(sec));
}

function updateCounts(precomputed = null) {
  const map = precomputed || computeRegionCounts();
  for (const [k, v] of Object.entries(map)) {
    const el = els.regionSegmented.querySelector(`[data-count="${k}"]`);
    if (el && el.textContent !== String(v)) el.textContent = String(v);
  }

  const showFavActions = state.region === "favorites" && map.favorites > 0;
  els.clearFavBtn.hidden = !showFavActions;
  if (els.shareFavBtn) els.shareFavBtn.hidden = !showFavActions;
  if (els.exportFavBtn) els.exportFavBtn.hidden = !showFavActions;
  if (els.clearFavBtn.hidden) clearFavConfirm.reset();

  positionThumb(false);
}

function renderCategories(counts, totalBaseLen, force = false) {
  const orderedCats = ["全部", ...(state.catalog?.categories || [])];
  if (state.category !== "全部" && !counts.get(state.category)) {
    state.category = "全部";
  }

  const catBarKey = `${state.region}|${state.category}|${state.isPartialCatalog ? 1 : 0}|${state.items.length}|${state.favVersion}`;
  if (!force && catBarKey === state.lastCatBarKey) return;
  state.lastCatBarKey = catBarKey;

  const frag = document.createDocumentFragment();
  for (const cat of orderedCats) {
    const num = cat === "全部" ? totalBaseLen : counts.get(cat) || 0;
    if (cat !== "全部" && num === 0) continue;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cat-pill" + (state.category === cat ? " is-active" : "");
    btn.setAttribute("aria-pressed", String(state.category === cat));
    btn.dataset.category = cat;
    btn.textContent = displayCategoryName(cat) + " ";

    const span = document.createElement("span");
    span.className = "cat-pill__num";
    span.textContent = String(num);
    btn.appendChild(span);

    btn.addEventListener("click", () => {
      state.category = state.category === cat && cat !== "全部" ? "全部" : cat;
      state.visibleLimit = PAGE_BATCH;
      if (state.isPartialCatalog && state.category !== "全部") {
        hydrateFullCatalog();
      }
      applyFilters(true);
    });
    frag.appendChild(btn);
  }

  els.categoryBar.replaceChildren(frag);
}

function updateCardFavButton(btnEl, item, nowFaved) {
  btnEl.classList.toggle("is-faved", nowFaved);
  btnEl.classList.remove("is-popping");
  void btnEl.offsetWidth;
  btnEl.classList.add("is-popping");
  btnEl.setAttribute("aria-pressed", String(nowFaved));
  btnEl.setAttribute("aria-label", nowFaved ? `取消收藏 ${item.name}` : `收藏 ${item.name}`);
  const poly = btnEl.querySelector("polygon");
  if (poly) poly.setAttribute("fill", nowFaved ? "currentColor" : "none");
}

function pricingChipClass(pricing) {
  if (pricing === "完全免费") return "tag-chip tag-chip--free";
  if (pricing === "开源免费") return "tag-chip tag-chip--oss";
  if (pricing === "付费订阅") return "tag-chip tag-chip--paid";
  return "tag-chip tag-chip--freemium";
}

function createCardElement(item, index, animateEnter, deferIndex = 16, hideCategoryChip = false) {
  const card = document.createElement("article");
  card.className = "tool-card";
  card.dataset.id = item.id;
  if (index >= deferIndex) card.classList.add("card-deferred");
  if (animateEnter && index < 16) {
    card.classList.add("is-entering");
    card.style.setProperty("--enter-delay", `${Math.min(index, 12) * 12}ms`);
  }
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `${item.name}，${displayCategoryName(item.category)}，点击查看详情`);

  const top = document.createElement("div");
  top.className = "tool-card__top";

  const head = document.createElement("div");
  head.className = "tool-card__head";

  const avatar = document.createElement("div");
  avatar.className = "tool-avatar";
  renderToolAvatar(avatar, item);

  const titles = document.createElement("div");
  titles.className = "tool-card__titles";

  const name = document.createElement("h3");
  name.className = "tool-card__name";
  name.textContent = item.name;

  const domain = document.createElement("p");
  domain.className = "tool-card__domain";
  domain.textContent = item.domain;

  titles.append(name, domain);
  head.append(avatar, titles);

  const quick = document.createElement("div");
  quick.className = "tool-card__quick";

  const favBtn = document.createElement("button");
  favBtn.type = "button";
  favBtn.dataset.favFor = item.id;
  const isFaved = state.favorites.has(item.id);
  favBtn.className = "icon-btn" + (isFaved ? " is-faved" : "");
  favBtn.setAttribute("aria-label", isFaved ? `取消收藏 ${item.name}` : `收藏 ${item.name}`);
  favBtn.setAttribute("aria-pressed", String(isFaved));
  favBtn.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" fill="${isFaved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;

  const safeHref = safeHttpUrl(item.url);
  if (safeHref) {
    const visitLink = document.createElement("a");
    visitLink.className = "icon-btn";
    visitLink.href = safeHref;
    visitLink.target = "_blank";
    visitLink.rel = "noopener noreferrer";
    visitLink.dataset.trackTool = item.id;
    visitLink.dataset.trackSource = "home";
    visitLink.setAttribute("aria-label", `直接访问 ${item.name}`);
    visitLink.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>`;
    quick.append(favBtn, visitLink);
  } else {
    quick.append(favBtn);
  }

  top.append(head, quick);

  const desc = document.createElement("p");
  desc.className = "tool-card__desc";
  desc.textContent = item.description || `${item.category} · ${item.domain}`;

  const foot = document.createElement("div");
  foot.className = "tool-card__foot";

  const tagsWrap = document.createElement("div");
  tagsWrap.className = "tool-card__tags";

  if (!hideCategoryChip) {
    const catTag = document.createElement("span");
    catTag.className = "tag-chip";
    catTag.textContent = displayCategoryName(item.category);
    tagsWrap.appendChild(catTag);
  }

  if (item.pricing) {
    const pTag = document.createElement("span");
    pTag.className = pricingChipClass(item.pricing);
    pTag.textContent = item.pricing;
    tagsWrap.appendChild(pTag);
  }

  const clicks7d = state.trendingById[item.id] || 0;
  if (clicks7d > 0) {
    const cTag = document.createElement("span");
    cTag.className = "tag-chip tag-chip--free";
    cTag.textContent = `${clicks7d} 次热击`;
    tagsWrap.appendChild(cTag);
  }

  const footRight = document.createElement("div");
  footRight.className = "tool-card__foot-right";

  const regHint = document.createElement("span");
  regHint.className = "region-hint";
  regHint.textContent = formatAccessLabel(item, true);
  footRight.appendChild(regHint);

  const tslug = item.slug || state.slugById?.[item.id];
  if (tslug) {
    const detailLink = document.createElement("a");
    detailLink.className = "tool-card__detail-link";
    detailLink.href = `./tool/${tslug}/`;
    detailLink.textContent = "详情 →";
    detailLink.setAttribute("aria-label", `查看 ${item.name} 详情与平替`);
    footRight.appendChild(detailLink);
  }

  foot.append(tagsWrap, footRight);
  card.append(top, desc, foot);
  return card;
}

/* Single delegated listeners on #catalogContainer (replaces 324+ per-card listeners) */
els.catalogContainer?.addEventListener("click", (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;

  const moreBtn = target.closest(".cat-section__more[data-cat]");
  if (moreBtn instanceof HTMLButtonElement) {
    state.category = moreBtn.dataset.cat || "全部";
    state.visibleLimit = PAGE_BATCH;
    if (state.isPartialCatalog) hydrateFullCatalog();
    applyFilters(true);
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    return;
  }

  const favBtn = target.closest("button[data-fav-for]");
  if (favBtn instanceof HTMLButtonElement) {
    e.stopPropagation();
    const item = state.itemById.get(favBtn.dataset.favFor || "");
    if (item) toggleFavorite(item, favBtn);
    return;
  }

  const detailLink = target.closest("a.tool-card__detail-link");
  if (detailLink instanceof HTMLAnchorElement) {
    e.stopPropagation();
    return;
  }

  const visitLink = target.closest("a[data-track-tool]");
  if (visitLink instanceof HTMLAnchorElement) {
    e.stopPropagation();
    const toolId = visitLink.dataset.trackTool;
    if (toolId) {
      queueToolClickBeacon(toolId, "./api/click", visitLink.dataset.trackSource || "home");
    }
    return;
  }

  const card = target.closest(".tool-card[data-id]");
  if (card instanceof HTMLElement) {
    const item = state.itemById.get(card.dataset.id || "");
    if (item) openDialog(item);
  }
});

els.catalogContainer?.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const target = e.target;
  if (!(target instanceof HTMLElement) || !target.matches(".tool-card[data-id]")) return;
  e.preventDefault();
  const item = state.itemById.get(target.dataset.id || "");
  if (item) openDialog(item);
});

function renderSectionedView(items, animateEnter, catCounts = null) {
  const byCat = new Map();
  for (const cat of state.catalog?.categories || []) {
    byCat.set(cat, []);
  }
  for (const it of items) {
    if (!byCat.has(it.category)) byCat.set(it.category, []);
    byCat.get(it.category).push(it);
  }

  const frag = document.createDocumentFragment();
  let globalIdx = 0;

  for (const [cat, list] of byCat.entries()) {
    if (list.length === 0) continue;
    const fullCount =
      (state.isPartialCatalog && state.globalCounts?.by_category?.[cat]) ||
      catCounts?.get(cat) ||
      list.length;

    const sec = document.createElement("section");
    sec.className = "cat-section";
    sec.id = catSlug(cat);
    sec.dataset.category = cat;
    sec.tabIndex = -1;

    const head = document.createElement("div");
    head.className = "cat-section__head";

    const titleWrap = document.createElement("div");
    titleWrap.className = "cat-section__title-wrap";
    titleWrap.innerHTML = `<span class="cat-section__icon" aria-hidden="true">${CAT_ICONS[cat] || CAT_ICONS["其他工具"]}</span><h2 class="cat-section__title">${cat}</h2><span class="cat-section__count">${fullCount} 款</span>`;

    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "cat-section__more";
    moreBtn.dataset.cat = cat;
    moreBtn.textContent = fullCount > SECTION_PREVIEW ? `查看全部 ${fullCount} 款 →` : "只看本类 →";

    head.append(titleWrap, moreBtn);

    const grid = document.createElement("div");
    grid.className = "cards-grid";
    const slice = list.slice(0, SECTION_PREVIEW);
    slice.forEach((it) => {
      grid.appendChild(createCardElement(it, globalIdx, animateEnter, 12, true));
      globalIdx++;
    });

    sec.append(head, grid);
    frag.appendChild(sec);
  }

  els.catalogContainer.replaceChildren(frag);
  els.loadMoreWrap.hidden = true;
}

function applyFilters(animateEnter = false) {
  if (state.searchRafId) {
    cancelAnimationFrame(state.searchRafId);
    state.searchRafId = 0;
  }

  const regionCounts = computeRegionCounts();
  updateCounts(regionCounts);

  const { counts: catCounts, total: totalBaseLen } = getCategoryCountsForRegion(state.region);
  renderCategories(catCounts, totalBaseLen);
  syncSidebars(regionCounts, catCounts);

  const { groups, highlightTerms } = expandSearchQuery(state.query);
  if (state.searchIndex) {
    const scoredMatches = searchIndexed(state.searchIndex, {
      groups,
      region: state.region,
      category: state.category,
      pricing: state.pricingFilter,
      favorites: state.favorites,
      trendingById: state.trendingById,
      trendingOnly: state.trendingOnly,
    });
    state.filtered = scoredMatches.map((x) => x.it);
  } else {
    state.filtered = [];
  }

  const totalDisplayed =
    state.isPartialCatalog && isSectionMode() && state.globalCounts?.all
      ? state.globalCounts.all
      : state.filtered.length;
  els.resultCounter.textContent = `共 ${totalDisplayed} 款`;

  if (els.activeCatChip) {
    if (state.category !== "全部") {
      els.activeCatChip.textContent = `${displayCategoryName(state.category)} ×`;
      els.activeCatChip.setAttribute("aria-label", `清除分类筛选：${displayCategoryName(state.category)}`);
      els.activeCatChip.hidden = false;
    } else {
      els.activeCatChip.hidden = true;
    }
  }

  if (state.filtered.length === 0) {
    els.catalogContainer.replaceChildren();
    els.emptyState.hidden = false;
    els.loadMoreWrap.hidden = true;
    if (state.region === "favorites" && state.favorites.size === 0) {
      els.emptyTitle.textContent = "还没有收藏任何工具";
      els.emptyDesc.textContent = "点击任意工具卡片右上角的星标，即可快速沉淀到你的个人常用区。";
      els.emptyResetBtn.textContent = "去逛逛全部工具";
    } else {
      els.emptyTitle.textContent = "没有找到匹配的工具";
      els.emptyDesc.textContent = "试试调整关键词，或切换回全部分类查看。";
      els.emptyResetBtn.textContent = "重置筛选条件";
    }
    setupScrollspy();
    updateSearchHighlights([]);
    return;
  }

  els.emptyState.hidden = true;

  if (isSectionMode() && !state.trendingOnly) {
    renderSectionedView(state.filtered, animateEnter, catCounts);
    updateSearchHighlights([]);
  } else {
    const shown = state.filtered.slice(0, state.visibleLimit);
    const grid = document.createElement("div");
    grid.className = "cards-grid";
    shown.forEach((it, idx) => grid.appendChild(createCardElement(it, idx, animateEnter, 16)));
    els.catalogContainer.replaceChildren(grid);
    updateSearchHighlights(highlightTerms);

    const remaining = state.filtered.length - shown.length;
    els.loadMoreWrap.hidden = remaining <= 0;
    if (remaining > 0) {
      els.loadMoreBtn.textContent = `展开更多（还有 ${remaining} 款）`;
    }
  }

  setupScrollspy();
}

/* ---------- Favorites ---------- */
function toggleFavorite(item, btnEl = null) {
  const wasFaved = state.favorites.has(item.id);
  const nowFaved = !wasFaved;
  if (wasFaved) {
    state.favorites.delete(item.id);
    if (!els.toolDialog.open) showToast(`已取消收藏 ${item.name}`);
  } else {
    state.favorites.add(item.id);
    if (!els.toolDialog.open) showToast(`已收藏 ${item.name}`);
  }
  saveFavorites();
  state.favVersion++;

  const cardBtn = btnEl || els.catalogContainer.querySelector(`[data-fav-for="${CSS.escape(item.id)}"]`);
  if (els.toolDialog.open && state.region === "favorites") {
    state.pendingFavoritesRefresh = true;
    if (cardBtn) updateCardFavButton(cardBtn, item, nowFaved);
    updateCounts();
  } else if (state.region !== "favorites") {
    if (cardBtn) updateCardFavButton(cardBtn, item, nowFaved);
    const rCounts = computeRegionCounts();
    updateCounts(rCounts);
    syncSidebars(rCounts, getCategoryCountsForRegion(state.region).counts);
  } else {
    applyFilters(false);
  }

  if (state.activeTool?.id === item.id) {
    els.dialogFavText.textContent = nowFaved ? "已收藏 ★" : "收藏";
  }
}

const clearFavConfirm = bindTwoStepConfirm(els.clearFavBtn, {
  idleText: "清空收藏",
  confirmText: "再次点击确认清空",
  onConfirm: () => {
    state.favorites.clear();
    saveFavorites();
    state.favVersion++;
    showToast("已清空全部收藏");
    applyFilters(false);
  },
});

els.shareFavBtn?.addEventListener("click", async () => {
  const ids = [...state.favorites].slice(0, 120);
  if (ids.length === 0) return;
  const shareUrl = `${location.origin}${location.pathname}?favs=${encodeURIComponent(ids.join(","))}`;
  const ok = await copyWithFeedback(shareUrl, els.shareFavBtn, showToast);
  if (ok) showToast(`已复制 ${ids.length} 款收藏工具分享链接`);
});

els.exportFavBtn?.addEventListener("click", async () => {
  if (state.isPartialCatalog) {
    await hydrateFullCatalog();
  }
  const favItems = state.items.filter((i) => state.favorites.has(i.id));
  if (favItems.length === 0) return;
  const escHtml = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const nowTs = Math.floor(Date.now() / 1000);
  const dtLines = favItems
    .map(
      (it) =>
        `    <DT><A HREF="${escHtml(it.url)}" ADD_DATE="${nowTs}">${escHtml(it.name)} — ${escHtml(displayCategoryName(it.category))}</A>`
    )
    .join("\n");
  const brandLabel = document.querySelector(".brand__name")?.textContent?.trim() || "AI 工具导航";
  const bookmarkHtml = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file. -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>${escHtml(brandLabel)}精选收藏</TITLE>
<H1>${escHtml(brandLabel)}精选收藏</H1>
<DL><p>
  <DT><H3 ADD_DATE="${nowTs}">AI 导航精选工具 (${favItems.length})</H3>
  <DL><p>
${dtLines}
  </DL><p>
</DL><p>
`;
  const blob = new Blob([bookmarkHtml], { type: "text/html;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = `AI导航精选收藏-${new Date().toISOString().slice(0, 10)}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
  showToast(`已导出 ${favItems.length} 款浏览器书签文件`);
  openWechatOaDialog({
    title: `已开始下载 ${favItems.length} 款收藏书签 ✓`,
    desc: "顺手领一份持续更新的《2026 国内直连免费 AI 精选书签包 + 提示词速查》：微信搜一搜关注公众号，回复口令即可免费获取。",
    keyword: "书签",
  });
});

/* ---------- Dialog details ---------- */
function openDialog(item) {
  state.activeTool = item;
  renderToolAvatar(els.dialogAvatar, item);
  els.dialogTitle.textContent = item.name;
  els.dialogDomain.textContent = item.domain;
  els.dialogDesc.textContent = item.description || "暂无详细介绍，点击下方按钮前往官网体验。";
  els.dialogRegionBadge.textContent = formatAccessLabel(item, false);
  if (els.dialogPricingBadge) {
    if (item.pricing) {
      els.dialogPricingBadge.textContent = item.pricing;
      els.dialogPricingBadge.hidden = false;
    } else {
      els.dialogPricingBadge.hidden = true;
    }
  }
  els.dialogCategoryBadge.textContent = displayCategoryName(item.category);

  const safeHref = safeHttpUrl(item.url);
  if (safeHref) {
    els.dialogVisitBtn.href = safeHref;
    els.dialogVisitBtn.hidden = false;
  } else {
    els.dialogVisitBtn.removeAttribute("href");
    els.dialogVisitBtn.hidden = true;
  }

  const tslug = item.slug || state.slugById?.[item.id];
  if (els.dialogDetailBtn) {
    if (tslug) {
      els.dialogDetailBtn.href = `./tool/${tslug}/`;
      els.dialogDetailBtn.hidden = false;
    } else {
      els.dialogDetailBtn.removeAttribute("href");
      els.dialogDetailBtn.hidden = true;
    }
  }

  if (els.dialogAltsWrap && els.dialogAltsList) {
    const domAlts = [];
    const docs = state.searchIndex?.docs;
    if (docs) {
      for (let i = 0; i < docs.length && domAlts.length < 3; i++) {
        const d = docs[i];
        if (d.domFlag && d.it.category === item.category && d.it.id !== item.id) {
          domAlts.push(d.it);
        }
      }
    } else {
      for (let i = 0; i < state.items.length && domAlts.length < 3; i++) {
        const cand = state.items[i];
        if (
          cand.id !== item.id &&
          cand.category === item.category &&
          (cand.access_mode === "cn_native" || cand.region === "domestic")
        ) {
          domAlts.push(cand);
        }
      }
    }
    if (domAlts.length > 0) {
      const frag = document.createDocumentFragment();
      for (const alt of domAlts) {
        const altSlug = alt.slug || state.slugById?.[alt.id];
        if (altSlug) {
          const link = document.createElement("a");
          link.className = "dialog-alts__chip";
          link.href = `./tool/${altSlug}/`;
          link.textContent = `${alt.name} →`;
          frag.appendChild(link);
        } else {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "dialog-alts__chip";
          btn.textContent = alt.name;
          btn.addEventListener("click", () => openDialog(alt));
          frag.appendChild(btn);
        }
      }
      els.dialogAltsList.replaceChildren(frag);
      els.dialogAltsWrap.hidden = false;
    } else {
      els.dialogAltsWrap.hidden = true;
    }
  }

  els.dialogCopyBtn.classList.remove("is-copied");
  els.dialogCopyText.textContent = "复制链接";
  els.dialogFavText.textContent = state.favorites.has(item.id) ? "已收藏 ★" : "收藏";

  els.toolDialog.removeAttribute("data-closing");
  els.toolDialog.showModal();
}

els.dialogVisitBtn?.addEventListener("click", () => {
  if (state.activeTool) queueToolClickBeacon(state.activeTool.id, "./api/click", "home-dialog");
});

els.dialogCopyBtn.addEventListener("click", () => {
  if (!state.activeTool) return;
  copyWithFeedback(state.activeTool.url, els.dialogCopyBtn, showToast, els.dialogCopyText);
});

els.dialogPosterBtn?.addEventListener("click", async () => {
  const item = state.activeTool;
  if (!item) return;
  const slug = item.slug || state.slugById?.[item.id] || "";
  const posterUrl = slug
    ? `./api/og?type=tool&slug=${encodeURIComponent(slug)}`
    : `./api/og?id=${encodeURIComponent(item.id)}`;
  els.dialogPosterBtn.disabled = true;
  try {
    const res = await fetch(posterUrl);
    if (!res.ok) throw new Error("og_failed");
    const svgText = await res.text();
    const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
    const objUrl = URL.createObjectURL(svgBlob);
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = objUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, 1200, 630);
    URL.revokeObjectURL(objUrl);

    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (pngBlob && typeof ClipboardItem === "function" && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
        showToast("已将高清分享海报复制至剪贴板，可直接粘贴发送！");
        return;
      } catch {}
    }
    if (pngBlob) {
      const dlUrl = URL.createObjectURL(pngBlob);
      const a = document.createElement("a");
      a.href = dlUrl;
      a.download = `${item.name}-AI导航分享卡.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
      showToast("已下载高清 PNG 分享海报！");
      return;
    }
  } catch {
    window.open(posterUrl, "_blank", "noopener");
  } finally {
    els.dialogPosterBtn.disabled = false;
  }
});

els.dialogReportBtn?.addEventListener("click", async () => {
  const item = state.activeTool;
  if (!item) return;
  els.dialogReportBtn.disabled = true;
  try {
    await fetch("./api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, name: item.name, url: item.url, reason: "user_dialog_report" }),
      priority: "low",
    });
    showToast(`已收到「${item.name}」异常反馈，下次巡检将优先核实！`);
  } catch {
    showToast("已记录反馈，感谢共建纯净导航！");
  } finally {
    els.dialogReportBtn.disabled = false;
  }
});

els.dialogFavBtn.addEventListener("click", () => {
  if (state.activeTool) toggleFavorite(state.activeTool);
});

/* ---------- Events & keyboard shortcuts ---------- */
els.regionSegmented.querySelectorAll(".segmented__btn").forEach((btn) => {
  btn.addEventListener("click", () => setRegion(btn.dataset.region));
});

function syncPricingPills() {
  els.subFiltersBar?.querySelectorAll("[data-pricing]").forEach((btn) => {
    const active = btn.dataset.pricing === state.pricingFilter;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

els.subFiltersBar?.querySelectorAll("[data-pricing]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const next = btn.dataset.pricing || "all";
    state.pricingFilter = state.pricingFilter === next && next !== "all" ? "all" : next;
    state.visibleLimit = PAGE_BATCH;
    if (state.isPartialCatalog && state.pricingFilter !== "all") {
      hydrateFullCatalog();
    }
    syncPricingPills();
    applyFilters(true);
  });
});

function applyTrendingPayload(data) {
  const rows = Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data?.trending)
      ? data.trending
      : null;
  if (!rows || rows.length === 0) return false;
  const map = {};
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row?.id && row.clicks > 0) map[row.id] = row.clicks;
  }
  if (Object.keys(map).length === 0) return false;
  state.trendingById = map;
  return true;
}

function ensureLiveTrending() {
  if (state.liveTrendingLoaded) return Promise.resolve();
  if (state.liveTrendingPromise) return state.liveTrendingPromise;

  try {
    const raw = sessionStorage.getItem(TRENDING_CACHE_KEY);
    if (raw) {
      const cached = JSON.parse(raw);
      if (cached && Date.now() - Number(cached.ts || 0) < TRENDING_CACHE_TTL_MS) {
        state.liveTrendingLoaded = true;
        if (applyTrendingPayload(cached) && state.items.length > 0 && state.trendingOnly) {
          applyFilters(false);
        }
        return Promise.resolve();
      }
    }
  } catch {}

  state.liveTrendingPromise = (async () => {
    try {
      const res = await fetch("./api/trending", { priority: "low" });
      if (!res.ok) return;
      const d = await res.json();
      state.liveTrendingLoaded = true;
      try {
        sessionStorage.setItem(TRENDING_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: d?.items || [] }));
      } catch {}
      if (applyTrendingPayload(d) && state.items.length > 0 && state.trendingOnly) {
        applyFilters(false);
      }
    } catch {
      // Static trending.json or default order remains active if live endpoint is unavailable
    } finally {
      state.liveTrendingPromise = null;
    }
  })();

  return state.liveTrendingPromise;
}

els.trendingSortPill?.addEventListener("click", () => {
  state.trendingOnly = !state.trendingOnly;
  state.visibleLimit = PAGE_BATCH;
  els.trendingSortPill.classList.toggle("is-active", state.trendingOnly);
  els.trendingSortPill.setAttribute("aria-pressed", String(state.trendingOnly));
  if (state.trendingOnly) {
    if (state.isPartialCatalog) hydrateFullCatalog();
    ensureLiveTrending();
  }
  applyFilters(true);
});

els.activeCatChip?.addEventListener("click", () => {
  state.category = "全部";
  state.visibleLimit = PAGE_BATCH;
  applyFilters(true);
});

const searchController = bindSearchBox({
  input: els.searchInput,
  clearBtn: els.searchClear,
  boxEl: els.searchBox,
  onChange: (val) => {
    state.query = val;
    state.visibleLimit = PAGE_BATCH;
    if (state.isPartialCatalog && val.trim()) {
      hydrateFullCatalog();
    }
    if (!state.searchRafId) {
      state.searchRafId = requestAnimationFrame(() => {
        state.searchRafId = 0;
        applyFilters(false);
      });
    }
  },
  enableGlobalShortcut: true,
});

els.emptyResetBtn.addEventListener("click", () => {
  if (state.loadFailed) {
    location.reload();
    return;
  }
  els.searchInput.value = "";
  state.query = "";
  state.category = "全部";
  state.pricingFilter = "all";
  state.trendingOnly = false;
  if (els.trendingSortPill) {
    els.trendingSortPill.classList.remove("is-active");
    els.trendingSortPill.setAttribute("aria-pressed", "false");
  }
  state.visibleLimit = PAGE_BATCH;
  syncPricingPills();
  searchController.sync();
  if (state.region === "favorites") {
    setRegion("all");
  } else {
    applyFilters(true);
  }
});

els.loadMoreBtn.addEventListener("click", () => {
  if (state.isPartialCatalog) hydrateFullCatalog();
  state.visibleLimit += PAGE_BATCH;
  applyFilters(false);
});

function renderCatalogSkeletons() {
  const grid = document.createElement("div");
  grid.className = "cards-grid";
  grid.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 6; i++) {
    const card = document.createElement("div");
    card.className = "skeleton-card";
    card.innerHTML = `<div class="skeleton-line skeleton-line--title"></div><div class="skeleton-line"></div><div class="skeleton-line skeleton-line--short"></div>`;
    grid.appendChild(card);
  }
  els.catalogContainer.replaceChildren(grid);
}

function syncStickyMetrics() {
  const topBarH = els.topBar?.getBoundingClientRect().height || 55;
  const heroSticky = els.heroDock && getComputedStyle(els.heroDock).position === "sticky";
  const heroH = heroSticky ? els.heroDock.getBoundingClientRect().height || 64 : 0;
  document.documentElement.style.setProperty("--topbar-h", `${Math.floor(topBarH)}px`);
  document.documentElement.style.setProperty("--sticky-offset", `${Math.round(topBarH + heroH + 12)}px`);
}

if (typeof ResizeObserver === "function") {
  const stickyRo = new ResizeObserver(syncStickyMetrics);
  if (els.topBar) stickyRo.observe(els.topBar);
  if (els.heroDock) stickyRo.observe(els.heroDock);
}

if (!CSS.supports("container-type", "scroll-state") && els.heroDock) {
  window.addEventListener(
    "scroll",
    () => {
      els.heroDock.classList.toggle("is-stuck", window.scrollY > 8);
    },
    { passive: true }
  );
}

/* ---------- Two-stage hot shard & chunked idle full hydration ---------- */
async function normalizeCatalogItemsChunked(rawItems) {
  return Array.isArray(rawItems) ? rawItems : [];
}

function hydrateFullCatalog({ priority = "auto" } = {}) {
  if (!state.isPartialCatalog) return Promise.resolve();
  if (state.fullFetchPromise) return state.fullFetchPromise;

  state.fullFetchPromise = (async () => {
    try {
      const fetchOpts = priority === "low" ? { priority: "low" } : {};
      const res = await fetch("./data/catalog.json", fetchOpts);
      if (!res.ok) return;
      const fullCatalog = await res.json();
      await yieldToMain();
      const fullItems = await normalizeCatalogItemsChunked(
        Array.isArray(fullCatalog.items) ? fullCatalog.items : []
      );
      const fullIndex = await buildSearchIndexChunked(fullItems, yieldToMain, 50);

      state.catalog = fullCatalog;
      state.items = fullItems;
      state.searchIndex = fullIndex;
      state.itemById = fullIndex.byId;
      state.isPartialCatalog = false;
      state.lastSidebarKey = "";
      state.lastCatBarKey = "";

      if (!isSectionMode() || state.trendingOnly) {
        applyFilters(false);
      } else {
        const rCounts = computeRegionCounts();
        const { counts: cCounts, total: totalBaseLen } = getCategoryCountsForRegion(state.region);
        updateCounts(rCounts);
        renderCategories(cCounts, totalBaseLen, true);
        syncSidebars(rCounts, cCounts, true);
        els.resultCounter.textContent = `共 ${state.items.length} 款`;

        const renderedSections = els.catalogContainer.querySelectorAll(".cat-section[data-category]");
        let nonEmptyCats = 0;
        for (const v of cCounts.values()) {
          if (v > 0) nonEmptyCats++;
        }
        if (renderedSections.length !== nonEmptyCats) {
          applyFilters(false);
        } else {
          renderedSections.forEach((sec) => {
            const cat = sec.dataset.category;
            const cnt = cCounts.get(cat);
            if (typeof cnt !== "number") return;
            const countEl = sec.querySelector(".cat-section__count");
            if (countEl) countEl.textContent = `${cnt} 款`;
            const moreBtn = sec.querySelector(".cat-section__more");
            if (moreBtn) {
              moreBtn.textContent = cnt > SECTION_PREVIEW ? `查看全部 ${cnt} 款 →` : "只看本类 →";
            }
          });
        }
      }
    } catch {
      // Keep working seamlessly on hot shard if full fetch fails on flaky connection
    } finally {
      state.fullFetchPromise = null;
    }
  })();

  return state.fullFetchPromise;
}

/* ---------- Bootstrap & data fetch ---------- */
async function init() {
  initSiteNav();
  initSubmitToolDialog(showToast);
  initTopBarScrollHide(els.topBar, { enabled: true });
  initThemeToggle(els.themeToggle, els.themeToggleLabel, showToast);
  const params = new URLSearchParams(location.search);
  const initialQ = params.get("q");
  const initialCat = params.get("cat");
  const initialPricing = params.get("pricing");
  const sharedFavs = params.get("favs");

  // Load static 7-day click snapshot (0 Edge Function calls); live /api/trending is fetched lazily on pill click
  fetch("./data/trending.json", { priority: "low" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (applyTrendingPayload(d) && state.items.length > 0 && state.trendingOnly) {
        applyFilters(false);
      }
    })
    .catch(() => {});

  // Prefetch full 4.3MB catalog at low priority ONLY when user focuses the search input
  els.searchInput?.addEventListener(
    "focus",
    () => {
      if (state.isPartialCatalog) hydrateFullCatalog({ priority: "low" });
    },
    { once: true }
  );

  if (initialPricing && ["完全免费", "开源免费", "免费额度", "付费订阅"].includes(initialPricing)) {
    state.pricingFilter = initialPricing;
    syncPricingPills();
  }

  let importedFavCount = 0;
  if (sharedFavs) {
    const ids = sharedFavs
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^[a-f0-9]{6,20}$/i.test(s))
      .slice(0, 200);
    if (ids.length > 0) {
      ids.forEach((id) => state.favorites.add(id));
      saveFavorites();
      state.favVersion++;
      state.region = "favorites";
      importedFavCount = ids.length;
      const cleanUrl = new URL(location.href);
      cleanUrl.searchParams.delete("favs");
      history.replaceState(null, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    }
  }

  if (initialQ && els.searchInput) {
    els.searchInput.value = initialQ;
    state.query = initialQ;
    searchController.sync();
  }
  if (initialCat && initialCat !== "划水摸鱼" && initialCat !== "影音娱乐") {
    state.region = "all";
    state.category = initialCat;
  }
  syncStickyMetrics();
  els.regionSegmented.querySelectorAll(".segmented__btn").forEach((b) => {
    const active = b.dataset.region === state.region;
    b.classList.toggle("is-active", active);
    b.setAttribute("aria-selected", String(active));
  });
  positionThumb(true);
  const hadPrerender = els.catalogContainer.childElementCount > 0;
  if (!hadPrerender) {
    renderCatalogSkeletons();
  }

  const needsFullImmediately = Boolean(
    initialQ || initialCat || initialPricing || sharedFavs || state.region !== "all"
  );

  try {
    let loadedHot = false;
    if (!needsFullImmediately) {
      try {
        const hotRes = await fetch("./data/catalog-hot.json");
        if (hotRes.ok) {
          const hotData = await hotRes.json();
          const hotItems = await normalizeCatalogItemsChunked(
            Array.isArray(hotData.items) ? hotData.items : []
          );
          const hotIndex = await buildSearchIndexChunked(hotItems, yieldToMain, 50);
          state.loadFailed = false;
          state.catalog = hotData;
          state.globalCounts = hotData.global_counts || null;
          state.isPartialCatalog = Boolean(hotData.is_partial);
          state.items = hotItems;
          state.searchIndex = hotIndex;
          state.itemById = hotIndex.byId;
          state.lastSidebarKey = "";
          state.lastCatBarKey = "";
          applyFilters(!hadPrerender);
          if (location.hash && /^#cat-/.test(location.hash)) {
            const hashTarget = document.getElementById(location.hash.slice(1));
            if (hashTarget) {
              requestAnimationFrame(() => hashTarget.scrollIntoView({ behavior: "instant", block: "start" }));
            }
          }
          loadedHot = true;
        }
      } catch {}
    }

    if (!loadedHot) {
      const res = await fetch("./data/catalog.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const catalog = await res.json();
      const fullItems = await normalizeCatalogItemsChunked(
        Array.isArray(catalog.items) ? catalog.items : []
      );
      const fullIndex = await buildSearchIndexChunked(fullItems, yieldToMain, 50);
      state.loadFailed = false;
      state.catalog = catalog;
      state.isPartialCatalog = false;
      state.items = fullItems;
      state.searchIndex = fullIndex;
      state.itemById = fullIndex.byId;
      state.lastSidebarKey = "";
      state.lastCatBarKey = "";
      applyFilters(!hadPrerender);
      if (importedFavCount > 0) {
        showToast(`已导入分享的 ${importedFavCount} 款精选 AI 工具`);
      }
    }
  } catch {
    state.loadFailed = true;
    els.catalogContainer.replaceChildren();
    els.resultCounter.textContent = "数据加载失败";
    els.emptyState.hidden = false;
    els.emptyTitle.textContent = "暂时无法读取工具索引";
    els.emptyDesc.textContent = "后台爬虫可能正在初始化，请稍后刷新页面重试。";
    els.emptyResetBtn.textContent = "重新加载";
  }
}

init();
