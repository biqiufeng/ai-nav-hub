/**
 * Disclosed Outbound Affiliate / CPS Whitelist Map (~4 KB static Edge module).
 *
 * Design invariants:
 * 1. ZERO dependency on 4.2 MB catalog.json (<0.5 ms cold & warm CPU in Cloudflare Workers).
 * 2. Strict whitelist only — functions/go/[slug].js NEVER redirects arbitrary user-supplied URLs.
 * 3. `catalog.json` keeps 100% pure canonical official URLs (protecting dedupe, JSON-LD & user trust).
 * 4. Every entry starts safely with its official canonical `targetUrl` and empty `affiliateUrl`.
 *    When an official partner/CPS program approves your account, paste ONLY your partner URL into
 *    `affiliateUrl` (or update `targetUrl`) — zero crawler or template changes required.
 * 5. NEVER expose `/go/*` redirect URLs inside `/api/mcp` JSON responses (affiliate network TOS guardrail).
 */

const DEFAULT_DISCLOSURE = "官方合作通道 · 直达官网不加价";

export const AFFILIATE_MAP = Object.freeze({
  // --- Domestic China AI & Cloud CPS (RMB settled, zero mainland network friction) ---
  "aippt": {
    targetUrl: "https://www.aippt.cn",
    affiliateUrl: "",
    partnerName: "AiPPT",
    region: "domestic",
    program: "CN CPS 20%-35%",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "aliyun": {
    targetUrl: "https://www.aliyun.com",
    affiliateUrl: "https://www.aliyun.com/minisite/goods?userCode=omrv4sm5",
    partnerName: "阿里云 / 百炼",
    region: "domestic",
    program: "阿里云大使 20%-35% 首单返佣",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "bailian-console-aliyun": {
    targetUrl: "https://bailian.console.aliyun.com",
    affiliateUrl: "https://www.aliyun.com/minisite/goods?userCode=omrv4sm5",
    partnerName: "阿里云百炼",
    region: "domestic",
    program: "阿里云大使 20%-35% 首单返佣",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "cloud-tencent": {
    targetUrl: "https://cloud.tencent.com",
    affiliateUrl: "https://cloud.tencent.com/act/cps/redirect?redirect=2446&cps_key=2d22f97c1f945adf061453d43eb8a7fd&from=console",
    partnerName: "腾讯云",
    region: "domestic",
    program: "腾讯云推广者 15%-35% 返佣",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "workbuddy": {
    targetUrl: "https://www.workbuddy.cn/",
    affiliateUrl: "https://cloud.tencent.com/act/cps/redirect?redirect=6871&cps_key=2d22f97c1f945adf061453d43eb8a7fd&from=console",
    partnerName: "WorkBuddy",
    region: "domestic",
    program: "腾讯云 WorkBuddy CPS 返佣（叠加自研科研技能付费）",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "huaweicloud": {
    targetUrl: "https://www.huaweicloud.com",
    affiliateUrl: "",
    partnerName: "华为云",
    region: "domestic",
    program: "华为云推广返佣 15%-30%",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "volcengine-ark": {
    targetUrl: "https://www.volcengine.com/product/ark",
    affiliateUrl: "",
    partnerName: "火山方舟",
    region: "domestic",
    program: "火山引擎渠道拉新返佣",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "cloud-siliconflow": {
    targetUrl: "https://cloud.siliconflow.cn",
    affiliateUrl: "https://cloud.siliconflow.cn/i/I4oWEd0l",
    partnerName: "硅基流动 SiliconCloud",
    region: "domestic",
    program: "API 邀请返佣 / 算力分销",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "gaoding": {
    targetUrl: "https://www.gaoding.com",
    affiliateUrl: "",
    partnerName: "稿定 AI",
    region: "domestic",
    program: "CN CPS 15%-30%",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "chuangkit": {
    targetUrl: "https://www.chuangkit.com",
    affiliateUrl: "",
    partnerName: "创客贴",
    region: "domestic",
    program: "CN CPS 20%-30%",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "meijian": {
    targetUrl: "https://www.meijian.com/ai",
    affiliateUrl: "",
    partnerName: "美间 AI",
    region: "domestic",
    program: "CN CPS 推广合作",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "moyin": {
    targetUrl: "https://www.moyin.com",
    affiliateUrl: "",
    partnerName: "魔音工坊",
    region: "domestic",
    program: "CN CPS 20%-30%",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "app-klingai": {
    targetUrl: "https://app.klingai.com/cn",
    affiliateUrl: "",
    partnerName: "可灵 AI",
    region: "domestic",
    program: "创作者 / 渠道激励",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "liblib": {
    targetUrl: "https://www.liblib.art",
    affiliateUrl: "",
    partnerName: "LiblibAI",
    region: "domestic",
    program: "会员分销 / 创作者激励",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "monica-im": {
    targetUrl: "https://monica.im",
    affiliateUrl: "",
    partnerName: "Monica",
    region: "domestic",
    program: "20%-30% recurring affiliate",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "immersivetranslate": {
    targetUrl: "https://immersivetranslate.com",
    affiliateUrl: "https://immersivetranslate.com/zh-Hans/?via=9d5e89",
    partnerName: "沉浸式翻译",
    region: "domestic",
    program: "20% 全额返佣（365天归因 / 支付宝结算）",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },

  // --- Global Recurring AI SaaS Affiliates (20%-50% recurring, USD settled) ---
  "elevenlabs": {
    targetUrl: "https://elevenlabs.io",
    affiliateUrl: "",
    partnerName: "ElevenLabs",
    region: "overseas",
    program: "PartnerStack 22% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "heygen": {
    targetUrl: "https://heygen.com",
    affiliateUrl: "",
    partnerName: "HeyGen",
    region: "overseas",
    program: "20% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "synthesia": {
    targetUrl: "https://www.synthesia.io",
    affiliateUrl: "",
    partnerName: "Synthesia",
    region: "overseas",
    program: "PartnerStack 25% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "writesonic": {
    targetUrl: "https://writesonic.com",
    affiliateUrl: "",
    partnerName: "Writesonic",
    region: "overseas",
    program: "FirstPromoter 30% lifetime recurring",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "jasper": {
    targetUrl: "https://www.jasper.ai",
    affiliateUrl: "",
    partnerName: "Jasper",
    region: "overseas",
    program: "25%-30% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "copy": {
    targetUrl: "https://www.copy.ai",
    affiliateUrl: "",
    partnerName: "Copy.ai",
    region: "overseas",
    program: "45% first 12m",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "originality": {
    targetUrl: "https://originality.ai",
    affiliateUrl: "https://originality.ai/?via=qiufeng",
    partnerName: "Originality.AI",
    region: "overseas",
    program: "Rewardful 25% 循环佣金（12个月）",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "copyleaks": {
    targetUrl: "https://copyleaks.com",
    affiliateUrl: "",
    partnerName: "CopyLeaks",
    region: "overseas",
    program: "20% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "grammarly": {
    targetUrl: "https://www.grammarly.com",
    affiliateUrl: "",
    partnerName: "Grammarly",
    region: "overseas",
    program: "Impact $20/upgrade",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "n8n": {
    targetUrl: "https://n8n.io",
    affiliateUrl: "",
    partnerName: "n8n",
    region: "overseas",
    program: "PartnerStack 30% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "make": {
    targetUrl: "https://www.make.com",
    affiliateUrl: "",
    partnerName: "Make",
    region: "overseas",
    program: "PartnerStack 20% recurring (24m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "notion": {
    targetUrl: "https://www.notion.so/product/ai",
    affiliateUrl: "",
    partnerName: "Notion AI",
    region: "overseas",
    program: "PartnerStack 50% first 12m",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "canva": {
    targetUrl: "https://www.canva.com",
    affiliateUrl: "",
    partnerName: "Canva",
    region: "overseas",
    program: "Impact up to $36/Pro",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "opus": {
    targetUrl: "https://www.opus.pro",
    affiliateUrl: "",
    partnerName: "OpusClip",
    region: "overseas",
    program: "Rewardful 25% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "fireflies": {
    targetUrl: "https://fireflies.ai",
    affiliateUrl: "",
    partnerName: "Fireflies.ai",
    region: "overseas",
    program: "10%-30% recurring",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "otter": {
    targetUrl: "https://otter.ai",
    affiliateUrl: "",
    partnerName: "Otter.ai",
    region: "overseas",
    program: "15%-30% Impact/PartnerStack",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "tldv": {
    targetUrl: "https://tldv.io",
    affiliateUrl: "",
    partnerName: "tl;dv",
    region: "overseas",
    program: "30% recurring (12m)",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "beautiful": {
    targetUrl: "https://www.beautiful.ai",
    affiliateUrl: "",
    partnerName: "Beautiful.ai",
    region: "overseas",
    program: "20% recurring",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "gamma": {
    targetUrl: "https://gamma.app",
    affiliateUrl: "",
    partnerName: "Gamma",
    region: "overseas",
    program: "Partner referral",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "perplexity": {
    targetUrl: "https://www.perplexity.ai",
    affiliateUrl: "",
    partnerName: "Perplexity",
    region: "overseas",
    program: "Partner Pro referral",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "photoroom": {
    targetUrl: "https://www.photoroom.com/zh",
    affiliateUrl: "",
    partnerName: "PhotoRoom",
    region: "overseas",
    program: "20%-30% affiliate",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "remove-bg": {
    targetUrl: "https://www.remove.bg/zh",
    affiliateUrl: "",
    partnerName: "remove.bg",
    region: "overseas",
    program: "15%-20% affiliate",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: true,
  },
  "framer": {
    targetUrl: "https://www.framer.com",
    affiliateUrl: "",
    partnerName: "Framer",
    region: "overseas",
    program: "PartnerStack 50% first 12m",
    disclosure: DEFAULT_DISCLOSURE,
    enabled: false,
  },

  // --- Overseas Channel Tracked Redirects (off-catalog; for X/TG attribution without polluting domestic pages) ---
  "goingbus": {
    targetUrl: "https://goingbus.com",
    affiliateUrl: "https://goingbus.com/?ref=VQ5XXSGA",
    partnerName: "GoingBus",
    region: "overseas",
    program: "Share-Reward 最高 15% 首单+续费返佣",
    disclosure: "合作推广通道",
    enabled: true,
  },
  "gamsgo": {
    targetUrl: "https://www.gamsgo.com",
    affiliateUrl: "https://www.gamsgo.com/share/yfMjc",
    partnerName: "GamsGo",
    region: "overseas",
    program: "Refer-a-Friend 邀友赚积分（每单 3 积分，可随时无缝升级官方现金联盟）",
    disclosure: "合作推广通道",
    enabled: true,
  },
});

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

/**
 * Strictly resolve a whitelisted slug to a validated HTTPS destination URL.
 * Returns null for unknown, malformed, disabled, or non-HTTPS entries.
 */
export function resolveAffiliateTarget(rawSlug, map = AFFILIATE_MAP) {
  const slug = String(rawSlug || "").trim().toLowerCase().replace(/\/+$/, "");
  if (!slug || !SLUG_RE.test(slug)) return null;
  if (!Object.prototype.hasOwnProperty.call(map, slug)) return null;
  const entry = map[slug];
  if (!entry || entry.enabled !== true) return null;

  const candidate = String(entry.affiliateUrl || entry.targetUrl || "").trim();
  if (!candidate.startsWith("https://")) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || !parsed.hostname.includes(".")) return null;
    return {
      slug,
      url: parsed.toString(),
      partnerName: entry.partnerName || slug,
      disclosure: entry.disclosure || DEFAULT_DISCLOSURE,
      isAffiliateActive: Boolean(entry.affiliateUrl),
    };
  } catch {
    return null;
  }
}
