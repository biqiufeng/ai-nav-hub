export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export async function yieldToMain() {
  if ("scheduler" in window && typeof window.scheduler?.yield === "function") {
    return window.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

let supportsDisplayTransition;
export function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
    supportsDisplayTransition = false;
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  supportsDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return supportsDisplayTransition;
}

let avatarErrorDelegated = false;

export function initSiteNav() {
  if (!avatarErrorDelegated && typeof document !== "undefined") {
    avatarErrorDelegated = true;
    document.addEventListener(
      "error",
      (event) => {
        const el = event.target;
        if (el instanceof HTMLImageElement && el.closest(".tool-avatar")) {
          el.remove();
        }
      },
      true
    );
  }
  const header = document.querySelector(".site-header");
  const inner = header?.querySelector(".top-bar__inner");
  const menuList = document.getElementById("site-menu");
  const menuBtn = header?.querySelector(".menu-button");
  if (!header || !inner || !menuList) return;

  const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover");
  let lastCollapsedWidth = -1;
  let rafId = 0;

  if (!supportsPopover && menuBtn) {
    const closeFallback = (restoreFocus = false) => {
      if (!menuList.classList.contains("is-fallback-open")) return;
      menuList.classList.remove("is-fallback-open");
      menuBtn.setAttribute("aria-expanded", "false");
      if (restoreFocus) menuBtn.focus();
    };
    menuBtn.addEventListener("click", () => {
      const open = menuList.classList.toggle("is-fallback-open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => {
      if (!header.contains(e.target)) closeFallback(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeFallback(true);
    });
  }

  function updateLayout(force = false, knownWidth = -1) {
    const currentlyWide = header.classList.contains("is-wide");
    const headerWidth = knownWidth > 0 ? knownWidth : header.getBoundingClientRect().width;
    if (!force && !currentlyWide && headerWidth <= lastCollapsedWidth) {
      return;
    }
    // Mobile fast path: below 720px the full 7-item horizontal nav never fits; avoid forced reflow
    if (!currentlyWide && headerWidth > 0 && headerWidth < 720) {
      lastCollapsedWidth = Math.max(lastCollapsedWidth, headerWidth);
      return;
    }

    const wasOpen = supportsPopover && menuList.matches(":popover-open");
    header.classList.add("is-measuring");
    if (wasOpen) {
      try { menuList.hidePopover(); } catch {}
    }

    header.classList.add("is-wide");
    menuList.removeAttribute("popover");
    menuList.classList.remove("is-fallback-open");

    const fits = inner.scrollWidth <= inner.clientWidth + 1;

    if (fits) {
      lastCollapsedWidth = -1;
    } else {
      header.classList.remove("is-wide");
      if (supportsPopover) {
        menuList.setAttribute("popover", "auto");
        if (wasOpen) {
          try { menuList.showPopover(); } catch {}
        }
      }
      lastCollapsedWidth = headerWidth;
    }

    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => header.classList.remove("is-measuring"));
  }

  updateLayout(true);

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver((entries) => {
      const hEntry = entries.find((e) => e.target === header);
      const w = hEntry?.contentRect?.width || -1;
      updateLayout(false, w);
    });
    ro.observe(header);
    ro.observe(menuList);
  } else {
    window.addEventListener("resize", () => updateLayout(true), { passive: true });
  }
}

export function initThemeToggle(btn, labelEl, onToast) {
  if (!btn) return;
  const getMeta = () => document.querySelector('meta[name="color-scheme"]');
  const getEffective = () => {
    const mv = getMeta()?.content;
    if (mv === "light" || mv === "dark") return mv;
    try {
      const s = localStorage.getItem("color-scheme");
      if (s === "light" || s === "dark") return s;
    } catch {}
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };

  const syncAria = () => {
    const eff = getEffective();
    const nextLabel = eff === "dark" ? "切换到浅色外观" : "切换到深色外观";
    btn.setAttribute("aria-label", nextLabel);
    if (labelEl) labelEl.textContent = nextLabel;
  };

  btn.addEventListener("click", () => {
    const sys = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const cur = getEffective();
    const target = cur === "dark" ? "light" : "dark";
    try {
      if (target === sys) {
        localStorage.removeItem("color-scheme");
        getMeta().content = "light dark";
        onToast?.("已恢复跟随系统外观");
      } else {
        localStorage.setItem("color-scheme", target);
        getMeta().content = target;
        onToast?.(target === "dark" ? "已切换为深色外观" : "已切换为浅色外观");
      }
    } catch {}
    syncAria();
  });

  window.addEventListener("storage", (e) => {
    if (e.key === "color-scheme") {
      const valid = e.newValue === "light" || e.newValue === "dark" ? e.newValue : "light dark";
      getMeta().content = valid;
      syncAria();
    }
  });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", syncAria);
  syncAria();
}

export function initTopBarScrollHide(topBarEl, { enabled = true } = {}) {
  if (!topBarEl) return;
  if (!enabled) {
    topBarEl.dataset.stickyLocked = "true";
    topBarEl.classList.remove("is-hidden");
    return;
  }
  if (CSS.supports("container-type", "scroll-state")) return;

  let lastY = window.scrollY;
  let barHeight = topBarEl.offsetHeight || 56;
  window.addEventListener("resize", () => {
    barHeight = topBarEl.offsetHeight || 56;
  }, { passive: true });
  window.addEventListener(
    "scroll",
    () => {
      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const y = Math.max(0, Math.min(window.scrollY, maxY));
      if (Math.abs(y - lastY) < 6 && y > 0) return;
      topBarEl.classList.toggle("is-hidden", y > lastY && y > barHeight);
      lastY = y;
    },
    { passive: true }
  );
}

export function createToast(toastEl) {
  if (!toastEl) return () => {};
  let timer = null;

  async function hideToast() {
    if (toastEl.hidden) return;
    if (canTransitionDisplay()) {
      toastEl.hidden = true;
      return;
    }
    toastEl.setAttribute("data-closing", "");
    const animations = toastEl.getAnimations();
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 350)),
      ]);
    }
    if (toastEl.hasAttribute("data-closing")) {
      toastEl.removeAttribute("data-closing");
      toastEl.hidden = true;
    }
  }

  return function showToast(msg, { force = false } = {}) {
    if (!force && document.querySelector("dialog[open]")) return;
    clearTimeout(timer);
    toastEl.removeAttribute("data-closing");
    toastEl.textContent = msg;
    toastEl.hidden = false;
    try {
      if (typeof document.ariaNotify === "function") {
        document.ariaNotify(msg);
      }
    } catch {}
    timer = setTimeout(hideToast, 2200);
  };
}

export function bindSearchBox({ input, clearBtn, boxEl, onChange, enableGlobalShortcut = true }) {
  if (!input) return { sync: () => {} };

  const sync = () => {
    const hasVal = input.value.length > 0;
    boxEl?.classList.toggle("has-value", hasVal);
    if (clearBtn) clearBtn.hidden = !hasVal;
  };

  input.addEventListener("input", () => {
    sync();
    onChange?.(input.value);
  });

  clearBtn?.addEventListener("click", () => {
    input.value = "";
    sync();
    input.focus();
    onChange?.("");
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (input.value) {
        e.preventDefault();
        input.value = "";
        sync();
        onChange?.("");
      } else {
        input.blur();
      }
    }
  });

  if (enableGlobalShortcut) {
    document.addEventListener("keydown", (e) => {
      if (
        e.target instanceof Element &&
        (e.target.matches("input, textarea, select, [contenteditable]") ||
          document.querySelector("dialog[open]"))
      ) {
        return;
      }
      if (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        input.focus();
        input.select?.();
      }
    });
  }

  sync();
  return { sync };
}

const copyTimers = new WeakMap();

export async function copyWithFeedback(text, btn, onToast, labelEl = null) {
  if (!btn) return false;
  const targetEl = labelEl || btn;
  if (!btn.dataset.idleLabel) {
    btn.dataset.idleLabel = targetEl.textContent;
  }

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
      const mount = btn.closest("dialog") || document.body;
      mount.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (!ok) throw new Error("copy failed");
    }

    clearTimeout(copyTimers.get(btn));
    targetEl.textContent = "已复制 ✓";
    btn.classList.add("is-copied");
    const timer = setTimeout(() => {
      targetEl.textContent = btn.dataset.idleLabel;
      btn.classList.remove("is-copied");
    }, 1600);
    copyTimers.set(btn, timer);
    return true;
  } catch {
    onToast?.("复制失败，请手动复制", { force: true });
    return false;
  }
}

export function bindTwoStepConfirm(btn, { idleText, confirmText, timeoutMs = 4000, onConfirm }) {
  if (!btn) return { reset: () => {} };
  let timer = null;

  const reset = () => {
    clearTimeout(timer);
    timer = null;
    btn.classList.remove("is-confirm");
    btn.textContent = idleText;
  };

  btn.addEventListener("click", () => {
    if (!btn.classList.contains("is-confirm")) {
      btn.classList.add("is-confirm");
      btn.textContent = confirmText;
      timer = setTimeout(reset, timeoutMs);
      return;
    }
    reset();
    onConfirm?.();
  });

  return { reset };
}

export function setRefreshBusy(btn, busy, idleLabel = "刷新", busyLabel = "刷新中…") {
  if (!btn) return;
  btn.disabled = busy;
  btn.setAttribute("aria-busy", String(busy));
  btn.classList.toggle("is-loading", busy);
  const lbl = btn.querySelector(".btn-label");
  if (lbl) lbl.textContent = busy ? busyLabel : idleLabel;
}

const AGGREGATOR_HOSTS = new Set([
  "ai.codefather.cn",
  "futuretools.io",
  "futuretools.link",
  "futurepedia.io",
  "producthunt.com",
  "ai-bot.cn",
  "ai-zhiku.com",
  "aibase.com",
  "baoboxs.com",
]);

const AVATAR_PALETTE = [
  "#0A84FF", "#5E5CE6", "#BF5AF2", "#FF375F",
  "#FF9F0A", "#30B0C7", "#34C759", "#AF52DE",
];

export function safeHttpUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  try {
    const parsed = new URL(raw.trim(), location.href);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}

function hashAvatarColor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length];
}

export function renderToolAvatar(container, item) {
  container.textContent = "";
  const seed = item.domain || item.name || "?";
  const letter = (item.name || item.domain || "?").trim().charAt(0).toUpperCase();
  container.style.setProperty("--avatar-bg", hashAvatarColor(seed));
  const fallback = document.createElement("span");
  fallback.textContent = letter;
  container.appendChild(fallback);

  // Never cascade broken/missing external icons into server-side icon proxy calls;
  // fall back cleanly to the crisp CSS letter avatar on error (0 Function invocations).
  const primaryIcon = safeHttpUrl(item.icon);
  if (!primaryIcon) return;

  const img = document.createElement("img");
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", () => img.remove(), { once: true });
  img.src = primaryIcon;
  container.appendChild(img);
}

/* ---------- Invoker Commands & Declarative Copy / Submit Dialog ---------- */
let invokersBootstrapped = false;
let lastCopyLiveMsg = "";
const declarativeCopyTimers = new WeakMap();

function legacySyncCopy(text) {
  const previousFocus = document.activeElement;
  const field = Object.assign(document.createElement("textarea"), { value: text });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none;";
  (document.querySelector("dialog[open]") || document.body).append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

function reportDeclarativeCopy(button, ok) {
  const tip = button.nextElementSibling;
  clearTimeout(declarativeCopyTimers.get(button));
  button.removeAttribute("data-copied");
  button.removeAttribute("data-failed");
  let message = ok ? "已复制 ✓" : "复制失败";
  if (message === lastCopyLiveMsg) message += "\u00A0";
  lastCopyLiveMsg = message;
  if (tip) tip.textContent = "";
  void button.offsetWidth;
  button.setAttribute(ok ? "data-copied" : "data-failed", "");
  if (tip) {
    requestAnimationFrame(() => {
      tip.textContent = message;
    });
  }
  declarativeCopyTimers.set(
    button,
    setTimeout(() => {
      button.removeAttribute("data-copied");
      button.removeAttribute("data-failed");
      if (tip) tip.textContent = "";
    }, 2000)
  );
}

async function runDeclarativeCopy(button, target) {
  if (!button || !target) return;
  const text = target.matches("input, textarea")
    ? target.value.trim()
    : (target.innerText || target.textContent || "").trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportDeclarativeCopy(button, true);
  } catch {
    if (legacySyncCopy(text)) {
      reportDeclarativeCopy(button, true);
    } else {
      reportDeclarativeCopy(button, false);
    }
  }
}

function closeAnimatedDialog(dialogEl) {
  if (!dialogEl?.open) return;
  const supportsExit = Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
  if (!supportsExit) {
    dialogEl.setAttribute("data-closing", "");
    const animations = dialogEl.getAnimations({ subtree: true });
    Promise.race([
      Promise.allSettled(animations.map((a) => a.finished)),
      new Promise((r) => setTimeout(r, 320)),
    ]).then(() => {
      if (!dialogEl.hasAttribute("data-closing")) return;
      dialogEl.removeAttribute("data-closing");
      dialogEl.close();
    });
    return;
  }
  dialogEl.close();
}

function ensureInvokerSupport() {
  if (invokersBootstrapped) return;
  invokersBootstrapped = true;

  if (!("commandForElement" in HTMLButtonElement.prototype)) {
    import("https://esm.run/invokers-polyfill").catch(() => {});
  }

  document.addEventListener(
    "command",
    (event) => {
      if (typeof event.command === "string" && event.command.startsWith("--copy")) {
        runDeclarativeCopy(event.source, event.target);
      }
    },
    true
  );

  if (!("CommandEvent" in window)) {
    document.addEventListener("click", (event) => {
      if (event.defaultPrevented || "commandForElement" in HTMLButtonElement.prototype) return;
      const btn = event.target instanceof Element ? event.target.closest("button[command][commandfor]") : null;
      if (!btn) return;
      const cmd = btn.getAttribute("command") || "";
      const targetId = btn.getAttribute("commandfor") || "";
      const target = targetId ? document.getElementById(targetId) : null;
      if (!target) return;

      if (cmd.startsWith("--copy")) {
        runDeclarativeCopy(btn, target);
      } else if (cmd === "show-modal" && target instanceof HTMLDialogElement) {
        target.removeAttribute("data-closing");
        if (!target.open) target.showModal();
      } else if (cmd === "close" && target instanceof HTMLDialogElement) {
        closeAnimatedDialog(target);
      }
    });
  }
}

/* ---------- Deferred click telemetry (modern-web-guidance: full-session-analytics) ---------- */
globalThis.fetchLater ??= function fetchLater(url, init = {}) {
  let timeoutHandle;
  let activated = false;

  function sendNow() {
    if (!(init.signal && init.signal.aborted)) {
      if (
        "keepalive" in Request.prototype ||
        init.method !== "POST" ||
        init.headers
      ) {
        fetch(url, Object.assign({}, init, { keepalive: true, priority: "low" })).catch(() => {});
        activated = true;
      } else {
        activated = navigator.sendBeacon(url, init.body);
      }
    }
    destroy();
  }

  function destroy() {
    document.removeEventListener("visibilitychange", sendNow);
    clearTimeout(timeoutHandle);
  }

  if (document.visibilityState === "hidden") {
    queueMicrotask(sendNow);
  } else {
    document.addEventListener("visibilitychange", sendNow);
    if (typeof init.activateAfter === "number" && init.activateAfter >= 0) {
      timeoutHandle = setTimeout(sendNow, init.activateAfter);
    }
  }

  if (init.signal) {
    init.signal.addEventListener("abort", destroy);
  }

  return {
    get activated() {
      return activated;
    },
  };
};

const pendingClickIds = new Set();
let lastClickSource = "/";
let clickBeaconController = null;
let clickBeaconResult = null;

export function queueToolClickBeacon(toolId, endpoint = "/api/click", sourcePath = "") {
  const id = String(toolId || "").trim().toLowerCase();
  if (!/^[a-f0-9]{6,24}$/.test(id)) return;

  // Reset the event queue once the previously scheduled beacon has activated (batch-analytics-events)
  if (clickBeaconResult?.activated || pendingClickIds.size >= 8) {
    pendingClickIds.clear();
    clickBeaconController = null;
    clickBeaconResult = null;
  }

  pendingClickIds.add(id);

  const rawSource = String(sourcePath || (typeof location !== "undefined" ? location.pathname : "/") || "/").trim();
  lastClickSource = rawSource.slice(0, 80) || "/";

  if (clickBeaconController) {
    clickBeaconController.abort();
  }
  clickBeaconController = new AbortController();
  const snapshot = [...pendingClickIds].slice(-8);

  try {
    clickBeaconResult = globalThis.fetchLater(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: snapshot, source: lastClickSource }),
      signal: clickBeaconController.signal,
      activateAfter: 2500,
    });
  } catch {
    // Respect origin quota limits gracefully
  }
}

let submitLazyListenerWired = false;
let submitToastHandler = null;

function createSubmitToolDialogEl() {
  const origin = typeof location !== "undefined" ? location.origin : "https://dlzbkj-ai.pages.dev";
  const brand = document.querySelector(".brand__name")?.textContent?.trim() || "AI 导航聚合站";
  const escAttr = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const safeOrigin = escAttr(origin);
  const safeBrand = escAttr(brand);

  const tpl = document.createElement("template");
  tpl.innerHTML = `<dialog class="tool-dialog submit-dialog" id="submitToolDialog" closedby="any" aria-labelledby="submitDialogTitle">
    <div class="tool-dialog__surface submit-dialog__surface">
      <div class="tool-dialog__header">
        <div class="tool-dialog__titles">
          <h2 class="tool-dialog__title" id="submitDialogTitle">免费提交 AI 工具收录</h2>
          <p class="tool-dialog__domain">免登录直投审核队列 · 欢迎自荐或推荐优质 AI 产品与开源项目</p>
        </div>
        <button class="icon-btn" id="submitDialogCloseBtn" type="button" command="close" commandfor="submitToolDialog" aria-label="关闭提交弹窗">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>
      <form class="submit-form" id="submitToolForm" action="/api/submit" method="POST" aria-labelledby="submitDialogTitle" novalidate>
        <input type="text" name="website_hp" tabindex="-1" aria-hidden="true" autocomplete="off" class="sr-only">
        <div class="form-field">
          <label for="subToolName">工具名称 <span class="req-mark" aria-hidden="true">*</span></label>
          <input id="subToolName" name="name" type="text" maxlength="60" enterkeyhint="next" required aria-invalid="false" autofocus placeholder="例如：DeepSeek / 秘塔 AI 搜索">
        </div>
        <div class="form-field">
          <label for="subToolUrl">官网链接 <span class="req-mark" aria-hidden="true">*</span></label>
          <input id="subToolUrl" name="url" type="url" inputmode="url" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" required aria-invalid="false" placeholder="https://example.com">
        </div>
        <div class="form-field">
          <label for="subToolCat">推荐分类</label>
          <select id="subToolCat" name="category" aria-invalid="false">
            <option value="对话写作">对话写作</option>
            <option value="编程开发">编程开发</option>
            <option value="图像设计">图像设计</option>
            <option value="视频音频">视频音频</option>
            <option value="办公效率">办公效率</option>
            <option value="Agent与自动化">Agent与自动化</option>
            <option value="学习知识库">学习知识库</option>
            <option value="新品速递">新品速递</option>
            <option value="其他工具">其他工具</option>
          </select>
        </div>
        <div class="form-field">
          <label for="subToolDesc">核心亮点简介 <span class="req-mark" aria-hidden="true">*</span></label>
          <textarea id="subToolDesc" name="description" rows="3" maxlength="240" required aria-invalid="false" placeholder="简述核心功能、适用人群与免费额度（200 字以内）"></textarea>
        </div>
        <fieldset class="submit-tier-group">
          <legend>选择收录通道</legend>
          <div class="submit-tier-grid">
            <label class="submit-tier-card" for="subPlanFree">
              <input id="subPlanFree" type="radio" name="plan" value="free" checked>
              <span class="submit-tier-card__body">
                <span class="submit-tier-card__top">
                  <span class="submit-tier-card__name">免费排队</span>
                  <span class="submit-tier-card__price">¥0</span>
                </span>
                <span class="submit-tier-card__desc">3–7 天常规人工审核，标准目录收录</span>
              </span>
            </label>
            <label class="submit-tier-card" for="subPlanBadge">
              <input id="subPlanBadge" type="radio" name="plan" value="badge">
              <span class="submit-tier-card__body">
                <span class="submit-tier-card__top">
                  <span class="submit-tier-card__name">徽章互换加急</span>
                  <span class="submit-tier-card__price">¥0</span>
                </span>
                <span class="submit-tier-card__desc">挂本站徽章，24h 优先审核 + DoFollow +80 分</span>
              </span>
            </label>
            <label class="submit-tier-card" for="subPlanFast">
              <input id="subPlanFast" type="radio" name="plan" value="fast_track">
              <span class="submit-tier-card__body">
                <span class="submit-tier-card__top">
                  <span class="submit-tier-card__name">极速通道 + VS 页<span class="submit-tier-card__tag">推荐</span></span>
                  <span class="submit-tier-card__price">¥49 / $9</span>
                </span>
                <span class="submit-tier-card__desc">一次性买断 · 24h 上线 + 永久 DoFollow + 定制 1 篇竞品对比页</span>
              </span>
            </label>
            <label class="submit-tier-card" for="subPlanGeo">
              <input id="subPlanGeo" type="radio" name="plan" value="geo_mcp">
              <span class="submit-tier-card__body">
                <span class="submit-tier-card__top">
                  <span class="submit-tier-card__name">GEO / MCP 认证包</span>
                  <span class="submit-tier-card__price">¥129 / $19</span>
                </span>
                <span class="submit-tier-card__desc">含极速通道全部权益 + llms.txt 精选推荐 + 7 天分类试投</span>
              </span>
            </label>
          </div>
        </fieldset>
        <div class="form-field">
          <label for="subToolContact">联系邮箱或微信 <span class="req-mark" id="subContactReqMark" aria-hidden="true" hidden>*</span><span class="opt-mark" id="subContactHint">（选填 · 用于审核上线通知，绝不公开）</span></label>
          <input id="subToolContact" name="contact" type="text" maxlength="80" autocomplete="email" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" aria-invalid="false" placeholder="例如：founder@example.com 或微信号">
        </div>
        <p class="submit-form__error" id="subFormError" role="status" aria-live="polite"></p>
        <pre class="sr-only"><code id="subMarkdownSnippet"></code></pre>
        <div class="tool-dialog__actions submit-form__actions">
          <button class="btn-primary" id="subPrimaryBtn" type="submit">免登录一键提交（免费排队）</button>
          <span class="copy-wrap">
            <button class="btn-secondary copy-button" id="subCopyBtn" type="button" command="--copy" commandfor="subMarkdownSnippet">复制收录信息</button>
            <span class="copy-tip" id="subCopyTip" role="status"></span>
          </span>
          <button class="btn-secondary" id="subGithubBtn" type="button">GitHub Issue 备份提交</button>
        </div>
        <details class="faq-item" id="subBadgeDetails" style="margin-top:12px;">
          <summary style="padding:10px 14px;font-size:13px;">获取「已收录徽章」官网嵌入代码（免费解锁 24h 加急 + DoFollow +80 分）</summary>
          <div class="faq-item__body" style="padding:10px 14px;">
            <p style="margin:0 0 8px;font-size:12.5px;">将以下徽章代码添加至贵站页脚或 README，提交时系统将自动检出并置顶审核、解锁官网 DoFollow 直链：</p>
            <pre class="sr-only"><code id="subBadgeCode">&lt;a href="${safeOrigin}/" target="_blank" rel="noopener"&gt;&lt;img src="${safeOrigin}/badge.svg" alt="已收录于 ${safeBrand}" width="212" height="36"&gt;&lt;/a&gt;</code></pre>
            <span class="copy-wrap">
              <button class="btn-secondary copy-button" type="button" command="--copy" commandfor="subBadgeCode" style="padding:6px 12px;font-size:12.5px;">一键复制 SVG 徽章代码</button>
              <span class="copy-tip" role="status"></span>
            </span>
          </div>
        </details>
      </form>
    </div>
  </dialog>`;
  const dialog = tpl.content.firstElementChild;
  document.body.appendChild(dialog);
  return dialog;
}

function wireSubmitToolDialog(dialog, onToast) {
  const form = dialog.querySelector("#submitToolForm");
  if (!(dialog instanceof HTMLDialogElement) || !(form instanceof HTMLFormElement)) return;
  if (dialog.dataset.wired === "true") return;
  dialog.dataset.wired = "true";

  const nameInput = dialog.querySelector("#subToolName");
  const urlInput = dialog.querySelector("#subToolUrl");
  const catSelect = dialog.querySelector("#subToolCat");
  const descInput = dialog.querySelector("#subToolDesc");
  const contactInput = dialog.querySelector("#subToolContact");
  const contactReqMark = dialog.querySelector("#subContactReqMark");
  const contactHint = dialog.querySelector("#subContactHint");
  const badgeDetails = dialog.querySelector("#subBadgeDetails");
  const planRadios = [...form.querySelectorAll('input[name="plan"]')];
  const hpInput = form.querySelector('input[name="website_hp"]');
  const errEl = dialog.querySelector("#subFormError");
  const snippetEl = dialog.querySelector("#subMarkdownSnippet");
  const primaryBtn = dialog.querySelector("#subPrimaryBtn") || form.querySelector('button[type="submit"]');
  const githubBtn = dialog.querySelector("#subGithubBtn");
  const mailBtn = dialog.querySelector("#subMailBtn");
  const closeBtn = dialog.querySelector("#submitDialogCloseBtn");

  const PLAN_BUTTON_LABELS = {
    free: "免登录一键提交（免费排队）",
    badge: "校验徽章并加急提交（¥0）",
    fast_track: "提交并锁定极速通道（一次性 ¥49 / $9）",
    geo_mcp: "提交并锁定 GEO/MCP 认证包（一次性 ¥129 / $19）",
  };

  const getSelectedPlan = () => {
    const checked = planRadios.find((r) => r.checked);
    return (checked?.value || "free").trim();
  };

  const syncPlanUi = () => {
    const plan = getSelectedPlan();
    const paid = plan === "fast_track" || plan === "geo_mcp";
    if (contactInput) {
      contactInput.required = paid;
      if (!paid && contactInput.getAttribute("aria-invalid") === "true") {
        contactInput.setAttribute("aria-invalid", "false");
        if (contactInput.getAttribute("aria-describedby") === "subFormError") {
          contactInput.removeAttribute("aria-describedby");
        }
      }
    }
    if (contactReqMark) contactReqMark.hidden = !paid;
    if (contactHint) {
      contactHint.textContent = paid
        ? "（必填 · 用于 24 小时内发送确认与交付专属 VS 页，绝不公开）"
        : "（选填 · 用于审核上线通知，绝不公开）";
    }
    if (primaryBtn && !primaryBtn.disabled) {
      primaryBtn.textContent = PLAN_BUTTON_LABELS[plan] || PLAN_BUTTON_LABELS.free;
    }
    if (plan === "badge" && badgeDetails instanceof HTMLDetailsElement) {
      badgeDetails.open = true;
    }
  };
  planRadios.forEach((r) => r.addEventListener("change", () => {
    syncPlanUi();
    syncSnippet();
  }));

  const buildPayload = () => {
    const name = (nameInput?.value || "").trim() || "（待填写工具名称）";
    const url = (urlInput?.value || "").trim() || "https://";
    const cat = (catSelect?.value || "对话写作").trim();
    const desc = (descInput?.value || "").trim() || "（待填写核心功能与免费额度说明）";
    const contact = (contactInput?.value || "").trim().slice(0, 80);
    const plan = getSelectedPlan();
    const markdown = [
      `### AI 工具收录申请`,
      `- **工具名称**：${name}`,
      `- **官网链接**：${url}`,
      `- **推荐分类**：${cat}`,
      `- **收录通道**：${plan}`,
      `- **核心亮点**：${desc}`,
      `- **来源站点**：${window.location.origin}/`,
    ].join("\n");
    return { name, url, cat, desc, contact, plan, markdown };
  };

  const syncSnippet = () => {
    if (snippetEl) snippetEl.textContent = buildPayload().markdown;
  };
  syncPlanUi();
  syncSnippet();

  const setFieldValidity = (field, invalid) => {
    if (!field) return;
    field.setAttribute("aria-invalid", invalid ? "true" : "false");
    if (invalid && errEl?.id) {
      field.setAttribute("aria-describedby", errEl.id);
    } else if (errEl?.id && field.getAttribute("aria-describedby") === errEl.id) {
      field.removeAttribute("aria-describedby");
    }
  };

  const validateField = (field) => {
    if (!field) return "";
    const val = field.value.trim();
    if (field === nameInput) {
      if (val.length < 2) return "请填写 AI 工具名称（至少 2 个字符）。";
    } else if (field === urlInput) {
      if (!val) return "请填写工具官网完整链接（以 https:// 开头）。";
      const safe = safeHttpUrl(val);
      if (!safe) return "官网链接格式不正确，请输入以 https:// 或 http:// 开头的有效网址。";
    } else if (field === descInput) {
      if (val.length < 6) return "请简述工具的核心功能亮点（至少 6 个字）。";
    } else if (field === contactInput) {
      const plan = getSelectedPlan();
      if ((plan === "fast_track" || plan === "geo_mcp") && val.length < 4) {
        return "选择极速通道或 GEO/MCP 认证包时，请填写有效联系邮箱或微信号（至少 4 个字符）。";
      }
    }
    return "";
  };

  const fields = [nameInput, urlInput, descInput, contactInput].filter(Boolean);
  const touched = new WeakSet();

  fields.forEach((field) => {
    if (!field.hasAttribute("aria-invalid")) field.setAttribute("aria-invalid", "false");
    field.addEventListener("input", () => {
      touched.add(field);
      syncSnippet();
      if (field.getAttribute("aria-invalid") === "true" && !validateField(field)) {
        setFieldValidity(field, false);
        if (errEl) errEl.textContent = "";
      }
    });
    field.addEventListener("blur", () => {
      if (!touched.has(field) && !field.value.trim()) return;
      const msg = validateField(field);
      if (msg) {
        setFieldValidity(field, true);
        if (errEl) errEl.textContent = msg;
      } else {
        setFieldValidity(field, false);
      }
    });
  });

  catSelect?.addEventListener("change", syncSnippet);

  const checkAllValid = () => {
    for (const field of fields) {
      const msg = validateField(field);
      if (msg) {
        setFieldValidity(field, true);
        if (errEl) errEl.textContent = msg;
        field.focus();
        return false;
      }
      setFieldValidity(field, false);
    }
    if (errEl) errEl.textContent = "";
    return true;
  };

  const openGithubIssueFallback = () => {
    const { name, cat, markdown } = buildPayload();
    const issueUrl = new URL("https://github.com/biqiufeng/ai-nav-hub/issues/new");
    issueUrl.searchParams.set("title", `[收录推荐] ${name}（${cat}）`);
    issueUrl.searchParams.set("body", markdown);
    window.open(issueUrl.toString(), "_blank", "noopener,noreferrer");
    closeAnimatedDialog(dialog);
    onToast?.("已打开 GitHub 提交页，感谢推荐！", { force: true });
  };

  const ensureSuccessPanel = () => {
    const surface = dialog.querySelector(".submit-dialog__surface") || dialog;
    let panel = surface.querySelector("#submitSuccessPanel");
    if (panel) return panel;
    panel = document.createElement("div");
    panel.id = "submitSuccessPanel";
    panel.className = "submit-success-panel";
    panel.hidden = true;
    panel.innerHTML = `
      <div class="submit-success__head">
        <span class="submit-success__badge" aria-hidden="true">✓</span>
        <div>
          <h3 class="submit-success__title" id="submitSuccessTitle" tabindex="-1">提交成功，已进入站长收录队列</h3>
          <p class="submit-success__desc" id="submitSuccessDesc"></p>
          <p class="submit-success__ref" id="submitSuccessRef" hidden></p>
        </div>
      </div>
      <div class="submit-success__upsell">
        <div class="submit-success__upsell-head">
          <span class="tag-chip tag-chip--freemium" id="submitUpsellTag">一次性微付费 · 无订阅</span>
          <strong id="submitUpsellHeading">想跳过 3–7 天排队，24 小时上线并拿永久 DoFollow？</strong>
        </div>
        <p class="submit-success__upsell-desc" id="submitUpsellDesc">
          一次性 <strong>¥49（$9）</strong>开通极速通道：24h 上线 + 永久 DoFollow 认证 + 定制 1 篇高意图 <code>/vs/</code> 竞品对比页；或免费挂本站 SVG 徽章立即解锁 +80 排序加权与 DoFollow。
        </p>
        <div class="submit-success__upsell-actions">
          <a class="btn-primary btn-compact" id="submitUpsellPartnerLink" href="/partner/?type=fast_track#partnerContact">开通 ¥49 ($9) 极速通道 →</a>
          <button class="btn-secondary btn-compact" id="submitUpsellCopyBadgeBtn" type="button">复制免费徽章代码（+80 分 · DoFollow）</button>
        </div>
      </div>
      <div class="submit-success__footer">
        <button class="btn-secondary btn-compact" id="submitAnotherBtn" type="button">继续提交其他工具</button>
        <button class="btn-secondary btn-compact" id="submitDoneCloseBtn" type="button">完成并关闭</button>
      </div>
    `;
    surface.appendChild(panel);

    const anotherBtn = panel.querySelector("#submitAnotherBtn");
    const doneBtn = panel.querySelector("#submitDoneCloseBtn");
    const copyBadgeBtn = panel.querySelector("#submitUpsellCopyBadgeBtn");
    anotherBtn?.addEventListener("click", () => {
      panel.hidden = true;
      form.hidden = false;
      nameInput?.focus();
    });
    doneBtn?.addEventListener("click", () => closeAnimatedDialog(dialog));
    copyBadgeBtn?.addEventListener("click", async () => {
      const origin = location.origin && location.origin !== "null" ? location.origin : "https://dlzbkj-ai.pages.dev";
      const code = `<a href="${origin}/" target="_blank" rel="noopener"><img src="${origin}/badge.svg" alt="已收录于 AI 导航聚合站" width="212" height="36"></a>`;
      try {
        await navigator.clipboard?.writeText(code);
      } catch {
        legacySyncCopy(code);
      }
      onToast?.("已复制 SVG 徽章代码，挂入官网后自动加权置顶！", { force: true });
    });
    return panel;
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!checkAllValid()) return;
    const { name, url, cat, desc, contact, plan } = buildPayload();
    const isPaid = plan === "fast_track" || plan === "geo_mcp";
    if (primaryBtn) {
      primaryBtn.disabled = true;
      primaryBtn.textContent = isPaid ? "正在登记加急单…" : "正在提交并校验友链…";
    }
    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          name,
          url,
          category: cat,
          description: desc,
          contact,
          plan,
          website_hp: hpInput?.value || "",
        }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) {
        throw new Error(out?.error || `提交失败 (HTTP ${res.status})`);
      }
      form.reset();
      fields.forEach((f) => setFieldValidity(f, false));
      syncPlanUi();
      syncSnippet();
      const panel = ensureSuccessPanel();
      const titleEl = panel.querySelector("#submitSuccessTitle");
      const descEl = panel.querySelector("#submitSuccessDesc");
      const refEl = panel.querySelector("#submitSuccessRef");
      const upsellTag = panel.querySelector("#submitUpsellTag");
      const upsellHeading = panel.querySelector("#submitUpsellHeading");
      const upsellDesc = panel.querySelector("#submitUpsellDesc");
      const partnerLink = panel.querySelector("#submitUpsellPartnerLink");
      const resPlan = out.plan || plan;
      const resPaid = resPlan === "fast_track" || resPlan === "geo_mcp";

      if (titleEl) {
        if (resPaid) {
          titleEl.textContent = `「${name}」加急认证单已登记成功`;
        } else if (out.has_badge) {
          titleEl.textContent = `「${name}」已检出徽章并置顶 24h 审核`;
        } else {
          titleEl.textContent = `「${name}」已进入收录审核队列`;
        }
      }
      if (descEl) {
        descEl.textContent = out.message || "审核通过后将自动同步至全站搜索、单品对比页与远程 MCP 索引。";
      }
      if (refEl) {
        if (out.order_ref) {
          refEl.textContent = `专属加急参考号：${out.order_ref}（已同步至站长商务队列）`;
          refEl.hidden = false;
        } else {
          refEl.textContent = "";
          refEl.hidden = true;
        }
      }
      if (resPaid) {
        if (upsellTag) upsellTag.textContent = resPlan === "geo_mcp" ? "GEO / MCP 认证包 · ¥129 ($19)" : "极速通道 + VS 页 · ¥49 ($9)";
        if (upsellHeading) upsellHeading.textContent = "下一步：24 小时内对接确认并交付专属对比页";
        if (upsellDesc) {
          upsellDesc.textContent = "我们已同步记入加急队列；你也可以点下方按钮直接补充想对比的竞品名称或直接联系站长完成收款确认。";
        }
      } else {
        if (upsellTag) upsellTag.textContent = "一次性微付费 · 无订阅";
        if (upsellHeading) upsellHeading.textContent = "想跳过 3–7 天排队，24 小时上线并拿永久 DoFollow？";
        if (upsellDesc) {
          upsellDesc.textContent = "一次性 ¥49（$9）开通极速通道（24h 上线 + 永久 DoFollow + 定制 1 篇 /vs/ 竞品对比页）；或复制免费 SVG 徽章挂入官网即享 +80 权重与 DoFollow。";
        }
      }
      if (partnerLink instanceof HTMLAnchorElement) {
        const partnerUrl = new URL("/partner/", location.origin && location.origin !== "null" ? location.origin : "https://dlzbkj-ai.pages.dev");
        partnerUrl.searchParams.set("tool", name);
        partnerUrl.searchParams.set("url", url);
        partnerUrl.searchParams.set("type", resPaid ? resPlan : "fast_track");
        if (out.order_ref) partnerUrl.searchParams.set("ref", out.order_ref);
        partnerUrl.hash = "partnerContact";
        partnerLink.href = `${partnerUrl.pathname}${partnerUrl.search}${partnerUrl.hash}`;
        partnerLink.textContent = resPaid ? "补充竞品词 / 查看对接方式 →" : "开通 ¥49 ($9) 极速通道 →";
      }
      form.hidden = true;
      panel.hidden = false;
      titleEl?.focus();
      onToast?.(out.message || "提交成功！已进入收录审核队列。", { force: true });
    } catch (err) {
      if (errEl) {
        errEl.textContent = String(err?.message || "网络波动，也可点击右侧 GitHub 备份提交。");
      }
    } finally {
      if (primaryBtn) {
        primaryBtn.disabled = false;
        syncPlanUi();
      }
    }
  });

  githubBtn?.addEventListener("click", () => {
    if (!checkAllValid()) return;
    openGithubIssueFallback();
  });

  mailBtn?.addEventListener("click", async () => {
    if (!checkAllValid()) return;
    const { name, cat, markdown } = buildPayload();
    try {
      await navigator.clipboard?.writeText(markdown);
    } catch {
      legacySyncCopy(markdown);
    }
    const subject = encodeURIComponent(`[AI导航收录推荐] ${name}（${cat}）`);
    const body = encodeURIComponent(markdown);
    const contactEmail = (mailBtn?.dataset?.email || "").trim() || "biqiufeng@gmail.com";
    window.location.href = `mailto:${contactEmail}?subject=${subject}&body=${body}`;
    onToast?.("已唤起邮件并同步复制收录信息至剪贴板", { force: true });
  });

  const supportsExit = Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
  if (!supportsExit && closeBtn) {
    closeBtn.removeAttribute("command");
    closeBtn.removeAttribute("commandfor");
    closeBtn.addEventListener("click", () => closeAnimatedDialog(dialog));
  }

  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeAnimatedDialog(dialog);
  });

  dialog.addEventListener("close", () => {
    dialog.returnValue = "";
    const panel = dialog.querySelector("#submitSuccessPanel");
    if (panel) panel.hidden = true;
    form.hidden = false;
  });

  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (e) => {
    pressedOutside = e.target === dialog && outside(e);
  });
  dialog.addEventListener("pointerup", (e) => {
    if (!pressedOutside) return;
    const shouldClose = e.target === dialog && outside(e);
    pressedOutside = false;
    if (shouldClose && (!("closedBy" in HTMLDialogElement.prototype) || !(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay()))) {
      closeAnimatedDialog(dialog);
    }
  });
}

export function initSubmitToolDialog(onToast) {
  ensureInvokerSupport();
  initWebAppInstall(onToast);
  if (onToast) submitToastHandler = onToast;

  const existing = document.getElementById("submitToolDialog");
  if (existing instanceof HTMLDialogElement) {
    wireSubmitToolDialog(existing, submitToastHandler);
  }

  if (!submitLazyListenerWired) {
    submitLazyListenerWired = true;
    document.addEventListener("click", (event) => {
      const targetEl = event.target instanceof Element ? event.target : null;
      if (!targetEl) return;

      const oaTrigger = targetEl.closest('button[command="show-modal"][commandfor="wechatOaDialog"], [data-open-wechat-oa]');
      if (oaTrigger) {
        event.preventDefault();
        openWechatOaDialog({
          name: oaTrigger.getAttribute("data-oa-name") || "",
          hint: oaTrigger.getAttribute("data-oa-hint") || "",
          keyword: oaTrigger.getAttribute("data-oa-keyword") || "",
          qr: oaTrigger.getAttribute("data-oa-qr") || "",
        });
        return;
      }

      const trigger = targetEl.closest('button[command="show-modal"][commandfor="submitToolDialog"], [data-open-submit]');
      if (!trigger) return;
      let dialog = document.getElementById("submitToolDialog");
      if (!(dialog instanceof HTMLDialogElement)) {
        dialog = createSubmitToolDialogEl();
      }
      wireSubmitToolDialog(dialog, submitToastHandler);
      if (!dialog.open) {
        dialog.removeAttribute("data-closing");
        dialog.showModal();
      }
    });
  }
}

/* ---------- Lightweight WeChat Official Account ("智舶秋枫AI") Lead Modal ---------- */
function readWechatOaDefaults() {
  const srcBtn = document.querySelector("[data-open-wechat-oa]");
  return {
    name: (srcBtn?.getAttribute("data-oa-name") || "智舶秋枫AI").trim(),
    hint: (srcBtn?.getAttribute("data-oa-hint") || "船舶的舶").trim(),
    keyword: (srcBtn?.getAttribute("data-oa-keyword") || "书签").trim(),
    qr: (srcBtn?.getAttribute("data-oa-qr") || "").trim(),
  };
}

function wireDialogLightDismissFallback(dialog) {
  if ("closedBy" in HTMLDialogElement.prototype || dialog.dataset.ldWired === "true") return;
  dialog.dataset.ldWired = "true";
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (e) => { pressedOutside = outside(e); });
  dialog.addEventListener("pointerup", (e) => {
    if (pressedOutside && outside(e)) closeAnimatedDialog(dialog);
    pressedOutside = false;
  });
}

function getOrCreateWechatOaDialog() {
  let dialog = document.getElementById("wechatOaDialog");
  if (dialog instanceof HTMLDialogElement) return dialog;
  const tpl = document.createElement("template");
  tpl.innerHTML = `<dialog class="tool-dialog oa-dialog" id="wechatOaDialog" closedby="any" aria-labelledby="oaDialogTitle">
    <div class="tool-dialog__surface oa-dialog__surface">
      <div class="tool-dialog__header">
        <div class="tool-dialog__titles">
          <span class="oa-lead-card__badge">公众号福利 · 浏览永远免登录</span>
          <h1 class="tool-dialog__title" id="oaDialogTitle">关注公众号「智舶秋枫AI」</h1>
        </div>
        <form method="dialog">
          <button class="icon-btn" type="submit" value="close" aria-label="关闭公众号弹窗">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12"/>
            </svg>
          </button>
        </form>
      </div>
      <p class="tool-dialog__desc" id="oaDialogDesc"></p>
      <figure class="oa-dialog__qr" id="oaDialogQrWrap" hidden>
        <img id="oaDialogQrImg" alt="微信扫码关注公众号智舶秋枫AI" width="160" height="160" fetchpriority="low" loading="lazy">
        <figcaption id="oaDialogQrCap">微信扫码关注后回复下方口令</figcaption>
      </figure>
      <div class="oa-dialog__steps">
        <div class="oa-dialog__row">
          <span class="oa-dialog__label">① 微信搜一搜公众号</span>
          <span class="oa-dialog__val"><code class="oa-chip-code" id="oaDialogNameCode">智舶秋枫AI</code><span class="oa-lead-card__name-hint" id="oaDialogNameHint">（船舶的舶）</span></span>
        </div>
        <div class="oa-dialog__row">
          <span class="oa-dialog__label">② 关注后后台回复口令</span>
          <span class="oa-dialog__val"><kbd class="oa-chip-kw" id="oaDialogKwCode">书签</kbd></span>
        </div>
      </div>
      <p class="oa-dialog__tip" id="oaDialogTip"></p>
      <div class="tool-dialog__actions oa-dialog__actions">
        <span class="copy-wrap">
          <button class="btn-primary copy-button oa-btn-primary" id="oaDialogCopyNameBtn" type="button" command="--copy" commandfor="oaDialogNameCode" autofocus>一键复制公众号名</button>
          <span class="copy-tip" role="status"></span>
        </span>
        <span class="copy-wrap">
          <button class="btn-secondary copy-button" id="oaDialogCopyKwBtn" type="button" command="--copy" commandfor="oaDialogKwCode">复制口令【书签】</button>
          <span class="copy-tip" role="status"></span>
        </span>
        <form method="dialog" style="margin-inline-start:auto;">
          <button class="btn-secondary" type="submit" value="dismiss">先继续浏览</button>
        </form>
      </div>
    </div>
  </dialog>`;
  dialog = tpl.content.firstElementChild;
  dialog.addEventListener("close", () => {
    dialog.returnValue = "";
  });
  wireDialogLightDismissFallback(dialog);
  document.body.appendChild(dialog);
  return dialog;
}

export function openWechatOaDialog({ title = "", desc = "", keyword = "", name = "", hint = "", qr = "" } = {}) {
  ensureInvokerSupport();
  const defs = readWechatOaDefaults();
  const oaName = (name || defs.name || "智舶秋枫AI").trim();
  const oaHint = (hint || defs.hint || "船舶的舶").trim();
  const oaKw = (keyword || defs.keyword || "书签").trim();
  const oaQr = (qr || defs.qr || "").trim();
  const isWechat = /MicroMessenger/i.test(navigator.userAgent || "");

  const dialog = getOrCreateWechatOaDialog();
  const titleEl = dialog.querySelector("#oaDialogTitle");
  const descEl = dialog.querySelector("#oaDialogDesc");
  const nameCodeEl = dialog.querySelector("#oaDialogNameCode");
  const nameHintEl = dialog.querySelector("#oaDialogNameHint");
  const kwCodeEl = dialog.querySelector("#oaDialogKwCode");
  const copyKwBtn = dialog.querySelector("#oaDialogCopyKwBtn");
  const tipEl = dialog.querySelector("#oaDialogTip");
  const qrWrap = dialog.querySelector("#oaDialogQrWrap");
  const qrImg = dialog.querySelector("#oaDialogQrImg");
  const qrCap = dialog.querySelector("#oaDialogQrCap");

  if (titleEl) titleEl.textContent = title || `关注「${oaName}」领取精选 AI 清单`;
  if (descEl) {
    descEl.textContent =
      desc || "每周同步 3:4 工具实测贴图、国内直连免费 AI 清单与高频提示词抄作业。关注后回复口令即领，不打扰日常浏览。";
  }
  if (nameCodeEl) nameCodeEl.textContent = oaName;
  if (nameHintEl) {
    nameHintEl.textContent = oaHint ? `（${oaHint}）` : "";
    nameHintEl.hidden = !oaHint;
  }
  if (kwCodeEl) kwCodeEl.textContent = oaKw;
  if (copyKwBtn) copyKwBtn.textContent = `复制口令【${oaKw}】`;
  if (tipEl) {
    tipEl.textContent = isWechat
      ? "当前在微信内浏览：可复制公众号名直接搜一搜，或长按上方二维码识别关注。"
      : "提示：点下方按钮分别复制公众号名与口令，打开微信「搜一搜」粘贴即可快速找到。";
  }
  if (qrWrap && qrImg) {
    if (oaQr) {
      qrImg.src = oaQr;
      qrImg.alt = `微信扫码关注公众号${oaName}`;
      if (qrCap) qrCap.textContent = isWechat ? "长按识别二维码关注后回复口令" : "微信扫码关注后回复口令";
      qrWrap.hidden = false;
    } else {
      qrWrap.hidden = true;
    }
  }

  if (!dialog.open) {
    dialog.removeAttribute("data-closing");
    dialog.showModal();
  }
}

/* ---------- PWA Service Worker & Web Install API (modern-web-guidance: install-web-app) ---------- */
let pwaBootstrapped = false;
let deferredInstallPrompt = undefined;

export function initWebAppInstall(onToast) {
  if (pwaBootstrapped) return;
  pwaBootstrapped = true;

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }, { once: true });
  }

  const installButton = document.getElementById("installAppBtn");
  if (!installButton) return;

  const supportsWebInstall = typeof Navigator !== "undefined" && typeof Navigator.prototype?.install === "function";
  if (supportsWebInstall) {
    installButton.hidden = false;
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!supportsWebInstall) {
      installButton.hidden = false;
    }
  });

  installButton.addEventListener("click", async () => {
    if (installButton.getAttribute("aria-disabled") === "true") return;
    installButton.setAttribute("aria-disabled", "true");
    try {
      if (supportsWebInstall) {
        await navigator.install();
        onToast?.("已安装或打开桌面应用", { force: true });
        installButton.hidden = true;
      } else if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = undefined;
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === "accepted") {
          onToast?.("已添加至桌面应用", { force: true });
        }
        if (!deferredInstallPrompt) {
          installButton.hidden = true;
        }
      }
    } catch (error) {
      if (error?.name !== "AbortError") {
        onToast?.("当前浏览器暂无法直接安装，可使用浏览器菜单添加至桌面", { force: true });
      }
    } finally {
      installButton.removeAttribute("aria-disabled");
    }
  });
}
