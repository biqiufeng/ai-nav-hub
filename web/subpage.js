import {
  initSiteNav,
  initThemeToggle,
  initTopBarScrollHide,
  createToast,
  initSubmitToolDialog,
  queueToolClickBeacon,
  safeHttpUrl,
} from "./nav.js?v=13";

const topBar = document.getElementById("topBar");
const themeToggle = document.getElementById("themeToggle");
const themeToggleLabel = document.getElementById("themeToggleLabel");
const toastEl = document.getElementById("toast");
const showToast = createToast(toastEl);

initSiteNav();
initSubmitToolDialog(showToast);
initTopBarScrollHide(topBar);
initThemeToggle(themeToggle, themeToggleLabel, showToast);

document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest("[data-track-tool]") : null;
  if (link) {
    const slot = (link.getAttribute("data-track-source") || "").trim();
    const path = (location.pathname || "/").trim();
    const sourcePath = slot && path && path !== "/" ? `${slot}:${path}` : slot || path || "/";
    queueToolClickBeacon(link.getAttribute("data-track-tool"), "/api/click", sourcePath);
  }
});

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

/* ---------- Private Partner Inquiry Form (/partner/) ---------- */
function initPartnerInquiryForm() {
  const form = document.getElementById("partnerInquiryForm");
  if (!(form instanceof HTMLFormElement) || form.dataset.wired === "true") return;
  form.dataset.wired = "true";

  const nameInput = form.querySelector('[name="name"]');
  const contactInput = form.querySelector('[name="contact"]');
  const typeSelect = form.querySelector('[name="type"]');
  const urlInput = form.querySelector('[name="url"]');
  const msgInput = form.querySelector('[name="message"]');
  const hpInput = form.querySelector('[name="website_hp"]');
  const submitBtn = form.querySelector('button[type="submit"]');

  // Ensure screen readers (Firefox/Safari) do not announce empty required inputs as invalid on load
  [nameInput, contactInput, typeSelect, urlInput, msgInput].forEach((el) => {
    if (el && !el.hasAttribute("aria-invalid")) el.setAttribute("aria-invalid", "false");
  });

  // Auto-prefill partner form from query params (e.g. from post-submit upsell or /tool/<slug>/ official claim CTA)
  try {
    const params = new URLSearchParams(location.search);
    const qTool = (params.get("tool") || "").trim().slice(0, 80);
    const qUrl = safeHttpUrl((params.get("url") || "").trim().slice(0, 300));
    const qType = (params.get("type") || "").trim();
    const qRef = (params.get("ref") || "").trim().slice(0, 24);
    if (qTool && nameInput && !nameInput.value) nameInput.value = qTool;
    if (qUrl && urlInput && !urlInput.value) urlInput.value = qUrl;
    if (qType && typeSelect && [...typeSelect.options].some((o) => o.value === qType)) {
      typeSelect.value = qType;
    }
    if ((qTool || qRef) && msgInput && !msgInput.value) {
      const refTag = qRef ? `（提交参考号：${qRef}）` : "";
      const activeType = typeSelect?.value || qType || "fast_track";
      const toolLabel = qTool ? `「${qTool}」` : "本产品";
      if (activeType === "geo_mcp") {
        msgInput.value = `预约${toolLabel}的一次性 GEO / MCP 认证收录包（¥129 / $19）${refTag}，期望进入 llms.txt 精选并了解 7 天试投安排。`;
      } else if (activeType === "fast_track") {
        msgInput.value = `预约${toolLabel}的一次性极速通道 + 专属 VS 对比页（¥49 / $9）${refTag}，期望 24 小时内上线并解锁 DoFollow，想对比的竞品是：`;
      } else if (activeType === "affiliate_cps") {
        msgInput.value = `咨询${toolLabel}的 25% 官方推荐分成（Affiliate/CPA）直签合作${refTag}，可提供专属追踪链接与结算方式。`;
      } else {
        msgInput.value = `咨询${toolLabel}的精选赞助位 / 官方认领置顶合作方案${refTag}，期望了解档期与效果。`;
      }
    }
  } catch {}

  document.addEventListener("click", (event) => {
    const planTrigger = event.target instanceof Element ? event.target.closest("[data-partner-plan]") : null;
    if (!planTrigger) return;
    const planVal = (planTrigger.getAttribute("data-partner-plan") || "").trim();
    if (planVal && typeSelect && [...typeSelect.options].some((o) => o.value === planVal)) {
      typeSelect.value = planVal;
    }
  });

  let statusEl = form.querySelector("#partnerFormStatus, #partnerFormError, [data-partner-status]");
  if (!statusEl) {
    statusEl = document.createElement("p");
    statusEl.id = "partnerFormStatus";
    statusEl.className = "partner-form__status";
    statusEl.setAttribute("role", "status");
    statusEl.setAttribute("aria-live", "polite");
    form.appendChild(statusEl);
  }
  const statusId = statusEl.id || "partnerFormStatus";

  const setFieldInvalid = (el, invalid) => {
    if (!el) return;
    el.setAttribute("aria-invalid", invalid ? "true" : "false");
    if (invalid) {
      el.setAttribute("aria-describedby", statusId);
    } else if (el.getAttribute("aria-describedby") === statusId) {
      el.removeAttribute("aria-describedby");
    }
  };

  [nameInput, contactInput, urlInput, msgInput].forEach((el) => {
    el?.addEventListener("input", () => {
      if (el.getAttribute("aria-invalid") === "true") setFieldInvalid(el, false);
    });
  });

  const setStatus = (text, kind = "") => {
    statusEl.textContent = text;
    statusEl.classList.remove("partner-form__status--ok", "partner-form__status--err");
    if (kind === "ok") statusEl.classList.add("partner-form__status--ok");
    if (kind === "err") statusEl.classList.add("partner-form__status--err");
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    [nameInput, contactInput, urlInput, msgInput].forEach((el) => setFieldInvalid(el, false));
    const name = String(nameInput?.value || "").trim().slice(0, 80);
    const contact = String(contactInput?.value || "").trim().slice(0, 100);
    const type = String(typeSelect?.value || "fast_track").trim().slice(0, 40);
    const rawUrl = String(urlInput?.value || "").trim().slice(0, 300);
    const message = String(msgInput?.value || "").trim().slice(0, 600);

    if (name.length < 2) {
      setFieldInvalid(nameInput, true);
      setStatus("请填写公司或产品名称（至少 2 个字）。", "err");
      nameInput?.focus();
      return;
    }
    if (contact.length < 4) {
      setFieldInvalid(contactInput, true);
      setStatus("请填写有效的联系邮箱或微信号（至少 4 个字符）。", "err");
      contactInput?.focus();
      return;
    }
    let cleanUrl = "";
    if (rawUrl) {
      cleanUrl = safeHttpUrl(rawUrl);
      if (!cleanUrl) {
        setFieldInvalid(urlInput, true);
        setStatus("官网链接格式不正确，请输入以 https:// 开头的完整地址。", "err");
        urlInput?.focus();
        return;
      }
    }
    if (message.length < 6) {
      setFieldInvalid(msgInput, true);
      setStatus("请简要说明合作需求或推广目标（至少 6 个字）。", "err");
      msgInput?.focus();
      return;
    }

    const origText = submitBtn?.textContent || "提交商务合作意向";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "正在提交…";
    }
    setStatus("");

    try {
      const endpoint = form.getAttribute("action") || "../api/partner-inquiry";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          name,
          contact,
          type,
          url: cleanUrl,
          message,
          website_hp: String(hpInput?.value || ""),
        }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || !out?.ok) {
        throw new Error(out?.error || `提交失败 (HTTP ${res.status})`);
      }
      form.reset();
      const okMsg = out.message || "已收到您的合作意向，我们将在 24 小时内通过您留下的联系方式回复！";
      setStatus(okMsg, "ok");
      showToast(okMsg, { force: true });
    } catch (err) {
      setStatus(String(err?.message || "提交暂未成功，请稍后重试或通过页面下方方式联系我们。"), "err");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origText;
      }
    }
  });
}

initPartnerInquiryForm();
