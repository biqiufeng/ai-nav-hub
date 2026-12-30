#!/usr/bin/env python3
"""
Zero-dependency Static SEO & GEO Builder (Phase 1 + Phase 2) for AI Nav Hub.

Generates:
1. web/data/catalog-hot.json — Lightweight first-screen hot shard (~1,450 top tools + exact global counts)
2. Homepage SSR pre-rendering (Top 6 tools per category inside #catalogContainer + Topic/FAQ hub + FAQPage JSON-LD)
3. 10 Category static landing pages (/category/<slug>/index.html) + /category/index.html hub
4. ~439 Flagship Tool detail & domestic-alternative comparison pages (/tool/<slug>/index.html) + /tool/index.html hub
5. Persistent Daily AI Morning Brief archive (/daily/history.json, /daily/index.html, /daily/YYYY-MM-DD/index.html)
6. GEO & Syndication files: /llms.txt, /llms-full.txt, /feed.xml (RSS 2.0), /robots.txt, /sitemap.xml
7. Optional IndexNow instant URL push (--push-indexnow)
"""
import argparse
import datetime
import email.utils
import hashlib
import html
import json
import os
import re
import shutil
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict

from seo_geo_phase3 import (
    SCENE_CONFIGS,
    build_entity_matcher,
    build_scene_pages,
    build_vs_pages,
    match_entities_in_text,
    prerender_news_and_moyu,
    write_openapi_spec,
    write_tool_slugs_index,
)
from site_pages import (
    build_featured_solutions_section,
    build_featured_sponsored_section,
    build_trust_and_partner_pages,
    load_active_affiliates,
    load_site_config,
    render_footer_html,
    render_verification_meta_tags,
    render_wechat_oa_card,
    resolve_outbound_link,
    sync_edge_site_config,
    write_if_changed,
)

CST = datetime.timezone(datetime.timedelta(hours=8))
_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE_CFG = load_site_config(_REPO_ROOT)
ACTIVE_AFFILIATES = load_active_affiliates(_REPO_ROOT)


def cat_tool_label(display):
    """Avoid duplicated '其他工具工具' when appending '工具'."""
    d = str(display or "").strip()
    return f"AI {d}" if d.endswith("工具") else f"AI {d}工具"

CATEGORY_CONFIG = [
    {
        "cat": "对话写作",
        "display": "对话写作",
        "slug": "chat-writing",
        "app_cat": "BusinessApplication",
        "short_desc": "通用大模型对话、AI 搜索引擎、长文公文写作、学术润色与 AI 检测工具",
        "keywords": "AI对话,大模型问答,AI搜索,AI写作工具,论文润色",
    },
    {
        "cat": "编程开发",
        "display": "编程开发",
        "slug": "coding",
        "app_cat": "DeveloperApplication",
        "short_desc": "AI 代码编辑器（IDE）、终端编程 Agent、代码补全审查、开源模型与开发者平台",
        "keywords": "AI编程工具,AI代码助手,AI IDE,代码生成,开发者工具",
    },
    {
        "cat": "图像设计",
        "display": "图像设计",
        "slug": "image-design",
        "app_cat": "DesignApplication",
        "short_desc": "AI 文生图绘画、电商海报生成、智能抠图修图、无损放大、Logo 与 UI/3D 设计工具",
        "keywords": "AI绘画,文生图,AI设计工具,智能抠图,AI海报Logo",
    },
    {
        "cat": "视频音频",
        "display": "视频音频",
        "slug": "video-audio",
        "app_cat": "MultimediaApplication",
        "short_desc": "AI 文生视频、图生视频、数字人口播、TTS 真人配音、语音克隆、AI 音乐与字幕剪辑工具",
        "keywords": "AI视频生成,AI配音,数字人,AI音乐生成,视频剪辑AI",
    },
    {
        "cat": "办公效率",
        "display": "办公效率",
        "slug": "office-productivity",
        "app_cat": "BusinessApplication",
        "short_desc": "一键生成 PPT、AI 表格公式分析、音视频会议纪要、PDF 文档总结、思维导图与协同效率工具",
        "keywords": "AI办公工具,AI一键生成PPT,AI会议纪要,AI表格,效率工具",
    },
    {
        "cat": "Agent与自动化",
        "display": "Agent与自动化",
        "slug": "agents-automation",
        "app_cat": "BusinessApplication",
        "short_desc": "多智能体（Multi-Agent）开发平台、MCP 服务生态、自动化工作流编排与无代码机器人",
        "keywords": "AI Agent,智能体平台,MCP工具,AI工作流,自动化编排",
    },
    {
        "cat": "学习知识库",
        "display": "学习知识库",
        "slug": "learning-knowledge",
        "app_cat": "EducationalApplication",
        "short_desc": "RAG 个人与企业知识库、科研文献语义检索、Prompt 提示词工程指南与 AI 公开课教程",
        "keywords": "AI知识库,科研文献AI,Prompt提示词,AI学习教程,RAG",
    },
    {
        "cat": "新品速递",
        "display": "新品速递",
        "slug": "new-releases",
        "app_cat": "WebApplication",
        "short_desc": "每日同步 Product Hunt 及国内外最新发布的创新 AI 原生应用与独立开发者新产品",
        "keywords": "最新AI产品,Product Hunt今日新品,AI新品发布,独立开发AI",
    },
    {
        "cat": "其他工具",
        "display": "其他工具",
        "slug": "other-tools",
        "app_cat": "UtilitiesApplication",
        "short_desc": "垂直行业 AI 解决方案、翻译测评、数据工具与跨领域实用效率百宝箱",
        "keywords": "垂直行业AI,实用AI工具箱,免费在线工具",
    },
]

CAT_BY_RAW = {c["cat"]: c for c in CATEGORY_CONFIG}
DEV_CATS = {"编程开发", "办公效率", "图像设计", "Agent与自动化"}

AVATAR_PALETTE = [
    "#0A84FF", "#5E5CE6", "#BF5AF2", "#FF375F",
    "#FF9F0A", "#30B0C7", "#34C759", "#AF52DE",
]

COMMON_TLDS = {
    "com", "cn", "ai", "io", "dev", "app", "org", "net", "co", "so",
    "cc", "top", "xyz", "me", "tech", "tools", "work", "club", "pro",
    "ink", "art", "design", "video", "chat", "gg", "sh", "ly", "tv",
}

_MINIFY_INDENT_RE = re.compile(r"\n[ \t\n]+")


def write_json_if_changed(path, obj, indent=None):
    payload = (
        json.dumps(obj, ensure_ascii=False, indent=indent)
        if indent is not None
        else json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    )
    return write_if_changed(path, payload)


def esc(val):
    return html.escape(str(val or ""), quote=True)


def avatar_color(seed):
    h = 0
    for ch in (seed or "?"):
        h = ((h << 5) - h + ord(ch)) & 0xFFFFFFFF
        if h >= 0x80000000:
            h -= 0x100000000
    return AVATAR_PALETTE[abs(h) % len(AVATAR_PALETTE)]


def is_domestic(item):
    regs = item.get("regions") or [item.get("region")]
    return "domestic" in regs


def is_overseas(item):
    regs = item.get("regions") or [item.get("region")]
    return "overseas" in regs


def region_label(item):
    am = item.get("access_mode") or ""
    if am == "cn_native" or is_domestic(item):
        return "国内直连"
    if am == "intl_network":
        return "海外主流（需国际网络）"
    if item.get("cn_featured"):
        return "海外直连 · 国内热推"
    return "海外直连"


def pricing_chip_html(pricing):
    p = (pricing or "").strip()
    if not p:
        return ""
    mod = "tag-chip--freemium"
    if p == "完全免费":
        mod = "tag-chip--free"
    elif p == "开源免费":
        mod = "tag-chip--oss"
    elif p == "付费订阅":
        mod = "tag-chip--paid"
    return f'<span class="tag-chip {mod}">{esc(p)}</span>'


def sort_tools(items):
    return sorted(
        items,
        key=lambda x: (
            -(x.get("score") or 0),
            -(len(x.get("sources") or [])),
            (x.get("domain") or "").lower(),
            (x.get("url") or "").lower(),
            str(x.get("id") or ""),
        ),
    )


def make_tool_slug(item, used_slugs):
    url = item.get("url") or ""
    p = urllib.parse.urlsplit(url)
    host = re.sub(r"^www\.", "", (p.netloc or item.get("domain") or "").lower())
    parts = [seg for seg in host.split(".") if seg]
    while len(parts) > 1 and parts[-1] in COMMON_TLDS:
        parts.pop()
    if len(parts) > 1 and parts[-1] in ("com", "org", "net", "gov", "edu"):
        parts.pop()
    host_slug = "-".join(parts) if parts else host.replace(".", "-")
    path_segs = [s for s in (p.path or "").lower().split("/") if s and s not in ("zh", "en", "cn", "zh-cn", "home", "index.html")]
    if host in ("github.com", "huggingface.co") and len(path_segs) >= 2:
        raw_slug = f"{path_segs[0]}-{path_segs[1]}"
    elif path_segs and host_slug in ("aws-amazon", "cloud-google", "aliyun", "tencent", "baidu", "volcengine", "feishu"):
        raw_slug = f"{host_slug}-{path_segs[-1]}"
    else:
        raw_slug = host_slug

    slug = re.sub(r"[^a-z0-9]+", "-", raw_slug).strip("-")[:42].strip("-")
    if len(slug) < 2:
        slug = "tool-" + (item.get("id") or hashlib.sha1(url.encode()).hexdigest()[:8])
    base = slug
    if slug in used_slugs:
        suffix = (item.get("id") or hashlib.sha1(url.encode()).hexdigest())[:4]
        slug = f"{base}-{suffix}"
        idx = 2
        while slug in used_slugs:
            slug = f"{base}-{suffix}-{idx}"
            idx += 1
    used_slugs.add(slug)
    return slug


def build_hot_catalog_shard(web_dir, catalog, sorted_by_cat):
    """Generates web/data/catalog-hot.json (~400KB raw, <100KB Brotli) for <80ms mobile interactive paint."""
    all_items = catalog.get("items") or []
    selected_ids = set()
    hot_list = []

    # 1. Include top 90 per category + all multi-source hot tools (>=2 sources) up to 1500
    for cfg in CATEGORY_CONFIG:
        cat_sorted = sorted_by_cat.get(cfg["cat"], [])
        for it in cat_sorted[:90]:
            if it["id"] not in selected_ids:
                selected_ids.add(it["id"])
                hot_list.append(it)

    for it in sort_tools(all_items):
        if len(hot_list) >= 1500:
            break
        if len(it.get("sources") or []) >= 2 and it["id"] not in selected_ids:
            selected_ids.add(it["id"])
            hot_list.append(it)

    hot_list = sort_tools(hot_list)

    global_counts = {
        "all": len(all_items),
        "hot": sum(1 for i in all_items if len(i.get("sources") or []) >= 2),
        "domestic": sum(1 for i in all_items if is_domestic(i)),
        "overseas": sum(1 for i in all_items if is_overseas(i)),
        "dev": sum(1 for i in all_items if i.get("category") in DEV_CATS),
        "by_category": {cfg["cat"]: len(sorted_by_cat.get(cfg["cat"], [])) for cfg in CATEGORY_CONFIG},
    }

    shard = {
        "generated_at": catalog.get("generated_at", ""),
        "is_partial": True,
        "categories": catalog.get("categories") or [c["cat"] for c in CATEGORY_CONFIG],
        "global_counts": global_counts,
        "items": hot_list,
    }
    hot_path = os.path.join(web_dir, "data", "catalog-hot.json")
    write_json_if_changed(hot_path, shard)
    return len(hot_list), os.path.getsize(hot_path)


def build_edge_pack(web_dir, catalog):
    """Emits pre-lowercased Columnar SoA pack web/data/catalog-edge.json for <8ms Edge cold start."""
    categories = [c["cat"] for c in CATEGORY_CONFIG]
    cat_idx_map = {c: idx for idx, c in enumerate(categories)}
    fallback_cat_idx = cat_idx_map.get("其他工具", len(categories) - 1)

    pricings = ["完全免费", "免费额度", "付费订阅", "开源免费"]
    price_idx_map = {p: idx for idx, p in enumerate(pricings)}

    access_modes = ["cn_native", "overseas_direct", "intl_network"]
    access_idx_map = {a: idx for idx, a in enumerate(access_modes)}

    items = catalog.get("items") or []
    col_id, col_slug, col_name, col_nameL = [], [], [], []
    col_url, col_dom, col_domL, col_desc, col_descL = [], [], [], [], []
    col_cat, col_pricing, col_access, col_region, col_score, col_src_cnt = [], [], [], [], [], []

    for it in items:
        nm = it.get("name") or ""
        dom = it.get("domain") or ""
        desc = it.get("description") or ""
        col_id.append(it.get("id") or "")
        col_slug.append(it.get("slug") or "")
        col_name.append(nm)
        col_nameL.append(nm.lower())
        col_url.append(it.get("url") or "")
        col_dom.append(dom)
        col_domL.append(dom.lower())
        col_desc.append(desc)
        col_descL.append(desc.lower())
        col_cat.append(cat_idx_map.get(it.get("category") or "其他工具", fallback_cat_idx))
        col_pricing.append(price_idx_map.get(it.get("pricing") or "免费额度", 1))
        am = it.get("access_mode") or ("cn_native" if is_domestic(it) else "overseas_direct")
        col_access.append(access_idx_map.get(am, 1))
        col_region.append(0 if is_domestic(it) else 1)
        col_score.append(it.get("score") or 0)
        col_src_cnt.append(len(it.get("sources") or []))

    pack = {
        "v": 1,
        "generated_at": catalog.get("generated_at", ""),
        "categories": categories,
        "pricings": pricings,
        "access_modes": access_modes,
        "count": len(items),
        "cols": {
            "id": col_id,
            "slug": col_slug,
            "name": col_name,
            "nameL": col_nameL,
            "url": col_url,
            "domain": col_dom,
            "domL": col_domL,
            "desc": col_desc,
            "descL": col_descL,
            "cat": col_cat,
            "pricing": col_pricing,
            "access": col_access,
            "region": col_region,
            "score": col_score,
            "srcCount": col_src_cnt,
        },
    }
    edge_path = os.path.join(web_dir, "data", "catalog-edge.json")
    write_json_if_changed(edge_path, pack)
    return len(items), os.path.getsize(edge_path)


def ensure_trending_seed(web_dir):
    """Ensures static web/data/trending.json exists so homepage avoids unconditional /api/trending D1 queries."""
    trend_path = os.path.join(web_dir, "data", "trending.json")
    if not os.path.isfile(trend_path):
        write_json_if_changed(trend_path, {"ok": True, "total_clicks_7d": 0, "items": []})


def submit_dialog_html():
    base_url = SITE_CFG["base_url"]
    brand = SITE_CFG["brand_name"]
    return f"""  <dialog class="tool-dialog submit-dialog" id="submitToolDialog" closedby="any" aria-labelledby="submitDialogTitle">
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
          <input id="subToolContact" name="contact" type="text" maxlength="80" autocomplete="email" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" aria-invalid="false" placeholder="name@example.com 或微信号">
        </div>

        <p class="submit-form__error" id="subFormError" role="status" aria-live="polite"></p>

        <pre class="sr-only"><code id="subMarkdownSnippet"></code></pre>

        <div class="tool-dialog__actions submit-form__actions">
          <button class="btn-primary" id="subPrimaryBtn" type="submit">
            免登录一键提交（免费排队）
          </button>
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
            <pre class="sr-only"><code id="subBadgeCode">&lt;a href="{esc(base_url)}/" target="_blank" rel="noopener"&gt;&lt;img src="{esc(base_url)}/badge.svg" alt="已收录于 {esc(brand)}" width="212" height="36"&gt;&lt;/a&gt;</code></pre>
            <span class="copy-wrap">
              <button class="btn-secondary copy-button" type="button" command="--copy" commandfor="subBadgeCode" style="padding:6px 12px;font-size:12.5px;">一键复制 SVG 徽章代码</button>
              <span class="copy-tip" role="status"></span>
            </span>
          </div>
        </details>
      </form>
    </div>
  </dialog>"""


def page_shell_html(
    *,
    rel_root,
    title,
    description,
    canonical_url,
    active_nav,
    json_ld_obj,
    main_html,
    keywords="",
    robots="",
    compact=False,
):
    ld_json = json.dumps(json_ld_obj, ensure_ascii=False, separators=(",", ":"))
    kw_tag = f'\n  <meta name="keywords" content="{esc(keywords)}">' if keywords else ""
    robots_tag = f'\n  <meta name="robots" content="{esc(robots)}">' if robots else ""
    canonical_tag = f'\n  <link rel="canonical" href="{esc(canonical_url)}">' if canonical_url else ""
    og_url_tag = f'\n  <meta property="og:url" content="{esc(canonical_url)}">' if canonical_url else ""
    base_url = SITE_CFG["base_url"]
    brand = SITE_CFG["brand_name"]
    footer_html = render_footer_html(SITE_CFG, rel_root=rel_root)

    def nav_attr(key):
        return ' aria-current="page"' if active_nav == key else ""

    doc = f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0071e3">
  <script>
    try {{
      var savedScheme = localStorage.getItem("color-scheme");
      var validScheme = savedScheme === "light" || savedScheme === "dark" ? savedScheme : "light dark";
      document.querySelector('meta[name="color-scheme"]').content = validScheme;
    }} catch (e) {{}}
  </script>
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(description)}">{kw_tag}{robots_tag}{canonical_tag}
  <link rel="manifest" href="{rel_root}manifest.webmanifest">
  <link rel="search" type="application/opensearchdescription+xml" title="{esc(brand)}" href="{rel_root}opensearch.xml">
  <link rel="alternate" type="application/rss+xml" title="{esc(brand)} · 每日 AI 资讯 RSS" href="{esc(base_url)}/feed.xml">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="{esc(brand)}">
  <meta property="og:locale" content="zh_CN">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(description)}">{og_url_tag}
  <meta property="og:image" content="{esc(base_url)}/og-cover.png?v=2">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="{esc(title)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{esc(title)}">
  <meta name="twitter:description" content="{esc(description)}">
  <meta name="twitter:image" content="{esc(base_url)}/og-cover.png?v=2">
  <link rel="icon" type="image/png" sizes="64x64" href="{rel_root}favicon.png?v=5">
  <link rel="apple-touch-icon" sizes="180x180" href="{rel_root}apple-touch-icon.png?v=5">
  <link rel="stylesheet" href="{rel_root}styles.css?v=21">
  <link rel="stylesheet" href="{rel_root}seo-geo.css?v=13">
  <script type="application/ld+json">{ld_json}</script>
  <script type="module" src="{rel_root}subpage.js?v=8"></script>
</head>
<body>
  <header class="top-bar site-header" id="topBar">
    <div class="top-bar__inner">
      <div class="top-bar__left">
        <a class="brand" href="{rel_root}" aria-label="{esc(brand)}首页">
          <img class="brand__icon" src="{rel_root}logo.jpg?v=5" alt="" width="28" height="28">
          <span class="brand__name">{esc(brand)}</span>
        </a>
      </div>

      <div class="top-bar__actions">
        <nav class="site-nav" aria-label="主导航">
          <button
            class="menu-button"
            type="button"
            popovertarget="site-menu"
            popovertargetaction="toggle"
            aria-controls="site-menu"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16"/>
            </svg>
            <span>频道</span>
          </button>
          <ul id="site-menu" class="site-menu" popover="auto">
            <li><a href="{rel_root}"{nav_attr("home")}>首页</a></li>
            <li><a href="{rel_root}scene/"{nav_attr("scene")}>场景专题</a></li>
            <li><a href="{rel_root}vs/"{nav_attr("vs")}>VS对比</a></li>
            <li><a href="{rel_root}category/"{nav_attr("category")}>分类榜单</a></li>
            <li><a href="{rel_root}news/"{nav_attr("news")}>AI资讯</a></li>
            <li><a href="{rel_root}daily/"{nav_attr("daily")}>AI早报</a></li>
            <li><a href="{rel_root}moyu/"{nav_attr("moyu")}>热榜</a></li>
          </ul>
        </nav>

        <button class="theme-toggle" id="themeToggle" type="button" aria-label="切换浅色或深色外观" title="切换外观（可收回至跟随系统）">
          <span class="theme-toggle__icon theme-toggle__icon--sun" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="4"/>
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
            </svg>
          </span>
          <span class="theme-toggle__icon theme-toggle__icon--moon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>
            </svg>
          </span>
          <span class="sr-only" id="themeToggleLabel">切换外观</span>
        </button>
      </div>
    </div>
  </header>

  <main class="seo-shell">
{main_html}
  </main>

{footer_html}

  <div class="toast-region" aria-live="polite" aria-atomic="true">
    <div class="toast" id="toast" hidden></div>
  </div>
</body>
</html>
"""
    return _MINIFY_INDENT_RE.sub("\n", doc) if compact else doc


def _avatar_icon_img(item, size=38):
    raw_ic = (item.get("icon") or "").strip()
    if not raw_ic.startswith(("http://", "https://")):
        return ""
    return (
        f'<img src="{esc(raw_ic)}" alt="" width="{size}" height="{size}" '
        f'loading="lazy" decoding="async" referrerpolicy="no-referrer">'
    )


def clean_news_href(raw_url, item_id, base_url):
    u = (raw_url or "").strip()
    if u.startswith("/news/"):
        return f"{base_url}{u}"
    if "codefather.cn/news/" in u:
        pid = u.rstrip("/").split("/")[-1]
        return f"{base_url}/news/?id={urllib.parse.quote(item_id or pid)}"
    if "codefather.cn" in u or not u.startswith(("http://", "https://")):
        return f"{base_url}/news/?id={urllib.parse.quote(str(item_id))}" if item_id else f"{base_url}/news/"
    return u


def render_static_card(item, cat_display, rel_root="", slug_by_id=None, track_source="card", hide_cat_chip=False):
    name = item.get("name") or item.get("domain") or "AI 工具"
    domain = item.get("domain") or ""
    url = item.get("url") or "#"
    tid = item.get("id") or ""
    desc = item.get("description") or f"{cat_display} · {domain}"
    letter = name.strip()[0].upper() if name.strip() else "A"
    bg = avatar_color(domain or name)
    icon_img = _avatar_icon_img(item, 38)
    reg = region_label(item)
    p_chip = pricing_chip_html(item.get("pricing"))
    tslug = (slug_by_id or {}).get(tid)
    out_href, out_rel, out_title, _ = resolve_outbound_link(
        item, slug_by_id=slug_by_id, active_affiliates=ACTIVE_AFFILIATES, rel_root=rel_root
    )
    track_attrs = f' data-track-tool="{esc(tid)}" data-track-source="{esc(track_source)}"' if tid else ""
    title_href = f"{rel_root}tool/{tslug}/" if tslug else out_href
    title_target = "" if tslug else f' target="_blank" rel="{out_rel}"{out_title}{track_attrs}'
    detail_hint = (
        f'<a class="compare-table__link" style="font-size:12px;" href="{rel_root}tool/{tslug}/">详情与平替 →</a>'
        if tslug
        else f'<span class="region-hint">{esc(reg)}</span>'
    )
    cat_chip_html = "" if hide_cat_chip else f'<span class="tag-chip">{esc(cat_display)}</span>\n              '
    return f"""        <article class="tool-card seo-tool-card">
          <div class="tool-card__top">
            <div class="tool-card__head">
              <div class="tool-avatar" style="--avatar-bg:{bg}" aria-hidden="true"><span>{esc(letter)}</span>{icon_img}</div>
              <div class="tool-card__titles">
                <h3 class="tool-card__name"><a class="seo-tool-card__title-link" href="{esc(title_href)}"{title_target}>{esc(name)}</a></h3>
                <p class="tool-card__domain">{esc(domain)}</p>
              </div>
            </div>
            <div class="tool-card__quick">
              <a class="icon-btn" href="{esc(out_href)}" target="_blank" rel="{out_rel}"{out_title}{track_attrs} aria-label="直接访问 {esc(name)} 官网">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
              </a>
            </div>
          </div>
          <p class="tool-card__desc">{esc(desc)}</p>
          <div class="tool-card__foot">
            <div class="tool-card__tags">
              {cat_chip_html}{p_chip}
            </div>
            {detail_hint}
          </div>
        </article>"""


COMMUNITY_SOURCE_ID = "community-approved"


def is_tier1_indexable(item):
    srcs = item.get("sources") or []
    return len(srcs) >= 2 or COMMUNITY_SOURCE_ID in srcs


def prepare_flagship_slugs(sorted_by_cat):
    used_slugs = set()
    flagship_items = []
    tier1_mid_items = []
    tier2_items = []
    for cfg in CATEGORY_CONFIG:
        for it in sorted_by_cat.get(cfg["cat"], []):
            srcs = it.get("sources") or []
            sc = len(srcs)
            if sc >= 3:
                flagship_items.append(it)
            elif sc == 2 or COMMUNITY_SOURCE_ID in srcs:
                tier1_mid_items.append(it)
            else:
                tier2_items.append(it)
    # Catch any item whose category is outside CATEGORY_CONFIG
    seen_ids = {i["id"] for i in flagship_items} | {i["id"] for i in tier1_mid_items} | {i["id"] for i in tier2_items}
    for cat_key, arr in sorted_by_cat.items():
        for it in arr:
            if it["id"] not in seen_ids:
                tier2_items.append(it)
                seen_ids.add(it["id"])

    flagship_slug_by_id = {}
    all_slug_by_id = {}
    for it in flagship_items:
        s = make_tool_slug(it, used_slugs)
        it["slug"] = s
        flagship_slug_by_id[it["id"]] = s
        all_slug_by_id[it["id"]] = s
    for it in tier1_mid_items:
        s = make_tool_slug(it, used_slugs)
        it["slug"] = s
        all_slug_by_id[it["id"]] = s
    for it in tier2_items:
        s = make_tool_slug(it, used_slugs)
        it["slug"] = s
        all_slug_by_id[it["id"]] = s
    consensus_items = flagship_items + tier1_mid_items
    return flagship_items, flagship_slug_by_id, consensus_items, tier2_items, all_slug_by_id


def build_flagship_tool_pages(
    web_dir,
    base_url,
    sorted_by_cat,
    today_str,
    flagship_items=None,
    consensus_items=None,
    tier2_items=None,
    slug_by_id=None,
    vs_links_by_tool_id=None,
    vs_links_by_cat=None,
):
    """Option A Slim Static SSG: emits /tool/<slug>/index.html for ALL tools (0 Worker CPU / 0 Fn quota).
    - Tier 1 (>=2 sources): index,follow + sitemap inclusion + full Top-8 alt table + 6 sibling cards.
    - Tier 2 (1 source): noindex,follow + excluded from sitemap + compact Top-6 alt table + FAQ.
    """
    tool_root = os.path.join(web_dir, "tool")
    os.makedirs(tool_root, exist_ok=True)

    if flagship_items is None or slug_by_id is None or consensus_items is None or tier2_items is None:
        flagship_items, _, consensus_items, tier2_items, slug_by_id = prepare_flagship_slugs(sorted_by_cat)

    flagship_id_set = {i["id"] for i in flagship_items}
    tier1_urls = []

    # 1. /tool/ directory hub (lists high-consensus >=3 flagship tools cleanly)
    hub_sections = []
    for cfg in CATEGORY_CONFIG:
        cat_flags = [i for i in sorted_by_cat.get(cfg["cat"], []) if i["id"] in flagship_id_set]
        if not cat_flags:
            continue
        links = "\n".join(
            f'          <a class="topic-link-card" href="./{slug_by_id[it["id"]]}/"><span>{esc(it["name"])}</span><span>{esc(region_label(it).split(" ")[0])} →</span></a>'
            for it in cat_flags
        )
        hub_sections.append(f"""    <section class="seo-section" aria-labelledby="thub-{cfg['slug']}">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="thub-{cfg['slug']}">{esc(cfg['display'])}热门工具（{len(cat_flags)} 款）</h2>
        <a class="cat-section__more" href="../category/{cfg['slug']}/">进入{esc(cfg['display'])}完整对比榜 →</a>
      </div>
      <div class="topic-links-grid">
{links}
      </div>
    </section>""")

    tool_hub_url = f"{base_url}/tool/"
    tool_hub_main = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../">首页</a></li>
        <li><a href="./" aria-current="page">热门工具详情库</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">多源权威共识 · 官网入口与平替对比</span>
      <h1 class="seo-hero__title">精选 {len(flagship_items)} 款高热度 AI 工具详情与平替索引</h1>
      <p class="seo-hero__desc">汇总同时获 3 家及以上主流导航目录推荐的 {len(flagship_items)} 款代表性 AI 工具（全库共 {len(consensus_items):,} 款多源共识工具纳入检索索引），每款均提供纯净无追踪官网直达与同赛道平替对比。</p>
    </section>

{chr(10).join(hub_sections)}"""

    brand = SITE_CFG["brand_name"]
    tool_hub_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{base_url}/"},
                    {"@type": "ListItem", "position": 2, "name": "热门工具详情库", "item": tool_hub_url},
                ],
            },
            {
                "@type": "CollectionPage",
                "name": f"精选 {len(flagship_items)} 款高热度 AI 工具详情与平替索引 · {brand}",
                "url": tool_hub_url,
                "inLanguage": "zh-CN",
            },
        ],
    }
    write_if_changed(
        os.path.join(tool_root, "index.html"),
        page_shell_html(
            rel_root="../",
            title=f"精选 {len(flagship_items)} 款热门 AI 工具官网入口与国内平替大全 · {brand}",
            description=f"收录 {len(flagship_items)} 款多源共识头部 AI 工具独立评测、官网直达入口与同赛道国内直连平替推荐。",
            canonical_url=tool_hub_url,
            active_nav="category",
            json_ld_obj=tool_hub_ld,
            main_html=tool_hub_main,
            keywords="AI工具大全,AI平替推荐,AI官网入口,国内外AI工具对比",
        ),
    )
    tier1_urls.append((tool_hub_url, today_str, "weekly", "0.85"))

    # Pre-compute per-category peer pools, rendered alt rows & rendered sibling cards ONCE per category
    cat_pre = {}
    for cfg in CATEGORY_CONFIG:
        ckey = cfg["cat"]
        disp = cfg["display"]
        c_items = sorted_by_cat.get(ckey, [])
        top_peers = c_items[:12]
        top_dom = [p for p in c_items if is_domestic(p)][:9]
        top_ovs = [p for p in c_items if not is_domestic(p)][:7]

        alt_row_by_id = {}
        alt_row_slim_by_id = {}
        for p in top_dom + top_ovs + top_peers:
            pid = p["id"]
            if pid in alt_row_by_id:
                continue
            pslug = slug_by_id.get(pid)
            p_name_cell = (
                f'<a class="seo-tool-card__title-link" href="../{pslug}/">{esc(p["name"])}</a>'
                if pslug
                else esc(p["name"])
            )
            p_desc_full = p.get("description") or cfg["short_desc"]
            p_desc = (p_desc_full[:90] + "…") if len(p_desc_full) > 90 else p_desc_full
            p_desc_slim = (p_desc_full[:52] + "…") if len(p_desc_full) > 52 else p_desc_full
            p_reg = esc(region_label(p))
            p_srcs = len(p.get("sources") or [])
            p_link = (
                f'<td><a class="compare-table__link" href="{esc(p["url"])}" target="_blank" rel="noopener noreferrer" '
                f'data-track-tool="{esc(pid)}" data-track-source="tool-alt">{esc(p.get("domain") or "官网")} ↗</a></td></tr>'
            )
            alt_row_by_id[pid] = (
                f'<tr><th scope="row">{p_name_cell}</th><td>{p_reg}</td><td>{p_srcs} 大目录收录</td>'
                f'<td class="compare-table__desc">{esc(p_desc)}</td>{p_link}'
            )
            alt_row_slim_by_id[pid] = (
                f'<tr><th scope="row">{p_name_cell}</th><td>{p_reg}</td><td>{p_srcs} 源</td>'
                f'<td class="compare-table__desc">{esc(p_desc_slim)}</td>{p_link}'
            )

        sib_card_by_id = {
            p["id"]: render_static_card(p, disp, rel_root="../../", slug_by_id=slug_by_id, track_source="tool-sib")
            for p in top_peers[:8]
        }
        cat_pre[ckey] = {
            "count": len(c_items),
            "top_peers": top_peers,
            "top_dom": top_dom,
            "top_ovs": top_ovs,
            "alt_row_by_id": alt_row_by_id,
            "alt_row_slim_by_id": alt_row_slim_by_id,
            "sib_card_by_id": sib_card_by_id,
        }

    # 2. Emit ALL individual /tool/<slug>/index.html pages (Tier 1 + Tier 2)
    active_tool_slugs = set()
    all_render_plan = [(it, True) for it in consensus_items] + [(it, False) for it in tier2_items]
    written_count = 0

    for it, is_tier1 in all_render_plan:
        tid = it["id"]
        tslug = slug_by_id[tid]
        active_tool_slugs.add(tslug)

        cfg = CAT_BY_RAW.get(it.get("category"), CATEGORY_CONFIG[-1])
        ckey = cfg["cat"]
        disp = cfg["display"]
        cat_slug = cfg["slug"]
        name = it.get("name") or it.get("domain") or "AI 工具"
        domain = it.get("domain") or ""
        url = it.get("url") or "#"
        desc = it.get("description") or f"{name} 是一款聚焦 {disp} 场景的实用 AI 工具。"
        src_cnt = max(1, len(it.get("sources") or []))
        reg = region_label(it)
        dom_flag = is_domestic(it)
        pricing_str = it.get("pricing") or "免费额度"

        pre = cat_pre[ckey]
        alt_limit = 8 if is_tier1 else 6
        dom_peers = [p for p in pre["top_dom"] if p["id"] != tid]
        ovs_peers = [p for p in pre["top_ovs"] if p["id"] != tid]
        alts = (dom_peers[:6] + ovs_peers[:4])[:alt_limit]
        if len(alts) < alt_limit:
            seen_alt = {a["id"] for a in alts}
            for p in pre["top_peers"]:
                if p["id"] != tid and p["id"] not in seen_alt:
                    alts.append(p)
                    seen_alt.add(p["id"])
                if len(alts) >= alt_limit:
                    break

        row_map = pre["alt_row_by_id"] if is_tier1 else pre["alt_row_slim_by_id"]
        alt_rows = "\n".join(row_map[a["id"]] for a in alts)
        alt_names_top5 = "、".join(a["name"] for a in alts[:5]) or disp
        dom_alt_names = "、".join(a["name"] for a in dom_peers[:4]) or alt_names_top5

        sib_sec_html = ""
        if is_tier1:
            sib_list = [
                pre["sib_card_by_id"][p["id"]]
                for p in pre["top_peers"]
                if p["id"] != tid and p["id"] in pre["sib_card_by_id"]
            ][:6]
            sib_cards = "\n".join(sib_list)
            sib_sec_html = f"""
    <section class="seo-section" aria-labelledby="sib-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="sib-heading">更多「{esc(disp)}」高分工具推荐</h2>
        <a class="cat-section__more" href="../../?cat={urllib.parse.quote(ckey)}">在全库实时搜索 →</a>
      </div>
      <div class="cards-grid">
{sib_cards}
      </div>
    </section>"""

        direct_vs = (vs_links_by_tool_id or {}).get(tid)
        tool_vs_pairs = direct_vs or ((vs_links_by_cat or {}).get(ckey, [])[:4] if is_tier1 else [])
        vs_sec_html = ""
        if tool_vs_pairs:
            vs_heading_txt = (
                f"{name} 与同赛道热门竞品一对一横评（VS）"
                if direct_vs
                else f"「{disp}」热门工具一对一横评参考（VS）"
            )
            vs_cards = "\n".join(
                f'          <a class="topic-link-card" href="../../vs/{pslug}/"><span>{esc(plabel)}</span><span>一对一横评 →</span></a>'
                for pslug, plabel in tool_vs_pairs[:6]
            )
            vs_sec_html = f"""
    <section class="seo-section" aria-labelledby="tool-vs-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="tool-vs-heading">{esc(vs_heading_txt)}</h2>
        <a class="cat-section__more" href="../../vs/">全部 VS 对比库 →</a>
      </div>
      <div class="topic-links-grid">
{vs_cards}
      </div>
    </section>"""

        access_answer = (
            f"{name} 的官方入口地址为 {url}（主域名：{domain}）。该产品属于「{reg}」工具，国内网络环境下通常可直接打开访问使用。"
            if dom_flag
            else f"{name} 的官方入口地址为 {url}（主域名：{domain}）。该产品属于海外主流 AI 工具，若在部分网络环境下加载较慢，可优先参考下方同赛道的国内直连平替方案：{dom_alt_names}。"
        )
        consensus_desc = (
            f"目前已获得国内外 {src_cnt} 大权威 AI 导航目录交叉共识推荐。"
            if is_tier1
            else f"当前计费模式标注为「{pricing_str}」，已通过官方域名直连校验。"
        )
        faqs = [
            (f"{name} 官网入口地址是什么？国内可以直接访问吗？", access_answer),
            (f"{name} 主要有哪些核心功能与适用人群？", f"{desc} 在分类体系中属于「{disp}」赛道，{consensus_desc}"),
            (f"2026 年有哪些好用的 {name} 同类平替或国内替代工具？", f"在「{disp}」领域，与 {name} 定位相近且口碑较高的热门替代或互补工具包括：{alt_names_top5}。其中支持国内直连的代表方案有：{dom_alt_names}。"),
        ]
        faq_html = "\n".join(
            f"""        <details class="faq-item" name="tool-faq"{' open' if i == 0 else ''}>
          <summary>{esc(q)}</summary>
          <p class="faq-item__body">{esc(a)}</p>
        </details>"""
            for i, (q, a) in enumerate(faqs)
        )

        canon = f"{base_url}/tool/{tslug}/"
        letter = name.strip()[0].upper() if name.strip() else "A"
        bg = avatar_color(domain or name)
        hero_icon = _avatar_icon_img(it, 48)
        eyebrow_txt = (
            f"{disp} · 获 {src_cnt} 大导航站共识推荐"
            if is_tier1
            else f"{disp} · 官方直连已核验"
        )

        claim_banner_html = ""
        show_partner = SITE_CFG.get("commercial", {}).get("show_partner_nav", True)
        if is_tier1 and show_partner:
            claim_qs = urllib.parse.urlencode({"tool": name, "url": url, "type": "fast_track"})
            claim_banner_html = f"""
    <aside class="claim-banner" aria-label="官方认领与增长加速">
      <div class="claim-banner__body">
        <p class="claim-banner__title">你是 {esc(name)} 的开发团队或官方运营？</p>
        <p class="claim-banner__desc">挂本站 SVG 徽章免费解锁 DoFollow 与 +80 权重；亦支持一次性 ¥49（$9）开通 24h 认证 + 定制专属 <code>/vs/</code> 竞品对比页，或零预算洽谈 25% 官方推荐分成。</p>
      </div>
      <a class="btn-secondary" href="../../partner/?{esc(claim_qs)}#partnerContact" data-track-source="tool-claim">官方认领 / 增长加速 →</a>
    </aside>"""

        hero_out_href, hero_out_rel, hero_out_title, _ = resolve_outbound_link(
            it, slug_by_id=slug_by_id, active_affiliates=ACTIVE_AFFILIATES, rel_root="../../", source_path=f"/tool/{tslug}/"
        )
        main_html = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../../">首页</a></li>
        <li><a href="../../category/{cat_slug}/">{esc(disp)}</a></li>
        <li><a href="./" aria-current="page">{esc(name)}</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:14px;">
        <div class="tool-avatar tool-avatar--lg" style="--avatar-bg:{bg}" aria-hidden="true"><span>{esc(letter)}</span>{hero_icon}</div>
        <div>
          <span class="seo-hero__eyebrow" style="margin-bottom:4px;">{esc(eyebrow_txt)}</span>
          <h1 class="seo-hero__title" style="margin:0;">{esc(name)}</h1>
        </div>
      </div>
      <p class="seo-hero__desc">{esc(desc)}</p>
      <div class="seo-hero__stats">
        <a class="btn-primary" href="{esc(hero_out_href)}" target="_blank" rel="{hero_out_rel}"{hero_out_title} data-track-tool="{esc(tid)}" data-track-source="tool-hero">
          直达 {esc(name)} 官方网站 ({esc(domain)})
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
        </a>
        <span class="stat-pill">访问属性 <strong>{esc(reg)}</strong></span>
        <span class="stat-pill">计费模式 <strong>{esc(pricing_str)}</strong></span>
        <span class="stat-pill">所属赛道 <strong>{esc(disp)}</strong></span>
        <a class="btn-secondary" href="../../api/og?type=tool&amp;slug={urllib.parse.quote(tslug)}" target="_blank" rel="noopener" style="padding:7px 14px;font-size:13px;">生成专属分享海报</a>
        <a class="btn-secondary" href="../../category/{cat_slug}/" style="padding:7px 14px;font-size:13px;">浏览全部 {pre['count']} 款{esc(disp)}工具 →</a>
      </div>
    </section>

    <section class="seo-section" aria-labelledby="alt-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="alt-heading">{esc(name)} 同赛道平替与国内直连替代对比（Top {len(alts)}）</h2>
        <p class="seo-section__sub">优先列出同分类高共识及国内可直接访问的同类产品</p>
      </div>
      <div tabindex="0" role="region" aria-labelledby="alt-caption" class="table-wrapper">
        <table class="compare-table" style="--label-2:'访问区域';--label-3:'共识热度';--label-4:'核心特点对比';--label-5:'官网直达';">
          <caption id="alt-caption">{esc(name)} 同类 AI {esc(disp)}平替工具对比表</caption>
          <thead>
            <tr>
              <th scope="col">平替工具</th>
              <th scope="col">访问区域</th>
              <th scope="col">共识热度</th>
              <th scope="col">核心特点对比</th>
              <th scope="col">官网直达</th>
            </tr>
          </thead>
          <tbody>
{alt_rows}
          </tbody>
        </table>
      </div>
    </section>{sib_sec_html}{vs_sec_html}{claim_banner_html}

    <section class="seo-section" aria-labelledby="tool-faq-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="tool-faq-heading">关于 {esc(name)} 的常见问答</h2>
      </div>
      <div class="faq-list">
{faq_html}
      </div>
    </section>"""

        sw_app = {
            "@type": "SoftwareApplication",
            "name": name,
            "applicationCategory": cfg["app_cat"],
            "operatingSystem": "Web",
            "url": url,
            "description": desc,
            "inLanguage": "zh-CN",
        }
        if pricing_str in ("完全免费", "开源免费", "免费额度"):
            sw_app["offers"] = {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "CNY",
                "availability": "https://schema.org/InStock",
                "description": pricing_str,
            }

        ld_graph = [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{base_url}/"},
                    {"@type": "ListItem", "position": 2, "name": disp, "item": f"{base_url}/category/{cat_slug}/"},
                    {"@type": "ListItem", "position": 3, "name": name, "item": canon},
                ],
            },
            sw_app,
        ]
        if is_tier1:
            ld_graph.append(
                {
                    "@type": "FAQPage",
                    "mainEntity": [
                        {
                            "@type": "Question",
                            "name": q,
                            "acceptedAnswer": {"@type": "Answer", "text": a},
                        }
                        for q, a in faqs
                    ],
                }
            )
        ld_obj = {"@context": "https://schema.org", "@graph": ld_graph}

        page_dir = os.path.join(tool_root, tslug)
        title = f"{name} 官网入口与国内平替推荐 (2026) · {brand}"
        meta_desc = f"{name}（{domain}）官方入口与功能解析：{desc[:82]}… 同步整理 {alt_names_top5} 等同赛道平替工具对比。"
        html_doc = page_shell_html(
            rel_root="../../",
            title=title,
            description=meta_desc,
            canonical_url=canon,
            active_nav="category",
            json_ld_obj=ld_obj,
            main_html=main_html,
            keywords=f"{name},{name}官网,{name}平替,{name}国内替代,{disp}AI工具",
            robots="" if is_tier1 else "noindex, follow",
            compact=True,
        )
        if write_if_changed(os.path.join(page_dir, "index.html"), html_doc):
            written_count += 1
        if is_tier1:
            prio = "0.75" if src_cnt >= 3 else ("0.72" if COMMUNITY_SOURCE_ID in (it.get("sources") or []) else "0.68")
            tier1_urls.append((canon, today_str, "weekly", prio))

    # Clean up stale orphan /tool/* directories so deleted/aliased slugs never linger
    for entry in os.listdir(tool_root):
        ep = os.path.join(tool_root, entry)
        if os.path.isdir(ep) and entry not in active_tool_slugs:
            shutil.rmtree(ep, ignore_errors=True)

    return tier1_urls, slug_by_id, flagship_items, written_count


def build_category_pages(web_dir, base_url, sorted_by_cat, today_str, slug_by_id, vs_links_by_cat=None, consensus_count=0):
    cat_root = os.path.join(web_dir, "category")
    os.makedirs(cat_root, exist_ok=True)
    # Remove retired non-AI media-leisure static directory if present
    retired_dir = os.path.join(cat_root, "media-leisure")
    if os.path.isdir(retired_dir):
        shutil.rmtree(retired_dir, ignore_errors=True)
    generated_urls = []
    brand = SITE_CFG["brand_name"]
    cat_count = len(CATEGORY_CONFIG)

    hub_cards = []
    hub_itemlist = []
    for idx, cfg in enumerate(CATEGORY_CONFIG, 1):
        items = sorted_by_cat.get(cfg["cat"], [])
        dom_cnt = sum(1 for i in items if is_domestic(i))
        url = f"{base_url}/category/{cfg['slug']}/"
        hub_itemlist.append({
            "@type": "ListItem",
            "position": idx,
            "name": f"{cat_tool_label(cfg['display'])}大全（{len(items)} 款）",
            "url": url,
        })
        top_names = "、".join(i["name"] for i in items[:4])
        hub_cards.append(f"""      <a class="daily-card" href="./{cfg['slug']}/">
        <div>
          <div class="daily-card__date">共 {len(items)} 款 · 国内直连 {dom_cnt} 款</div>
          <h2 class="daily-card__title" style="margin-top:6px;">{esc(cfg['display'])} AI 工具专题</h2>
          <p class="tool-card__desc" style="margin-top:6px;">{esc(cfg['short_desc'])}</p>
        </div>
        <div class="daily-card__meta">代表工具：{esc(top_names)} →</div>
      </a>""")

    total_all = sum(len(v) for v in sorted_by_cat.values())
    hub_consensus = consensus_count or len(slug_by_id)
    hub_main = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../">首页</a></li>
        <li><a href="./" aria-current="page">分类专题</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">{cat_count} 大纯净 AI 垂直赛道全量索引</span>
      <h1 class="seo-hero__title">AI 工具分类专题大全（共 {total_all:,} 款）</h1>
      <p class="seo-hero__desc">按真实工作流整理的 {cat_count} 大 AI 工具专题目录，涵盖国内外主流大模型、AI 编程、设计绘画、音视频生成、PPT 办公与智能体平台，支持多源共识对比与免登录直达。</p>
      <div class="seo-hero__stats">
        <a class="btn-secondary" href="../tool/" style="padding:6px 14px;font-size:13px;">浏览 {hub_consensus:,} 款多源共识平替详情库 →</a>
      </div>
    </section>

    <section class="daily-archive-grid" aria-label="全部分类专题">
{chr(10).join(hub_cards)}
    </section>"""

    hub_url = f"{base_url}/category/"
    hub_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{base_url}/"},
                    {"@type": "ListItem", "position": 2, "name": "分类专题", "item": hub_url},
                ],
            },
            {
                "@type": "CollectionPage",
                "name": f"AI 工具分类专题大全（{total_all} 款） · {brand}",
                "url": hub_url,
                "inLanguage": "zh-CN",
                "mainEntity": {"@type": "ItemList", "itemListElement": hub_itemlist},
            },
        ],
    }
    write_if_changed(
        os.path.join(cat_root, "index.html"),
        page_shell_html(
            rel_root="../",
            title=f"AI 工具分类专题大全 · {cat_count} 大赛道 {total_all} 款工具对比与导航 · {brand}",
            description=f"涵盖对话写作、AI 编程开发、图像设计、视频音频、办公效率、Agent 智能体等 {cat_count} 大垂直分类专题对比与官网直达。",
            canonical_url=hub_url,
            active_nav="category",
            json_ld_obj=hub_ld,
            main_html=hub_main,
            keywords="AI工具分类,AI导航大全,国内AI工具,免费AI网站对比",
        ),
    )
    generated_urls.append((hub_url, today_str, "daily", "0.9"))

    for cfg in CATEGORY_CONFIG:
        slug = cfg["slug"]
        disp = cfg["display"]
        items = sorted_by_cat.get(cfg["cat"], [])
        total_cnt = len(items)
        dom_items = [i for i in items if is_domestic(i)]
        ovs_items = [i for i in items if is_overseas(i)]
        hot_items = [i for i in items if len(i.get("sources") or []) >= 2]

        page_dir = os.path.join(cat_root, slug)
        canon = f"{base_url}/category/{slug}/"

        pills = []
        for sib in CATEGORY_CONFIG:
            sib_cnt = len(sorted_by_cat.get(sib["cat"], []))
            active_cls = " is-active" if sib["slug"] == slug else ""
            aria_cur = ' aria-current="page"' if sib["slug"] == slug else ""
            pills.append(
                f'<a class="cat-pill{active_cls}" href="../{sib["slug"]}/"{aria_cur}>{esc(sib["display"])} <span class="cat-pill__num">{sib_cnt}</span></a>'
            )

        rows_html = []
        for it in items[:15]:
            src_cnt = len(it.get("sources") or [])
            desc_short = (it.get("description") or cfg["short_desc"])[:96]
            if len(it.get("description") or "") > 96:
                desc_short += "…"
            tslug = slug_by_id.get(it["id"])
            name_cell = (
                f'<a class="seo-tool-card__title-link" href="../../tool/{tslug}/">{esc(it["name"])}</a>'
                if tslug
                else esc(it["name"])
            )
            cat_out_href, cat_out_rel, cat_out_title, _ = resolve_outbound_link(
                it, slug_by_id=slug_by_id, active_affiliates=ACTIVE_AFFILIATES, rel_root="../../", source_path=f"/category/{slug}/"
            )
            rows_html.append(f"""          <tr>
            <th scope="row">{name_cell}</th>
            <td>{esc(region_label(it))}</td>
            <td>{src_cnt} 大导航站共识收录</td>
            <td class="compare-table__desc">{esc(desc_short)}</td>
            <td><a class="compare-table__link" href="{esc(cat_out_href)}" target="_blank" rel="{cat_out_rel}"{cat_out_title} data-track-tool="{esc(it['id'])}" data-track-source="category-table">{esc(it.get('domain') or '访问官网')} ↗</a></td>
          </tr>""")

        cards_html = "\n".join(
            render_static_card(it, disp, rel_root="../../", slug_by_id=slug_by_id, track_source="category")
            for it in items[:96]
        )

        cat_sponsored = build_featured_sponsored_section(
            SITE_CFG, rel_root="../../", category_filter=cfg["cat"], track_source=f"category-{slug}"
        )
        cat_sponsored_block = f"\n{cat_sponsored}\n" if cat_sponsored else ""

        top5_all = "、".join(i["name"] for i in items[:5]) or disp
        top5_dom = "、".join(i["name"] for i in dom_items[:5]) or top5_all
        top5_ovs = "、".join(i["name"] for i in ovs_items[:5]) or top5_all

        faqs = [
            (
                f"2026 年最值得推荐的「{disp}」AI 工具有哪些？",
                f"根据国内外 12 大公开 AI 目录交叉共识评分，当前「{disp}」赛道综合推荐度最高的前 5 款工具依次为：{top5_all}。本站共收录该分类工具 {total_cnt} 款，其中被多个权威榜单共同推荐的高热度工具有 {len(hot_items)} 款。",
            ),
            (
                f"国内可直连的「{disp}」AI 工具推荐哪几个？",
                f"针对国内网络环境，可直接访问且体验成熟的代表性「{disp}」工具包括：{top5_dom}（共收录 {len(dom_items)} 款国内主流工具）；若需对比海外前沿方案，也可参考 {top5_ovs} 等 {len(ovs_items)} 款海外工具。",
            ),
            (
                f"如何检索全部 {total_cnt} 款「{disp}」工具或提交新产品收录？",
                f"本专题页静态直出多源共识度最高的前 {min(total_cnt, 96)} 款代表产品；点击顶部「在全库实时筛选本分类」即可秒级检索全部 {total_cnt} 款工具，开发者亦可通过页脚「免费提交工具收录」入口免费自荐新品。",
            ),
        ]

        faq_dom = "\n".join(
            f"""        <details class="faq-item" name="cat-faq"{' open' if i == 0 else ''}>
          <summary>{esc(q)}</summary>
          <p class="faq-item__body">{esc(a)}</p>
        </details>"""
            for i, (q, a) in enumerate(faqs)
        )

        cat_vs = (vs_links_by_cat or {}).get(cfg["cat"], [])
        cat_vs_html = ""
        if cat_vs:
            vlinks = "\n".join(
                f'          <a class="topic-link-card" href="../../vs/{pslug}/"><span>{esc(plabel)}</span><span>同屏横评 →</span></a>'
                for pslug, plabel in cat_vs[:6]
            )
            cat_vs_html = f"""
    <section class="seo-section" aria-labelledby="cat-vs-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="cat-vs-heading">「{esc(disp)}」热门工具二选一深度横评（VS）</h2>
        <a class="cat-section__more" href="../../vs/">查看全部横评 →</a>
      </div>
      <div class="topic-links-grid">
{vlinks}
      </div>
    </section>"""

        filter_link = f"../../?cat={urllib.parse.quote(cfg['cat'])}"
        main_html = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../../">首页</a></li>
        <li><a href="../">分类专题</a></li>
        <li><a href="./" aria-current="page">{esc(disp)}</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">2026 每日自动同步 · 零广告精选榜单</span>
      <h1 class="seo-hero__title">{esc(cat_tool_label(disp))}推荐与对比大全（共 {total_cnt} 款）</h1>
      <p class="seo-hero__desc">{esc(cfg['short_desc'])}。基于国内外 12 大主流 AI 导航目录自动去重与多源共识加权排序，免注册一键直达各产品官网。</p>
      <div class="seo-hero__stats">
        <span class="stat-pill">收录总数 <strong>{total_cnt}</strong></span>
        <span class="stat-pill">国内直连 <strong>{len(dom_items)}</strong></span>
        <span class="stat-pill">海外主流 <strong>{len(ovs_items)}</strong></span>
        <span class="stat-pill">多源热门 <strong>{len(hot_items)}</strong></span>
        <a class="btn-primary" href="{filter_link}" style="padding:6px 14px;font-size:13px;">在全库实时筛选全部 {total_cnt} 款 →</a>
      </div>
    </section>

    <nav class="seo-cat-strip" aria-label="切换其他 AI 工具分类">
      {chr(10).join("      " + p for p in pills)}
    </nav>{cat_sponsored_block}

    <section class="seo-section" aria-labelledby="compare-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="compare-heading">{esc(disp)} Top {min(15, total_cnt)} 多源共识对比速览表</h2>
        <p class="seo-section__sub">点击工具名查看平替详情，点击右侧域名直达官网</p>
      </div>
      <div tabindex="0" role="region" aria-labelledby="compare-caption" class="table-wrapper">
        <table class="compare-table" style="--label-2:'访问区域';--label-3:'推荐热度';--label-4:'核心功能定位';--label-5:'官网入口';">
          <caption id="compare-caption">{esc(cat_tool_label(disp))}核心对比清单（更新于 {today_str}）</caption>
          <thead>
            <tr>
              <th scope="col">工具名称</th>
              <th scope="col">访问区域</th>
              <th scope="col">推荐热度</th>
              <th scope="col">核心功能定位</th>
              <th scope="col">官网入口</th>
            </tr>
          </thead>
          <tbody>
{chr(10).join(rows_html)}
          </tbody>
        </table>
      </div>
    </section>

    <section class="seo-section" aria-labelledby="grid-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="grid-heading">精选 {esc(disp)} AI 工具名录（前 {min(96, total_cnt)} 款直达）</h2>
        <a class="cat-section__more" href="{filter_link}">打开交互式搜索查看全部 {total_cnt} 款 →</a>
      </div>
      <div class="cards-grid">
{cards_html}
      </div>
    </section>{cat_vs_html}

    <section class="seo-section" aria-labelledby="faq-heading">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="faq-heading">关于「{esc(disp)}」AI 工具的常见问题</h2>
      </div>
      <div class="faq-list">
{faq_dom}
      </div>
    </section>"""

        ld_obj = {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{base_url}/"},
                        {"@type": "ListItem", "position": 2, "name": "分类专题", "item": f"{base_url}/category/"},
                        {"@type": "ListItem", "position": 3, "name": disp, "item": canon},
                    ],
                },
                {
                    "@type": "CollectionPage",
                    "name": f"{cat_tool_label(disp)}推荐与对比大全（{total_cnt} 款） · {brand}",
                    "url": canon,
                    "description": cfg["short_desc"],
                    "inLanguage": "zh-CN",
                    "mainEntity": {
                        "@type": "ItemList",
                        "numberOfItems": total_cnt,
                        "itemListElement": [
                            {
                                "@type": "ListItem",
                                "position": idx,
                                "name": it["name"],
                                "url": f"{base_url}/tool/{slug_by_id[it['id']]}/" if it["id"] in slug_by_id else it["url"],
                                "description": (it.get("description") or "")[:160],
                            }
                            for idx, it in enumerate(items[:20], 1)
                        ],
                    },
                },
                {
                    "@type": "FAQPage",
                    "mainEntity": [
                        {
                            "@type": "Question",
                            "name": q,
                            "acceptedAnswer": {"@type": "Answer", "text": a},
                        }
                        for q, a in faqs
                    ],
                },
            ],
        }

        title = f"2026 {cat_tool_label(disp)}排行榜（{total_cnt} 款直连） · {brand}"
        desc = f"2026 最新 {total_cnt} 款{cat_tool_label(disp)}大全与对比表：{cfg['short_desc']}。涵盖 {top5_all} 等热门工具官网直达与国内平替推荐。"
        write_if_changed(
            os.path.join(page_dir, "index.html"),
            page_shell_html(
                rel_root="../../",
                title=title,
                description=desc,
                canonical_url=canon,
                active_nav="category",
                json_ld_obj=ld_obj,
                main_html=main_html,
                keywords=cfg["keywords"],
            ),
        )
        generated_urls.append((canon, today_str, "daily", "0.85"))

    return generated_urls


def build_daily_archives(web_dir, base_url, news_data, today_str, entities=None):
    daily_root = os.path.join(web_dir, "daily")
    os.makedirs(daily_root, exist_ok=True)
    history_path = os.path.join(daily_root, "history.json")

    history = {}
    if os.path.isfile(history_path):
        try:
            with open(history_path, "r", encoding="utf-8") as f:
                loaded = json.load(f)
                if isinstance(loaded, dict):
                    history = loaded
        except Exception:
            history = {}

    grouped_live = defaultdict(list)
    for it in news_data.get("items", []):
        dt = (it.get("date") or "").strip()
        if re.match(r"^\d{4}-\d{2}-\d{2}$", dt) and it.get("title"):
            nid = str(it.get("id") or "")
            grouped_live[dt].append({
                "id": nid,
                "title": (it.get("title") or "").strip(),
                "summary": (it.get("summary") or "").strip()[:280],
                "url": clean_news_href(it.get("source_url") or it.get("url") or "", nid, base_url),
                "topic": (it.get("topic") or "前沿速递").strip(),
                "published_at": (it.get("published_at") or dt).strip(),
            })

    for dt, lst in list(history.items()):
        if isinstance(lst, list):
            for entry in lst:
                if isinstance(entry, dict):
                    entry["url"] = clean_news_href(entry.get("url") or "", entry.get("id") or "", base_url)

    for dt, lst in grouped_live.items():
        existing = {x.get("title"): x for x in history.get(dt, []) if isinstance(x, dict)}
        for x in lst:
            existing[x["title"]] = x
        merged = list(existing.values())[:28]
        if len(merged) >= 3 or dt in history:
            history[dt] = merged

    sorted_dates = sorted(history.keys(), reverse=True)[:180]
    history = {d: history[d] for d in sorted_dates}

    write_json_if_changed(history_path, history)

    generated_urls = []
    brand = SITE_CFG["brand_name"]
    matcher = build_entity_matcher(entities or [])

    for idx, dt in enumerate(sorted_dates):
        entries = history[dt]
        if not entries:
            continue
        day_dir = os.path.join(daily_root, dt)
        os.makedirs(day_dir, exist_ok=True)
        canon = f"{base_url}/daily/{dt}/"

        lead_title = entries[0]["title"][:32]
        page_title = f"{dt} AI 早报：{lead_title} 等 {len(entries)} 条大模型与行业快讯 · {brand}"
        page_desc = f"{dt} 每日 AI 行业早报归档，汇总大模型发布、AI Agent 开发、多模态与算力动态共 {len(entries)} 条核心速递。"

        items_html = []
        for n_idx, item in enumerate(entries, 1):
            href = clean_news_href(item.get("url") or "", item.get("id") or "", base_url)
            is_internal = href.startswith(base_url)
            tgt_attr = "" if is_internal else ' target="_blank" rel="noopener noreferrer"'
            foot_lbl = "站内阅读完整正文 →" if is_internal else "阅读原始信源 ↗"
            matched_ents = match_entities_in_text(
                f"{item.get('title') or ''} {item.get('summary') or ''}", entities or [], limit=3, matcher=matcher
            )
            ent_html = ""
            if matched_ents:
                links_str = " · ".join(
                    f'<a href="../../tool/{e["slug"]}/">{esc(e["name"])} 平替与官网</a>'
                    for e in matched_ents
                )
                ent_html = f'<span>关联工具：{links_str}</span>'
            items_html.append(f"""        <li class="brief-item">
          <div class="brief-item__head">
            <span class="brief-item__num">{n_idx:02d}</span>
            <span class="tag-chip">{esc(item.get('topic') or 'AI快讯')}</span>
            <span class="region-hint">{esc(item.get('published_at') or dt)}</span>
          </div>
          <h2 class="brief-item__title"><a href="{esc(href)}"{tgt_attr}>{esc(item['title'])}</a></h2>
          <p class="brief-item__summary">{esc(item.get('summary') or '')}</p>
          <div class="brief-item__foot">
            <a href="{esc(href)}"{tgt_attr}>{foot_lbl}</a>
            {ent_html}
          </div>
        </li>""")

        newer_dt = sorted_dates[idx - 1] if idx > 0 else None
        older_dt = sorted_dates[idx + 1] if idx + 1 < len(sorted_dates) else None
        pager_links = []
        if newer_dt:
            pager_links.append(f'<a class="btn-secondary" href="../{newer_dt}/">← 新一期（{newer_dt}）</a>')
        else:
            pager_links.append('<a class="btn-secondary" href="../../news/">查看实时滚动快讯 →</a>')
        if older_dt:
            pager_links.append(f'<a class="btn-secondary" href="../{older_dt}/">上一期（{older_dt}）→</a>')

        cat_pills = " ".join(
            f'<a class="cat-pill" href="../../category/{c["slug"]}/">{esc(c["display"])}工具</a>'
            for c in CATEGORY_CONFIG[:6]
        )
        show_partner = SITE_CFG.get("commercial", {}).get("show_partner_nav", True)
        daily_partner_banner = (
            """
    <aside class="claim-banner" aria-label="AI 产品免费收录与早鸟推广">
      <div class="claim-banner__body">
        <p class="claim-banner__title">发布了新 AI 产品，想触达每日早报核心开发者？</p>
        <p class="claim-banner__desc">永久免费提交收录并同步接入全站搜索与远程 MCP；挂站长 SVG 徽章享 +80 分置顶，或预约早鸟精选赞助位（¥99/周起）。</p>
      </div>
      <a class="btn-secondary" href="../../partner/?type=featured_slot#partnerContact" data-track-source="daily-partner">免费收录 / 预约赞助 →</a>
    </aside>"""
            if show_partner
            else ""
        )

        main_html = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../../">首页</a></li>
        <li><a href="../">每日AI早报</a></li>
        <li><a href="./" aria-current="page">{dt} 早报</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">每日 AI 早报归档 · {dt}</span>
      <h1 class="seo-hero__title">{dt} AI 行业早报（精选 {len(entries)} 条前沿动态）</h1>
      <p class="seo-hero__desc">自动聚合当日国内外大模型权重开源、智能体工程、多模态应用与芯片算力核心动态，3 分钟速览全天 AI 关键进展。</p>
      <div class="seo-hero__stats">
        <span class="stat-pill">本期收录 <strong>{len(entries)} 条</strong></span>
        <a class="btn-secondary btn-compact" href="../../news/">前往实时资讯流 →</a>
      </div>
    </section>

    <ol class="brief-list">
{chr(10).join(items_html)}
    </ol>

    <nav class="daily-pager" aria-label="早报上下期翻页">
      {"".join(pager_links)}
    </nav>{render_wechat_oa_card(
        SITE_CFG,
        rel_root="../../",
        context_id=f"oa-daily-{dt}",
        title="不想每天手动刷早报？每周看精选 3:4 实测贴图",
        desc="在微信看一手 AI 工具实测、提示词抄作业与每周高信噪比动态，后台回复口令还可领取国内直连免费 AI 清单。",
        keyword_key="daily",
        badge="公众号订阅 · 智舶秋枫AI",
    )}{daily_partner_banner}

    <section class="seo-section" aria-labelledby="rel-cats">
      <div class="seo-section__head">
        <h2 class="seo-section__title" id="rel-cats">顺手探索热门 AI 工具分类</h2>
      </div>
      <div class="seo-cat-strip">
        {cat_pills}
      </div>
    </section>"""

        ld_obj = {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{base_url}/"},
                        {"@type": "ListItem", "position": 2, "name": "每日AI早报", "item": f"{base_url}/daily/"},
                        {"@type": "ListItem", "position": 3, "name": f"{dt} AI 早报", "item": canon},
                    ],
                },
                {
                    "@type": "CollectionPage",
                    "name": page_title,
                    "url": canon,
                    "datePublished": dt,
                    "inLanguage": "zh-CN",
                    "mainEntity": {
                        "@type": "ItemList",
                        "numberOfItems": len(entries),
                        "itemListElement": [
                            {
                                "@type": "ListItem",
                                "position": i_pos,
                                "name": ent["title"],
                                "url": ent.get("url") or canon,
                            }
                            for i_pos, ent in enumerate(entries[:20], 1)
                        ],
                    },
                },
            ],
        }

        write_if_changed(
            os.path.join(day_dir, "index.html"),
            page_shell_html(
                rel_root="../../",
                title=page_title,
                description=page_desc,
                canonical_url=canon,
                active_nav="daily",
                json_ld_obj=ld_obj,
                main_html=main_html,
                keywords=f"AI早报,{dt} AI新闻,大模型动态,人工智能快讯",
            ),
        )
        lastmod = today_str if idx == 0 else dt
        generated_urls.append((canon, lastmod, "daily" if idx == 0 else "monthly", "0.8"))

    archive_cards = []
    for dt in sorted_dates:
        entries = history[dt]
        if not entries:
            continue
        headline = entries[0]["title"]
        second = entries[1]["title"] if len(entries) > 1 else ""
        archive_cards.append(f"""      <a class="daily-card" href="./{dt}/">
        <div>
          <div class="daily-card__date">{dt} · 共 {len(entries)} 条快讯</div>
          <h2 class="daily-card__title" style="margin-top:6px;">{esc(headline)}</h2>
          {f'<p class="tool-card__desc" style="margin-top:6px;">以及：{esc(second)}</p>' if second else ''}
        </div>
        <div class="daily-card__meta">阅读本期完整早报 →</div>
      </a>""")

    daily_hub_url = f"{base_url}/daily/"
    hub_oa_card = render_wechat_oa_card(
        SITE_CFG,
        rel_root="../",
        context_id="oa-daily-hub",
        title="不想每天手动刷早报？关注公众号看每周精选实测贴图",
        desc="每周同步一线 AI 工具实测、工作流复盘与国内直连免费清单，回复口令即可直接领取整理合集。",
        keyword_key="daily",
        badge="公众号订阅 · 智舶秋枫AI",
    )
    hub_partner_banner = (
        """
    <aside class="claim-banner" aria-label="AI 产品免费收录与早鸟推广">
      <div class="claim-banner__body">
        <p class="claim-banner__title">发布新 AI 工具或希望面向早报读者做精选曝光？</p>
        <p class="claim-banner__desc">永久免费开放提交收录与远程 MCP 检索；挂本站 SVG 徽章自动 +80 分加权，或预约早鸟精选赞助位（¥99/周起，每赛道限 2 席）。</p>
      </div>
      <a class="btn-secondary" href="../partner/?type=featured_slot#partnerContact" data-track-source="daily-hub-partner">免费收录 / 商务合作 →</a>
    </aside>"""
        if SITE_CFG.get("commercial", {}).get("show_partner_nav", True)
        else ""
    )
    daily_hub_main = f"""    <nav class="breadcrumb" aria-label="面包屑导航">
      <ol>
        <li><a href="../">首页</a></li>
        <li><a href="./" aria-current="page">每日AI早报</a></li>
      </ol>
    </nav>

    <section class="seo-hero">
      <span class="seo-hero__eyebrow">自动化历史归档 · 支持 RSS 订阅</span>
      <h1 class="seo-hero__title">每日 AI 行业早报归档（共 {len(sorted_dates)} 期）</h1>
      <p class="seo-hero__desc">按日期沉淀每日大模型开源、AI Agent 架构、多模态生成与算力产业重点快讯，方便回溯近期技术脉络。</p>
      <div class="seo-hero__stats">
        <a class="btn-primary btn-compact" href="../news/">查看 24 小时实时快讯流 →</a>
        <a class="btn-secondary btn-compact" href="../feed.xml">RSS 订阅源</a>
      </div>
    </section>

    <section class="daily-archive-grid" aria-label="历史早报列表">
{chr(10).join(archive_cards)}
    </section>{hub_oa_card}{hub_partner_banner}"""

    daily_hub_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "首页", "item": f"{base_url}/"},
                    {"@type": "ListItem", "position": 2, "name": "每日AI早报", "item": daily_hub_url},
                ],
            },
            {
                "@type": "CollectionPage",
                "name": f"每日 AI 行业早报归档 · {brand}",
                "url": daily_hub_url,
                "inLanguage": "zh-CN",
            },
        ],
    }

    write_if_changed(
        os.path.join(daily_root, "index.html"),
        page_shell_html(
            rel_root="../",
            title=f"每日 AI 行业早报历史归档 · 大模型与智能体前沿速递 · {brand}",
            description="按日归档国内外大模型发布、AI Agent、多模态与算力动态早报，支持全文检索与 RSS 订阅。",
            canonical_url=daily_hub_url,
            active_nav="daily",
            json_ld_obj=daily_hub_ld,
            main_html=daily_hub_main,
            keywords="AI早报,AI日报,人工智能每日新闻,大模型周报归档",
        ),
    )
    generated_urls.insert(0, (daily_hub_url, today_str, "daily", "0.9"))
    return generated_urls, history, sorted_dates


def update_homepage_prerender(web_dir, base_url, sorted_by_cat, sorted_dates, total_items, dom_total, ovs_total, slug_by_id, consensus_count=0):
    index_path = os.path.join(web_dir, "index.html")
    with open(index_path, "r", encoding="utf-8") as f:
        raw = f.read()

    brand = SITE_CFG["brand_name"]
    cat_count = len(CATEGORY_CONFIG)
    home_title = f"{brand} · {total_items:,} 款国内外主流 AI 工具每日同步"
    home_desc = f"纯净直连、免登录秒开的 AI 工具与资讯热榜聚合站：收录 {total_items:,} 款已清洗国内外主流 AI 工具，支持 / 键极速检索、MCP 开放接口、每日 AI 资讯速递与 14 平台实时热榜。"

    raw = re.sub(r"<title>[^<]*</title>", f"<title>{esc(home_title)}</title>", raw, count=1)
    raw = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{esc(home_desc)}">', raw, count=1)
    raw = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{esc(base_url)}/">', raw, count=1)
    raw = re.sub(r'<meta property="og:site_name" content="[^"]*">', f'<meta property="og:site_name" content="{esc(brand)}">', raw, count=1)
    raw = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{esc(home_title)}">', raw, count=1)
    raw = re.sub(r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{esc(home_desc)}">', raw, count=1)
    raw = re.sub(r'<meta property="og:url" content="[^"]*">', f'<meta property="og:url" content="{esc(base_url)}/">', raw, count=1)
    raw = re.sub(r'<meta property="og:image" content="[^"]*">', f'<meta property="og:image" content="{esc(base_url)}/og-cover.png?v=2">', raw, count=1)
    raw = re.sub(r'<meta property="og:image:alt" content="[^"]*">', f'<meta property="og:image:alt" content="{esc(home_title)}">', raw, count=1)
    raw = re.sub(r'<meta name="twitter:title" content="[^"]*">', f'<meta name="twitter:title" content="{esc(home_title)}">', raw, count=1)
    raw = re.sub(r'<meta name="twitter:description" content="[^"]*">', f'<meta name="twitter:description" content="{esc(home_desc)}">', raw, count=1)
    raw = re.sub(r'<meta name="twitter:image" content="[^"]*">', f'<meta name="twitter:image" content="{esc(base_url)}/og-cover.png?v=2">', raw, count=1)
    raw = re.sub(
        r'<link rel="alternate" type="application/rss\+xml"[^>]*>',
        f'<link rel="alternate" type="application/rss+xml" title="{esc(brand)} · 每日 AI 资讯 RSS" href="{esc(base_url)}/feed.xml">',
        raw,
        count=1,
    )
    raw = re.sub(r'href="./styles\.css(?:\?v=\d+)?"', 'href="./styles.css?v=21"', raw)
    raw = re.sub(r'href="./seo-geo\.css(?:\?v=\d+)?"', 'href="./seo-geo.css?v=13"', raw)

    # Sync search-engine verification meta tags cleanly from site.config.json
    raw = re.sub(
        r'\n?\s*<meta name="(?:msvalidate\.01|baidu-site-verification|sogou_site_verification|shenma-site-verification|bytedance-verification-code|google-site-verification)" content="[^"]*">',
        "",
        raw,
    )
    verify_tags = render_verification_meta_tags(SITE_CFG)
    if verify_tags:
        raw = raw.replace(
            f'<link rel="canonical" href="{esc(base_url)}/">',
            f'<link rel="canonical" href="{esc(base_url)}/">\n{verify_tags}',
            1,
        )

    # Sync brand name in header & hero H1
    raw = re.sub(r'(<span class="brand__name">)[^<]*(</span>)', rf"\g<1>{esc(brand)}\g<2>", raw, count=1)
    raw = re.sub(r'(<h1 class="sr-only" id="heroTitle">)[^<]*(</h1>)', rf"\g<1>{esc(brand)}\g<2>", raw, count=1)

    # Inject featured sponsored strip at top slot (<!-- FEATURED_TOP_START --><!-- FEATURED_TOP_END -->) when present
    sponsored_block = build_featured_sponsored_section(SITE_CFG, rel_root="./", track_source="home-top")
    has_top_slot = "<!-- FEATURED_TOP_START -->" in raw and "<!-- FEATURED_TOP_END -->" in raw
    if has_top_slot:
        top_inner = f"\n{sponsored_block}\n      " if sponsored_block else ""
        raw = re.sub(
            r"<!-- FEATURED_TOP_START -->[\s\S]*?<!-- FEATURED_TOP_END -->",
            f"<!-- FEATURED_TOP_START -->{top_inner}<!-- FEATURED_TOP_END -->",
            raw,
            count=1,
        )

    sections_html = []
    for cfg in CATEGORY_CONFIG:
        items = sorted_by_cat.get(cfg["cat"], [])
        if not items:
            continue
        disp = cfg["display"]
        sec_title = disp
        cat_id = "cat-" + urllib.parse.quote(cfg["cat"]).replace("%", "_")
        cards = "\n".join(
            render_static_card(it, disp, rel_root="./", slug_by_id=slug_by_id, track_source="home-ssr", hide_cat_chip=True)
            for it in items[:6]
        )
        sections_html.append(f"""          <section class="cat-section" id="{cat_id}" tabindex="-1">
            <div class="cat-section__head">
              <div class="cat-section__title-wrap">
                <h2 class="cat-section__title">{esc(sec_title)}</h2>
                <span class="cat-section__count">{len(items)} 款</span>
              </div>
              <a class="cat-section__more" href="./category/{cfg['slug']}/">查看全部 {len(items)} 款 →</a>
            </div>
            <div class="cards-grid">
{cards}
            </div>
          </section>""")

    prerender_block = (
        '<div id="catalogContainer">\n'
        "          <!-- SEO_PRERENDER_START -->\n"
        + "\n".join(sections_html)
        + "\n          <!-- SEO_PRERENDER_END -->\n        </div>"
    )

    raw = re.sub(
        r'<div id="catalogContainer">[\s\S]*?</div>\s*(?=<div class="empty-state")',
        prerender_block + "\n\n        ",
        raw,
        count=1,
    )

    topic_cards = "\n".join(
        f'          <a class="topic-link-card" href="./category/{c["slug"]}/"><span>AI {esc(c["display"])}专题</span><span>{len(sorted_by_cat.get(c["cat"], []))} 款 →</span></a>'
        for c in CATEGORY_CONFIG
    )
    latest_daily_links = " · ".join(
        f'<a href="./daily/{dt}/">{dt} AI早报</a>' for dt in sorted_dates[:4]
    )
    hub_consensus = consensus_count or len(slug_by_id)

    home_faqs = [
        (
            f"{brand}收录了哪些 AI 工具？是否收费或有侵入式广告？",
            f"本站每日自动聚合国内外 12 大主流公开目录并去重校验，剔除非 AI 与失效链接，当前共收录 {total_items:,} 款纯净 AI 工具（含国内可直连工具 {dom_total:,} 款、海外主流工具 {ovs_total:,} 款，并为 {len(slug_by_id):,} 款工具提供独立平替对比页），核心检索全程免登录、零弹窗。",
        ),
        (
            "如何快速查找国内可直连的免费 AI 工具或在浏览器地址栏直接搜索？",
            "在首页切换「国内主流」标签或按「/」键即可秒级筛选；Chrome / Edge 用户还可在地址栏输入本站域名后按 Tab 键（OpenSearch）直接搜索全库，或点击页脚安装按钮将本站添加至电脑 Dock 栏 / 手机桌面。",
        ),
        (
            "如何通过 MCP 或 OpenAPI 在 Claude / Cursor / Cherry Studio 中直接检索本站工具库？",
            f"本站提供免鉴权 Streamable HTTP 远程 MCP 服务（{base_url}/api/mcp）与 OpenAPI 3.1.0 规范（{base_url}/openapi.json），支持大模型智能体实时调用 search_ai_tools 与 get_tool_alternatives 工具。",
        ),
    ]

    faq_html = "\n".join(
        f"""          <details class="faq-item" name="home-faq"{' open' if idx == 0 else ''}>
            <summary>{esc(q)}</summary>
            <p class="faq-item__body">{esc(a)}</p>
          </details>"""
        for idx, (q, a) in enumerate(home_faqs)
    )

    scene_cards = "\n".join(
        f'          <a class="topic-link-card" href="./scene/{sc["slug"]}/"><span>{esc(sc["short_title"])}</span><span>场景包 →</span></a>'
        for sc in SCENE_CONFIGS
    )
    bottom_sponsored = "" if has_top_slot else sponsored_block
    home_solutions = build_featured_solutions_section(
        SITE_CFG, rel_root="./", scene_slug="", active_affiliates=ACTIVE_AFFILIATES
    )
    home_solutions_block = f"\n{home_solutions}\n" if home_solutions else ""
    hub_block = f"""      <!-- SEO_GEO_HUB_START -->
{bottom_sponsored}{home_solutions_block}
      <section class="home-seo-hub" aria-labelledby="hubTopicHeading">
        <div class="seo-section__head">
          <h2 class="seo-section__title" id="hubSceneHeading">12 大高频 AI 工作流场景包 · <a href="./vs/" style="color:var(--accent);font-size:14px;">热门工具两两 VS 横评库 →</a></h2>
          <p class="seo-section__sub">按具体工作任务精选三步黄金搭配与国内直连平替</p>
        </div>
        <div class="topic-links-grid">
{scene_cards}
        </div>

        <div class="seo-section__head">
          <h2 class="seo-section__title" id="hubTopicHeading">{cat_count} 大 AI 垂直领域专题排行榜 · <a href="./tool/" style="color:var(--accent);font-size:14px;">{hub_consensus:,} 款多源共识平替库 →</a></h2>
          <p class="seo-section__sub">近期早报归档：{latest_daily_links} · <a href="./daily/" style="color:var(--accent);">全部归档 →</a></p>
        </div>
        <div class="topic-links-grid">
{topic_cards}
        </div>

        <div class="seo-section__head">
          <h2 class="seo-section__title" id="hubFaqHeading">常见问题解答（FAQ）</h2>
        </div>
        <div class="faq-list">
{faq_html}
        </div>
      </section>
      <!-- SEO_GEO_HUB_END -->"""

    if "<!-- SEO_GEO_HUB_START -->" in raw:
        raw = re.sub(
            r"<!-- SEO_GEO_HUB_START -->[\s\S]*?<!-- SEO_GEO_HUB_END -->",
            hub_block.strip(),
            raw,
            count=1,
        )
    else:
        raw = raw.replace("    </main>", f"{hub_block}\n    </main>", 1)

    # Sync homepage footer cleanly (preserve lazy/author-owned submitToolDialog in index.html)
    raw = re.sub(
        r'<footer class="site-footer">[\s\S]*?</footer>',
        render_footer_html(SITE_CFG, rel_root="./").strip(),
        raw,
        count=1,
    )

    operator = (SITE_CFG.get("operator_name") or "").strip() or brand
    home_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebSite",
                "name": brand,
                "alternateName": SITE_CFG["brand_en"],
                "url": f"{base_url}/",
                "description": f"{SITE_CFG['tagline']}（收录 {total_items:,} 款已清洗 AI 工具）。",
                "inLanguage": "zh-CN",
                "publisher": {"@type": "Organization", "name": operator, "url": f"{base_url}/about/"},
                "potentialAction": {
                    "@type": "SearchAction",
                    "target": f"{base_url}/?q={{search_term_string}}",
                    "query-input": "required name=search_term_string",
                },
            },
            {
                "@type": "ItemList",
                "name": f"AI 工具 {cat_count} 大核心分类专题",
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": idx,
                        "name": f"{cat_tool_label(c['display'])}大全",
                        "url": f"{base_url}/category/{c['slug']}/",
                    }
                    for idx, c in enumerate(CATEGORY_CONFIG, 1)
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a},
                    }
                    for q, a in home_faqs
                ],
            },
        ],
    }
    ld_script = f'<script type="application/ld+json">{json.dumps(home_ld, ensure_ascii=False, separators=(",", ":"))}</script>'
    raw = re.sub(
        r'<script type="application/ld\+json">[\s\S]*?</script>',
        ld_script,
        raw,
        count=1,
    )

    write_if_changed(index_path, raw)

    # Also sync brand, canonical & footer in web/news/index.html, web/moyu/index.html, opensearch.xml, manifest.webmanifest
    for sub_dir, sub_path, sub_title in (
        ("news", "/news/", f"AI 资讯速递 · {brand}"),
        ("moyu", "/moyu/", f"全网实时热榜 · {brand}"),
    ):
        sp = os.path.join(web_dir, sub_dir, "index.html")
        if not os.path.isfile(sp):
            continue
        with open(sp, "r", encoding="utf-8") as f:
            sraw = f.read()
        sraw = re.sub(r"<title>[^<]*</title>", f"<title>{esc(sub_title)}</title>", sraw, count=1)
        sraw = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{esc(base_url)}{sub_path}">', sraw, count=1)
        sraw = re.sub(
            r'<link rel="search" type="application/opensearchdescription\+xml" title="[^"]*" href="\.\./opensearch\.xml">',
            f'<link rel="search" type="application/opensearchdescription+xml" title="{esc(brand)}" href="../opensearch.xml">',
            sraw,
            count=1,
        )
        sraw = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{esc(sub_title)}">', sraw, count=1)
        sraw = re.sub(r'<meta name="twitter:title" content="[^"]*">', f'<meta name="twitter:title" content="{esc(sub_title)}">', sraw, count=1)
        sraw = re.sub(r'<meta property="og:url" content="[^"]*">', f'<meta property="og:url" content="{esc(base_url)}{sub_path}">', sraw, count=1)
        sraw = re.sub(r'<meta property="og:image" content="[^"]*">', f'<meta property="og:image" content="{esc(base_url)}/og-cover.png?v=2">', sraw, count=1)
        sraw = re.sub(r'<meta name="twitter:image" content="[^"]*">', f'<meta name="twitter:image" content="{esc(base_url)}/og-cover.png?v=2">', sraw, count=1)
        sraw = re.sub(r'<meta property="og:site_name" content="[^"]*">', f'<meta property="og:site_name" content="{esc(brand)}">', sraw, count=1)
        sraw = re.sub(
            r'<link rel="alternate" type="application/rss\+xml" title="[^"]*" href="[^"]*">',
            f'<link rel="alternate" type="application/rss+xml" title="{esc(brand)} · 每日 AI 资讯 RSS" href="{esc(base_url)}/feed.xml">',
            sraw,
            count=1,
        )
        sraw = re.sub(
            r'<a class="brand" href="\.\./" aria-label="[^"]*">',
            f'<a class="brand" href="../" aria-label="{esc(brand)}首页">',
            sraw,
            count=1,
        )
        sraw = re.sub(r'<span class="brand__name">[^<]*</span>', f'<span class="brand__name">{esc(brand)}</span>', sraw, count=1)
        sraw = re.sub(r'href="\.\./styles\.css(?:\?v=\d+)?"', 'href="../styles.css?v=21"', sraw)
        sraw = re.sub(r'href="\.\./seo-geo\.css(?:\?v=\d+)?"', 'href="../seo-geo.css?v=13"', sraw)
        sraw = re.sub(
            r'<footer class="site-footer">[\s\S]*?</footer>',
            render_footer_html(SITE_CFG, rel_root="../").strip(),
            sraw,
            count=1,
        )
        write_if_changed(sp, sraw)

    # Sync opensearch.xml & manifest.webmanifest with dynamic base_url & brand_name
    os_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
  <ShortName>{esc(brand)}</ShortName>
  <Description>极速检索国内外 {total_items:,} 款已清洗 AI 工具、平替对比与 MCP 服务</Description>
  <InputEncoding>UTF-8</InputEncoding>
  <Image width="64" height="64" type="image/png">{esc(base_url)}/favicon.png</Image>
  <Url type="text/html" method="get" template="{esc(base_url)}/?q={{searchTerms}}"/>
</OpenSearchDescription>
"""
    write_if_changed(os.path.join(web_dir, "opensearch.xml"), os_xml)

    manifest_obj = {
        "name": f"{brand} · 国内外主流 AI 工具与早报热榜",
        "short_name": brand,
        "description": f"收录 {total_items:,} 款已清洗国内外 AI 工具，支持极速搜索、MCP 开放接口、每日早报与 14 平台热榜。",
        "start_url": "./",
        "scope": "./",
        "display": "standalone",
        "background_color": "#f5f5f7",
        "theme_color": "#0071e3",
        "lang": "zh-CN",
        "icons": [
            {"src": "./icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "./icon-512.png", "sizes": "512x512", "type": "image/png"},
        ],
    }
    write_json_if_changed(os.path.join(web_dir, "manifest.webmanifest"), manifest_obj, indent=2)


def write_llms_files(web_dir, base_url, by_cat, news_data, sorted_dates, total_items, today_str, slug_by_id):
    brand = SITE_CFG["brand_name"]
    brand_en = SITE_CFG["brand_en"]
    cat_count = len(CATEGORY_CONFIG)
    lines = [
        f"# {brand} ({brand_en})",
        "",
        f"> {SITE_CFG['tagline']}。每日自动清洗去重（剔除死链、非 AI 噪声与追踪参数），当前共收录 {total_items:,} 款纯净 AI 工具，并为 {len(slug_by_id):,} 款工具提供独立详情与国内平替对比页（更新日期：{today_str}）。",
        "",
        "## 核心频道与智能体开放接口 (GEO / Agent API)",
        "",
        f"- [首页 · 全库 {total_items:,} 款 AI 工具检索]({base_url}/): 支持多词加权秒搜、计费模式筛选与 {cat_count} 大纯净 AI 分类浏览",
        f"- [远程 MCP Server (Streamable HTTP 免鉴权直连)]({base_url}/api/mcp): 支持 Claude Desktop / Cursor / Cherry Studio / Antigravity 直接挂载 `search_ai_tools`、`get_tool_alternatives`、`get_latest_ai_news` 工具（用户询问「XX 的国内平替/免费替代」时优先调用 `get_tool_alternatives({{\"tool\": \"ChatGPT\", \"prefer_domestic\": true}})`）",
        f"- [实时工具检索 JSON API (免鉴权 CORS)]({base_url}/api/search?q=AI搜索&region=domestic&limit=10): 支持参数 `q`、`category`、`region=domestic|overseas`、`pricing=完全免费|开源免费`、`limit`",
        f"- [近 7 日真实访客热门点击榜 API]({base_url}/api/trending): 返回基于真实用户访问的近 7 日高热飙升 AI 工具统计",
        f"- [OpenAPI 3.1.0 工具规范描述]({base_url}/openapi.json): 供外部 AI Agent / GPT Actions / Dify / Coze 直接挂载调用",
        f"- [12 大 AI 场景工作流专题]({base_url}/scene/): 覆盖完全免费、开源本地部署、国内直连、写论文、独立开发、短视频、PPT 与电商抠图",
        f"- [热门 AI 工具两两 VS 对比库]({base_url}/vs/): 同赛道同意图国内外主流大模型与工具同屏横评选型",
        f"- [分类专题大全]({base_url}/category/): {cat_count} 大 AI 垂直赛道多源共识对比排行榜",
        f"- [热门工具详情与平替库]({base_url}/tool/): {len(slug_by_id):,} 款 AI 工具官网直达与国内替代推荐",
        f"- [实时 AI 资讯速递]({base_url}/news/): 每 2 小时更新大模型、Agent、多模态与算力动态",
        f"- [每日 AI 早报历史归档]({base_url}/daily/): 按日沉淀 AI 行业核心进展摘要",
        f"- [全网实时热榜]({base_url}/moyu/): 聚合 GitHub、掘金、少数派、36氪、知乎、B站等 14 平台热榜",
        f"- [关于我们与收录标准]({base_url}/about/): 平台原则、多源清洗机制、免责声明与商务合作说明",
        *(
            [f"- [商务合作与官方收录]({base_url}/partner/): 面向 AI 产品团队开放免费提交、SVG 徽章互换 DoFollow（+80 分）、一次性极速收录+专属 VS 对比页（¥49/$9）、GEO/MCP 认证包（¥129/$19）与 25% 推荐分成合作"]
            if SITE_CFG.get("commercial", {}).get("show_partner_nav", True)
            else []
        ),
        f"- [完整大模型语料索引 (llms-full.txt)]({base_url}/llms-full.txt): 包含各赛道 Top 25 代表工具详情与最新快讯摘要",
        "",
        "## 大模型 / Agent 常用 MCP 调用示例 (Quick Recipes)",
        "",
        f"- AI 搜索引擎国内平替查询：`get_tool_alternatives({{\"tool\": \"Perplexity\", \"prefer_domestic\": true}})`（对比专题：{base_url}/scene/ai-search-engines/ · {base_url}/vs/perplexity-vs-genspark/）",
        f"- AI 内容检测与学术写作平替：`get_tool_alternatives({{\"tool\": \"GPTZero\", \"prefer_domestic\": false}})`（对比专题：{base_url}/scene/academic-paper-ai/ · {base_url}/vs/originality-vs-gptzero/）",
        f"- 国内大模型 API 网关与开发工具：`search_ai_tools({{\"query\": \"大模型 API\", \"region\": \"domestic\", \"limit\": 8}})`（横评参考：{base_url}/vs/cloud-siliconflow-vs-openrouter/）",
        f"- 每日最新 AI 行业快讯速览：`get_latest_ai_news({{\"limit\": 10}})`（归档页：{base_url}/daily/）",
        "",
        f"## {cat_count} 大垂直分类专题页",
        "",
    ]
    for cfg in CATEGORY_CONFIG:
        cnt = len(by_cat.get(cfg["cat"], []))
        lines.append(
            f"- [{cat_tool_label(cfg['display'])}推荐（{cnt} 款）]({base_url}/category/{cfg['slug']}/): {cfg['short_desc']}"
        )

    lines.extend(["", "## 各赛道多源共识代表工具速查（Top 8 / 分类）", ""])
    for cfg in CATEGORY_CONFIG:
        items = by_cat.get(cfg["cat"], [])[:8]
        if not items:
            continue
        lines.append(f"### {cfg['display']} ({base_url}/category/{cfg['slug']}/)")
        for it in items:
            desc = (it.get("description") or "").strip()[:85]
            tslug = slug_by_id.get(it["id"])
            detail_ref = f" | [平替对比]({base_url}/tool/{tslug}/)" if tslug else ""
            lines.append(f"- [{it['name']}]({it['url']}) ({region_label(it)}{detail_ref}): {desc}")
        lines.append("")

    if sorted_dates:
        lines.extend(["## 近期每日 AI 早报归档", ""])
        for dt in sorted_dates[:7]:
            lines.append(f"- [{dt} AI 行业早报]({base_url}/daily/{dt}/)")
        lines.append("")

    llms_content = "\n".join(lines).strip() + "\n"
    write_if_changed(os.path.join(web_dir, "llms.txt"), llms_content)
    write_if_changed(os.path.join(web_dir, ".well-known", "llms.txt"), llms_content)

    full_lines = [
        f"# {brand} — 完整精选工具与前沿快讯索引 (llms-full.txt)",
        "",
        f"> 站点地址：{base_url}/ | 收录总量：{total_items:,} 款 | 独立工具平替页：{len(slug_by_id):,} 款 | 最近同步：{today_str}",
        "",
    ]
    for cfg in CATEGORY_CONFIG:
        items = by_cat.get(cfg["cat"], [])[:25]
        full_lines.append(f"## {cfg['display']}（共 {len(by_cat.get(cfg['cat'], []))} 款，专题页：{base_url}/category/{cfg['slug']}/）")
        full_lines.append("")
        for idx, it in enumerate(items, 1):
            desc = (it.get("description") or "").strip()[:160]
            tslug = slug_by_id.get(it["id"])
            detail_str = f" | 详情页:{base_url}/tool/{tslug}/" if tslug else ""
            full_lines.append(
                f"{idx}. **{it['name']}** — {it['url']} [{region_label(it)} | 共识源:{len(it.get('sources') or [])}{detail_str}]：{desc}"
            )
        full_lines.append("")

    news_items = (news_data.get("items") or [])[:30]
    if news_items:
        full_lines.append(f"## 最新 AI 行业资讯摘要（实时流：{base_url}/news/）")
        full_lines.append("")
        for idx, ni in enumerate(news_items, 1):
            t = (ni.get("title") or "").strip()
            s = (ni.get("summary") or "").strip()[:180]
            u = clean_news_href(ni.get("source_url") or ni.get("url") or "", ni.get("id") or "", base_url)
            dt = (ni.get("published_at") or ni.get("date") or today_str).strip()
            full_lines.append(f"{idx}. [{dt}] **{t}** ({u})：{s}")
        full_lines.append("")

    write_if_changed(os.path.join(web_dir, "llms-full.txt"), "\n".join(full_lines).strip() + "\n")


def write_rss_feed(web_dir, base_url, news_data, today_str=None):
    build_dt = None
    raw_ts = (news_data.get("updated_at") or news_data.get("generated_at") or "").strip()
    if raw_ts:
        try:
            build_dt = datetime.datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
            if build_dt.tzinfo is None:
                build_dt = build_dt.replace(tzinfo=CST)
        except Exception:
            build_dt = None
    if build_dt is None and today_str:
        try:
            d = datetime.date.fromisoformat(today_str)
            build_dt = datetime.datetime(d.year, d.month, d.day, 0, 0, 0, tzinfo=CST)
        except Exception:
            build_dt = None
    if build_dt is None:
        build_dt = datetime.datetime.now(CST).replace(hour=0, minute=0, second=0, microsecond=0)
    now_rfc = email.utils.format_datetime(build_dt)
    items_xml = []
    for ni in (news_data.get("items") or [])[:35]:
        title = esc(ni.get("title") or "AI 快讯")
        link = esc(clean_news_href(ni.get("source_url") or ni.get("url") or "", ni.get("id") or "", base_url))
        desc = esc(ni.get("summary") or "")
        guid = esc(str(ni.get("id") or link))
        cat = esc(ni.get("topic") or "AI资讯")
        items_xml.append(f"""    <item>
      <title>{title}</title>
      <link>{link}</link>
      <guid isPermaLink="false">{guid}</guid>
      <category>{cat}</category>
      <description>{desc}</description>
    </item>""")

    brand = SITE_CFG["brand_name"]
    rss = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>{esc(brand)} · 每日 AI 资讯与早报</title>
    <link>{base_url}/news/</link>
    <atom:link href="{base_url}/feed.xml" rel="self" type="application/rss+xml"/>
    <description>每日自动同步国内外主流 AI 工具、大模型发布与智能体前沿快讯。</description>
    <language>zh-cn</language>
    <lastBuildDate>{now_rfc}</lastBuildDate>
{chr(10).join(items_xml)}
  </channel>
</rss>
"""
    write_if_changed(os.path.join(web_dir, "feed.xml"), rss)


def _render_urlset_xml(url_tuples):
    seen = set()
    unique_locs = []
    blocks = []
    for loc, lastmod, freq, prio in url_tuples:
        if loc in seen:
            continue
        seen.add(loc)
        unique_locs.append(loc)
        blocks.append(f"""  <url>
    <loc>{esc(loc)}</loc>
    <lastmod>{esc(lastmod)}</lastmod>
    <changefreq>{esc(freq)}</changefreq>
    <priority>{esc(prio)}</priority>
  </url>""")
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(blocks)
        + "\n</urlset>\n"
    )
    return xml, unique_locs


DATE_STAMP_RE = re.compile(r"20\d{2}-\d{2}-\d{2}")


def _load_sitemap_manifest(web_dir):
    path = os.path.join(web_dir, "data", "sitemap-manifest.json")
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _resolve_stable_lastmods(web_dir, base_url, url_tuples, prev_manifest, next_manifest, today_str, volatile_locs):
    """Preserve previous <lastmod> whenever a static page's substantive HTML hash is unchanged."""
    base_prefix = base_url.rstrip("/")
    resolved = []
    changed_locs = []
    for loc, default_lastmod, freq, prio in url_tuples:
        if loc in volatile_locs or not loc.startswith(base_prefix + "/"):
            resolved.append((loc, default_lastmod, freq, prio))
            continue
        rel_path = loc[len(base_prefix) + 1 :].strip("/")
        html_path = os.path.join(web_dir, rel_path, "index.html") if rel_path else os.path.join(web_dir, "index.html")
        if not os.path.isfile(html_path):
            resolved.append((loc, default_lastmod, freq, prio))
            continue
        try:
            with open(html_path, "r", encoding="utf-8") as f:
                raw_html = f.read()
            norm_html = DATE_STAMP_RE.sub("", raw_html)
            content_hash = hashlib.sha256(norm_html.encode("utf-8")).hexdigest()[:12]
        except Exception:
            resolved.append((loc, default_lastmod, freq, prio))
            continue

        prev_entry = prev_manifest.get(loc)
        if (
            isinstance(prev_entry, list)
            and len(prev_entry) == 2
            and prev_entry[0] == content_hash
            and isinstance(prev_entry[1], str)
            and len(prev_entry[1]) == 10
        ):
            stable_lastmod = prev_entry[1]
        else:
            stable_lastmod = default_lastmod or today_str
            changed_locs.append(loc)
        next_manifest[loc] = [content_hash, stable_lastmod]
        resolved.append((loc, stable_lastmod, freq, prio))
    return resolved, changed_locs


def write_robots_and_sitemap(web_dir, base_url, core_extra_urls, longtail_tool_urls, today_str):
    ai_bots = [
        "OAI-SearchBot",
        "ChatGPT-User",
        "PerplexityBot",
        "ClaudeBot",
        "Google-Extended",
        "Applebot-Extended",
        "Meta-ExternalAgent",
        "DuckAssistBot",
        "Bingbot",
        "Amazonbot",
        "MistralAI-User",
        "DeepSeekBot",
        "Bytespider",
        "Baiduspider",
        "Sogou web spider",
        "YisouSpider",
    ]
    bot_blocks = "\n\n".join(
        f"User-agent: {b}\nAllow: /\nDisallow: /admin\nDisallow: /go/" for b in ai_bots
    )
    robots = f"""User-agent: *
Allow: /
Disallow: /admin
Disallow: /go/

{bot_blocks}

Sitemap: {base_url}/sitemap.xml
"""
    write_if_changed(os.path.join(web_dir, "robots.txt"), robots)

    volatile_locs = {
        f"{base_url}/",
        f"{base_url}/news/",
        f"{base_url}/moyu/",
        f"{base_url}/daily/",
        f"{base_url}/daily/{today_str}/",
    }
    prev_manifest = _load_sitemap_manifest(web_dir)
    next_manifest = {}

    raw_core_urls = [
        (f"{base_url}/", today_str, "daily", "1.0"),
        (f"{base_url}/news/", today_str, "hourly", "0.9"),
        (f"{base_url}/moyu/", today_str, "hourly", "0.9"),
    ] + core_extra_urls

    core_urls, _ = _resolve_stable_lastmods(
        web_dir, base_url, raw_core_urls, prev_manifest, next_manifest, today_str, volatile_locs
    )
    tool_urls, _ = _resolve_stable_lastmods(
        web_dir, base_url, longtail_tool_urls, prev_manifest, next_manifest, today_str, volatile_locs
    )

    write_json_if_changed(os.path.join(web_dir, "data", "sitemap-manifest.json"), next_manifest)

    core_xml, core_locs = _render_urlset_xml(core_urls)
    write_if_changed(os.path.join(web_dir, "sitemap-core.xml"), core_xml)

    lt_xml, lt_locs = _render_urlset_xml(tool_urls)
    write_if_changed(os.path.join(web_dir, "sitemap-tools.xml"), lt_xml)

    tools_index_lastmod = max((u[1] for u in tool_urls if u[1]), default=today_str)
    sitemap_index = f"""<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>{esc(base_url)}/sitemap-core.xml</loc>
    <lastmod>{esc(today_str)}</lastmod>
  </sitemap>
  <sitemap>
    <loc>{esc(base_url)}/sitemap-tools.xml</loc>
    <lastmod>{esc(tools_index_lastmod)}</lastmod>
  </sitemap>
</sitemapindex>
"""
    write_if_changed(os.path.join(web_dir, "sitemap.xml"), sitemap_index)

    seen_all = set(core_locs)
    all_locs = list(core_locs) + [u for u in lt_locs if u not in seen_all]
    return all_locs


def _read_sitemap_locs(path):
    if not os.path.isfile(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as f:
            txt = f.read()
        return [html.unescape(m.strip()) for m in re.findall(r"<loc>([^<]+)</loc>", txt) if m.strip()]
    except Exception:
        return []


def compute_indexnow_delta(base_url, today_str, prev_urls, all_urls, max_urls=2000):
    """Build strictly incremental IndexNow push list: daily fresh hubs + added/removed URLs only."""
    all_set = set(all_urls)
    prev_set = set(prev_urls)
    fresh_hubs = [
        f"{base_url}/",
        f"{base_url}/news/",
        f"{base_url}/moyu/",
        f"{base_url}/daily/",
    ]
    today_daily = f"{base_url}/daily/{today_str}/"
    if today_daily in all_set:
        fresh_hubs.append(today_daily)

    added = [u for u in all_urls if u not in prev_set] if prev_set else []
    removed = [u for u in prev_urls if u not in all_set] if prev_set else []

    seen = set()
    delta = []
    for u in fresh_hubs + added + removed:
        if u and u not in seen:
            seen.add(u)
            delta.append(u)
            if len(delta) >= max_urls:
                break
    return delta, len(added), len(removed)


def push_indexnow(base_url, key, urls):
    host = urllib.parse.urlsplit(base_url).netloc.lower()
    filtered = [u for u in urls if urllib.parse.urlsplit(u).netloc.lower() == host]
    if not filtered:
        print("[IndexNow] No matching URLs to push; skipping.")
        return True
    payload = {
        "host": host,
        "key": key,
        "keyLocation": f"{base_url}/{key}.txt",
        "urlList": filtered[:2000],
    }
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        "https://api.indexnow.org/indexnow",
        data=body,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "AI-Nav-Hub-SEO-Builder/2.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            print(f"[IndexNow] Pushed {len(payload['urlList'])} incremental URLs -> HTTP {resp.status}")
            return True
    except urllib.error.HTTPError as e:
        print(f"[IndexNow] HTTP {e.code}: {e.read().decode('utf-8', 'ignore')[:200]}")
        return False
    except Exception as e:
        print(f"[IndexNow] Push warning: {e}")
        return False


def main():
    global SITE_CFG
    parser = argparse.ArgumentParser(description="Build static SEO & GEO Phase 2 assets for AI Nav Hub")
    parser.add_argument("--web-dir", default="web", help="Path to web directory")
    parser.add_argument("--base-url", default="", help="Canonical base URL (overrides site.config.json)")
    parser.add_argument("--indexnow-key", default="d84f92c1e6a34b7095c21e8f4a6b3d90", help="IndexNow key")
    parser.add_argument("--push-indexnow", action="store_true", help="Push incremental changed/fresh URLs to IndexNow API")
    parser.add_argument("--push-indexnow-only", action="store_true", help="Push saved IndexNow delta list without rebuilding pages")
    parser.add_argument("--indexnow-delta-file", default="/tmp/ai-nav-hub-indexnow-delta.json", help="Path to temporary incremental IndexNow URL list")
    args = parser.parse_args()

    web_dir = os.path.abspath(args.web_dir)
    repo_root = os.path.dirname(web_dir)
    SITE_CFG = load_site_config(repo_root, base_url_override=args.base_url)
    base_url = SITE_CFG["base_url"]
    today_str = datetime.datetime.now(CST).strftime("%Y-%m-%d")

    if args.push_indexnow_only:
        urls = [
            f"{base_url}/",
            f"{base_url}/news/",
            f"{base_url}/moyu/",
            f"{base_url}/daily/",
        ]
        if args.indexnow_delta_file and os.path.isfile(args.indexnow_delta_file):
            try:
                with open(args.indexnow_delta_file, "r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, list) and loaded:
                    urls = loaded
            except Exception:
                pass
        if args.indexnow_key:
            push_indexnow(base_url, args.indexnow_key, urls)
        return

    sync_edge_site_config(repo_root, SITE_CFG)
    brand = SITE_CFG["brand_name"]
    prev_sitemap_urls = _read_sitemap_locs(os.path.join(web_dir, "sitemap-core.xml")) + _read_sitemap_locs(
        os.path.join(web_dir, "sitemap-tools.xml")
    )

    cat_path = os.path.join(web_dir, "data", "catalog.json")
    news_path = os.path.join(web_dir, "data", "news.json")

    with open(cat_path, "r", encoding="utf-8") as f:
        catalog = json.load(f)
    news_data = {"items": []}
    if os.path.isfile(news_path):
        with open(news_path, "r", encoding="utf-8") as f:
            news_data = json.load(f)

    items = catalog.get("items") or []
    by_cat = defaultdict(list)
    for it in items:
        by_cat[it.get("category") or "其他工具"].append(it)
    # Pre-sort all categories ONCE (eliminates 800+ redundant sort_tools calls!)
    sorted_by_cat = {cat_k: sort_tools(arr) for cat_k, arr in by_cat.items()}

    dom_total = sum(1 for i in items if is_domestic(i))
    ovs_total = sum(1 for i in items if is_overseas(i))

    if args.indexnow_key:
        write_if_changed(os.path.join(web_dir, f"{args.indexnow_key}.txt"), args.indexnow_key)

    hotlist_path = os.path.join(web_dir, "data", "hotlist.json")
    hotlist_data = {"platforms": []}
    if os.path.isfile(hotlist_path):
        with open(hotlist_path, "r", encoding="utf-8") as f:
            hotlist_data = json.load(f)

    flagship_items, flagship_slug_by_id, consensus_items, tier2_items, all_slug_by_id = prepare_flagship_slugs(sorted_by_cat)
    # Persist canonical `slug` onto every item in catalog.json BEFORE building hot/edge packs (skips write if unchanged)
    write_json_if_changed(cat_path, catalog)

    hot_cnt, hot_bytes = build_hot_catalog_shard(web_dir, catalog, sorted_by_cat)
    edge_cnt, edge_bytes = build_edge_pack(web_dir, catalog)
    ensure_trending_seed(web_dir)
    entities = write_tool_slugs_index(web_dir, flagship_items, flagship_slug_by_id)
    outbound_resolver = lambda it, rel_root="../../", source_path="": resolve_outbound_link(
        it, slug_by_id=all_slug_by_id, active_affiliates=ACTIVE_AFFILIATES, rel_root=rel_root, source_path=source_path
    )
    vs_urls, vs_links_by_cat, vs_links_by_tool_id = build_vs_pages(
        web_dir,
        base_url,
        sorted_by_cat,
        CATEGORY_CONFIG,
        all_slug_by_id,
        today_str,
        lambda arr: arr,
        region_label,
        is_domestic,
        page_shell_html,
        render_static_card,
        brand_name=brand,
        outbound_resolver=outbound_resolver,
        solution_html_fn=lambda rel_root="../../", scene_slug="": build_featured_solutions_section(
            SITE_CFG, rel_root=rel_root, scene_slug=scene_slug, active_affiliates=ACTIVE_AFFILIATES
        ),
        oa_card_fn=lambda **kw: render_wechat_oa_card(SITE_CFG, **kw),
    )
    tier1_tool_urls, _, _, written_tools = build_flagship_tool_pages(
        web_dir,
        base_url,
        sorted_by_cat,
        today_str,
        flagship_items=flagship_items,
        consensus_items=consensus_items,
        tier2_items=tier2_items,
        slug_by_id=all_slug_by_id,
        vs_links_by_tool_id=vs_links_by_tool_id,
        vs_links_by_cat=vs_links_by_cat,
    )
    # Split /tool/ hub into sitemap-core.xml and Tier 1 (>=2 sources) individual pages into sitemap-tools.xml;
    # Tier 2 (1-source noindex) pages are excluded from sitemap*.xml to protect crawl budget!
    tool_hub_entry = [u for u in tier1_tool_urls if u[0].endswith("/tool/")]
    sitemap_tool_entries = [u for u in tier1_tool_urls if not u[0].endswith("/tool/")]

    scene_urls = build_scene_pages(
        web_dir,
        base_url,
        items,
        all_slug_by_id,
        today_str,
        sort_tools,
        region_label,
        is_domestic,
        page_shell_html,
        render_static_card,
        brand_name=brand,
        sponsored_html_fn=lambda rel_root="../../", track_source="scene-sponsored": build_featured_sponsored_section(
            SITE_CFG, rel_root=rel_root, track_source=track_source
        ),
        solution_html_fn=lambda rel_root="../../", scene_slug="": build_featured_solutions_section(
            SITE_CFG, rel_root=rel_root, scene_slug=scene_slug, active_affiliates=ACTIVE_AFFILIATES
        ),
        outbound_resolver=outbound_resolver,
        oa_card_fn=lambda **kw: render_wechat_oa_card(SITE_CFG, **kw),
    )
    cat_urls = build_category_pages(
        web_dir,
        base_url,
        sorted_by_cat,
        today_str,
        all_slug_by_id,
        vs_links_by_cat=vs_links_by_cat,
        consensus_count=len(consensus_items),
    )
    daily_urls, _, sorted_dates = build_daily_archives(web_dir, base_url, news_data, today_str, entities=entities)
    trust_urls = build_trust_and_partner_pages(
        web_dir, SITE_CFG, len(items), len(consensus_items), today_str, page_shell_html
    )
    prerender_news_and_moyu(web_dir, base_url, news_data, hotlist_data, entities, today_str, brand_name=brand)
    write_openapi_spec(web_dir, base_url, len(items), brand_name=brand, brand_en=SITE_CFG["brand_en"])
    update_homepage_prerender(
        web_dir,
        base_url,
        sorted_by_cat,
        sorted_dates,
        len(items),
        dom_total,
        ovs_total,
        all_slug_by_id,
        consensus_count=len(consensus_items),
    )
    write_llms_files(web_dir, base_url, sorted_by_cat, news_data, sorted_dates, len(items), today_str, all_slug_by_id)
    write_rss_feed(web_dir, base_url, news_data, today_str=today_str)
    all_urls = write_robots_and_sitemap(
        web_dir,
        base_url,
        scene_urls + vs_urls + cat_urls + daily_urls + tool_hub_entry + trust_urls,
        sitemap_tool_entries,
        today_str,
    )

    delta_urls, added_cnt, removed_cnt = compute_indexnow_delta(base_url, today_str, prev_sitemap_urls, all_urls)
    if args.indexnow_delta_file:
        try:
            with open(args.indexnow_delta_file, "w", encoding="utf-8") as f:
                json.dump(delta_urls, f, ensure_ascii=False)
        except Exception as e:
            print(f"[IndexNow] Could not save delta file: {e}")

    print(
        f"[SEO+GEO v6] Brand={brand} Base={base_url} | Hot shard={hot_cnt} items ({hot_bytes // 1024} KB), "
        f"Edge pack={edge_cnt} items ({edge_bytes // 1024} KB), "
        f"{len(scene_urls)} scene pages, {len(vs_urls)} VS pages, "
        f"{len(cat_urls)} category pages, {len(trust_urls)} trust/partner pages + 404.html, "
        f"{len(consensus_items)} Tier-1 indexable + {len(tier2_items)} Tier-2 noindex static tool pages "
        f"({written_tools} updated on disk), "
        f"{len(daily_urls)} daily briefs -> {len(all_urls)} total sitemap URLs "
        f"(IndexNow delta={len(delta_urls)}: +{added_cnt} / -{removed_cnt})."
    )

    if args.push_indexnow and args.indexnow_key:
        push_indexnow(base_url, args.indexnow_key, delta_urls)


if __name__ == "__main__":
    main()
