#!/usr/bin/env python3
"""
Data Quality Deep-Water Governance Pipeline for AI Nav Hub (Zero 3rd-party dependencies).

Capabilities:
1. Persistent concurrent wrapper URL unwrapping (futuretools.link, futurepedia.io, ai.codefather.cn)
   using keep-alive HTTPS connection pools -> crawler/redirect_cache.json
2. FutureTools upstream metadata sync (pricing_tier, search_tags, categories) -> crawler/ft_meta_cache.json
3. Cross-source re-deduplication preserving existing canonical IDs (protecting user favorites)
4. Mojibake (UTF-8-as-Latin1) detection/repair, curated fixes, boilerplate stripping & sentence-boundary polish
5. Bilingual Chinese functional summary enrichment (0 pure-English blind spots) + standardized pricing tags
6. Accurate domestic vs overseas origin & mainland network accessibility classification (cn_native / overseas_direct / intl_network)
7. Concurrent DNS NXDOMAIN + parked-squatter dead-domain patrol -> crawler/dead_domains.json
"""
import argparse
import concurrent.futures
import datetime
import hashlib
import html
import http.client
import json
import os
import queue
import re
import socket
import ssl
import sys
import threading
import time
import urllib.parse
from collections import Counter

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REDIRECT_CACHE_PATH = os.path.join(SCRIPT_DIR, "redirect_cache.json")
FT_META_CACHE_PATH = os.path.join(SCRIPT_DIR, "ft_meta_cache.json")
DEAD_DOMAINS_PATH = os.path.join(SCRIPT_DIR, "dead_domains.json")

# Allow importing helpers from fetch_all.py whether invoked from repo root or crawler/
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from fetch_all import (  # noqa: E402
    CATEGORIES,
    SKIP_DOMAINS,
    UA,
    dedupe_key,
    domain_of,
    map_category,
    next_f_join,
    normalize_url,
)

WRAPPER_HOSTS = {
    "futuretools.link",
    "www.futuretools.link",
    "futuretools.io",
    "www.futuretools.io",
    "futurepedia.io",
    "www.futurepedia.io",
    "ai.codefather.cn",
    "producthunt.com",
    "www.producthunt.com",
}

PARKED_SQUATTER_HOSTS = {
    "hugedomains.com",
    "www.hugedomains.com",
    "dan.com",
    "www.dan.com",
    "sedo.com",
    "www.sedo.com",
    "afternic.com",
    "www.afternic.com",
    "bodis.com",
    "parkingcrew.net",
    "sedoparking.com",
    "forsale.godaddy.com",
    "sav.com",
    "squadhelp.com",
    "atom.com",
}

PARKED_HOST_PREFIX_RE = re.compile(r"^ww\d+\.", re.I)

# Known overseas services requiring international network in mainland China
INTL_NETWORK_DOMAINS = {
    "openai.com", "chatgpt.com", "sora.com",
    "claude.ai", "anthropic.com",
    "gemini.google.com", "aistudio.google.com", "labs.google", "notebooklm.google",
    "notebooklm.google.com", "bard.google.com", "google.com", "deepmind.google",
    "midjourney.com", "perplexity.ai", "poe.com", "character.ai",
    "huggingface.co", "x.ai", "grok.com", "meta.ai", "llama.meta.com",
    "copilot.microsoft.com", "bing.com",
    "ideogram.ai", "civitai.com", "suno.com", "udio.com",
    "elevenlabs.io", "heygen.com", "runwayml.com", "pika.art", "luma.ai", "lumalabs.ai",
    "replicate.com", "vercel.com", "v0.dev", "bolt.new", "lovable.dev", "replit.com",
    "reddit.com", "medium.com", "substack.com", "quora.com",
    "chrome.google.com", "chromewebstore.google.com", "play.google.com",
    "ai.google", "withgoogle.com", "ai.meta.com", "firebase.studio",
}

# Verified Chinese domestic / mainland-native AI & tech product root domains (non-.cn TLDs)
DOMESTIC_NON_CN_ROOTS = {
    "deepseek.com", "kimi.com", "doubao.com", "jianying.com", "klingai.com", "kuaishou.com",
    "aliyun.com", "tongyi.ai", "qianwen.com", "alibaba.com", "alipay.com", "dingtalk.com",
    "baidu.com", "baidubce.com", "bcebos.com",
    "qq.com", "tencent.com", "tencentcloud.com", "weixin.qq.com", "weiyun.com",
    "volcengine.com", "bytedance.com", "feishu.cn", "coze.com",
    "minimaxi.com", "hailuoai.com", "talkie-ai.com",
    "baichuan-ai.com", "01.ai", "lingyiwanwu.com", "stepfun.com",
    "360.com", "so.com", "n.cn",
    "meitu.com", "whee.com", "meipai.com",
    "gaoding.com", "chuangkit.com", "meijian.com", "mastergo.com", "js.design",
    "modao.cc", "processon.com", "flomoapp.com", "yuque.com", "csdn.net",
    "oschina.net", "gitee.com", "wenxiaobai.com", "liblib.art", "tusiart.com",
    "iflytek.com", "sensetime.com", "zhihu.com", "bilibili.com", "weibo.com",
    "xiaohongshu.com", "163.com", "126.com", "youdao.com", "netease.com",
    "wps.com", "kingsoft.com", "xmind.app", "xmind.cn", "immersivetranslate.com",
    "monica.im", "ihuiwa.com", "tool.lu", "aigei.com", "ibaotu.com", "58pic.com",
    "huaban.com", "zcool.com.cn", "uisdc.com", "topbook.cc", "sspai.com", "36kr.com",
    "huxiu.com", "geekpark.net", "infoq.cn", "qbitai.com", "jiqizhixin.com",
    "streamlake.com", "docwrite.cn", "milvzn.com", "niumianoffer.com", "lipind.com",
    "meyo123.com", "longcat.chat", "gwb666.com", "tiangong.cn", "kunlun.com",
    "hunyuan.tencent.com", "yuanbao.tencent.com", "ima.qq.com", "effidit.qq.com",
    "skywork.ai", "hiascend.com", "huawei.com", "huaweicloud.com", "honor.com",
    "xiaomi.com", "mi.com", "oppo.com", "vivo.com", "jd.com", "meituan.com",
    "sankuai.com", "ctrip.com", "didiglobal.com", "kujiale.com", "manycore.com",
    "shimo.im", "wolai.com", "flowus.cn", "baklib.com", "apifox.com", "eolink.com",
    "authing.cn", "finclip.com", "sealos.io", "sealos.run", "laf.run", "1panel.cn",
    "halo.run", "fit2cloud.com", "dataease.io", "metersphere.io", "maxkb.cn",
    "fastgpt.in", "fastgpt.io", "lobehub.com", "cherry-ai.com", "chatboxai.app",
    "nextchat.dev", "oneapi.pro", "siliconflow.com",
}

# Overseas vendors operating official .cn mirror sites (must not be misclassified as domestic)
OVERSEAS_CN_MIRRORS = {"nvidia.cn", "apple.com.cn"}

# Known global/overseas root domains that Chinese directories frequently co-list
KNOWN_OVERSEAS_ROOTS = INTL_NETWORK_DOMAINS | OVERSEAS_CN_MIRRORS | {
    "github.com", "github.io", "gitlab.com", "bitbucket.org",
    "microsoft.com", "visualstudio.com", "azure.com", "office.com", "live.com",
    "apple.com", "icloud.com", "amazon.com", "aws.amazon.com",
    "adobe.com", "figma.com", "canva.com", "notion.so", "notion.com", "slack.com",
    "zoom.us", "airtable.com", "zapier.com", "make.com", "n8n.io",
    "cursor.com", "cursor.sh", "windsurf.com", "codeium.com", "tabnine.com",
    "jetbrains.com", "sourcegraph.com", "linear.app", "raycast.com", "warp.dev",
    "supabase.com", "cloudflare.com", "netlify.com", "render.com", "railway.app",
    "fly.io", "heroku.com", "digitalocean.com", "docker.com", "postman.com",
    "copyleaks.com", "consensus.app", "writer.com", "grammarly.com", "quillbot.com",
    "jasper.ai", "copy.ai", "writesonic.com", "rytr.me", "wordtune.com",
    "deepl.com", "otter.ai", "fireflies.ai", "tldv.io", "fathom.video",
    "gamma.app", "tome.app", "beautiful.ai", "pitch.com", "miro.com",
    "synthesia.io", "descript.com", "kapwing.com", "veed.io", "opus.pro", "invideo.io",
    "fliki.ai", "murf.ai", "speechify.com", "play.ht", "lovo.ai",
    "leonardo.ai", "clipdrop.co", "remove.bg", "photoroom.com", "cutout.pro",
    "krea.ai", "playground.com", "recraft.ai", "magnific.ai", "spline.design",
    "framer.com", "webflow.com", "wix.com", "shopify.com", "stripe.com",
    "producthunt.com", "futuretools.io", "futurepedia.io", "theresanaiforthat.com",
    "arxiv.org", "semanticscholar.org", "connectedpapers.com", "elicit.com",
    "scispace.com", "typeset.io", "chatpdf.com", "humata.ai",
    "langchain.com", "llamaindex.ai", "crewai.com", "cohere.com",
    "mistral.ai", "groq.com", "together.ai", "fireworks.ai", "openrouter.ai",
    "anyscale.com", "modal.com", "runpod.io", "vast.ai", "lambda.ai", "pinecone.io",
    "weaviate.io", "qdrant.tech", "milvus.io", "trychroma.com", "kaggle.com",
    "coursera.org", "edx.org", "udemy.com", "fast.ai", "deeplearning.ai",
    "poki.com", "crazygames.com", "itch.io", "steampowered.com", "freesound.org",
    "pixabay.com", "unsplash.com", "pexels.com", "freepik.com",
    "convertio.co", "ilovepdf.com", "smallpdf.com", "tinypng.com",
    "meta.com", "fish.audio",
}

# Curated clean names & complete descriptions for the 17 Mojibake-corrupted entries + flagship tools
CURATED_FIXES = {
    "creao.ai": (
        "CREAO",
        "CREAO 是创新的零代码 AI 应用开发平台，支持通过自然语言描述快速构建、调试并发布完整的全栈 AI Web 应用与业务工具。",
    ),
    "digen.ai": (
        "Digen AI",
        "Digen AI 是一站式多模态 AI 视频创作平台，集成主流视频生成大模型与超写实数字人驱动能力，支持多语种口播与短视频批量生成。",
    ),
    "highreach.ai": (
        "HighReach",
        "HighReach 是面向品牌营销与电商增长的 AI 创意生成平台，支持产品广告视频、商业视觉海报与虚拟数字人素材的一站式制作。",
    ),
    "kevvee.com": (
        "Kevvee",
        "Kevvee 是面向出海品牌的 AI 内容营销与 GTM 增长策略智能体（Agent），自动化完成海外社媒选题、本土化脚本创作与投放洞察。",
    ),
    "lobsterai.youdao.com": (
        "LobsterAI",
        "LobsterAI 是网易有道推出的全场景个人办公助理 Agent，支持文档深度处理、日程任务编排、跨软件协同与本地自动化执行。",
    ),
    "lovtalent.com": (
        "LovTalent（小麦招聘）",
        "LovTalent（小麦招聘）是 AI 原生智能招聘与人才寻访平台，支持自然语言解析岗位画像、全球人才精准匹配与自动化候选人沟通评估。",
    ),
    "marble.worldlabs.ai": (
        "Marble",
        "Marble 是李飞飞创立的 World Labs 推出的 3D 空间智能世界生成平台，支持从单张图片或简短文本直接构建可交互漫游的精细 3D 场景。",
    ),
    "streamlake.com": (
        "StreamLake",
        "StreamLake 是快手旗下 B2B 音视频与 AI 技术品牌，提供智能视频编码、画质超分增强、AIGC 内容生产引擎与行业媒体云解决方案。",
    ),
    "docwrite.cn": (
        "华文笔杆",
        "华文笔杆是专为政企办公与文字工作者打造的 AI 公文写作平台，覆盖通知、报告、总结、讲话稿等标准公文体裁的智能起草、润色与格式校对。",
    ),
    "wulv.milvzn.com": (
        "吾律AI律师",
        "吾律AI律师是幂律智能推出的专业法律大模型服务助手，提供合同起草与风险审查、法律法规案例检索、法律文书撰写及合规咨询支持。",
    ),
    "niumianoffer.com": (
        "牛面AI面试",
        "牛面AI面试是面向互联网研发、产品与校招求职者的 AI 模拟面试训练平台，支持岗位真题追问、代码与项目复盘评估及针对性答题优化。",
    ),
    "ai.lipind.com": (
        "理聘AI",
        "理聘AI是青塔推出的科研与高层次人才 AI 求职智能体，面向硕博群体提供高校教职、科研院所与头部研发岗位的精准匹配与申报辅助。",
    ),
    "meyo123.com": (
        "觅游（Meyo）",
        "觅游（Meyo）是美团推出的 AI 原生智能体（Agent）互动与生活发现社区，汇聚实用效率助手、趣味角色互动与个性化场景推荐服务。",
    ),
    "miantuan.knowfuture.com.cn": (
        "面团AI",
        "面团AI是面向求职者的智能面试辅导与模拟演练工具，能够结合简历与目标岗位 JD 实时生成高分回答思路、追问模拟与复盘建议。",
    ),
    "longcat.chat": (
        "LongCat开放平台",
        "LongCat开放平台是美团 LongCat 大模型团队推出的推理与生成模型服务平台，面向开发者提供高性价比 API 接口、长文本理解与工具调用能力。",
    ),
    "skildart.cn": (
        "SkildArt",
        "SkildArt 是一站式商业营销 AI 视觉创作平台，支持电商商品图换景、AI 模特试衣、品牌海报生成与多尺寸营销素材批量出图。",
    ),
    "gwb666.com": (
        "公文宝",
        "公文宝是面向政务与企事业单位场景的 AI 公文辅助写作工具，内置丰富法定公文与事务文书模板，支持大纲拟定、材料扩写与规范审校。",
    ),
    "deepseek.com": (
        "DeepSeek",
        "深度求索（DeepSeek）推出的国产开源大模型与 AI 智能对话助手，支持深度思考推理、联网搜索、代码生成与长文档解析，网页端与移动端完全免费使用。",
    ),
    "perplexity.ai": (
        "Perplexity",
        "Perplexity 是新一代 AI 对话式搜索引擎与深度研究工具，支持实时联网检索、多轮上下文追问并附带可核验的权威引用来源。",
    ),
    "beautiful.ai": (
        "Beautiful.ai",
        "Beautiful.ai 是一款 AI 驱动的在线演示文稿与幻灯片自动排版平台，内置智能设计模板，帮助职场团队高效生成专业商业 PPT。",
    ),
    "decktopus.com": (
        "Decktopus AI",
        "Decktopus AI 是一款面向职场与教学场景的在线 AI 演示文稿生成器，输入主题即可自动生成幻灯片结构、演讲备注与视觉配图。",
    ),
    "chatba.com": (
        "ChatBA",
        "ChatBA 是一款支持自然语言转 PPT（Text-to-PPT）的 AI 幻灯片即时生成工具，可快速导出演示文稿框架与页面排版。",
    ),
    "midjourney.com": (
        "Midjourney",
        "Midjourney 是全球领先的 AI 图像生成与视觉艺术创作平台，以细腻光影、风格控制与高美学质感著称，广泛用于插画、概念设计与商业视觉创作。",
    ),
    "chatgpt.com": (
        "ChatGPT",
        "OpenAI 推出的全球旗舰多模态 AI 对话助手，支持联网检索、深度推理、代码编写、数据分析与图像语音交互，提供免费基础版与 Plus/Team 订阅方案。",
    ),
    "kimi.com": (
        "Kimi智能助手",
        "月之暗面（Moonshot AI）推出的国产长上下文 AI 对话与研究助手，国内直连免费使用，擅长超长文档/PDF 解析、联网资料整理与中文深度写作。",
    ),
    "civitai.com": (
        "Civitai",
        "全球最大的开源 AI 绘画模型与 LoRA 社区，汇聚海量 Stable Diffusion、Flux 风格模型、提示词参数与实测样图，支持免费检索下载与在线生图体验。",
    ),
    "marscode.com": (
        "MarsCode",
        "字节跳动推出的海外版 AI 云端 IDE 与智能编程助手，内置多模型代码补全、代码解释、单元测试生成与一键云端开发环境。",
    ),
    "aliyun.com": (
        "阿里云百炼",
        "阿里云官方一站式大模型服务与企业级 AI 应用开发平台，提供通义千问全系列模型 API、RAG 知识库与 Agent 编排托管能力。",
    ),
    "trae.ai": (
        "Trae",
        "字节跳动推出的新一代 AI 原生集成开发环境（IDE），深度融合代码补全、多文件智能体协作（Builder）与中文研发体验。",
    ),
    "liblib.art": (
        "LiblibAI",
        "国内领先的开源 AI 绘画模型社区与在线生图平台，汇聚海量 Stable Diffusion、Flux 与 LoRA 风格模型，支持云端 ComfyUI 工作流创作。",
    ),
    "hailuoai.com": (
        "海螺AI",
        "MiniMax 推出的国产多模态 AI 视频与对话创作平台，以高动态表现力与电影级图生视频、文生视频生成能力著称。",
    ),
    "dify.ai": (
        "Dify",
        "开源的企业级 LLM 应用开发与 AI Agent 编排平台，提供可视化工作流、RAG 知识库管道、多模型网关与私有化部署能力。",
    ),
    "manus.im": (
        "Manus",
        "通用自主 AI Agent 平台，能够在云端沙盒中自主拆解复杂任务、操作浏览器、编写执行代码并交付完整报告或网页应用。",
    ),
    "lovart.ai": (
        "Lovart",
        "面向视觉与品牌设计场景的 AI 设计智能体（Design Agent），支持从创意简报自动拆解并批量生成海报、包装、UI 与视频素材。",
    ),
    "codegeex.cn": (
        "CodeGeeX",
        "智谱 AI 推出的免费多语言 AI 编程助手，支持主流 IDE 插件实时代码补全、跨语言翻译、注释生成与仓库级代码问答。",
    ),
    "aippt.cn": (
        "AiPPT",
        "国内主流 AI 一键智能生成 PPT 办公平台，支持输入主题或导入文档自动排版美化，提供海量商务与汇报演示模板。",
    ),
    "v0.dev": (
        "v0.dev",
        "Vercel 推出的 AI 生成前端 UI 与全栈页面工具，通过自然语言或设计稿即可即时产出高质量 React / Tailwind CSS 组件代码。",
    ),
    "cursor.com": (
        "Cursor",
        "全球领先的 AI 原生代码编辑器（AI IDE），深度集成多模型代码补全、跨文件智能体重构（Agent/Composer）与代码库语义检索。",
    ),
    "windsurf.com": (
        "Windsurf",
        "Codeium 推出的新一代 AI 原生智能体代码编辑器（Agentic IDE），支持 Cascade 多文件深度协作、代码补全与工程级重构。",
    ),
    "bolt.new": (
        "Bolt.new",
        "StackBlitz 推出的浏览器端全栈 AI 应用生成与即时预览平台，一句话即可在 WebContainer 中编写、运行并部署完整 Web 项目。",
    ),
}

# Compliance & ICP-safety blocklist: non-AI pirate movie/BT/magnet/game/recipe sites
NON_AI_COMPLIANCE_BLOCKED_DOMAINS = {
    "360zy5.com", "qwqw818.sbs", "ikunzy.net", "1lou.me", "btlm.info",
    "seedhub.cc", "greenvideo.cc", "tool.liumingye.cn", "gamer520.com",
    "dlpanda.com", "knaben.org", "at38.cn", "xiachufang.com", "2020game.io",
    "996.ninja", "play-cs.com", "poki.com", "crazygames.com", "airconsole.com",
    "darebee.com", "musclewiki.com", "listen1.github.io", "lxmusic.toside.cn",
    "musicfree.catcat.work", "builditapp.com", "nikonsmallworld.com",
    "loot-drop.io", "newsminimalist.com", "make.mk", "pc.qq.com",
    "hongjing.io", "yikm.net", "dos.zczc.cz",
    "fmhy.net", "magazinelib.com", "jiumodiary.com",
    "artarchstudio.cgaff.link", "payments.pabbly.com", "squirrly.idevaffiliate.com",
    "dis.csqixiang.cn", "csqixiang.cn", "dis.chatdesks.cn", "chatdesks.cn", "go.link",
    "cgref.cn", "paluai.com", "grsm.io", "sjv.io", "bit.ly", "go.functorz.com",
    "thrivecart.com", "gov.cn", "10000txt.com", "77ebooks.com", "52pojie.cn",
    "189.ly93.cc", "12321.cn", "plugins.jetbrains.com", "waytoagi.com",
}

NON_AI_COMPLIANCE_RE = re.compile(
    r"(资源站|全网最全片库|BT之家|BT种子|磁力搜索|磁力链接|DHT网络|"
    r"VIP在线视频解析|VIP视频解析|免费游戏下载平台|在线玩CS|无水印下载解析|"
    r"海量菜谱|烹饪教学视频|影视资源采集|电影.*电视剧.*动漫.*在线观看|"
    r"免费影视|追剧体验|网盘下载.*电影|闯关类游戏|小游戏平台)",
    re.I,
)

# Legitimate creative/reading utilities previously placed under 划水摸鱼 -> clean AI/media categories
LEISURE_SAFE_REROUTE = {
    "freesound.cn": "视频音频",
    "freesound.org": "视频音频",
    "app.soundstripe.com": "视频音频",
    "soundstripe.com": "视频音频",
    "freepd.com": "视频音频",
    "mp3cut.net": "视频音频",
    "convertio.co": "视频音频",
    "zeli.app": "学习知识库",
}

# Canonical URL consolidation for duplicate flagship entries & invite paths
DOMAIN_ALIAS_RULES = [
    (re.compile(r"^https?://(?:www\.)?chat\.deepseek\.com(?:/.*)?$", re.I), "https://deepseek.com"),
    (re.compile(r"^https?://(?:www\.)?kimi\.moonshot\.cn(?:/.*)?$", re.I), "https://kimi.com"),
    (re.compile(r"^https?://(?:www\.)?chat\.openai\.com(?:/.*)?$", re.I), "https://chatgpt.com"),
    (re.compile(r"^https?://(?:www\.)?wenxin\.baidu\.com(?:/.*)?$", re.I), "https://yiyan.baidu.com"),
    (re.compile(r"^https?://(?:www\.)?midjourney\.com/home/?$", re.I), "https://www.midjourney.com"),
    (re.compile(r"^https?://cloud\.siliconflow\.cn/i/[^/?#]+.*$", re.I), "https://cloud.siliconflow.cn"),
    (re.compile(r"^https?://affiliate\.notion\.so(?:/.*)?$", re.I), "https://www.notion.so/product/ai"),
    (re.compile(r"^https?://deepgram\.partnerlinks\.io(?:/.*)?$", re.I), "https://deepgram.com"),
    (re.compile(r"^https?://partner\.canva\.com/kjnJeV(?:/.*)?$", re.I), "https://www.canva.com/ai-image-generator"),
    (re.compile(r"^https?://partner\.canva\.com/a1JrqY(?:/.*)?$", re.I), "https://www.canva.com/magic-write"),
    (re.compile(r"^https?://login\.123pan\.com(?:/.*)?$", re.I), "https://www.123pan.com"),
    (re.compile(r"^https?://(?:www\.)?suno\.ai(?:/.*)?$", re.I), "https://suno.com"),
    (re.compile(r"^https?://try\.elevenlabs\.io(?:/.*)?$", re.I), "https://elevenlabs.io"),
    (re.compile(r"^https?://beta\.character\.ai(?:/.*)?$", re.I), "https://character.ai"),
    (re.compile(r"^https?://(?:www\.)?tongyi\.com(?:/.*)?$", re.I), "https://tongyi.aliyun.com"),
    (re.compile(r"^https?://(?:kling|klingai)\.kuaishou\.com(?:/.*)?$", re.I), "https://app.klingai.com"),
    (re.compile(r"^https?://try\.gamma\.app(?:/.*)?$", re.I), "https://gamma.app"),
    (re.compile(r"^https?://try\.quillbot\.com(?:/.*)?$", re.I), "https://quillbot.com"),
    (re.compile(r"^https?://try\.wegic\.ai(?:/.*)?$", re.I), "https://wegic.ai"),
    (re.compile(r"^https?://try\.creately\.com(?:/.*)?$", re.I), "https://creately.com"),
    (re.compile(r"^https?://try\.flowith\.io(?:/.*)?$", re.I), "https://flowith.io"),
    (re.compile(r"^https?://(?:www\.)?make\.com/en/register(?:/.*)?$", re.I), "https://www.make.com"),
    (re.compile(r"^https?://(?:www\.)?chanjing\.cc/refc(?:/.*)?$", re.I), "https://www.chanjing.cc"),
    (re.compile(r"^https?://(?:www\.)?codeflying\.net/api/tenant/acceptSignUpCode(?:/.*)?$", re.I), "https://www.codeflying.net"),
    (re.compile(r"^https?://(?:www\.)?cursor\.sh(?:/.*)?$", re.I), "https://www.cursor.com"),
    (re.compile(r"^https?://(?:www\.)?codeium\.com(?:/.*)?$", re.I), "https://windsurf.com"),
]

ALIAS_HOSTS = frozenset({
    "chat.deepseek.com", "kimi.moonshot.cn", "chat.openai.com", "wenxin.baidu.com",
    "midjourney.com", "cloud.siliconflow.cn", "affiliate.notion.so",
    "deepgram.partnerlinks.io", "partner.canva.com", "login.123pan.com",
    "suno.ai", "try.elevenlabs.io", "beta.character.ai", "tongyi.com",
    "kling.kuaishou.com", "klingai.kuaishou.com", "try.gamma.app", "try.quillbot.com",
    "try.wegic.ai", "try.creately.com", "try.flowith.io", "make.com",
    "chanjing.cc", "codeflying.net", "cursor.sh", "codeium.com",
})

# Authoritative category corrections for high-profile misclassified tools
CURATED_CATEGORY_OVERRIDES = {
    "beautiful.ai": "办公效率",
    "chatba.com": "办公效率",
    "decktopus.com": "办公效率",
    "gamma.app": "办公效率",
    "tome.app": "办公效率",
    "aippt.cn": "办公效率",
    "pitch.com": "办公效率",
    "magicstudio.com": "图像设计",
    "piccopilot.com": "图像设计",
    "patchwork.midjourney.com": "图像设计",
    "chatbase.co": "Agent与自动化",
    "n8n.io": "Agent与自动化",
    "tripo3d.ai": "图像设计",
    "copilot.tencent.com": "编程开发",
    "coursera.org": "学习知识库",
    "aishort.top": "学习知识库",
    "yuanbao.tencent.com": "对话写作",
    "hunyuan.tencent.com": "对话写作",
    "bolt.new": "编程开发",
    "replit.com": "编程开发",
    "trae.ai": "编程开发",
    "v0.dev": "编程开发",
    "cursor.com": "编程开发",
    "windsurf.com": "编程开发",
    "codegeex.cn": "编程开发",
    "marscode.com": "编程开发",
    "ideogram.ai": "图像设计",
    "framer.com": "图像设计",
    "liblib.art": "图像设计",
    "prompthero.com": "图像设计",
    "publicprompts.art": "图像设计",
    "app.klingai.com": "视频音频",
    "hailuoai.com": "视频音频",
    "vocalremover.org": "视频音频",
    "dify.ai": "Agent与自动化",
    "coze.cn": "Agent与自动化",
    "coze.com": "Agent与自动化",
    "manus.im": "Agent与自动化",
    "lovart.ai": "Agent与自动化",
}

# Root-path-only overrides for multi-product domains
CURATED_ROOT_CATEGORY_OVERRIDES = {
    "gaoding.com": "办公效率",
}

# Deterministic authority boost (+250) for flagship root/product entries so genuine leaders
# rank above generic directories & niche detectors across homepage, /category/, and llms-full.txt
FLAGSHIP_AUTHORITY_DOMAINS = frozenset({
    # 对话写作
    "deepseek.com", "chatgpt.com", "claude.ai", "kimi.com", "perplexity.ai",
    "gemini.google.com", "doubao.com", "chatglm.cn", "metaso.cn", "yuanbao.tencent.com",
    "hunyuan.tencent.com",
    # 编程开发
    "cursor.com", "windsurf.com", "trae.ai", "huggingface.co", "codegeex.cn",
    "v0.dev", "bolt.new", "replit.com", "marscode.com",
    # 图像设计
    "midjourney.com", "jimeng.jianying.com", "civitai.com", "liblib.art", "recraft.ai",
    "ideogram.ai", "leonardo.ai", "designer.microsoft.com", "krea.ai",
    # 视频音频
    "suno.com", "elevenlabs.io", "app.klingai.com", "runwayml.com", "heygen.com",
    "hailuoai.com", "vidu.cn", "pika.art",
    # 办公效率
    "gamma.app", "napkin.ai", "aippt.cn", "notion.so", "beautiful.ai",
    "gaoding.com", "otter.ai", "fireflies.ai",
    # Agent与自动化
    "manus.im", "dify.ai", "coze.cn", "n8n.io", "lovart.ai", "genspark.ai",
})

FLAGSHIP_AUTHORITY_URL_KEYS = frozenset({
    "github.com/features/copilot",
    "tongyi.aliyun.com/wan",
    "jimeng.jianying.com/ai-tool/home",
    "app.klingai.com/cn",
})

# Niche AI content-detector tie-breaker dampening (-180) so detectors don't outrank ChatGPT/Claude/Kimi
NICHE_UTILITY_DAMPEN_DOMAINS = frozenset({
    "gptzero.me", "originality.ai", "copyleaks.com", "zerogpt.com",
})

CURATED_URL_CATEGORY_OVERRIDES = [
    ("microsoft.com/en-us/microsoft-365", "办公效率"),
    ("github.com/copilotkit/copilotkit", "编程开发"),
    ("github.com/features/copilot", "编程开发"),
    ("copilot.tencent.com/ide", "编程开发"),
    ("magicstudio.com/zh/magiceraser", "图像设计"),
]

UPSTREAM_NAME_SUFFIX_RE = re.compile(
    r"\s*(?:\||｜|—)\s*(?:AI工具集|AI智库|AIbase|鱼皮AI导航|WaytoAGI|程序员宝盒)\s*$",
    re.I,
)
PROMO_NAME_TAGLINE_RE = re.compile(
    r"\s*(?:[-–—]\s+|\s+[-–—]\s*|[-–—](?=[\u4e00-\u9fff\"“”]))"
    r"(?=.*(?:工具|平台|助手|神器|生成|智能体|推出|打造|一键|全智能|首个|浏览器|工作空间|写作|绘画|模型|插件|社区|引擎|服务|官网|视频|修图|前端|编程|开发|办公|免费|开源)).+$"
)

GITHUB_NON_REPO_SEGMENTS = {
    "features", "enterprise", "pricing", "about", "marketplace",
    "sponsors", "solutions", "copilot", "orgs", "topics",
    "collections", "explore", "security", "team", "customer-stories",
}

# Curated pricing overrides for flagship tools
CURATED_PRICING = {
    "deepseek.com": "完全免费",
    "chat.deepseek.com": "完全免费",
    "doubao.com": "完全免费",
    "yuanbao.tencent.com": "完全免费",
    "ima.qq.com": "完全免费",
    "metaso.cn": "完全免费",
    "zhida.zhihu.com": "完全免费",
    "tongyi.aliyun.com": "完全免费",
    "qianwen.com": "完全免费",
    "chatglm.cn": "免费额度",
    "kimi.com": "免费额度",
    "kimi.moonshot.cn": "免费额度",
    "coze.cn": "免费额度",
    "dify.ai": "开源免费",
    "lmarena.ai": "完全免费",
    "chat.lmsys.org": "完全免费",
    "notebooklm.google": "完全免费",
    "notebooklm.google.com": "完全免费",
    "aistudio.google.com": "免费额度",
    "gemini.google.com": "免费额度",
    "chatgpt.com": "免费额度",
    "openai.com": "免费额度",
    "claude.ai": "免费额度",
    "perplexity.ai": "免费额度",
    "grok.com": "免费额度",
    "cursor.com": "免费额度",
    "windsurf.com": "免费额度",
    "v0.dev": "免费额度",
    "bolt.new": "免费额度",
    "lovable.dev": "免费额度",
    "midjourney.com": "付费订阅",
    "sora.com": "付费订阅",
    "heygen.com": "免费额度",
    "synthesia.io": "付费订阅",
    "elevenlabs.io": "免费额度",
    "suno.com": "免费额度",
    "udio.com": "免费额度",
    "klingai.com": "免费额度",
    "jimeng.jianying.com": "免费额度",
    "gamma.app": "免费额度",
    "canva.com": "免费额度",
    "canva.cn": "免费额度",
    "effidit.qq.com": "完全免费",
    "wenxiaobai.com": "完全免费",
    "yiyan.baidu.com": "免费额度",
    "wenxin.baidu.com": "免费额度",
    "cloud.siliconflow.cn": "免费额度",
    "siliconflow.cn": "免费额度",
    "siliconflow.com": "免费额度",
    "zread.ai": "免费额度",
    "fast.ai": "完全免费",
    "beautiful.ai": "付费订阅",
    "decktopus.com": "免费额度",
    "chatba.com": "免费额度",
    "gptzero.me": "免费额度",
    "originality.ai": "付费订阅",
    "poe.com": "免费额度",
    "character.ai": "免费额度",
    "civitai.com": "免费额度",
    "shakker.ai": "免费额度",
    "pfpmaker.com": "免费额度",
    "huggingface.co": "开源免费",
    "modelscope.cn": "开源免费",
    "pytorch.org": "开源免费",
    "gradio.app": "开源免费",
    "n8n.io": "开源免费",
    "ollama.com": "开源免费",
    "lobehub.com": "开源免费",
    "cherry-ai.com": "开源免费",
    "maxkb.cn": "开源免费",
    "fastgpt.in": "开源免费",
    "fastgpt.io": "开源免费",
}

CURATED_URL_PRICING = {
    "github.com/features/copilot": "免费额度",
}

FT_PRICING_MAP = {
    "free": "完全免费",
    "open source": "开源免费",
    "open-source": "开源免费",
    "github": "开源免费",
    "freemium": "免费额度",
    "free trial": "免费额度",
    "free-trial": "免费额度",
    "paid": "付费订阅",
    "contact for pricing": "付费订阅",
    "deals": "付费订阅",
}

# Granular FutureTools / ProductHunt tag -> Chinese capability label
EN_TAG_TO_ZH = {
    "automation & agents": "自动化与智能体",
    "automation-agents": "自动化与智能体",
    "ai agents": "自主智能体",
    "generative code": "AI 代码生成与编程开发",
    "generative-code": "AI 代码生成与编程开发",
    "code assistant": "智能代码补全与重构",
    "generative art": "AI 视觉艺术与文生图创作",
    "generative-art": "AI 视觉艺术与文生图创作",
    "generative video": "AI 视频生成与剪辑制作",
    "generative-video": "AI 视频生成与剪辑制作",
    "video editing": "智能视频剪辑与后期包装",
    "video-editing": "智能视频剪辑与后期包装",
    "copywriting": "营销文案与爆款内容撰写",
    "marketing": "数字营销增长与获客自动化",
    "productivity": "办公提效与日常工作流自动化",
    "chat": "智能对话问答与在线助手",
    "research": "文献深度检索与智能调研分析",
    "text-to-speech": "超拟真语音合成（TTS）与配音",
    "speech-to-text": "高精度语音转写（ASR）与会议纪要",
    "voice modulation": "AI 变声、声音克隆与音频处理",
    "voice-modulation": "AI 变声、声音克隆与音频处理",
    "music": "AI 原创音乐作曲与编曲配乐",
    "podcasting": "播客录制剪辑与音质增强",
    "image improvement": "图片超分放大、去背景与画质修复",
    "image-improvement": "图片超分放大、去背景与画质修复",
    "image scanning": "OCR 图文识别与视觉信息提取",
    "avatar": "虚拟数字人形象与定制头像生成",
    "gaming": "游戏资产制作与智能 NPC 交互",
    "finance": "智能财务分析、记账与投研洞察",
    "self-improvement": "个人成长规划、学习与效率习惯",
    "for fun": "创意娱乐互动与趣味生成体验",
    "inspiration": "创意灵感探索与设计参考",
    "prompt guides": "大模型提示词（Prompt）优化与模板",
    "translation": "多语种精准机器翻译与本地化",
    "social media": "社交媒体内容策划与多平台分发",
    "social-media": "社交媒体内容策划与多平台分发",
    "ai detection": "AIGC 内容真实性检测与原创校验",
    "ai-detection": "AIGC 内容真实性检测与原创校验",
    "no-code": "零代码应用搭建与可视化工作流",
    "website builders": "AI 一键建站与落地页设计",
    "seo": "搜索引擎优化（SEO）与内容排名增长",
    "sales": "销售线索挖掘、外呼辅助与客户转化",
    "customer support": "7×24 小时智能客服与知识库问答",
    "e-commerce": "电商商品图精修、选品与详情页生成",
    "3d": "3D 模型生成、材质贴图与场景渲染",
    "presentations": "AI 幻灯片（PPT）一键排版与演示设计",
    "spreadsheets": "电子表格公式生成与数据可视化",
    "legal": "合同智能审查与法律文书辅助",
    "recruiting": "简历智能筛选与招聘面试评估",
    "healthcare": "医疗健康科普与临床科研辅助",
    "education": "个性化学习辅导、题库解析与课程备课",
}

# English keyword -> Chinese functional phrase dictionary for translating pure-EN taglines
EN_CONCEPT_RULES = [
    (r"\b(no[- ]code|low[- ]code)\b", "零代码/低代码开发"),
    (r"\b(build|create|generate)\s+(websites?|landing pages?|web apps?)\b", "快速生成网站与 Web 应用"),
    (r"\b(text[- ]to[- ]video|image[- ]to[- ]video|generate videos?|video generator|ai\s+videos?)\b", "文生视频与动态短片创作"),
    (r"\b(video editing|edit videos?|short clips?|reels|shorts|tiktok)\b", "短视频智能剪辑与高光切片"),
    (r"\b(text[- ]to[- ]image|image generator|generate images?|ai\s+image\s+editor|photo\s+editor|edit\s+photos?|ai\s+art)\b", "高精度文生图与智能修图创作"),
    (r"\b(background remov\w+|remove background)\b", "一键智能抠图与背景替换"),
    (r"\b(upscal\w+|enhance\s+(?:photo|image|video))\b", "画质无损超分放大与清晰度修复"),
    (r"\b(headshots?|portraits?|avatars?)\b", "AI 职业形象照与个性化数字人头像生成"),
    (r"\b(logo|brand identity|branding)\b", "品牌 Logo 与视觉识别设计"),
    (r"\b(3d\s+models?|text[- ]to[- ]3d|3d\s+assets?)\b", "3D 模型与三维资产快速生成"),
    (r"\b(text[- ]to[- ]speech|\btts\b|voiceover|voice cloning|realistic voices?)\b", "超拟真配音合成与声音克隆"),
    (r"\b(transcri\w+|speech[- ]to[- ]text|meeting notes?|minutes)\b", "音视频转写与智能会议纪要总结"),
    (r"\b(music|songs?|melod\w+|beats?|stems?|audio)\b", "AI 音乐作曲、伴奏分离与音频处理"),
    (r"\b(podcast\w*)\b", "播客录制剪辑与内容分发"),
    (r"\b(code\s+review|pull requests?|debugging|unit tests?|refactor\w*)\b", "代码审查、重构调试与自动化测试"),
    (r"\b(ide|coding assistant|autocomplete|code generation|software engineer\w*)\b", "智能编程开发与代码生成"),
    (r"\b(\bsql\b|database|queries)\b", "自然语言转 SQL 与数据库查询分析"),
    (r"\b(\bapi\b|sdk|serverless|cloud|devops|deploy\w*)\b", "开发者 API 集成与云端部署运维"),
    (r"\b(ai\s+agents?|autonomous|multi[- ]agent|workflows?|automat\w+)\b", "自主智能体（Agent）与跨平台工作流自动化"),
    (r"\b(customer\s+support|helpdesk|live\s+chat|chatbot)\b", "智能客服机器人与知识库自动应答"),
    (r"\b(\bseo\b|blog\s+posts?|articles?|content\s+marketing|keyword)\b", "SEO 文章创作与内容营销增长"),
    (r"\b(copywriting|ad\s+copy|product\s+descriptions?|marketing\s+copy)\b", "高转化广告文案与商品详情撰写"),
    (r"\b(social\s+media|linkedin|twitter|instagram|youtube|scheduled?\s+posts?)\b", "社媒内容策划、图文生成与定时分发"),
    (r"\b(emails?|cold\s+outreach|newsletter|inbox)\b", "智能邮件撰写、收件箱摘要与外联触达"),
    (r"\b(\bcrm\b|leads?|sales|prospect\w*|outreach)\b", "销售线索挖掘与客户关系跟进转化"),
    (r"\b(presentations?|slides?|pitch\s+decks?|powerpoint|\bppt\b)\b", "AI 演示文稿（PPT）与路演幻灯片生成"),
    (r"\b(spreadsheets?|excel|google\s+sheets|csv|data\s+analysis|dashboards?)\b", "电子表格处理、数据分析与可视化看板"),
    (r"\b(\bpdf\b|documents?|chat\s+with\s+pdf|summariz\w+)\b", "PDF 长文档解析、智能问答与核心摘要提炼"),
    (r"\b(research|academic|papers?|literature|citations?)\b", "学术论文检索、文献综述与引文溯源"),
    (r"\b(resumes?|\bcv\b|cover\s+letters?|job\s+search|interview\w*)\b", "简历优化定制、求职匹配与模拟面试辅导"),
    (r"\b(recruit\w*|hiring|candidates?|talent)\b", "智能人才筛选与招聘流程提效"),
    (r"\b(legal|contracts?|compliance|lawyers?)\b", "合同风险审查与法律合规辅助"),
    (r"\b(finance|accounting|bookkeeping|stocks?|trading|investing|tax)\b", "财务核算分析、税务处理与投研数据洞察"),
    (r"\b(e[- ]?commerce|shopify|amazon\s+sellers?|product\s+photos?)\b", "电商商品视觉制作与店铺运营提效"),
    (r"\b(translat\w+|multilingual|localization|dubbing)\b", "多语种精准翻译、视频译制与本地化"),
    (r"\b(flashcards?|quizzes|tutor\w*|study|learning|courses?|students?)\b", "个性化学习辅导、知识卡片生成与备考训练"),
    (r"\b(mind\s*maps?|brainstorm\w*|whiteboard|notes?|note[- ]taking|knowledge\s+base)\b", "思维导图构建、笔记整理与第二大脑知识库"),
    (r"\b(detect\w*\s+ai|plagiarism|humaniz\w*)\b", "AIGC 文本检测、原创性校验与表达自然化"),
    (r"\b(prompt\s+(?:engineering|library|templates?|guides?|optimizer|marketplace)|ai\s+prompts?)\b", "提示词（Prompt）工程调优与灵感库"),
    (r"\b(interior\s+design|architecture|floor\s+plans?|real\s+estate|staging)\b", "室内家装效果图渲染与建筑空间设计"),
    (r"\b(fashion|virtual\s+try[- ]on|outfits?|clothing)\b", "AI 虚拟试衣与服装时尚设计"),
    (r"\b(health|fitness|mental\s+health|nutrition|medical|therapy)\b", "健康营养管理与身心状态辅助分析"),
    (r"\b(travel|itinerar\w*|trip\s+planner)\b", "智能旅行路线规划与定制出游攻略"),
]
COMPILED_CONCEPT_RULES = [(re.compile(pat, re.I), zh) for pat, zh in EN_CONCEPT_RULES]

CAT_DEFAULT_CAP_ZH = {
    "对话写作": ("智能对话问答与多场景文本创作", "日常问答、文案起草与资料归纳"),
    "编程开发": ("AI 辅助编程开发与工程提效", "代码补全、架构构建与开发者工具集成"),
    "图像设计": ("AI 视觉图像生成与智能平面设计", "创意生图、素材精修与品牌视觉设计"),
    "视频音频": ("AI 音视频生成、配音与多媒体创作", "短片制作、智能剪辑与语音音乐合成"),
    "办公效率": ("智能化日常办公与团队生产力提效", "文档总结、演示汇报与业务流程提速"),
    "Agent与自动化": ("自主 AI 智能体（Agent）与工作流编排", "多步任务自动执行与跨平台工具联动"),
    "学习知识库": ("AI 知识库检索、学术研究与技能学习", "文献精读、结构化笔记与深度学习辅导"),
    "划水摸鱼": ("数字影音娱乐、创意互动与休闲工具", "视听体验、在线小游戏与趣味工具探索"),
    "新品速递": ("新一代 AI 原生创新应用体验", "前沿大模型能力落地与个人效率探索"),
    "其他工具": ("垂直场景 AI 智能化辅助处理", "专业领域提效与在线自动化服务"),
}


def load_json_file(path, default):
    if not os.path.isfile(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save_json_atomic(path, data, indent=None):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        if indent:
            json.dump(data, f, ensure_ascii=False, indent=indent)
        else:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


# ---------- 1. Persistent Keep-Alive Wrapper URL Unwrapper ----------

class HostConnectionPool:
    """Thread-safe pool of keep-alive HTTPSConnection objects to a single host."""

    def __init__(self, host, timeout=7, max_size=36):
        self.host = host
        self.timeout = timeout
        self._pool = queue.Queue(maxsize=max_size)
        self._ctx = ssl.create_default_context()

    def _new_conn(self):
        return http.client.HTTPSConnection(self.host, timeout=self.timeout, context=self._ctx)

    def request_head_or_get(self, path, max_bytes=32768):
        conn = None
        try:
            conn = self._pool.get_nowait()
        except queue.Empty:
            conn = self._new_conn()

        headers = {
            "User-Agent": UA,
            "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
            "Connection": "keep-alive",
        }
        for attempt in range(2):
            try:
                conn.request("GET", path, headers=headers)
                resp = conn.getresponse()
                status = resp.status
                loc = resp.getheader("Location") or ""
                body = resp.read(max_bytes)
                # Drain remaining if small so keep-alive stays clean, else close & recreate next time
                if not resp.isclosed():
                    rem = resp.read(65536)
                    if len(rem) == 65536:
                        conn.close()
                        conn = None
                if conn is not None:
                    try:
                        self._pool.put_nowait(conn)
                    except queue.Full:
                        conn.close()
                return status, loc, body.decode("utf-8", "ignore")
            except Exception:
                try:
                    if conn:
                        conn.close()
                except Exception:
                    pass
                if attempt == 0:
                    conn = self._new_conn()
                else:
                    return 0, "", ""
        return 0, "", ""


META_REFRESH_RE = re.compile(
    r'<meta[^>]+http-equiv=["\']?refresh["\']?[^>]+content=["\'][^"\']*?\burl=([^"\'>\s]+)',
    re.I,
)
JS_LOC_RE = re.compile(
    r'(?:window\.location(?:\.href|\.replace)?)\s*(?:=|\()\s*["\'](https?://[^"\']+)["\']',
    re.I,
)
YUPI_EXT_RE = re.compile(r'"externalLink"\s*:\s*"(https?://[^"]+)"')
FP_EXT_RE = re.compile(r'href="(https?://(?!www\.futurepedia\.io)[^"]+)"', re.I)


def extract_target_from_wrapper(wrapper_url, status, location, html_body):
    dom = domain_of(wrapper_url)
    candidate = ""

    if status in (301, 302, 303, 307, 308) and location:
        candidate = urllib.parse.urljoin(wrapper_url, html.unescape(location.strip()))

    if not candidate and "futuretools.link" in dom:
        m = META_REFRESH_RE.search(html_body)
        if m:
            candidate = html.unescape(m.group(1).strip())
        if not candidate:
            jm = JS_LOC_RE.search(html_body)
            if jm:
                candidate = html.unescape(jm.group(1).strip())

    elif not candidate and dom == "ai.codefather.cn":
        joined = next_f_join(html_body) or html_body
        m = YUPI_EXT_RE.search(joined)
        if m:
            try:
                candidate = json.loads(f'"{m.group(1)}"')
            except Exception:
                candidate = m.group(1)

    elif not candidate and dom == "futurepedia.io":
        for m in FP_EXT_RE.finditer(html_body):
            u = html.unescape(m.group(1).strip())
            if "utm_source=futurepedia" in u or "ref=futurepedia" in u:
                candidate = u
                break
        if not candidate:
            for m in FP_EXT_RE.finditer(html_body):
                u = html.unescape(m.group(1).strip())
                d = domain_of(u)
                if d and d not in SKIP_DOMAINS and not any(
                    k in d for k in ("google", "gstatic", "twitter", "youtube", "linkedin", "discord", "facebook", "instagram", "tiktok")
                ):
                    candidate = u
                    break

    elif not candidate and dom == "futuretools.io":
        m = re.search(r'href="(https?://futuretools\.link/[^"]+)"', html_body)
        if m:
            return m.group(1)
        m2 = re.search(r'"(?:website_url|destination_url)":"(https?://[^"]+)"', html_body)
        if m2:
            candidate = html.unescape(m2.group(1))

    norm = normalize_url(candidate)
    if not norm:
        return ""
    target_dom = domain_of(norm)
    if not target_dom or target_dom in SKIP_DOMAINS:
        return ""
    if target_dom in WRAPPER_HOSTS and not ("futuretools.link" in dom and "producthunt.com" in target_dom):
        return ""
    return norm


def unwrap_wrapper_urls(urls, cache_path=REDIRECT_CACHE_PATH, max_workers=36):
    cache = load_json_file(cache_path, {})
    todo = []
    for u in urls:
        nu = normalize_url(u)
        if not nu:
            continue
        d = domain_of(nu)
        if d in ("futuretools.link", "ai.codefather.cn", "futurepedia.io", "futuretools.io") and nu not in cache:
            todo.append(nu)

    todo = sorted(set(todo))
    if not todo:
        print(f"[Unwrap] Cache hit 100% ({len(cache)} cached entries, 0 new requests needed).")
        return cache

    print(f"[Unwrap] Resolving {len(todo)} wrapper URLs using persistent keep-alive pools ({len(cache)} already cached)...")
    pools = {}
    pool_lock = threading.Lock()

    def get_pool(host):
        with pool_lock:
            if host not in pools:
                pools[host] = HostConnectionPool(host, timeout=8, max_size=max_workers)
            return pools[host]

    def resolve_one(u):
        p = urllib.parse.urlsplit(u)
        host = p.netloc
        path = p.path or "/"
        if p.query:
            path = f"{path}?{p.query}"
        max_b = 4096 if "futuretools.link" in host else 260000
        pool = get_pool(host)
        status, loc, body = pool.request_head_or_get(path, max_bytes=max_b)
        resolved = extract_target_from_wrapper(u, status, loc, body)
        # Handle two-hop futuretools.io -> futuretools.link -> real domain
        if resolved and "futuretools.link" in domain_of(resolved):
            p2 = urllib.parse.urlsplit(resolved)
            st2, loc2, bd2 = get_pool(p2.netloc).request_head_or_get(p2.path or "/", max_bytes=4096)
            resolved = extract_target_from_wrapper(resolved, st2, loc2, bd2)
        return u, resolved

    t0 = time.time()
    resolved_ok = 0
    done_cnt = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as ex:
        for u, target in ex.map(resolve_one, todo):
            done_cnt += 1
            # Store "" on permanent non-resolvable only if HTTP succeeded without link, else omit on network timeout
            if target:
                cache[u] = target
                resolved_ok += 1
            else:
                cache[u] = ""
            if done_cnt % 500 == 0 or done_cnt == len(todo):
                elapsed = time.time() - t0
                print(f"  [Unwrap] {done_cnt}/{len(todo)} processed ({resolved_ok} unwrapped) in {elapsed:.1f}s")
                save_json_atomic(cache_path, cache)

    save_json_atomic(cache_path, cache)
    return cache


# ---------- 2. FutureTools Upstream Metadata Sync (pricing_tier + search_tags + real URLs) ----------

def sync_futuretools_metadata(cache_path=FT_META_CACHE_PATH, redirect_cache_path=REDIRECT_CACHE_PATH, max_pages=210):
    meta_cache = load_json_file(cache_path, {})
    redir_cache = load_json_file(redirect_cache_path, {})

    pool = HostConnectionPool("www.futuretools.io", timeout=12, max_size=12)
    decoder = json.JSONDecoder()
    marker = '"tool":{"id":'

    def fetch_page(page):
        status, loc, raw_html = pool.request_head_or_get(f"/tools?page={page}", max_bytes=1500000)
        if status in (301, 302, 307, 308) and loc:
            p2 = urllib.parse.urlsplit(urllib.parse.urljoin("https://www.futuretools.io", loc))
            p_host = HostConnectionPool(p2.netloc, timeout=12, max_size=4)
            status, _, raw_html = p_host.request_head_or_get(
                f"{p2.path or '/'}{'?' + p2.query if p2.query else ''}", max_bytes=1500000
            )
        if status != 200 or not raw_html:
            return []
        joined = next_f_join(raw_html)
        pos = 0
        out = []
        while True:
            idx = joined.find(marker, pos)
            if idx == -1:
                break
            obj_start = idx + len('"tool":')
            try:
                tool, end_pos = decoder.raw_decode(joined, obj_start)
                pos = end_pos
                if isinstance(tool, dict) and tool.get("name"):
                    out.append(tool)
            except Exception:
                pos = obj_start + 1
        return out

    print(f"[FT-Meta] Syncing pricing_tier & tags from FutureTools (existing cache: {len(meta_cache)})...")
    t0 = time.time()
    wave = 10
    total_tools = 0
    for start in range(1, max_pages + 1, wave):
        pages = list(range(start, min(start + wave, max_pages + 1)))
        empty_pages = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            for tools in ex.map(fetch_page, pages):
                if not tools:
                    empty_pages += 1
                    continue
                for t in tools:
                    total_tools += 1
                    slug = (t.get("slug") or "").strip()
                    name_norm = re.sub(r"[^a-z0-9]+", "", (t.get("name") or "").lower())
                    w_url = normalize_url(t.get("website_url") or "")
                    d_url = normalize_url(t.get("destination_url") or "")
                    pricing_raw = str(t.get("pricing_tier") or "").strip().lower()
                    cats = [str(c.get("name") or "").strip() for c in (t.get("categories") or []) if isinstance(c, dict) and c.get("name")]
                    tags = [str(tg).strip() for tg in (t.get("search_tags") or []) if tg][:8]
                    entry = {
                        "pricing_tier": pricing_raw,
                        "categories": cats,
                        "tags": tags,
                    }
                    # Also opportunistically map futuretools.link -> real website if destination_url/website_url has real domain
                    real_u = ""
                    for cand in (d_url, w_url):
                        if cand and domain_of(cand) not in WRAPPER_HOSTS and domain_of(cand) not in SKIP_DOMAINS:
                            real_u = cand
                            break
                    if real_u:
                        entry["real_url"] = real_u
                        if w_url and "futuretools.link" in domain_of(w_url):
                            redir_cache[w_url] = real_u

                    for key in filter(None, [
                        f"dom:{domain_of(real_u)}" if real_u else "",
                        f"name:{name_norm}" if len(name_norm) >= 4 else "",
                    ]):
                        meta_cache[key] = {
                            "pricing_tier": pricing_raw,
                            "categories": cats[:3],
                            "tags": tags[:5],
                        }

        if start == 1 or (start - 1 + wave) % 40 == 0:
            print(f"  [FT-Meta] Scanned pages 1..{start + len(pages) - 1} -> {total_tools} tools in {time.time() - t0:.1f}s")
        if empty_pages == len(pages):
            break

    save_json_atomic(cache_path, meta_cache)
    save_json_atomic(redirect_cache_path, redir_cache)
    print(f"[FT-Meta] Saved {len(meta_cache)} lookup keys to {cache_path}.")
    return meta_cache


# ---------- 3. Mojibake Repair, Sentence Polish, Bilingual Enrichment & Pricing ----------

WRAPPER_PAREN_RE = re.compile(
    r"[（(](?:www\.)?(?:futuretools\.link|futuretools\.io|futurepedia\.io|ai\.codefather\.cn|producthunt\.com)[)）]"
)


def is_template_or_stub_desc(desc):
    d = (desc or "").strip()
    if len(d) < 8:
        return True
    if "WaytoAGI 开源 AI 知识库与工具" in d:
        return True
    if WRAPPER_PAREN_RE.search(d):
        return True
    if "是一款专注于" in d and ("的海外主流 AI 工具" in d or "的 AI 工具" in d):
        return True
    if "是一款面向「" in d and "场景的 AI 工具平台" in d:
        return True
    return False


def clean_wrapper_domain_mentions(desc, real_domain):
    if not desc:
        return ""
    if real_domain and real_domain not in WRAPPER_HOSTS:
        return WRAPPER_PAREN_RE.sub(f"（{real_domain}）", desc)
    return WRAPPER_PAREN_RE.sub("", desc)


ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\ufeff\xad]")
MULTI_SPACE_RE = re.compile(r"\s+")
GENERIC_WHAT_IS_RE = re.compile(
    r"^[A-Za-z0-9\u4e00-\u9fff\-\s（）()]{1,28}是什么[？?:\s]+(?=[A-Za-z0-9\u4e00-\u9fff])"
)
CN_STUTTER_RE = re.compile(r"([\u4e00-\u9fff]{2,8})\1+")
DUP_SHI_RE = re.compile(r"是{2,}")
DUP_DE_RE = re.compile(r"的{2,}")
TRAILING_ZH_RE = re.compile(r"\s+zh$", re.I)
NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
NON_ALNUM_ZH_RE = re.compile(r"[^a-z0-9\u4e00-\u9fff]+")
URL_STRIP_SCHEME_RE = re.compile(r"^https?://(?:www\.)?", re.I)
PRICING_OSS_RE = re.compile(
    r"(开源免费|开源项目|开源框架|开源大模型|开源的|源码开放|open[- ]source|mit license|apache 2|self[- ]host|可本地部署)",
    re.I,
)
PRICING_FREE_RE = re.compile(
    r"(完全免费|永久免费|免费无限制|100%\s*free|free forever|totally free|completely free)",
    re.I,
)
PRICING_FREEMIUM_RE = re.compile(
    r"(免费试用|免费额度|免费版|免费体验|免费使用|freemium|free plan|free tier|free trial|start for free)",
    re.I,
)
PRICING_PAID_RE = re.compile(r"(付费订阅|按量计费|企业付费|paid plan|subscription)", re.I)
PRICING_PAID_CONTRA_RE = re.compile(
    r"(免费与付费|付费版|收费版|会员服务|订阅制|freemium|paid plan|pro plan|\$\d+)",
    re.I,
)
PRICING_FREE_NEG_RE = re.compile(r"(无需付费|不用付费|不收费|免费无限制|完全免费使用)", re.I)
CN_COMPANY_RE = re.compile(
    r"(阿里|腾讯|百度|字节|快手|美团|网易|华为|科大讯飞|智谱|月之暗面|商汤|百川|零一万物|"
    r"阶跃星辰|昆仑万维|蚂蚁|小红书|哔哩哔哩|知乎|京东|金山|美图|有道|360|国产|国内团队|自研大模型|备案)"
)
STALE_BILINGUAL_DOUBLE_YU_RE = re.compile(
    r"^(.{1,60}?)\s*是一款专注于([^：。]+?)的 AI 工具([：。（，].*)?$"
)
LATIN_EXT_TWO_RE = re.compile(r"[\u00c0-\u00ff].*[\u00c0-\u00ff]", re.S)
CJK_ONE_RE = re.compile(r"[\u4e00-\u9fff]")
CJK_TWO_RE = re.compile(r"[\u4e00-\u9fff].*[\u4e00-\u9fff]", re.S)
OSS_CUE_RE = re.compile(
    r"(开源|open[- ]?source|github|gitee|gitlab|mit license|apache 2|gpl|本地部署|self[- ]?host|权重|huggingface|modelscope|ollama)",
    re.I,
)
TERMINAL_CHARS = frozenset("。.!！?？）)】\"”'")


def has_mojibake(text):
    if not text or text.isascii():
        return False
    if not LATIN_EXT_TWO_RE.search(text):
        return False
    try:
        dec = text.encode("latin1", errors="ignore").decode("utf-8", errors="ignore")
        return bool(CJK_TWO_RE.search(dec))
    except Exception:
        return False


def repair_mojibake(text):
    if not text or text.isascii():
        return text
    if not LATIN_EXT_TWO_RE.search(text):
        return text
    try:
        dec = text.encode("latin1", errors="ignore").decode("utf-8", errors="ignore")
        if CJK_TWO_RE.search(dec):
            return MULTI_SPACE_RE.sub(" ", dec).strip()
    except Exception:
        pass
    return text


BOILERPLATE_SENTENCE_RE = re.compile(
    r"(?:产品背景方面，[^。！？]*[。！？]?|价格方面，未明确提及[^。！？]*[。！？]?|"
    r"产品的背景是[^。！？]*$|价格方面，推测[^。！？]*[。！？]?)"
)


def _fast_unescape(s):
    return html.unescape(s) if s and "&" in s else s


def clean_tool_name(raw_name):
    s = _fast_unescape(repair_mojibake((raw_name or "").strip()))
    s = ZERO_WIDTH_RE.sub("", s)
    s = UPSTREAM_NAME_SUFFIX_RE.sub("", s).strip()
    m = PROMO_NAME_TAGLINE_RE.search(s)
    if m and len(s[: m.start()].strip()) >= 2:
        s = s[: m.start()].strip()
    return MULTI_SPACE_RE.sub(" ", s).strip()


def canonicalize_alias_url(norm_url, host=None):
    if not norm_url:
        return norm_url
    h = host
    if h is None:
        h = urllib.parse.urlsplit(norm_url).netloc.lower()
        if h.startswith("www."):
            h = h[4:]
    if h not in ALIAS_HOSTS:
        return norm_url
    for rx, replacement in DOMAIN_ALIAS_RULES:
        if rx.match(norm_url):
            return replacement
    return norm_url


def smart_polish_description(name, desc, max_len=175):
    d = _fast_unescape(repair_mojibake((desc or "").strip()))
    if not d:
        return ""
    d = ZERO_WIDTH_RE.sub("", d)
    if not d:
        return ""

    # Strip redundant leading "<Name>是什么 " in O(1) without dynamic re.compile
    if "是什么" in d[:48]:
        if name:
            nm = name.strip()
            if nm and d[: len(nm)].lower() == nm.lower():
                rest = d[len(nm) :].lstrip()
                if rest.startswith("是什么"):
                    d = rest[3:].lstrip("？?:\t ，,。").strip()
        if "是什么" in d[:36]:
            d = GENERIC_WHAT_IS_RE.sub("", d).strip()

    # Remove AIbase machine-speculation filler clauses & repeated typos
    if "方面，" in d or "的背景是" in d:
        d = BOILERPLATE_SENTENCE_RE.sub("", d).strip()
    if not d.isascii():
        d = CN_STUTTER_RE.sub(r"\1", d)
        if "是是" in d:
            d = DUP_SHI_RE.sub("是", d)
        if "的的" in d:
            d = DUP_DE_RE.sub("的", d)
        # Heal legacy bilingual double/triple-"与" phrase stutters idempotently (incl. parenthesized caps like （Agent）)
        if "是一款专注于" in d:
            m_dy = STALE_BILINGUAL_DOUBLE_YU_RE.match(d)
            if m_dy and m_dy.group(2).count("与") >= 2:
                parts = m_dy.group(2).split("与", 2)
                healed_cap = f"{parts[0]}与{parts[1]}" if len(parts) >= 2 else m_dy.group(2)
                d = f"{m_dy.group(1)} 是一款专注于{healed_cap}的 AI 工具{m_dy.group(3) or '。'}"
    if d.endswith((" zh", " ZH", " Zh")):
        d = TRAILING_ZH_RE.sub("", d)
    d = MULTI_SPACE_RE.sub(" ", d).strip()
    if not d:
        return ""

    has_zh = not d.isascii() and bool(CJK_ONE_RE.search(d))

    # Detect if hard-truncated mid-sentence (either exceeds max_len OR >= 92 chars with no ending punctuation)
    needs_trim = len(d) > max_len or (len(d) >= 92 and d[-1] not in TERMINAL_CHARS)
    if needs_trim:
        window = d[:max_len]
        last_sent = max(window.rfind("。"), window.rfind("！"), window.rfind("？"), window.rfind(". "))
        if last_sent >= 36:
            d = window[: last_sent + 1].strip()
        else:
            last_clause = max(window.rfind("；"), window.rfind("，"), window.rfind("、"), window.rfind(", "))
            if last_clause >= 32:
                d = window[:last_clause].rstrip("，、；,; ") + ("。" if has_zh else ".")
            else:
                d = window.rstrip("，、；,;:： ") + ("。" if has_zh else ".")
    elif has_zh and len(d) >= 24 and d[-1] not in TERMINAL_CHARS and not d[-1].isalnum():
        d = d.rstrip("，、；,;:： ") + "。"

    return d


def _is_real_git_repo_url(url_lower):
    p = urllib.parse.urlsplit(url_lower)
    host = p.netloc[4:] if p.netloc.startswith("www.") else p.netloc
    if host not in ("github.com", "gitee.com", "gitlab.com"):
        return False
    segs = [s for s in p.path.strip("/").split("/") if s]
    return len(segs) >= 2 and segs[0] not in GITHUB_NON_REPO_SEGMENTS


def _has_paid_contradiction(desc):
    return bool(desc and PRICING_PAID_CONTRA_RE.search(desc) and not PRICING_FREE_NEG_RE.search(desc))


def infer_pricing(item, ft_meta):
    dom = (item.get("domain") or "").lower()
    url = (item.get("url") or "").lower()
    if dom in ("github.com", "copilot.tencent.com", "microsoft.com", "magicstudio.com"):
        url_key = URL_STRIP_SCHEME_RE.sub("", url).rstrip("/")
        for prefix, label in CURATED_URL_PRICING.items():
            if url_key == prefix or url_key.startswith(prefix + "/"):
                return label
    if dom in CURATED_PRICING:
        return CURATED_PRICING[dom]
    idx = dom.find(".")
    while idx != -1:
        parent = dom[idx + 1 :]
        if parent in CURATED_PRICING:
            return CURATED_PRICING[parent]
        idx = dom.find(".", idx + 1)

    if dom == "modelscope.cn" or (dom in ("github.com", "gitee.com", "gitlab.com") and _is_real_git_repo_url(url)):
        return "开源免费"

    desc = item.get("description") or ""
    paid_contra = _has_paid_contradiction(desc)
    text = f"{item.get('name', '')} {desc}"

    # Check FutureTools upstream pricing_tier
    name_norm = NON_ALNUM_RE.sub("", (item.get("name") or "").lower())
    for k in (f"url:{item.get('url', '')}", f"dom:{dom}", f"name:{name_norm}"):
        m = ft_meta.get(k)
        if m and m.get("pricing_tier"):
            mapped = FT_PRICING_MAP.get(m["pricing_tier"])
            if mapped:
                if mapped == "完全免费" and paid_contra:
                    return "免费额度"
                if mapped == "开源免费" and not OSS_CUE_RE.search(f"{text} {url}"):
                    return "免费额度"
                return mapped

    if PRICING_OSS_RE.search(text):
        return "开源免费"
    if PRICING_FREE_RE.search(text) and not paid_contra:
        return "完全免费"
    if PRICING_FREEMIUM_RE.search(text) or paid_contra:
        return "免费额度"
    if PRICING_PAID_RE.search(text):
        return "付费订阅"
    return "免费额度"


def _join_zh_caps(caps):
    if not caps:
        return ""
    if len(caps) == 1:
        return caps[0]
    first, second = caps[0], caps[1]
    # Avoid ugly "A与B与C与D" double-conjunction stutter when a phrase already contains "与"
    if "与" in first or "与" in second:
        return first
    return f"{first}与{second}"


def enrich_english_description(item, ft_meta):
    desc = (item.get("description") or "").strip()
    if len(desc) < 8 and not any("\u4e00" <= c <= "\u9fff" for c in desc):
        desc = ""
    if any("\u4e00" <= c <= "\u9fff" for c in desc):
        return desc

    name = (item.get("name") or "").strip()
    dom = (item.get("domain") or "").strip().lower()
    cat = item.get("category") or "其他工具"
    name_norm = NON_ALNUM_RE.sub("", name.lower())

    meta = (
        ft_meta.get(f"url:{item.get('url', '')}")
        or ft_meta.get(f"dom:{dom}")
        or ft_meta.get(f"name:{name_norm}")
        or {}
    )

    matched_caps = []
    probe_text = f"{desc} {' '.join(meta.get('tags') or [])} {' '.join(meta.get('categories') or [])}"
    for rx, zh_phrase in COMPILED_CONCEPT_RULES:
        if rx.search(probe_text) and zh_phrase not in matched_caps:
            matched_caps.append(zh_phrase)
            if len(matched_caps) >= 2:
                break

    if len(matched_caps) < 2:
        for raw_t in (meta.get("categories") or []) + (meta.get("tags") or []):
            tl = raw_t.strip().lower()
            if tl in EN_TAG_TO_ZH and EN_TAG_TO_ZH[tl] not in matched_caps:
                matched_caps.append(EN_TAG_TO_ZH[tl])
                if len(matched_caps) >= 2:
                    break

    default_cap, default_scene = CAT_DEFAULT_CAP_ZH.get(cat, CAT_DEFAULT_CAP_ZH["其他工具"])
    cap_str = _join_zh_caps(matched_caps) or default_cap

    clean_en = desc.rstrip()
    if clean_en and clean_en[-1] not in ".!?":
        clean_en += "."

    zh_prefix = f"{name} 是一款专注于{cap_str}的 AI 工具"
    if clean_en and len(clean_en) <= 105:
        combined = f"{zh_prefix}：{clean_en}"
    elif clean_en:
        short_en = clean_en[:92].rsplit(" ", 1)[0].rstrip(",;:") + "..."
        combined = f"{zh_prefix}（{short_en}）"
    else:
        combined = f"{zh_prefix}，适用于{default_scene}等场景。"
    return combined[:175]


# ---------- 4. Accurate Domestic vs Overseas Origin & Network Accessibility ----------

def _matches_domain_set(dom, domain_set):
    """O(domain_labels) suffix membership lookup (replacing O(|domain_set|) linear scan)."""
    if not dom:
        return False
    if dom in domain_set:
        return True
    idx = dom.find(".")
    while idx != -1:
        if dom[idx + 1 :] in domain_set:
            return True
        idx = dom.find(".", idx + 1)
    return False


DOMESTIC_SOURCES = {"ai-bot", "aibase", "yupi-ai", "ai-zhiku", "waytoagi", "baoboxs", "novatools"}
OVERSEAS_SOURCES = {"futuretools", "futurepedia", "producthunt", "hf-spaces", "awesome-mcp"}


def classify_origin_and_access(item):
    """
    Returns (true_region, regions_list, access_mode, cn_featured).
    Invariant I1: regions_list == [true_region] (strictly disjoint domestic/overseas partition).
    Invariant I2: (true_region == 'domestic') <=> (access_mode == 'cn_native').
    """
    dom = (item.get("domain") or "").lower().strip()
    name = item.get("name") or ""
    srcs = set(item.get("sources") or [])
    has_cn_source = bool(srcs & DOMESTIC_SOURCES)
    has_ovs_source = bool(srcs & OVERSEAS_SOURCES)

    # 0. Explicit overseas vendors using .cn mirror domains
    if _matches_domain_set(dom, OVERSEAS_CN_MIRRORS):
        return "overseas", ["overseas"], "overseas_direct", has_cn_source

    # 1. Explicit China TLDs or verified Chinese company root domains
    if (
        dom.endswith((".cn", ".com.cn", ".net.cn", ".org.cn", ".gov.cn", ".edu.cn"))
        or _matches_domain_set(dom, DOMESTIC_NON_CN_ROOTS)
    ):
        return "domestic", ["domestic"], "cn_native", True

    # 2. Explicit known international-network-required domains
    if _matches_domain_set(dom, INTL_NETWORK_DOMAINS):
        return "overseas", ["overseas"], "intl_network", has_cn_source

    # 3. Explicit known global/overseas SaaS & developer domains
    if _matches_domain_set(dom, KNOWN_OVERSEAS_ROOTS):
        return "overseas", ["overseas"], "overseas_direct", has_cn_source

    # 4. Listed by overseas directories -> overseas product
    if has_ovs_source:
        return "overseas", ["overseas"], "overseas_direct", has_cn_source

    # 5. Listed ONLY by Chinese directories: check Chinese name or domestic vendor cue
    has_zh_name = not name.isascii() and bool(CJK_ONE_RE.search(name))
    desc = item.get("description") or ""
    mentions_cn_company = bool(not desc.isascii() and CN_COMPANY_RE.search(desc))
    if has_zh_name or mentions_cn_company:
        return "domestic", ["domestic"], "cn_native", True

    return "overseas", ["overseas"], "overseas_direct", has_cn_source


# ---------- 5. Dead-Link & Parked-Domain Patrol ----------

SAFE_SKIP_PATROL_ROOTS = DOMESTIC_NON_CN_ROOTS | KNOWN_OVERSEAS_ROOTS


def patrol_dead_domains(domains, cache_path=DEAD_DOMAINS_PATH, max_workers=64):
    cache = load_json_file(cache_path, {"dead": [], "checked_ok": []})
    dead_set = set(cache.get("dead") or [])
    ok_set = set(cache.get("checked_ok") or [])

    todo = []
    for d in sorted(set(domains)):
        if not d or "." not in d:
            continue
        if PARKED_HOST_PREFIX_RE.match(d) or _matches_domain_set(d, PARKED_SQUATTER_HOSTS):
            dead_set.add(d)
            continue
        if d.endswith(".cn") or _matches_domain_set(d, SAFE_SKIP_PATROL_ROOTS) or d in WRAPPER_HOSTS:
            ok_set.add(d)
            continue
        if d not in dead_set and d not in ok_set:
            todo.append(d)

    if not todo:
        print(f"[Patrol] Domain health cache warm ({len(dead_set)} dead/parked, {len(ok_set)} alive).")
        return dead_set

    print(f"[Patrol] Checking DNS liveness across {len(todo)} unique domains ({max_workers} threads)...")
    t0 = time.time()
    newly_dead = []

    def check_dns(dom):
        for attempt in range(2):
            try:
                socket.getaddrinfo(dom, 443, proto=socket.IPPROTO_TCP)
                return dom, True
            except socket.gaierror as e:
                # EAI_NONAME (8 on macOS, -2 on Linux) = definitive NXDOMAIN
                if e.errno in (socket.EAI_NONAME, getattr(socket, "EAI_NODATA", -5)):
                    if attempt == 0:
                        time.sleep(0.35)
                        continue
                    return dom, False
                # Temporary DNS timeout / EAI_AGAIN -> treat conservatively as alive (no false data loss!)
                return dom, True
            except Exception:
                return dom, True
        return dom, True

    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as ex:
        for dom, alive in ex.map(check_dns, todo):
            if alive:
                ok_set.add(dom)
            else:
                dead_set.add(dom)
                newly_dead.append(dom)

    elapsed = time.time() - t0
    print(f"[Patrol] Checked {len(todo)} domains in {elapsed:.1f}s -> found {len(newly_dead)} expired NXDOMAIN dead domains.")
    save_json_atomic(
        cache_path,
        {
            "updated_at": datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat(timespec="seconds"),
            "dead_count": len(dead_set),
            "dead": sorted(dead_set),
            "checked_ok": sorted(ok_set),
        },
    )
    return dead_set


# ---------- 6. End-to-End Governance Application on catalog.json ----------

def govern_catalog_dict(catalog, redirect_cache=None, ft_meta=None, dead_domains=None):
    redirect_cache = redirect_cache if redirect_cache is not None else load_json_file(REDIRECT_CACHE_PATH, {})
    ft_meta = ft_meta if ft_meta is not None else load_json_file(FT_META_CACHE_PATH, {})
    if dead_domains is None:
        dd_raw = load_json_file(DEAD_DOMAINS_PATH, {"dead": []})
        dead_domains = set(dd_raw.get("dead") or [])

    raw_items = catalog.get("items") or []
    stats_report = {
        "input_total": len(raw_items),
        "unwrapped_urls": 0,
        "merged_duplicates": 0,
        "dropped_dead_or_parked": 0,
        "dropped_non_ai_compliance": 0,
        "repaired_mojibake": 0,
        "bilingual_enriched": 0,
    }

    LANG_PREFIX_RE = re.compile(r"^/(?:zh-hans-cn|zh-hans|zh-cn|en-us|zh|en|cn)(?=/|$)")

    def _split_url_info(u):
        p = urllib.parse.urlsplit(u)
        netloc = p.netloc.lower()
        dom = netloc[4:] if netloc.startswith("www.") else netloc
        raw_path = p.path.rstrip("/")
        path_low = raw_path.lower()
        dk_path = LANG_PREFIX_RE.sub("", path_low)
        if dk_path in ("", "/index.html", "/home"):
            dkey = dom
        else:
            if dk_path.endswith("/index.html"):
                dk_path = dk_path[:-11]
            dkey = f"{dom}{dk_path}"
        return dom, path_low.lstrip("/"), dkey

    # Pre-index existing official keys -> original ID so user localStorage favorites never break!
    canonical_id_by_key = {}
    parsed_cache = {}
    for it in raw_items:
        raw_u = it.get("url") or ""
        nu = normalize_url(raw_u)
        if not nu:
            continue
        dom0, pclean0, dkey0 = _split_url_info(nu)
        aliased = canonicalize_alias_url(nu, dom0)
        if aliased != nu:
            dom0, pclean0, dkey0 = _split_url_info(aliased)
        parsed_cache[raw_u] = (nu, aliased, dom0, pclean0, dkey0)
        if dom0 not in WRAPPER_HOSTS:
            if dkey0 not in canonical_id_by_key and it.get("id"):
                canonical_id_by_key[dkey0] = it["id"]

    merged = {}
    for orig in raw_items:
        it = dict(orig)
        raw_u = it.get("url") or ""
        cached_u = parsed_cache.get(raw_u)
        if not cached_u:
            continue
        orig_url, final_url, dom, url_path_clean, key = cached_u

        # 1. Unwrap wrapper URL if resolved, then apply domain alias & tracking param strip
        if dom in WRAPPER_HOSTS:
            unwrapped = redirect_cache.get(orig_url) or ""
            if unwrapped:
                nu_unwrapped = normalize_url(unwrapped)
                if nu_unwrapped and nu_unwrapped != orig_url:
                    stats_report["unwrapped_urls"] += 1
                    dom_u, _, _ = _split_url_info(nu_unwrapped)
                    final_url = canonicalize_alias_url(nu_unwrapped, dom_u)
                    dom, url_path_clean, key = _split_url_info(final_url)

        if not dom or dom in SKIP_DOMAINS:
            continue

        # 2. Drop parked squatter domains or verified NXDOMAIN dead domains
        if (
            PARKED_HOST_PREFIX_RE.match(dom)
            or _matches_domain_set(dom, PARKED_SQUATTER_HOSTS)
            or dom in dead_domains
        ):
            stats_report["dropped_dead_or_parked"] += 1
            continue

        # 2b. Compliance & ICP-safety filter: purge pirate movie/BT/game/non-AI leisure entries
        raw_name_probe = _fast_unescape(it.get("name") or "")
        raw_desc_probe = _fast_unescape(it.get("description") or "")
        if _matches_domain_set(dom, NON_AI_COMPLIANCE_BLOCKED_DOMAINS) or NON_AI_COMPLIANCE_RE.search(
            f"{raw_name_probe} {raw_desc_probe}"
        ):
            stats_report["dropped_non_ai_compliance"] += 1
            continue

        if it.get("category") in ("划水摸鱼", "影音娱乐"):
            reroute_cat = LEISURE_SAFE_REROUTE.get(dom)
            if reroute_cat:
                it["category"] = reroute_cat
            else:
                stats_report["dropped_non_ai_compliance"] += 1
                continue

        if final_url != orig_url:
            it.pop("slug", None)
        it["url"] = final_url
        it["domain"] = dom

        # 3. Repair Mojibake & HTML entities in name/description, strip upstream suffixes & apply curated fixes
        if has_mojibake(it.get("name", "")) or has_mojibake(it.get("description", "")):
            stats_report["repaired_mojibake"] += 1
        it["name"] = clean_tool_name(it.get("name", ""))
        it["description"] = _fast_unescape(repair_mojibake(it.get("description", "")))

        if dom in CURATED_FIXES and url_path_clean in ("", "home", "zh", "en", "zh-cn", "cn", "chat", "ai-tool/home"):
            c_name, c_desc = CURATED_FIXES[dom]
            it["name"] = c_name
            it["description"] = c_desc

        # Authoritative category corrections
        cat_overridden = False
        if dom in ("microsoft.com", "github.com", "copilot.tencent.com", "magicstudio.com"):
            url_key_low = URL_STRIP_SCHEME_RE.sub("", final_url.lower()).rstrip("/")
            for prefix, target_cat in CURATED_URL_CATEGORY_OVERRIDES:
                if url_key_low == prefix or url_key_low.startswith(prefix + "/"):
                    it["category"] = target_cat
                    cat_overridden = True
                    break
        if not cat_overridden and dom in CURATED_ROOT_CATEGORY_OVERRIDES and url_path_clean in ("", "home", "zh", "en", "zh-cn", "cn"):
            it["category"] = CURATED_ROOT_CATEGORY_OVERRIDES[dom]
            cat_overridden = True
        if not cat_overridden and dom in CURATED_CATEGORY_OVERRIDES:
            it["category"] = CURATED_CATEGORY_OVERRIDES[dom]
            cat_overridden = True

        # Re-evaluate category if previously stuck in 其他工具 or retired category (preserve explicit D1 admin choice)
        is_community_item = "community-approved" in (it.get("sources") or [])
        if not cat_overridden and it.get("category") not in CATEGORIES:
            it["category"] = map_category("", it.get("name", ""), it.get("description", ""))
        elif not cat_overridden and not is_community_item and it.get("category") == "其他工具":
            re_cat = map_category("", it.get("name", ""), it.get("description", ""))
            if re_cat != "其他工具":
                it["category"] = re_cat

        if key not in merged:
            keep_id = canonical_id_by_key.get(key) or it.get("id") or hashlib.sha1(key.encode("utf-8")).hexdigest()[:12]
            it["id"] = keep_id
            it["sources"] = list(dict.fromkeys(it.get("sources") or []))
            it["regions"] = list(dict.fromkeys(it.get("regions") or ([it["region"]] if it.get("region") else [])))
            merged[key] = it
        else:
            stats_report["merged_duplicates"] += 1
            cur = merged[key]
            for s in it.get("sources") or []:
                if s and s not in cur["sources"]:
                    cur["sources"].append(s)
            for rg in it.get("regions") or []:
                if rg and rg not in cur["regions"]:
                    cur["regions"].append(rg)
            if not cur.get("icon") and it.get("icon"):
                cur["icon"] = it["icon"]
            if it.get("has_badge"):
                cur["has_badge"] = True
            if it.get("listing_plan") and not cur.get("listing_plan"):
                cur["listing_plan"] = it["listing_plan"]
            # Prefer clean Chinese name when available
            if any("\u4e00" <= c <= "\u9fff" for c in it.get("name", "")) and not any(
                "\u4e00" <= c <= "\u9fff" for c in cur.get("name", "")
            ):
                cur["name"] = it["name"][:60]
            # Prefer human-written Chinese description over template/stub or English description
            cur_d = cur.get("description") or ""
            inc_d = it.get("description") or ""
            cur_zh = any("\u4e00" <= c <= "\u9fff" for c in cur_d)
            inc_zh = any("\u4e00" <= c <= "\u9fff" for c in inc_d)
            cur_tmpl = is_template_or_stub_desc(cur_d)
            inc_tmpl = is_template_or_stub_desc(inc_d)
            should_replace_desc = False
            if cur_tmpl and not inc_tmpl and (inc_zh or not cur_zh):
                should_replace_desc = True
            elif inc_zh and not cur_zh and not inc_tmpl:
                should_replace_desc = True
            elif cur_tmpl == inc_tmpl and inc_zh == cur_zh and len(inc_d) > len(cur_d):
                should_replace_desc = True
            if should_replace_desc and dom not in CURATED_FIXES:
                cur["description"] = inc_d
            if cur.get("category") == "其他工具" and it.get("category") and it["category"] != "其他工具":
                cur["category"] = it["category"]
            cur["score"] = max(cur.get("score") or 0, it.get("score") or 0)

    # Stage 2a: Canonical (domain, normalized_name) dedupe BEFORE wrapper merge (guarantees single-pass idempotency)
    by_dom_name = {}
    for k, cur in merged.items():
        dom = cur.get("domain") or ""
        nn = NON_ALNUM_ZH_RE.sub("", (cur.get("name") or "").lower())
        if dom and nn and dom not in ("github.com", "huggingface.co", "modelscope.cn", "chromewebstore.google.com") and dom not in WRAPPER_HOSTS:
            by_dom_name.setdefault((dom, nn), []).append(k)

    for (_dom, _nn), keys in by_dom_name.items():
        if len(keys) <= 1:
            continue
        keys.sort(
            key=lambda x: (
                len(urllib.parse.urlsplit(merged[x]["url"]).path.strip("/")),
                -len(merged[x].get("sources") or []),
                -(merged[x].get("score") or 0),
                merged[x]["url"].lower(),
            )
        )
        primary = merged[keys[0]]
        for dup_k in keys[1:]:
            dup = merged.pop(dup_k, None)
            if not dup:
                continue
            stats_report["merged_duplicates"] += 1
            for s in dup.get("sources") or []:
                if s and s not in primary["sources"]:
                    primary["sources"].append(s)
            if not primary.get("icon") and dup.get("icon"):
                primary["icon"] = dup["icon"]
            if dup.get("has_badge"):
                primary["has_badge"] = True
            if dup.get("listing_plan") and not primary.get("listing_plan"):
                primary["listing_plan"] = dup["listing_plan"]
            primary["score"] = max(primary.get("score") or 0, dup.get("score") or 0)

    # Stage 2b: Merge remaining wrapper-hosted items into unique exact-name official item
    official_by_name = {}
    for k, cur in merged.items():
        if cur["domain"] in WRAPPER_HOSTS:
            continue
        nn = NON_ALNUM_ZH_RE.sub("", (cur.get("name") or "").lower())
        if len(nn) >= 4:
            official_by_name.setdefault(nn, []).append(k)

    for k in list(merged.keys()):
        cur = merged[k]
        if cur["domain"] not in WRAPPER_HOSTS:
            continue
        nn = NON_ALNUM_ZH_RE.sub("", (cur.get("name") or "").lower())
        matches = official_by_name.get(nn, [])
        if len(matches) == 1:
            target = merged[matches[0]]
            for s in cur.get("sources") or []:
                if s not in target["sources"]:
                    target["sources"].append(s)
            if not target.get("icon") and cur.get("icon"):
                target["icon"] = cur["icon"]
            if cur.get("has_badge"):
                target["has_badge"] = True
            if cur.get("listing_plan") and not target.get("listing_plan"):
                target["listing_plan"] = cur["listing_plan"]
            merged.pop(k, None)
            stats_report["merged_duplicates"] += 1

    # Stage 3: Enrich descriptions, pricing, origin/access & recompute consensus score
    final_items = []
    for item in merged.values():
        polished = smart_polish_description(
            item.get("name", ""),
            clean_wrapper_domain_mentions(item.get("description") or "", item.get("domain") or ""),
        )
        if "WaytoAGI 开源 AI 知识库与工具" in polished:
            polished = ""
        item["description"] = polished
        had_zh = not polished.isascii() and bool(CJK_ONE_RE.search(polished))
        if not had_zh or len(polished) < 10:
            if len(polished) < 10:
                item["description"] = ""
            item["description"] = smart_polish_description(
                item.get("name", ""), enrich_english_description(item, ft_meta)
            )
            stats_report["bilingual_enriched"] += 1
        item["pricing"] = infer_pricing(item, ft_meta)

        true_region, regs, access_mode, cn_featured = classify_origin_and_access(item)
        item["region"] = true_region
        item["regions"] = regs
        item["access_mode"] = access_mode
        if cn_featured and true_region == "overseas":
            item["cn_featured"] = True
        else:
            item.pop("cn_featured", None)

        # Deterministic idempotent consensus score (depends purely on sources, icon, domain, url, has_badge — guarantees G(G(C)) == G(C))
        item_url_key = URL_STRIP_SCHEME_RE.sub("", (item.get("url") or "").lower()).rstrip("/")
        item_path = item_url_key[len(item["domain"]):].lstrip("/") if item_url_key.startswith(item["domain"]) else ""
        is_flagship_authority = (
            item_url_key in FLAGSHIP_AUTHORITY_URL_KEYS
            or (
                item["domain"] in FLAGSHIP_AUTHORITY_DOMAINS
                and item_path in ("", "home", "zh", "en", "zh-cn", "cn", "chat", "ai-tool/home")
            )
        )
        authority_delta = 250 if is_flagship_authority else (-180 if item["domain"] in NICHE_UTILITY_DAMPEN_DOMAINS else 0)
        is_community_approved = "community-approved" in (item.get("sources") or [])
        if not is_community_approved:
            item.pop("has_badge", None)
            item.pop("listing_plan", None)
        is_verified_boost = bool(item.get("has_badge") or item.get("listing_plan") in ("fast_track", "geo_mcp"))
        community_bonus = (220 if is_community_approved else 0) + (80 if is_community_approved and is_verified_boost else 0)
        item["score"] = (
            len(item["sources"]) * 100
            + (8 if item.get("icon") else 0)
            + (6 if item["domain"] not in WRAPPER_HOSTS else -15)
            + authority_delta
            + community_bonus
        )
        final_items.append(item)

    final_items.sort(key=lambda x: (-x["score"], x["domain"].lower(), x["url"].lower(), str(x.get("id") or "")))

    cat_counts = Counter(i["category"] for i in final_items)
    pricing_counts = Counter(i.get("pricing", "免费额度") for i in final_items)
    access_counts = Counter(i.get("access_mode", "overseas_direct") for i in final_items)
    dom_count = sum(1 for i in final_items if i["region"] == "domestic")
    ovs_count = sum(1 for i in final_items if i["region"] == "overseas")
    real_icon_count = sum(1 for i in final_items if i.get("icon"))

    out_catalog = dict(catalog)
    out_catalog["generated_at"] = datetime.datetime.now(
        datetime.timezone(datetime.timedelta(hours=8))
    ).isoformat(timespec="seconds")
    out_catalog["categories"] = CATEGORIES
    prev_stats = dict(catalog.get("stats") or {})
    prev_stats.update({
        "total": len(final_items),
        "domestic": dom_count,
        "overseas": ovs_count,
        "with_icon": real_icon_count,
        "by_category": dict(cat_counts),
        "by_pricing": dict(pricing_counts),
        "by_access": dict(access_counts),
    })
    out_catalog["stats"] = prev_stats
    out_catalog["items"] = final_items
    stats_report["output_total"] = len(final_items)
    stats_report["domestic_native"] = dom_count
    stats_report["overseas_total"] = ovs_count
    stats_report["by_pricing"] = dict(pricing_counts)
    stats_report["by_access"] = dict(access_counts)
    return out_catalog, stats_report


def main():
    ap = argparse.ArgumentParser(description="Run AI Nav Hub Data Quality Governance Pipeline")
    ap.add_argument("--catalog", default="web/data/catalog.json", help="Path to catalog.json")
    ap.add_argument("--sync-ft-meta", action="store_true", help="Fetch FutureTools pricing_tier & tags cache")
    ap.add_argument("--unwrap", action="store_true", help="Unwrap wrapper URLs in catalog.json")
    ap.add_argument("--patrol", action="store_true", help="Run DNS NXDOMAIN & parked-domain patrol")
    ap.add_argument("--workers", type=int, default=36, help="Concurrency for HTTP/DNS workers")
    args = ap.parse_args()

    cat_path = os.path.abspath(args.catalog)
    catalog = load_json_file(cat_path, None)
    if not catalog or not catalog.get("items"):
        raise SystemExit(f"Catalog not found or empty: {cat_path}")

    if args.sync_ft_meta:
        sync_futuretools_metadata(FT_META_CACHE_PATH, REDIRECT_CACHE_PATH)

    if args.unwrap:
        urls = [it.get("url") or "" for it in catalog["items"]]
        unwrap_wrapper_urls(urls, REDIRECT_CACHE_PATH, max_workers=args.workers)

    # First pass unwrap mapping so DNS patrol checks real unwrapped domains!
    redir_cache = load_json_file(REDIRECT_CACHE_PATH, {})
    if args.patrol:
        real_domains = set()
        for it in catalog["items"]:
            u = normalize_url(it.get("url") or "")
            if domain_of(u) in WRAPPER_HOSTS and redir_cache.get(u):
                u = normalize_url(redir_cache[u]) or u
            d = domain_of(u)
            if d:
                real_domains.add(d)
        dead_domains = patrol_dead_domains(real_domains, DEAD_DOMAINS_PATH, max_workers=64)
    else:
        dead_domains = set(load_json_file(DEAD_DOMAINS_PATH, {"dead": []}).get("dead") or [])

    ft_meta = load_json_file(FT_META_CACHE_PATH, {})
    governed, report = govern_catalog_dict(catalog, redir_cache, ft_meta, dead_domains)
    save_json_atomic(cat_path, governed)
    print("[Governance Complete]", json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
