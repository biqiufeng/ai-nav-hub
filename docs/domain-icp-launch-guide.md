# 独立品牌域名启用、国内 ICP/公安备案与轻量商业化实操手册

本手册面向 `ai-nav-hub`（当前测试域名 `https://dlzbkj-ai.pages.dev/`）从测试子域升级为**独立品牌站点**、完成**中国大陆 ICP 备案与公安联网备案**并逐步开展**轻量克制商业化**的全流程操作指南。

---

## 一、独立品牌域名选型与备案红线

### 1. 域名后缀选择（国内 ICP 备案强制前提）
工信部 ICP 备案仅支持已通过境内注册局批复的顶级域名后缀：
- **强烈推荐**：`.com`、`.cn`、`.net`（公信力最高，搜索引擎信任度与国内大厂企业白名单兼容性最好）
- **可选备选**：`.top`、`.cc`、`.vip`、`.site`、`.tech`（需确认所选国内注册商支持实名认证与备案核验）
- **不可在国内 ICP 备案**：**`.ai`**、`.io`、`.me`、`.dev`、`.app` 等（截至当前均未纳入工信部境内批复后缀名单，无法完成中国大陆 ICP 备案；如若面向国内 SEO/备案，**不要**把 `.ai` 作为国内主站域名，可仅做海外品牌保护或 301 跳转）

### 2. 品牌命名与注册建议
- 避免「AI 导航聚合站」等纯泛词名称，建议确立 2–4 个汉字的辨识度品牌词（例如与公众号/视频号/知识星球同名，形成跨端搜索记忆）。
- 个人 ICP 备案网站名称要求：**禁止**含「中国」「国家」「官方」「资讯」「新闻」「导航网（部分省份较严）」「平台」「门户」等易触及前置审批或企业专属字样；建议使用偏中性、工具记录类的站点名称（具体以接入商初审提示为准）。
- 购买域名后立即在国内注册商（阿里云万网 / 腾讯云 DNSPod / 华为云等）完成**域名实名认证**，通常需等待 **3 个工作日**同步至工信部域名验证库后方可提交备案。

---

## 二、零改代码一键切换品牌与合规信息

站点全部品牌名、Canonical、OpenGraph、JSON-LD、页脚合规信息、`llms.txt`、`openapi.json`、Cloudflare Pages Functions（`/api/mcp`、`/api/search`、`/api/submit`、`/api/og`、`/tool/[slug]`）已统一收口至根目录 [`site.config.json`](../site.config.json) 及 GitHub Repository Variables。

### 方式 A：直接修改 `site.config.json`（推荐长期持久化）
```json
{
  "brand_name": "你的品牌名",
  "brand_en": "YourBrand",
  "tagline": "纯净直连 · 国内外主流 AI 工具、每日早报与 Agent 开放检索平台",
  "base_url": "https://你的独立域名.com",
  "legacy_hosts": ["dlzbkj-ai.pages.dev"],
  "operator_name": "你的主体名称或工作室名",
  "icp": {
    "number": "京ICP备XXXXXXXX号-1",
    "url": "https://beian.miit.gov.cn/"
  },
  "psb": {
    "number": "京公网安备 110XXXXXXXXXXX号",
    "code": "110XXXXXXXXXXX"
  },
  "contact": {
    "email": "hi@你的独立域名.com",
    "wechat": "你的商务微信号",
    "github": "https://github.com/biqiufeng/ai-nav-hub"
  },
  "verification": {
    "bing": "B2F44D3D0A74F583564CE90A92216ACF",
    "baidu": "百度站长平台验证码",
    "sogou": "",
    "shenma": "",
    "bytedance": "",
    "google": ""
  },
  "commercial": {
    "enabled": true,
    "show_partner_nav": false,
    "partner_path": "/partner/",
    "featured_tools": []
  }
}
```
修改后运行 `python3 crawler/build_seo_geo.py --web-dir web` 会自动同步更新全部静态页面与 [`edge-lib/site-config.js`](../edge-lib/site-config.js)。

### 方式 B：通过 GitHub Actions Repository Variables 覆盖（零提交切换）
在 GitHub 仓库 `Settings -> Secrets and variables -> Actions -> Variables` 中配置以下变量（任选配置，非空即生效，覆盖 `site.config.json`）：
- `CF_LIVE_URL`：新主域名（如 `https://yourbrand.com`，**不要带末尾斜杠**）
- `SITE_BRAND_NAME` / `SITE_BRAND_EN` / `SITE_TAGLINE`
- `SITE_OPERATOR_NAME`
- `SITE_ICP_NUMBER`（如 `沪ICP备2026XXXXXX号-1`）
- `SITE_PSB_NUMBER` & `SITE_PSB_CODE`（公安联网备案号及 14 位备案编号）
- `SITE_CONTACT_EMAIL` / `SITE_CONTACT_WECHAT`
- `SITE_VERIFY_BAIDU` / `SITE_VERIFY_BING` / `SITE_VERIFY_SOGOU` / `SITE_VERIFY_SHENMA` / `SITE_VERIFY_BYTEDANCE` / `SITE_VERIFY_GOOGLE`
- `SITE_SHOW_PARTNER_NAV`：设为 `false` 时在全站页脚隐藏 `/partner/` 商务合作链接（见下方备案期合规开关说明）

---

## 三、国内 ICP 备案与公安备案实操（含合规开关）

### 1. 为什么必须先清理非 AI / 版权风险站点（已完成）
工信部与省通信管理局复核重点排查影视盗链、BT 磁力、VIP 视频解析、未备案论坛/资源采集站。本次清理已彻底下线 `划水摸鱼 / media-leisure` 分类并建立合规黑名单，确保全站聚焦纯 AI 工具与行业资讯，大幅降低备案退回与后续抽检风险。

### 2. 备案前必须处理的 3 件事
1. **确认主体性质（个人 vs 企业/个体户）**：
   - **个人备案**：成本最低，但管局明确要求**个人网站不得出现商业广告、明码标价招商、企业经营性质描述**。
   - **强烈建议**：在提交个人 ICP 备案初审与管局审核期间，务必将 `site.config.json` 的 `commercial.show_partner_nav`（或 CI 变量 `SITE_SHOW_PARTNER_NAV`）设为 **`false`**，且保持 `featured_tools: []`。待主体升级为个体工商户/有限公司后再对外开放明码标价的 `/partner/` 商务合作入口与精选赞助卡片。
2. **明确国内接入商与托管架构**：
   - 仅部署在 Cloudflare Pages（境外节点）**无法**直接作为中国大陆 ICP 备案的接入服务器。
   - 常见低成本合规架构（二选一）：
     - **方案 1（推荐·性价比最高）**：在阿里云 / 腾讯云购置一台最低配国内轻量应用服务器（或使用阿里云 ESA / 腾讯云 EdgeOne 中国大陆加速套餐）获取备案服务号并完成 ICP 备案；静态产物 `web/` 可同步发布至国内 OSS/COS + 国内 CDN（或 EdgeOne/ESA 边缘托管）承载国内用户与百度爬虫，同时将 `/api/*` 与 `/tool/*` 动态请求通过反向代理或 Edge Function 承接。
     - **方案 2（分线解析）**：先用国内轻量服务器完成 ICP 备案与公安备案并在该服务器部署 `web/` 静态镜像（Nginx 直接托管纯静态站点 + 反代 `/api/`），通过 DNSPod / 阿里云 DNS 智能分线解析：**中国大陆线路 -> 国内已备案节点**，**海外线路 -> Cloudflare Pages**。这样既满足工信部「境内解析接入必须指向备案接入商」的合规要求，又保留 Cloudflare 全球边缘加速与 D1 数据库。
3. **备案通过后 30 日内完成全国互联网安全管理服务平台（公安备案）**：
   - 在 [https://beian.mps.gov.cn/](https://beian.mps.gov.cn/) 提交主体与域名信息，审核通过后将 `SITE_PSB_NUMBER` 与 `SITE_PSB_CODE` 填入配置，页脚会自动生成带官方可点击核验链接的公安备案号。

---

## 四、旧域名 `dlzbkj-ai.pages.dev` 301 无损迁移步骤

当你启用新主域名（例如 `https://yourbrand.com`）后，务必避免双域名重复收录（内容重复会稀释百度/Bing/Google 权重）：

1. **绑定自定义域名**：在 Cloudflare Pages 项目 `Custom domains` 中添加新域名并等待 SSL 证书签发（若采用分线方案，则按方案 2 配置 DNS）。
2. **更新环境变量与全站构建**：将 `CF_LIVE_URL` 更新为 `https://yourbrand.com` 并手动触发一次 `workflow_dispatch`（`mode=full`），确认所有页面的 `<link rel="canonical">`、`sitemap.xml`、`llms.txt`、`openapi.json` 均已指向新域名。
3. **对旧 `pages.dev` 域名设置整站 301 跳转**（保留路径与查询参数）：
   - 在 Cloudflare 控制台或通过 Pages `_worker.js` / Bulk Redirects 将 `https://dlzbkj-ai.pages.dev/*` 301 重定向至 `https://yourbrand.com/$1`（或为 `*.pages.dev` 主机名返回 `X-Robots-Tag: noindex` 并 301 跳转）。
   - 注意：`web/_redirects` 仅处理同域名下的路径重定向（例如已配置的 `/category/media-leisure/* -> /category/ 301`），跨主域名跳转到新品牌域名需在 Cloudflare Rules 或边缘逻辑层执行。
4. **站长平台提交改版与全量 Sitemap**：
   - 百度搜索资源平台：验证 `SITE_VERIFY_BAIDU` -> 提交 `sitemap.xml` 与 API 主动推送。
   - Bing Webmaster Tools：验证 `SITE_VERIFY_BING` -> 已内置 IndexNow 自动推送（每次定时构建自动触发）。
   - Google Search Console / 搜狗 / 神马 / 头条搜索：分别填入对应 `SITE_VERIFY_*` 验证码并提交 `https://你的域名/sitemap.xml`。

---

## 五、轻量克制商业化落地节奏（不损伤产品口碑）

参考头部 AI 导航与竞品分析结论，本仓库已内置**克制型轻量商业化能力**，原则是「**核心检索区零弹窗、零强制登录、零虚假榜单**」：

1. **阶段 1（上线后 0–2 个月：建立品牌信任与自然流量）**
   - 保持 `featured_tools: []`，专注高频内容建设：打磨 12 个场景专题、高质量同赛道 `/vs/` 对比页、以及独有的开放 MCP Server（`/api/mcp`）和 `llms.txt` 生态分发（主动向 Smithery、Glama、MCP.so、魔搭 MCP 广场提交本站远程 MCP 服务，获取开发者与 AI Agent 自然回流）。
2. **阶段 2（通过合规备案且日活稳定后：上线首批轻量变现）**
   - **优先快速审核 & 深度测评专页**：对有急迫推广需求的独立开发者 / AI SaaS 提供快速审核通道（不改自然排序权重，透明展示）。
   - **精选赞助推荐位（首页顶部非侵入卡片）**：在 `site.config.json` 的 `commercial.featured_tools` 填入 1–3 个已核验的优质合作产品，系统会自动在首页精选区域渲染带有显著「**赞助**」标签及 `rel="sponsored noopener noreferrer"` 的独立卡片（遵循 Google/Bing 搜索反垃圾规范与《互联网广告管理办法》可识别性要求）：
     ```json
     "featured_tools": [
       {
         "name": "示例产品名",
         "url": "https://partner.example.com/?utm_source=yourbrand",
         "category": "编程开发",
         "badge": "赞助",
         "description": "面向研发团队的轻量 AI 辅助工具，支持中文直连体验。"
       }
     ]
     ```
   - **合规返佣（仅限明确披露且人工挑选的官方渠道）**：不在批量爬虫链接里偷塞来源不明的第三方 affiliate 参数；如需挂自有官方合作链接，统一在合作评测或赞助位中标注「包含合作伙伴推荐链接」。
3. **严守体验红线**：
   - 绝不上首屏遮罩弹窗、关注公众号解锁内容、悬浮广告条或与 AI 无关的灰色引流外链。
