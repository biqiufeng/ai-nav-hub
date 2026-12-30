#!/usr/bin/env python3
"""
Unified brand, domain, ICP/PSB compliance, and lightweight monetization page generator
for AI Nav Hub (strictly following modern-web-guidance: html, card, content-first-noise-reduction).
"""
import html
import json
import os
import re
import urllib.parse


def esc(val):
    return html.escape(str(val or ""), quote=True)


def load_site_config(repo_root, base_url_override=""):
    cfg_path = os.path.join(repo_root, "site.config.json")
    cfg = {
        "brand_name": "AI 导航聚合站",
        "brand_en": "AI Nav Hub",
        "tagline": "纯净直连 · 国内外主流 AI 工具、每日早报与 Agent 开放检索平台",
        "base_url": "https://dlzbkj-ai.pages.dev",
        "legacy_hosts": ["dlzbkj-ai.pages.dev"],
        "operator_name": "",
        "icp": {"number": "", "url": "https://beian.miit.gov.cn/"},
        "psb": {"number": "", "code": ""},
        "contact": {
            "email": "",
            "telegram": "",
            "wechat": "",
            "wechat_qr": "",
            "wechat_kf_url": "",
            "wechat_kf_qr": "",
            "github": "https://github.com/biqiufeng/ai-nav-hub",
        },
        "wechat_oa": {
            "enabled": True,
            "name": "智舶秋枫AI",
            "name_hint": "船舶的舶",
            "qr": "",
            "tagline": "每周 3:4 实测贴图 · 国内直连免费 AI 清单 · 提示词抄作业",
            "keywords": {"bookmark": "书签", "guide": "选型", "daily": "免费AI"},
        },
        "verification": {"bing": "", "baidu": "", "sogou": "", "shenma": "", "bytedance": "", "google": ""},
        "commercial": {
            "enabled": True,
            "show_partner_nav": True,
            "partner_path": "/partner/",
            "disclosure_text": "本站坚持核心工具检索零弹窗、零强制登录。所有商业合作与精选赞助均显式标注「赞助」，并严格遵守 rel=\"sponsored\" 规范与合规审核红线。",
            "featured_tools": [],
        },
    }
    if os.path.isfile(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8") as f:
                loaded = json.load(f)
            if isinstance(loaded, dict):
                for k, v in loaded.items():
                    if isinstance(v, dict) and isinstance(cfg.get(k), dict):
                        cfg[k].update(v)
                    else:
                        cfg[k] = v
        except Exception:
            pass

    # Allow CI / GitHub Repository Variables to override seamlessly without editing code
    env_map = {
        "SITE_BRAND_NAME": ("brand_name",),
        "SITE_BRAND_EN": ("brand_en",),
        "SITE_TAGLINE": ("tagline",),
        "SITE_OPERATOR_NAME": ("operator_name",),
        "SITE_ICP_NUMBER": ("icp", "number"),
        "SITE_PSB_NUMBER": ("psb", "number"),
        "SITE_PSB_CODE": ("psb", "code"),
        "SITE_CONTACT_EMAIL": ("contact", "email"),
        "SITE_CONTACT_TELEGRAM": ("contact", "telegram"),
        "SITE_CONTACT_WECHAT": ("contact", "wechat"),
        "SITE_CONTACT_WECHAT_QR": ("contact", "wechat_qr"),
        "SITE_CONTACT_WECHAT_KF_URL": ("contact", "wechat_kf_url"),
        "SITE_CONTACT_WECHAT_KF_QR": ("contact", "wechat_kf_qr"),
        "SITE_WECHAT_OA_NAME": ("wechat_oa", "name"),
        "SITE_WECHAT_OA_QR": ("wechat_oa", "qr"),
        "SITE_VERIFY_BAIDU": ("verification", "baidu"),
        "SITE_VERIFY_BING": ("verification", "bing"),
        "SITE_VERIFY_SOGOU": ("verification", "sogou"),
        "SITE_VERIFY_SHENMA": ("verification", "shenma"),
        "SITE_VERIFY_BYTEDANCE": ("verification", "bytedance"),
        "SITE_VERIFY_GOOGLE": ("verification", "google"),
    }
    for env_key, path_tuple in env_map.items():
        val = (os.environ.get(env_key) or "").strip()
        if not val:
            continue
        if len(path_tuple) == 1:
            cfg[path_tuple[0]] = val
        else:
            cfg[path_tuple[0]][path_tuple[1]] = val

    show_partner_env = (os.environ.get("SITE_SHOW_PARTNER_NAV") or "").strip().lower()
    if show_partner_env in ("0", "false", "no"):
        cfg["commercial"]["show_partner_nav"] = False
    elif show_partner_env in ("1", "true", "yes"):
        cfg["commercial"]["show_partner_nav"] = True

    final_base = (base_url_override or os.environ.get("CF_LIVE_URL") or cfg.get("base_url") or "https://dlzbkj-ai.pages.dev").strip().rstrip("/")
    cfg["base_url"] = final_base
    cfg["host"] = urllib.parse.urlsplit(final_base).netloc.lower()
    return cfg


def write_if_changed(path, text):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    raw = text.encode("utf-8")
    if os.path.isfile(path):
        try:
            with open(path, "rb") as f:
                if f.read() == raw:
                    return False
        except Exception:
            pass
    with open(path, "wb") as f:
        f.write(raw)
    return True


def sync_edge_site_config(repo_root, cfg):
    """Writes edge-lib/site-config.js from site.config.json so Pages Functions never drift."""
    edge_dir = os.path.join(repo_root, "edge-lib")
    os.makedirs(edge_dir, exist_ok=True)
    js_obj = {
        "brandName": cfg["brand_name"],
        "brandEn": cfg["brand_en"],
        "tagline": cfg["tagline"],
        "defaultBaseUrl": cfg["base_url"],
        "legacyHosts": cfg.get("legacy_hosts") or ["dlzbkj-ai.pages.dev"],
        "operatorName": cfg.get("operator_name") or "",
        "icp": cfg.get("icp") or {"number": "", "url": "https://beian.miit.gov.cn/"},
        "psb": cfg.get("psb") or {"number": "", "code": ""},
        "contact": cfg.get("contact") or {},
        "showPartnerNav": bool(cfg.get("commercial", {}).get("enabled", True) and cfg.get("commercial", {}).get("show_partner_nav", True)),
    }
    out_path = os.path.join(edge_dir, "site-config.js")
    content = (
        "// Auto-synced from site.config.json by crawler/build_seo_geo.py — do not drift manually.\n"
        f"export const SITE_CONFIG = {json.dumps(js_obj, ensure_ascii=False, indent=2)};\n"
    )
    write_if_changed(out_path, content)


def render_verification_meta_tags(cfg):
    v = cfg.get("verification") or {}
    mapping = [
        ("bing", "msvalidate.01"),
        ("baidu", "baidu-site-verification"),
        ("sogou", "sogou_site_verification"),
        ("shenma", "shenma-site-verification"),
        ("bytedance", "bytedance-verification-code"),
        ("google", "google-site-verification"),
    ]
    tags = []
    for key, meta_name in mapping:
        val = (v.get(key) or "").strip()
        if val:
            tags.append(f'  <meta name="{meta_name}" content="{esc(val)}">')
    return "\n".join(tags)


def render_footer_html(cfg, rel_root="./"):
    brand = cfg["brand_name"]
    github = (cfg.get("contact") or {}).get("github") or "https://github.com/biqiufeng/ai-nav-hub"
    show_partner = bool(cfg.get("commercial", {}).get("enabled", True) and cfg.get("commercial", {}).get("show_partner_nav", True))
    partner_li = f'\n              <li><a href="{rel_root}partner/">商务合作</a></li>' if show_partner else ""

    icp_num = ((cfg.get("icp") or {}).get("number") or "").strip()
    icp_url = ((cfg.get("icp") or {}).get("url") or "https://beian.miit.gov.cn/").strip()
    psb_num = ((cfg.get("psb") or {}).get("number") or "").strip()
    psb_code = ((cfg.get("psb") or {}).get("code") or "").strip()
    operator = (cfg.get("operator_name") or "").strip()

    compliance_parts = []
    if operator:
        compliance_parts.append(f"<span>© 2026 {esc(operator)}</span>")
    else:
        compliance_parts.append(f"<span>© 2026 {esc(brand)}</span>")
    if icp_num:
        compliance_parts.append(
            f'<a href="{esc(icp_url)}" target="_blank" rel="noopener noreferrer">{esc(icp_num)}</a>'
        )
    if psb_num:
        psb_href = (
            f"https://beian.mps.gov.cn/#/query/webSearch?code={urllib.parse.quote(psb_code)}"
            if psb_code
            else "https://beian.mps.gov.cn/"
        )
        compliance_parts.append(
            f'<a href="{esc(psb_href)}" target="_blank" rel="noopener noreferrer">{esc(psb_num)}</a>'
        )

    oa_cfg = cfg.get("wechat_oa") or {}
    oa_btn = ""
    if oa_cfg.get("enabled", True) and (oa_cfg.get("name") or "").strip():
        oa_name = str(oa_cfg.get("name") or "智舶秋枫AI").strip()
        oa_hint = str(oa_cfg.get("name_hint") or "船舶的舶").strip()
        oa_kw = str((oa_cfg.get("keywords") or {}).get("daily") or "免费AI").strip()
        raw_qr = str(oa_cfg.get("qr") or "").strip()
        oa_qr_src = (
            raw_qr
            if not raw_qr or raw_qr.startswith(("https://", "http://", "/"))
            else f"{rel_root}{raw_qr.lstrip('./')}"
        )
        oa_btn = f"""
            <button class="footer-action-btn footer-action-btn--wechat" type="button" command="show-modal" commandfor="wechatOaDialog" data-open-wechat-oa data-oa-name="{esc(oa_name)}" data-oa-hint="{esc(oa_hint)}" data-oa-keyword="{esc(oa_kw)}" data-oa-qr="{esc(oa_qr_src)}">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 11a4.5 4.5 0 1 0-3.2 4.3L4 16l.8-1.8A4.5 4.5 0 0 0 9 11Z"/>
                <path d="M15.5 13.5a4 4 0 1 0 3.1 2.5L20 17l-.6-1.5a4 4 0 0 0-3.9-2Z"/>
              </svg>
              <span>公众号「{esc(oa_name)}」</span>
            </button>"""

    return f"""  <footer class="site-footer">
    <div class="site-footer__inner">
      <div class="site-footer__grid">
        <div class="site-footer__brand-col">
          <a class="site-footer__brand" href="{rel_root}">
            <img class="site-footer__logo" src="{rel_root}logo.jpg?v=5" alt="" width="24" height="24" loading="lazy" decoding="async">
            <span class="site-footer__brand-name">{esc(brand)}</span>
          </a>
          <p class="site-footer__tagline">{esc(cfg["tagline"])}</p>
          <div class="site-footer__actions">
            <button class="footer-action-btn footer-action-btn--primary" type="button" command="show-modal" commandfor="submitToolDialog">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14"/>
              </svg>
              <span>免费提交工具</span>
            </button>{oa_btn}
            <button class="footer-action-btn" id="installAppBtn" type="button" hidden>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3v12m0 0-4-4m4 4 4-4"/>
                <path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/>
              </svg>
              <span>安装桌面应用</span>
            </button>
          </div>
        </div>

        <nav class="site-footer__nav" aria-label="站点底部导航">
          <div class="site-footer__col">
            <h2 class="site-footer__heading">探索频道</h2>
            <ul class="site-footer__list">
              <li><a href="{rel_root}scene/">场景专题</a></li>
              <li><a href="{rel_root}vs/">VS 对比库</a></li>
              <li><a href="{rel_root}category/">分类榜单</a></li>
              <li><a href="{rel_root}tool/">热门工具库</a></li>
              <li><a href="{rel_root}daily/">每日 AI 早报</a></li>
              <li><a href="{rel_root}moyu/">全网实时热榜</a></li>
            </ul>
          </div>

          <div class="site-footer__col">
            <h2 class="site-footer__heading">开放与订阅</h2>
            <ul class="site-footer__list">
              <li><a href="{rel_root}api/mcp">MCP 服务</a></li>
              <li><a href="{rel_root}llms.txt">llms.txt</a></li>
              <li><a href="{rel_root}openapi.json">OpenAPI</a></li>
              <li><a href="{rel_root}feed.xml">RSS 订阅</a></li>
              <li><a href="{rel_root}sitemap.xml">Sitemap</a></li>
            </ul>
          </div>

          <div class="site-footer__col">
            <h2 class="site-footer__heading">关于与合规</h2>
            <ul class="site-footer__list">
              <li><a href="{rel_root}about/">关于我们</a></li>{partner_li}
              <li><a href="{rel_root}privacy/">隐私政策</a></li>
              <li><a href="{rel_root}disclaimer/">免责声明</a></li>
              <li><a href="{esc(github)}" target="_blank" rel="noopener noreferrer">GitHub</a></li>
            </ul>
          </div>
        </nav>
      </div>

      <div class="site-footer__bottom">
        <p class="site-footer__compliance">{" · ".join(compliance_parts)}</p>
        <p class="site-footer__meta">每日 04:00 自动聚合更新 · 免登录纯净直达</p>
      </div>
    </div>
  </footer>"""


def render_wechat_oa_card(
    cfg,
    rel_root="./",
    *,
    context_id="oa",
    title="打包带走持续更新版清单与实测避坑",
    desc="微信搜一搜关注公众号，后台回复口令免费领取精选直连清单与 3:4 实测贴图。",
    keyword_key="guide",
    badge="公众号福利 · 免登录零弹窗",
):
    oa = cfg.get("wechat_oa") or {}
    if not oa.get("enabled", True):
        return ""
    name = str(oa.get("name") or "").strip()
    if not name:
        return ""
    hint = str(oa.get("name_hint") or "").strip()
    kw_map = oa.get("keywords") or {}
    keyword = str(kw_map.get(keyword_key) or kw_map.get("guide") or "选型").strip()
    safe_id = re.sub(r"[^a-zA-Z0-9_-]+", "-", str(context_id or "oa")).strip("-") or "oa"
    name_id = f"{safe_id}-name"
    kw_id = f"{safe_id}-kw"

    raw_qr = str(oa.get("qr") or "").strip()
    qr_html = ""
    if raw_qr:
        qr_src = raw_qr if raw_qr.startswith(("https://", "http://", "/")) else f"{rel_root}{raw_qr.lstrip('./')}"
        qr_html = f"""
      <figure class="oa-lead-card__qr">
        <img src="{esc(qr_src)}" alt="微信扫码关注公众号{esc(name)}" width="112" height="112" loading="lazy" decoding="async">
        <figcaption>微信扫码 / 长按识别</figcaption>
      </figure>"""

    hint_html = f' <span class="oa-lead-card__name-hint">（{esc(hint)}）</span>' if hint else ""
    return f"""
    <aside class="oa-lead-card" aria-label="关注公众号「{esc(name)}」领取整理清单">
      <div class="oa-lead-card__body">
        <span class="oa-lead-card__badge">{esc(badge)}</span>
        <p class="oa-lead-card__title">{esc(title)}</p>
        <p class="oa-lead-card__desc">{esc(desc)}</p>
        <div class="oa-lead-card__meta">
          <span>微信搜一搜：<code class="oa-chip-code" id="{esc(name_id)}">{esc(name)}</code>{hint_html}</span>
          <span>回复口令：<kbd class="oa-chip-kw" id="{esc(kw_id)}">{esc(keyword)}</kbd></span>
        </div>
        <div class="oa-lead-card__actions">
          <span class="copy-wrap">
            <button class="btn-secondary btn-compact copy-button" type="button" command="--copy" commandfor="{esc(name_id)}" aria-label="复制公众号名称 {esc(name)}">复制公众号名</button>
            <span class="copy-tip" role="status"></span>
          </span>
          <span class="copy-wrap">
            <button class="btn-primary btn-compact copy-button oa-btn-primary" type="button" command="--copy" commandfor="{esc(kw_id)}" aria-label="复制回复口令 {esc(keyword)}">复制口令【{esc(keyword)}】</button>
            <span class="copy-tip" role="status"></span>
          </span>
        </div>
      </div>{qr_html}
    </aside>"""


def _norm_host(raw_url_or_domain):
    val = str(raw_url_or_domain or "").strip().lower()
    if not val:
        return ""
    if "://" in val:
        val = urllib.parse.urlsplit(val).netloc.lower()
    val = val.split("/", 1)[0].split(":", 1)[0]
    if val.startswith("www."):
        val = val[4:]
    return val


def load_active_affiliates(repo_root):
    """Parse edge-lib/affiliate-map.js and return active affiliate lookup tables.

    Only entries with `enabled: true` AND a valid `https://` `affiliateUrl` are activated.
    Returns {"by_slug": {slug: entry}, "by_host": {host: entry}, "total_slots": int}.
    """
    map_path = os.path.join(repo_root, "edge-lib", "affiliate-map.js")
    by_slug = {}
    by_host = {}
    total_slots = 0
    if not os.path.isfile(map_path):
        return {"by_slug": by_slug, "by_host": by_host, "total_slots": total_slots}

    raw = open(map_path, "r", encoding="utf-8").read()
    entry_re = re.compile(r'"([a-z0-9][a-z0-9-]{0,62})"\s*:\s*\{([^}]*)\}', re.S)
    for m in entry_re.finditer(raw):
        slug, body = m.group(1), m.group(2)
        total_slots += 1
        en_m = re.search(r'\benabled\s*:\s*(true|false)', body)
        if not en_m or en_m.group(1) != "true":
            continue
        aff_m = re.search(r'\baffiliateUrl\s*:\s*"([^"]*)"', body)
        aff_url = (aff_m.group(1) if aff_m else "").strip()
        if not aff_url.startswith("https://"):
            continue
        tgt_m = re.search(r'\btargetUrl\s*:\s*"([^"]*)"', body)
        tgt_url = (tgt_m.group(1) if tgt_m else "").strip()
        disc_m = re.search(r'\bdisclosure\s*:\s*"([^"]*)"', body)
        disclosure = (disc_m.group(1) if disc_m else "官方合作通道 · 直达官网不加价").strip()
        entry = {"slug": slug, "targetUrl": tgt_url, "affiliateUrl": aff_url, "disclosure": disclosure}
        by_slug[slug] = entry
        host = _norm_host(tgt_url)
        if host and host not in by_host:
            by_host[host] = entry
    return {"by_slug": by_slug, "by_host": by_host, "total_slots": total_slots}


def resolve_outbound_link(item, slug_by_id=None, active_affiliates=None, rel_root="", source_path=""):
    """Resolve outbound CTA href/rel/title for static HTML pages.

    - Active affiliate tools (enabled=true & non-empty https affiliateUrl):
      routes via `{rel_root}go/{aff_slug}` with `rel="sponsored noopener noreferrer"` and disclosure title.
    - Verified community-approved tools (has_badge or paid fast_track / geo_mcp listing_plan):
      clean DoFollow canonical official URL (`rel="noopener"`, preserves referral attribution).
    - Other non-partner tools: pure canonical official URL (`rel="noopener noreferrer"`).
    """
    url = (item.get("url") or "#").strip()
    is_verified_dofollow = bool(
        item.get("has_badge") or item.get("listing_plan") in ("fast_track", "geo_mcp")
    )
    default_rel = "noopener" if is_verified_dofollow else "noopener noreferrer"
    if not active_affiliates:
        return url, default_rel, "", False

    by_slug = active_affiliates.get("by_slug") or {}
    by_host = active_affiliates.get("by_host") or {}
    if not by_slug and not by_host:
        return url, default_rel, "", False

    tid = item.get("id") or ""
    tslug = ((slug_by_id or {}).get(tid) or item.get("slug") or "").strip().lower()
    entry = by_slug.get(tslug)
    if not entry:
        host = _norm_host(item.get("domain") or url)
        entry = by_host.get(host)
    if not entry:
        return url, default_rel, "", False

    go_href = f"{rel_root}go/{entry['slug']}"
    if source_path and source_path.startswith("/"):
        go_href += f"?src={urllib.parse.quote(source_path[:80], safe='/')}"
    title_attr = f' title="{esc(entry["disclosure"])}"' if entry.get("disclosure") else ""
    return go_href, "sponsored noopener noreferrer", title_attr, True


def build_featured_solutions_section(cfg, rel_root="./", scene_slug="", active_affiliates=None):
    """Renders restrained, context-matched first-party tools & enterprise AI service cards.

    Automatically hidden during personal ICP filing mode (commercial.show_partner_nav=false).
    """
    comm = cfg.get("commercial") or {}
    if not comm.get("enabled", True) or not comm.get("show_partner_nav", True):
        return ""

    partner_contact = f"{rel_root}partner/#partnerContact"

    if scene_slug == "academic-paper-ai":
        wb_item = {"id": "", "slug": "workbuddy", "url": "https://www.workbuddy.cn/", "domain": "workbuddy.cn"}
        wb_chart_href, wb_chart_rel, _, wb_chart_aff = resolve_outbound_link(
            wb_item,
            active_affiliates=active_affiliates,
            rel_root=rel_root,
            source_path="/scene/academic-paper-ai/wb-chart",
        )
        wb_team_href, wb_team_rel, _, wb_team_aff = resolve_outbound_link(
            wb_item,
            active_affiliates=active_affiliates,
            rel_root=rel_root,
            source_path="/scene/academic-paper-ai/wb-team",
        )
        wb_chart_hint = "WorkBuddy 搜全名 · 官方合作通道" if wb_chart_aff else "WorkBuddy 内搜全名直达"
        wb_team_hint = "搜「毕业论文与顶刊攻坚团」· 官方合作通道" if wb_team_aff else "搜「毕业论文与顶刊攻坚团」"
        return f"""      <section class="seo-section" id="research-kit" aria-labelledby="researchKitHeading">
        <div class="seo-section__head">
          <h2 class="seo-section__title" id="researchKitHeading">站长实测自研 · 高校科研论文 AI 实战工具包</h2>
          <a class="cat-section__more" href="{partner_contact}">定制与科研咨询 →</a>
        </div>
        <div class="plan-grid">
          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--freemium">WorkBuddy 已上架</span>
                <span class="tag-chip">科研数据出图</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{esc(wb_chart_href)}" target="_blank" rel="{wb_chart_rel}" data-track-source="scene-academic-wb-chart">科研论文与出版级数据图表</a></h3>
            </header>
            <p class="plan-card__desc">内置出版级 Python 绘图脚本与期刊 DPI / 色盲安全投稿校验，面向非 CS 硕博生与科研人员，开箱即出 Nature/Science 风格图表。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">{wb_chart_hint}</span>
              <span class="compare-table__link">打开 WorkBuddy ↗</span>
            </footer>
          </article>

          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--freemium">WorkBuddy 专家团</span>
                <span class="tag-chip">顶刊与盲审</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{esc(wb_team_href)}" target="_blank" rel="{wb_team_rel}" data-track-source="scene-academic-wb-team">毕业论文与顶刊攻坚团 · SCI 润色</a></h3>
            </header>
            <p class="plan-card__desc">覆盖开题论证、盲审排雷、SCI 英文学术母语润色与审稿返修（Rebuttal），配套《SCI英文学术润色主编》与《论文审稿模拟与返修回复信》。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">{wb_team_hint}</span>
              <span class="compare-table__link">打开 WorkBuddy ↗</span>
            </footer>
          </article>

          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--oss">1 对 1 交付</span>
                <span class="tag-chip">课题组提效</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{partner_contact}" data-track-source="scene-academic-b2b">课题组 AI 文献与论文环境代配</a></h3>
            </header>
            <p class="plan-card__desc">面向高校课题组、青椒老师与硕博生：远程代配本地论文知识库、文献批量精读工作流与绘图脚本环境，一次配好直接可用。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">企业微信扫码直连</span>
              <span class="compare-table__link">预约配置咨询 →</span>
            </footer>
          </article>
        </div>
      </section>"""

    if scene_slug in ("open-source-ai", "ai-agent-mcp", "indie-dev-stack"):
        return f"""      <section class="seo-section" id="enterprise-deploy" aria-labelledby="enterpriseDeployHeading">
        <div class="seo-section__head">
          <h2 class="seo-section__title" id="enterpriseDeployHeading">企业私有化 AI 知识库与工作流落地支持</h2>
          <a class="cat-section__more" href="{partner_contact}">预约架构师评估 →</a>
        </div>
        <div class="plan-grid">
          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--oss">15 年企业架构交付</span>
                <span class="tag-chip">私有化安全</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{partner_contact}" data-track-source="scene-b2b-rag">企业 AI 知识库（WeKnora / Dify）与单据 OCR 落地</a></h3>
            </header>
            <p class="plan-card__desc">把企业内部 PDF、合同、财务发票、设备证书与制度文档沉淀为可溯源的私有化检索问答系统，支持内网隔离部署与业务系统 API 集成。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">按里程碑验收 · 透明报价</span>
              <span class="compare-table__link">联系洽谈方案 →</span>
            </footer>
          </article>

          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--freemium">按需定制</span>
                <span class="tag-chip">Agent 自动化</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{partner_contact}" data-track-source="scene-b2b-agent">业务自动化 Agent、MCP 接入与 AI 导航私有部署</a></h3>
            </header>
            <p class="plan-card__desc">承接面向研发团队或垂直行业的 MCP Server 封装、多 Agent 自动化质检流水线以及企业专属内部 AI 工具门户定制部署。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">微信扫码 / 表单私密提交</span>
              <span class="compare-table__link">提交定制需求 →</span>
            </footer>
          </article>
        </div>
      </section>"""

    if scene_slug == "ai-search-engines":
        it_item = {"id": "", "slug": "immersivetranslate", "url": "https://immersivetranslate.com", "domain": "immersivetranslate.com"}
        it_href, it_rel, _, it_aff = resolve_outbound_link(
            it_item,
            active_affiliates=active_affiliates,
            rel_root=rel_root,
            source_path="/scene/ai-search-engines/immersive",
        )
        sf_item = {"id": "", "slug": "cloud-siliconflow", "url": "https://cloud.siliconflow.cn", "domain": "cloud.siliconflow.cn"}
        sf_href, sf_rel, _, sf_aff = resolve_outbound_link(
            sf_item,
            active_affiliates=active_affiliates,
            rel_root=rel_root,
            source_path="/scene/ai-search-engines/siliconflow",
        )
        it_hint = "沉浸式翻译 · 官方合作通道（直达不加价）" if it_aff else "沉浸式翻译官方网站"
        sf_hint = "硅基流动 SiliconCloud · 官方合作通道" if sf_aff else "硅基流动官方算力平台"
        partner_slot = f"{rel_root}partner/?type=featured_slot#partnerContact"
        return f"""      <section class="seo-section" id="search-kit" aria-labelledby="searchKitHeading">
        <div class="seo-section__head">
          <h2 class="seo-section__title" id="searchKitHeading">AI 搜索提效搭档与高性价比模型算力</h2>
          <a class="cat-section__more" href="{partner_slot}">AI 搜索团队官方认领 / 合作 →</a>
        </div>
        <div class="plan-grid">
          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--freemium">跨语种检索刚需</span>
                <span class="tag-chip">双语对照</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{esc(it_href)}" target="_blank" rel="{it_rel}" data-track-source="scene-search-immersive">沉浸式翻译 · Perplexity / 海外 AI 搜索双语阅读伴侣</a></h3>
            </header>
            <p class="plan-card__desc">一键将海外 AI 搜索引擎返回的英文信源、学术论文与技术文档转为双语对照视图，支持 PDF 与网页实时对照，大幅提升深度调研效率。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">{it_hint}</span>
              <span class="compare-table__link">前往官网体验 ↗</span>
            </footer>
          </article>

          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--freemium">国内直连 API</span>
                <span class="tag-chip">自建搜索后端</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{esc(sf_href)}" target="_blank" rel="{sf_rel}" data-track-source="scene-search-siliconflow">硅基流动 SiliconCloud · DeepSeek / Qwen 联网检索与推理 API</a></h3>
            </header>
            <p class="plan-card__desc">完全兼容 OpenAI API 协议，国内网络低延迟直连调用满血 DeepSeek、Qwen 等主流开源模型，适合搭建团队私有 AI 搜索与知识库问答。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">{sf_hint}</span>
              <span class="compare-table__link">领取 API 算力 ↗</span>
            </footer>
          </article>

          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--oss">早鸟每赛道限 2 席</span>
                <span class="tag-chip">精准选型流量</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{partner_slot}" data-track-source="scene-search-partner">AI 搜索 / RAG 产品官方认领与专题精选赞助位</a></h3>
            </header>
            <p class="plan-card__desc">免费提交收录并同步进入远程 MCP 索引；挂入本站 SVG 徽章自动 +80 分置顶，或申请本专题早鸟精选位（¥99/周起，可查真实去重点击）。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">规范标注 rel="sponsored"</span>
              <span class="compare-table__link">查看合作方案 →</span>
            </footer>
          </article>
        </div>
      </section>"""

    if not scene_slug:
        academic_href = f"{rel_root}scene/academic-paper-ai/#research-kit"
        return f"""      <section class="seo-section" aria-labelledby="homeSolutionsHeading">
        <div class="seo-section__head">
          <h2 class="seo-section__title" id="homeSolutionsHeading">站长实测自研工具与企业 AI 落地服务</h2>
          <a class="cat-section__more" href="{rel_root}partner/">查看全部合作方案 →</a>
        </div>
        <div class="plan-grid">
          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--freemium">科研刚需 · WorkBuddy 已上架</span>
                <span class="tag-chip">论文与顶刊</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{academic_href}" data-track-source="home-solution-academic">高校科研论文 AI 提效包（出版级图表 / 盲审 / SCI 润色）</a></h3>
            </header>
            <p class="plan-card__desc">汇总真实已交付的《科研论文与出版级数据图表》《毕业论文与顶刊攻坚团》《SCI英文学术润色主编》与 200+ 清洗学术 AI 工具专题。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">面向高校硕博 / 科研人员</span>
              <span class="compare-table__link">进入科研工具包 →</span>
            </footer>
          </article>

          <article class="plan-card">
            <header class="plan-card__head">
              <div class="plan-card__chips">
                <span class="tag-chip tag-chip--oss">15 年大型企业架构经验</span>
                <span class="tag-chip">私有化交付</span>
              </div>
              <h3 class="plan-card__title"><a class="card-link" href="{partner_contact}" data-track-source="home-solution-b2b">企业私有化 AI 知识库、OCR 识别与自动化工作流定制</a></h3>
            </header>
            <p class="plan-card__desc">承接企业内部知识库（WeKnora / Dify）、财务单据/证书 AI 智能录入、老系统智能化改造与垂直行业 AI 导航定制部署。</p>
            <footer class="plan-card__foot">
              <span class="region-hint">微信扫码 / Telegram 直连</span>
              <span class="compare-table__link">预约方案沟通 →</span>
            </footer>
          </article>
        </div>
      </section>"""

    return ""


def build_featured_sponsored_section(cfg, rel_root="./", category_filter="", track_source="sponsored"):
    """Renders non-intrusive sponsored featured tools ONLY when explicitly configured in site.config.json."""
    comm = cfg.get("commercial") or {}
    featured = comm.get("featured_tools") or []
    if not comm.get("enabled") or not featured:
        return ""

    if category_filter:
        matched = [
            item for item in featured
            if not item.get("category") or item.get("category") == category_filter
        ]
        featured = matched or featured

    cards = []
    for item in featured[:6]:
        name = (item.get("name") or "").strip()
        url = (item.get("url") or "").strip()
        desc = (item.get("description") or "").strip()
        tag = (item.get("badge") or item.get("tag") or "精选赞助").strip()
        cat_label = (item.get("category") or "").strip()
        tid = (item.get("id") or "").strip()
        if not name or not url:
            continue
        dom = urllib.parse.urlsplit(url).netloc.replace("www.", "")
        cat_chip = f'<span class="tag-chip">{esc(cat_label)}</span>' if cat_label else ""
        track_attrs = (
            f' data-track-tool="{esc(tid)}" data-track-source="{esc(track_source)}"'
            if tid
            else f' data-track-source="{esc(track_source)}"'
        )
        cards.append(f"""        <article class="plan-card plan-card--sponsored">
          <header class="plan-card__head">
            <div class="plan-card__chips">
              <span class="tag-chip tag-chip--sponsored">{esc(tag)}</span>{cat_chip}
            </div>
            <h3 class="plan-card__title"><a class="card-link" href="{esc(url)}" target="_blank" rel="sponsored noopener noreferrer"{track_attrs}>{esc(name)}</a></h3>
          </header>
          <p class="plan-card__desc">{esc(desc)}</p>
          <footer class="plan-card__foot">
            <span class="region-hint">{esc(dom)}</span>
            <span class="compare-table__link">访问官网 ↗</span>
          </footer>
        </article>""")
    if not cards:
        return ""

    partner_href = f"{rel_root}partner/"
    return f"""      <section class="seo-section sponsored-strip" aria-labelledby="sponsoredHeading">
        <div class="seo-section__head">
          <h2 class="seo-section__title" id="sponsoredHeading">精选合作伙伴推荐</h2>
          <a class="cat-section__more" href="{partner_href}">了解合作标准 →</a>
        </div>
        <div class="plan-grid">
{chr(10).join(cards)}
        </div>
      </section>"""


def build_trust_and_partner_pages(web_dir, cfg, total_items, flagship_count, today_str, page_shell_html_fn):
    """Generates /about/, /privacy/, /disclaimer/, /partner/ and /404.html."""
    base_url = cfg["base_url"]
    brand = cfg["brand_name"]
    brand_en = cfg["brand_en"]
    operator = (cfg.get("operator_name") or "").strip() or f"{brand} 运营团队"
    email = ((cfg.get("contact") or {}).get("email") or "").strip()
    raw_tg = ((cfg.get("contact") or {}).get("telegram") or "").strip()
    tg_url = ""
    tg_handle = ""
    if raw_tg:
        if raw_tg.startswith(("https://", "http://")):
            tg_url = raw_tg
            tg_handle = "@" + raw_tg.rstrip("/").split("/")[-1].lstrip("@")
        else:
            clean_h = raw_tg.lstrip("@")
            if clean_h:
                tg_url = f"https://t.me/{clean_h}"
                tg_handle = f"@{clean_h}"
    wechat = ((cfg.get("contact") or {}).get("wechat") or "").strip()
    wechat_qr = ((cfg.get("contact") or {}).get("wechat_qr") or "").strip()
    wechat_kf_url = ((cfg.get("contact") or {}).get("wechat_kf_url") or "").strip()
    wechat_kf_qr = ((cfg.get("contact") or {}).get("wechat_kf_qr") or "").strip()
    github = ((cfg.get("contact") or {}).get("github") or "https://github.com/biqiufeng/ai-nav-hub").strip()
    icp_num = ((cfg.get("icp") or {}).get("number") or "").strip()

    contact_rows = []
    if wechat_qr and not wechat_kf_url:
        contact_rows.append('<li>商务微信扫码联系：<a href="../partner/#partnerContact">前往合作页扫码添加（免验证自动通过）</a></li>')
    if tg_url:
        contact_rows.append(
            f'<li>Telegram 即时联系：<a href="{esc(tg_url)}" target="_blank" rel="noopener noreferrer">{esc(tg_handle)}（{esc(tg_url)}）</a></li>'
        )
    if wechat_kf_url and wechat_kf_url.startswith(("https://", "http://")):
        contact_rows.append(
            f'<li>微信客服在线咨询（免加好友直连）：<a href="{esc(wechat_kf_url)}" target="_blank" rel="noopener noreferrer">{esc(wechat_kf_url)}</a></li>'
        )
    if email:
        contact_rows.append(f'<li>商务与合规联系邮箱：<a href="mailto:{esc(email)}">{esc(email)}</a></li>')
    if wechat:
        contact_rows.append(f"<li>官方微信号：<code>{esc(wechat)}</code>（添加请注明来意）</li>")
    contact_rows.append(
        f'<li>开源仓库与工单反馈：<a href="{esc(github)}" target="_blank" rel="noopener noreferrer">{esc(github)}</a></li>'
    )
    contact_rows.append('<li>工具自助收录：点击页脚「免费提交工具收录」免登录直投审核队列</li>')
    contact_list_html = "\n".join(f"          {r}" for r in contact_rows)

    generated_urls = []

    # 1. /about/
    about_url = f"{base_url}/about/"
    about_main = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../">首页</a></li>
        <li><a href="./" aria-current="page">关于我们</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">纯净 AI 检索底座 · 开源透明治理</span>
      <h1 class="seo-hero__title">关于 {esc(brand)}（{esc(brand_en)}）</h1>
      <p class="seo-hero__desc">{esc(brand)}是一个面向中文开发者、创作者与企业团队的纯净 AI 工具聚合与 Agent 开放检索平台。我们每日自动同步并清洗全网 12 大公开 AI 目录，去除死链、跟踪参数与非 AI 噪声，当前收录 {total_items:,} 款已校验 AI 工具（含 {flagship_count:,} 款多源共识精选工具，并为全库提供独立平替对比页）。</p>
      <div class="seo-hero__stats">
        <span class="stat-pill">已清洗 AI 工具 <strong>{total_items:,} 款</strong></span>
        <span class="stat-pill">多源共识精选 <strong>{flagship_count:,} 款</strong></span>
        <span class="stat-pill">开放协议 <strong>MCP / OpenAPI 3.1</strong></span>
        <a class="btn-primary btn-compact" href="../api/mcp">接入远程 MCP 服务 →</a>
      </div>
    </section>

    <section class="seo-section" aria-labelledby="aboutPrinciplesHeading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="aboutPrinciplesHeading">我们的四项核心产品原则</h2>
      </div>
      <div class="plan-grid">
        <article class="plan-card">
          <h3 class="plan-card__title">纯净直达 · 零侵入干扰</h3>
          <p class="plan-card__desc">核心搜索与工具浏览免登录、无诱导弹窗、不劫持跳转；所有工具链接自动剥离第三方推广与联盟追踪参数，直达官方主域。</p>
        </article>
        <article class="plan-card">
          <h3 class="plan-card__title">多源共识 · 持续死链巡检</h3>
          <p class="plan-card__desc">基于国内外 12 大公开 AI 目录交叉校验共识度，自动区分国内直连、免费/开源模式，并定期剔除失效与停泊域名。</p>
        </article>
        <article class="plan-card">
          <h3 class="plan-card__title">Agent 原生 · 机器可读开放</h3>
          <p class="plan-card__desc">同时提供人类友好的极速静态页面与面向大模型的 Streamable HTTP MCP Server、OpenAPI 3.1.0、JSON API 及 llms.txt 索引。</p>
        </article>
        <article class="plan-card">
          <h3 class="plan-card__title">严格合规 · 拒绝灰产噪声</h3>
          <p class="plan-card__desc">坚持纯 AI 生产力与研发工具定位，不收录盗版影视、BT 磁力、违法违规或夸大欺诈类站点，并保留透明的版权更正通道。</p>
        </article>
      </div>
    </section>

    <section class="seo-section" aria-labelledby="aboutOperatorHeading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="aboutOperatorHeading">运营主体与联系我们</h2>
      </div>
      <div class="prose-card">
        <p><strong>运营主体</strong>：{esc(operator)}{f"（备案号：{esc(icp_num)}）" if icp_num else ""}</p>
        <p><strong>数据更新日期</strong>：{today_str}（每日自动同步 + 人工抽检校准）</p>
        <ul>
{contact_list_html}
        </ul>
      </div>
    </section>"""

    org_same_as = [github]
    if tg_url:
        org_same_as.append(tg_url)
    org_entity = {
        "@type": "Organization",
        "name": operator,
        "url": f"{base_url}/",
        "sameAs": org_same_as,
    }
    if email:
        org_entity["email"] = email

    about_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{base_url}/"},
                    {"@type": "ListItem", "position": 2, "name": "关于我们", "item": about_url},
                ],
            },
            {
                "@type": "AboutPage",
                "name": f"关于 {brand}",
                "url": about_url,
                "inLanguage": "zh-CN",
                "mainEntity": org_entity,
            },
        ],
    }
    about_dir = os.path.join(web_dir, "about")
    write_if_changed(
        os.path.join(about_dir, "index.html"),
        page_shell_html_fn(
            rel_root="../",
            title=f"关于我们 · 收录标准与开放生态 · {brand}",
            description=f"了解 {brand}（{brand_en}）的产品定位、多源共识清洗机制、MCP/OpenAPI 开放接口与联系方式。",
            canonical_url=about_url,
            active_nav="",
            json_ld_obj=about_ld,
            main_html=about_main,
            keywords=f"关于{brand},AI导航收录标准,MCP服务,开放AI目录",
        ),
    )
    generated_urls.append((about_url, today_str, "monthly", "0.7"))

    # 2. /privacy/
    privacy_url = f"{base_url}/privacy/"
    privacy_main = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../">首页</a></li>
        <li><a href="./" aria-current="page">隐私政策</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">隐私优先 · 免登录架构</span>
      <h1 class="seo-hero__title">隐私政策（{esc(brand)}）</h1>
      <p class="seo-hero__desc">生效与更新日期：{today_str}。{esc(operator)}尊重并保护每一位访问者的隐私，本站核心功能坚持“免注册、免登录、数据最小化”原则。</p>
    </section>

    <article class="prose-card">
      <h2>一、我们不主动收集的敏感信息</h2>
      <p>访问 {esc(brand)} 浏览工具目录、搜索、查看早报与热榜，均无需注册账号，亦无需提供手机号、身份证号、银行卡或真实姓名。</p>

      <h2>二、浏览器本地存储（LocalStorage）</h2>
      <p>您的「我的收藏」列表与深浅色外观偏好仅保存在您本人设备的浏览器 <code>localStorage</code> 中，不会上传至本站服务器。您随时可以在站内点击「清空收藏」或通过浏览器清理站点数据自行删除。</p>

      <h2>三、匿名汇总统计与主动提交信息</h2>
      <ul>
        <li><strong>热度统计</strong>：当您点击出站链接时，本站仅记录工具 ID 维度的匿名点击计数用于生成「7日热击榜」，不与个人身份关联。</li>
        <li><strong>工具提交与失效反馈</strong>：当您主动提交 AI 工具或反馈失效链接时，我们仅保存您填写的工具名称、官网链接、分类与简介用于审核展示，并对请求源 IP 进行单向哈希脱敏以防止恶意刷单。</li>
      </ul>

      <h2>四、第三方网站链接说明</h2>
      <p>本站作为 AI 工具导航与检索聚合平台，包含大量指向第三方 AI 产品官网的外链。您离开本站访问第三方网站后，其隐私保护规则适用该第三方自身政策，请您注意核查。</p>

      <h2>五、联系与权利行使</h2>
      <p>如您对本隐私政策有任何疑问，或希望更正/删除您主动提交的工具信息，请通过以下方式联系我们：</p>
      <ul>
{contact_list_html}
      </ul>
    </article>"""

    privacy_ld = {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": f"隐私政策 · {brand}",
        "url": privacy_url,
        "inLanguage": "zh-CN",
    }
    privacy_dir = os.path.join(web_dir, "privacy")
    write_if_changed(
        os.path.join(privacy_dir, "index.html"),
        page_shell_html_fn(
            rel_root="../",
            title=f"隐私政策 · {brand}",
            description=f"{brand} 隐私政策：免登录架构、本地收藏存储、匿名统计与第三方外链说明。",
            canonical_url=privacy_url,
            active_nav="",
            json_ld_obj=privacy_ld,
            main_html=privacy_main,
        ),
    )
    generated_urls.append((privacy_url, today_str, "yearly", "0.4"))

    # 3. /disclaimer/
    disc_url = f"{base_url}/disclaimer/"
    disc_main = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../">首页</a></li>
        <li><a href="./" aria-current="page">免责声明与收录规范</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">合规红线 · 版权尊重</span>
      <h1 class="seo-hero__title">免责声明与收录规范（{esc(brand)}）</h1>
      <p class="seo-hero__desc">更新日期：{today_str}。使用本站前，请知悉以下中立索引与合规声明。</p>
    </section>

    <article class="prose-card">
      <h2>一、中立工具索引与知识产权声明</h2>
      <p>{esc(brand)}（{esc(base_url)}）是一个面向公开互联网 AI 工具的自动化整理与检索索引平台。站内展示的所有第三方 AI 产品名称、商标、图标及官网链接，其知识产权均归原权利人所有。</p>

      <h2>二、信息准确性与外部服务风险提示</h2>
      <ul>
        <li>各 AI 工具的计费政策、免费额度、国内网络可达性及服务可用性可能随时调整，请以目标产品官网实时公示为准。</li>
        <li>第三方 AI 工具生成的文本、图像、音视频或代码内容仅供参考，不构成法律、医疗、金融或投资建议，使用风险由用户自行评估承担。</li>
      </ul>

      <h2>三、严格拒绝收录与合作的内容红线</h2>
      <p>本站坚决遵守中华人民共和国相关法律法规，拒绝收录或合作以下类型的网站与产品：盗版影视/BT 磁力/侵权资源站、色情低俗、网络赌博、虚假医疗或金融诈骗、未获授权的侵权仿冒工具及恶意诱导下载站点。</p>

      <h2>四、版权更正与下架通道</h2>
      <p>如您是某款已收录产品的官方权利人，希望更新产品介绍、图标或申请撤销收录，请通过以下方式联系我们，我们将在核实身份后及时处理：</p>
      <ul>
{contact_list_html}
      </ul>
    </article>"""

    disc_ld = {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": f"免责声明与收录规范 · {brand}",
        "url": disc_url,
        "inLanguage": "zh-CN",
    }
    disc_dir = os.path.join(web_dir, "disclaimer")
    write_if_changed(
        os.path.join(disc_dir, "index.html"),
        page_shell_html_fn(
            rel_root="../",
            title=f"免责声明与收录规范 · {brand}",
            description=f"{brand} 免责声明、AI 工具收录合规红线与官方版权更正下架通道。",
            canonical_url=disc_url,
            active_nav="",
            json_ld_obj=disc_ld,
            main_html=disc_main,
        ),
    )
    generated_urls.append((disc_url, today_str, "yearly", "0.4"))

    # 4. /partner/ (Lightweight, restrained commercialization landing page)
    if cfg.get("commercial", {}).get("enabled", True):
        partner_url = f"{base_url}/partner/"
        disclosure = (cfg.get("commercial") or {}).get("disclosure_text") or ""
        direct_contact_block = ""
        if wechat_kf_url and wechat_kf_url.startswith(("https://", "http://")):
            qr_figure = ""
            if wechat_kf_qr:
                qr_src = wechat_kf_qr if wechat_kf_qr.startswith(("https://", "http://", "/")) else f"../{wechat_kf_qr.lstrip('./')}"
                qr_figure = f"""
          <figure class="wechat-kf-card__qr">
            <img class="wechat-kf-card__img" src="{esc(qr_src)}" alt="{esc(brand)}微信客服二维码" width="200" height="259" loading="lazy">
            <figcaption class="wechat-kf-card__cap">手机微信扫码咨询（免加好友）</figcaption>
          </figure>"""
            extra_btns = ""
            if tg_url:
                extra_btns += f'\n              <a class="btn-secondary btn-compact" href="{esc(tg_url)}" target="_blank" rel="noopener noreferrer">Telegram（{esc(tg_handle)}）↗</a>'
            if email:
                extra_btns += f'\n              <a class="btn-secondary btn-compact" href="mailto:{esc(email)}">邮件联系（{esc(email)}）</a>'
            direct_contact_block = f"""
        <div class="wechat-kf-card">
          <div class="wechat-kf-card__body">
            <h3 class="wechat-kf-card__title">微信客服直连（推荐）</h3>
            <p class="wechat-kf-card__desc">点击按钮直接唤起微信客服对话，或用手机微信扫码咨询（无需添加个人好友）。接入后请简述合作方向、产品官网与期望周期，便于快速对接。</p>
            <div class="wechat-kf-card__actions">
              <a class="btn-primary btn-compact" href="{esc(wechat_kf_url)}" target="_blank" rel="noopener noreferrer">打开微信客服在线咨询 ↗</a>{extra_btns}
            </div>
          </div>{qr_figure}
        </div>"""
        elif wechat_qr or tg_url or email:
            action_btns = []
            if tg_url:
                action_btns.append(
                    f'<a class="btn-primary btn-compact" href="{esc(tg_url)}" target="_blank" rel="noopener noreferrer">Telegram 在线直连（{esc(tg_handle)}）↗</a>'
                )
            if email:
                btn_cls = "btn-secondary btn-compact" if tg_url else "btn-primary btn-compact"
                action_btns.append(
                    f'<a class="{btn_cls}" href="mailto:{esc(email)}">发送商务邮件（{esc(email)}）</a>'
                )
            qr_figure = ""
            if wechat_qr:
                qr_src = wechat_qr if wechat_qr.startswith(("https://", "http://", "/")) else f"../{wechat_qr.lstrip('./')}"
                qr_figure = f"""
          <figure class="wechat-kf-card__qr">
            <img class="wechat-kf-card__img wechat-kf-card__img--square" src="{esc(qr_src)}" alt="{esc(brand)}商务企业微信扫码联系二维码" width="176" height="176" loading="lazy">
            <figcaption class="wechat-kf-card__cap">微信扫码添加商务（免验证自动通过）</figcaption>
          </figure>"""
            card_title = "即时商务对接（微信扫码 / Telegram / 邮箱）" if wechat_qr else "即时商务对接（Telegram / 邮箱直连）"
            card_desc = (
                "手机微信扫描右侧二维码可直接添加商务企业微信（免验证自动通过），也可通过 Telegram 或邮件快速对接赞助排期与新品收录校准，或填写下方私密表单。"
                if wechat_qr
                else "支持直接通过 Telegram 或邮件快速沟通合作方案、赞助位排期与新品收录校准；也可填写下方私密表单（仅站长可见，24 小时内回复）。"
            )
            actions_html = (
                f'\n            <div class="wechat-kf-card__actions">\n              {chr(10).join("              " + b for b in action_btns).strip()}\n            </div>'
                if action_btns
                else ""
            )
            direct_contact_block = f"""
        <div class="wechat-kf-card">
          <div class="wechat-kf-card__body">
            <h3 class="wechat-kf-card__title">{esc(card_title)}</h3>
            <p class="wechat-kf-card__desc">{esc(card_desc)}</p>{actions_html}
          </div>{qr_figure}
        </div>"""
        partner_main = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../">首页</a></li>
        <li><a href="./" aria-current="page">商务合作与精选赞助</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">克制、透明、合规 · 面向 AI 产品团队与开发者生态</span>
      <h1 class="seo-hero__title">商务合作与轻量赞助方案</h1>
      <p class="seo-hero__desc">{esc(disclosure)}</p>
      <div class="seo-hero__stats">
        <span class="stat-pill">收录规模 <strong>{total_items:,} 款纯 AI 工具</strong></span>
        <span class="stat-pill">多源共识精选 <strong>{flagship_count:,} 款</strong></span>
        <span class="stat-pill">开放分发 <strong>Web + MCP + OpenAPI + llms.txt</strong></span>
        <button class="btn-primary btn-compact" type="button" command="show-modal" commandfor="submitToolDialog">先免费提交产品收录 →</button>
      </div>
    </section>

    <section class="seo-section" aria-labelledby="partnerPlansHeading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="partnerPlansHeading">四种轻量增长与合作方式（零弹窗、一次性买断可选）</h2>
        <p class="seo-section__sub">赞助曝光位规范标注 rel=&quot;sponsored&quot;；认证与徽章互换直链解锁永久 DoFollow</p>
      </div>
      <div class="plan-grid">
        <article class="plan-card">
          <header class="plan-card__head">
            <span class="tag-chip tag-chip--free">方案一 · 免费收录 / 徽章换 DoFollow</span>
            <h3 class="plan-card__title">官方免费收录与徽章加权</h3>
            <div class="plan-price">¥0 <small>/ 永久免费</small></div>
          </header>
          <div>
            <p class="plan-card__desc">面向独立开发者与开源 AI 项目永久开放免费提交。在贵站页脚或 GitHub README 挂入本站 SVG 徽章，系统自动检出并解锁 <strong>24h 优先审核 + 官网 DoFollow 直链 + 80 排序加权</strong>。</p>
            <ul class="plan-card__list">
              <li>生成独立 Tier-1 工具详情与国内平替对比页</li>
              <li>同步进入全站搜索、OpenAPI 与远程 MCP 索引</li>
              <li>挂徽章即免费免排队并解锁 DoFollow 回链</li>
            </ul>
          </div>
          <footer class="plan-card__foot">
            <span class="stat-pill">适合 <strong>独立开发者 / 开源项目</strong></span>
            <button class="btn-secondary" type="button" command="show-modal" commandfor="submitToolDialog">立即免费提交</button>
          </footer>
        </article>

        <article class="plan-card plan-card--featured">
          <header class="plan-card__head">
            <span class="tag-chip tag-chip--freemium">方案二 · 一次性买断主推</span>
            <h3 class="plan-card__title">极速通道 + 永久 DoFollow + 专属 VS 页</h3>
            <div class="plan-price">¥49 <small>/ 一次性（海外 $9 · 无订阅）</small></div>
          </header>
          <div>
            <p class="plan-card__desc">不想排队或不便挂徽章的出海/独立产品首选：一次付费永久生效，24 小时内审完上线并额外定制 1 篇高搜索意图 <code>/vs/</code> 竞品横评页，直击精准选型词。</p>
            <ul class="plan-card__list">
              <li>24 小时极速审完上线 + 立即推送 IndexNow 索引</li>
              <li>详情页永久解锁 <strong>DoFollow 官网直链</strong>与 <strong>+80 认证加权</strong></li>
              <li>额外定制 1 篇专属 <code>/vs/</code> 竞品对比页并写入 Sitemap</li>
            </ul>
          </div>
          <footer class="plan-card__foot">
            <span class="stat-pill">交付 <strong>24h 上线 · 一次性无续费</strong></span>
            <a class="btn-primary btn-compact" href="#partnerContact" data-partner-plan="fast_track">开通 ¥49 ($9) 极速通道 ↓</a>
          </footer>
        </article>

        <article class="plan-card">
          <header class="plan-card__head">
            <span class="tag-chip tag-chip--oss">方案三 · GEO &amp; Agent 推荐加速</span>
            <h3 class="plan-card__title">GEO / MCP 认证收录包</h3>
            <div class="plan-price">¥129 <small>/ 一次性（海外 $19 · 含 7 天试投）</small></div>
          </header>
          <div>
            <p class="plan-card__desc">专为重视大模型与 AI Agent 检索曝光的产品打造：在极速通道全部权益之上，纳入 <code>llms.txt</code> 精选推荐段、强化 MCP/OpenAPI 结构化语料，并附赠 7 天垂直分类前排试投。</p>
            <ul class="plan-card__list">
              <li>包含方案二全部权益（24h 上线 + DoFollow + 专属 VS 页）</li>
              <li>写入 <code>llms.txt</code> 精选段与详情页 MCP/OpenAPI 结构化标注</li>
              <li>附赠 7 天垂直赛道前排曝光试投并反馈真实去重点击</li>
            </ul>
          </div>
          <footer class="plan-card__foot">
            <span class="stat-pill">适合 <strong>MCP / SaaS / 出海 AI 产品</strong></span>
            <a class="compare-table__link" href="#partnerContact" data-partner-plan="geo_mcp">预约 GEO / MCP 认证 ↓</a>
          </footer>
        </article>

        <article class="plan-card">
          <header class="plan-card__head">
            <span class="tag-chip tag-chip--oss">方案四 · 精选位 / 联盟分成 / 企业定制</span>
            <h3 class="plan-card__title">精选赞助、25% 推荐分成与企业 AI 落地</h3>
            <div class="plan-price">¥99/周起 <small>· 或 25% CPS 分成</small></div>
          </header>
          <div>
            <p class="plan-card__desc">面向成长期 AI 品牌与传统企业：提供首页/分类早鸟精选赞助位（¥99/周 · ¥299/月，每分类限 2 席）、零前期预算的 <strong>20%–30% 官方推荐分成</strong>，以及企业私有化知识库/OCR 工作流定制。</p>
            <ul class="plan-card__list">
              <li>精选赞助位规范标注 <code>rel="sponsored"</code>，支持 7 天试投</li>
              <li>零广告预算团队可直接洽谈 25% Affiliate / CPA 分成合作</li>
              <li>企业级私有化知识库（WeKnora/Dify）与老系统智能化集成</li>
            </ul>
          </div>
          <footer class="plan-card__foot">
            <span class="stat-pill">灵活合作 <strong>赞助 / 分成 / 定制</strong></span>
            <a class="compare-table__link" href="#partnerContact" data-partner-plan="affiliate_cps">洽谈赞助或分成 ↓</a>
          </footer>
        </article>
      </div>
    </section>

    <section class="seo-section" id="partnerContact" aria-labelledby="partnerRulesHeading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="partnerRulesHeading">合作审核红线与私密意向提交</h2>
      </div>
      <div class="prose-card">
        <p><strong>合规红线</strong>：仅接受合法合规、真实可用的 AI 产品、大模型服务、开发工具与云基础设施合作；明确拒绝博彩、医疗夸大宣传、金融欺诈、API 灰产倒卖站、盗版资源及强制诱导下载类产品。</p>{direct_contact_block}
        <form class="submit-form partner-inquiry-form" id="partnerInquiryForm" action="../api/partner-inquiry" method="POST" novalidate>
          <input type="text" name="website_hp" tabindex="-1" aria-hidden="true" autocomplete="off" class="sr-only">
          <div class="form-field">
            <label for="piName">公司或产品名称 <span class="req-mark" aria-hidden="true">*</span></label>
            <input id="piName" name="name" type="text" maxlength="80" required aria-invalid="false" placeholder="例如：某 AI 开发工具 / 团队名">
          </div>
          <div class="form-field">
            <label for="piContact">联系邮箱或微信号（仅内部审核可见，绝不公开） <span class="req-mark" aria-hidden="true">*</span></label>
            <input id="piContact" name="contact" type="text" maxlength="80" required aria-invalid="false" placeholder="name@company.com 或微信号">
          </div>
          <div class="form-field">
            <label for="piType">意向合作类型</label>
            <select id="piType" name="type" aria-invalid="false">
              <option value="fast_track">一次性极速通道 + DoFollow + 专属 VS 页（¥49 / $9）</option>
              <option value="geo_mcp">一次性 GEO / MCP 认证收录包（¥129 / $19，含 7 天试投）</option>
              <option value="featured_slot">早鸟垂直分类 / 首页精选赞助位（¥99/周 · ¥299/月）</option>
              <option value="affiliate_cps">零预算官方推荐分成（20%–30% Affiliate / CPA 直签）</option>
              <option value="white_label">企业 AI 知识库 / 工作流 / 导航站私有化定制部署</option>
              <option value="other">其他合作咨询</option>
            </select>
          </div>
          <div class="form-field">
            <label for="piUrl">产品官网链接</label>
            <input id="piUrl" name="url" type="url" inputmode="url" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="300" aria-invalid="false" placeholder="https://example.com">
          </div>
          <div class="form-field">
            <label for="piMessage">合作需求、参考号或期望对比竞品说明 <span class="req-mark" aria-hidden="true">*</span></label>
            <textarea id="piMessage" name="message" rows="3" maxlength="500" required aria-invalid="false" placeholder="简述期望合作方案、提交参考号（如有）或想定制的 /vs/ 竞品名称"></textarea>
          </div>
          <p class="submit-form__error" id="partnerFormStatus" role="status" aria-live="polite"></p>
          <div class="tool-dialog__actions submit-form__actions">
            <button class="btn-primary" id="partnerSubmitBtn" type="submit">私密提交合作意向</button>
          </div>
        </form>
        <p style="margin-top:16px;"><strong>其他公开对接渠道</strong>：</p>
        <ul>
{contact_list_html}
        </ul>
      </div>
    </section>"""

        partner_ld = {
            "@context": "https://schema.org",
            "@type": "WebPage",
            "name": f"商务合作与精选赞助 · {brand}",
            "url": partner_url,
            "inLanguage": "zh-CN",
        }
        partner_dir = os.path.join(web_dir, "partner")
        write_if_changed(
            os.path.join(partner_dir, "index.html"),
            page_shell_html_fn(
                rel_root="../",
                title=f"商务合作与精选赞助 · {brand}",
                description=f"{brand} 轻量商务合作方案：官方免费收录与徽章互换、垂直分类精选赞助位、深度实测与 MCP 开发者生态合作。",
                canonical_url=partner_url,
                active_nav="",
                json_ld_obj=partner_ld,
                main_html=partner_main,
                keywords=f"{brand}合作,AI工具推广,AI导航赞助,MCP生态合作",
            ),
        )
        if cfg.get("commercial", {}).get("show_partner_nav", True):
            generated_urls.append((partner_url, today_str, "monthly", "0.5"))

    # 5. /404.html (eliminates Cloudflare Pages SPA soft-404 on unknown paths!)
    not_found_main = f"""    <section class="seo-hero seo-hero--centered">
      <span class="seo-hero__eyebrow">HTTP 404 · 页面不存在</span>
      <h1 class="seo-hero__title">抱歉，您访问的页面未找到</h1>
      <p class="seo-hero__desc seo-hero__desc--centered">该链接可能已过期、更名或路径拼写有误。您可以返回首页直接搜索全库 {total_items:,} 款 AI 工具，或通过下方热门专题继续浏览。</p>
      <div class="seo-hero__stats seo-hero__stats--centered">
        <a class="btn-primary" href="/">返回首页检索 AI 工具</a>
        <a class="btn-secondary" href="/scene/">浏览 12 大场景专题</a>
        <a class="btn-secondary" href="/vs/">查看 VS 对比库</a>
        <a class="btn-secondary" href="/category/">浏览 9 大 AI 分类</a>
      </div>
    </section>"""

    not_found_ld = {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": f"页面未找到 (404) · {brand}",
        "inLanguage": "zh-CN",
    }
    write_if_changed(
        os.path.join(web_dir, "404.html"),
        page_shell_html_fn(
            rel_root="/",
            title=f"页面未找到 (404) · {brand}",
            description=f"您访问的页面不存在，返回 {brand} 检索全部已清洗国内外 AI 工具。",
            canonical_url="",
            active_nav="",
            json_ld_obj=not_found_ld,
            main_html=not_found_main,
            robots="noindex, follow",
        ),
    )

    return generated_urls
