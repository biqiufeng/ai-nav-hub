/**
 * Shared zero-dependency Edge runtime utilities for AI Nav Hub Pages Functions.
 * Placed outside ./functions and ./web so Wrangler esbuild bundles it cleanly without exposing extra routes.
 *
 * Performance & Architecture invariants:
 * - Imports ONLY stateless helpers + `decodeEdgePack` from ../web/search-core.js
 *   (NEVER imports or runs `buildSearchIndex` on Cloudflare Edge — stays <8 ms cold CPU).
 * - Loads compact columnar SoA pack `/data/catalog-edge.json` first (fallback `/data/catalog.json`).
 * - Caches decoded runtime index for the lifetime of the Worker isolate (no 5-min TTL thrash).
 * - Relies on authoritative precomputed `.slug` (no diverging `fallbackSlug`).
 */

import {
  CATEGORY_META,
  CAT_BY_RAW,
  DEV_CATEGORIES,
  SYNONYM_MAP,
  buildSearchDoc,
  decodeEdgePack,
  expandSearchQuery,
  expandTermGroup,
  formatAccessLabel,
  isDomesticTool,
  scoreDoc,
} from "../web/search-core.js";

export {
  CATEGORY_META,
  CAT_BY_RAW,
  DEV_CATEGORIES,
  SYNONYM_MAP,
  expandSearchQuery,
  expandTermGroup,
  isDomesticTool,
  scoreDoc,
};

let cachedIndex = null;

const AVATAR_PALETTE = [
  "#0A84FF", "#5E5CE6", "#BF5AF2", "#FF375F",
  "#FF9F0A", "#30B0C7", "#34C759", "#AF52DE",
];

const CANONICAL_PRICINGS = new Set(["完全免费", "开源免费", "免费额度", "付费订阅"]);

export function escHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

export function avatarColor(seed) {
  let h = 0;
  const s = String(seed || "?");
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length];
}

export function isDomestic(item) {
  return isDomesticTool(item);
}

export function regionLabel(item) {
  return formatAccessLabel(item, false);
}

export function scoreTool(it, groups) {
  if (!groups || groups.length === 0) return it?.score || 0;
  const doc = it && it.it && typeof it.nameL === "string" ? it : buildSearchDoc(it, 0);
  return scoreDoc(doc, groups);
}

/**
 * Reset isolate cache (primarily for test harnesses).
 */
export function resetRuntimeIndex() {
  cachedIndex = null;
}

function buildFallbackIndexFromCatalog(catalog) {
  const rawItems = Array.isArray(catalog?.items) ? catalog.items : [];
  const n = rawItems.length;
  const items = new Array(n);
  const docs = new Array(n);

  for (let i = 0; i < n; i++) {
    const it = rawItems[i];
    items[i] = it;
    docs[i] = buildSearchDoc(it, i);
  }

  let _bySlug = null;
  let _byId = null;
  let _byCategory = null;

  return {
    items,
    docs,
    get bySlug() {
      if (!_bySlug) {
        _bySlug = new Map();
        for (let i = 0; i < n; i++) {
          const s = items[i]?.slug;
          if (s) _bySlug.set(s, items[i]);
        }
      }
      return _bySlug;
    },
    get byId() {
      if (!_byId) {
        _byId = new Map();
        for (let i = 0; i < n; i++) {
          const id = items[i]?.id;
          if (id) _byId.set(id, items[i]);
        }
      }
      return _byId;
    },
    get byCategory() {
      if (!_byCategory) {
        _byCategory = new Map();
        for (let i = 0; i < n; i++) {
          const it = items[i];
          const c = it.category || "其他工具";
          let bucket = _byCategory.get(c);
          if (!bucket) {
            bucket = [];
            _byCategory.set(c, bucket);
          }
          bucket.push(it);
        }
        for (const [, arr] of _byCategory.entries()) {
          arr.sort(
            (a, b) =>
              (b.score || 0) - (a.score || 0) ||
              (b.sources?.length || b.sources_count || 0) - (a.sources?.length || a.sources_count || 0)
          );
        }
      }
      return _byCategory;
    },
  };
}

/**
 * Loads and caches the Edge catalog index for the lifetime of the Worker isolate.
 * Prefers compact Columnar SoA pack `/data/catalog-edge.json` (<5ms cold decode),
 * falling back to `/data/catalog.json` if the edge pack is absent.
 */
export async function ensureRuntimeIndex(request, env) {
  if (cachedIndex) return cachedIndex;

  const base = new URL(request.url);
  const fetchAsset = (path) =>
    env?.ASSETS ? env.ASSETS.fetch(new URL(path, base)) : fetch(new URL(path, base));

  try {
    const edgeRes = await fetchAsset("/data/catalog-edge.json");
    if (edgeRes && edgeRes.ok) {
      const pack = await edgeRes.json();
      if (pack && pack.v === 1 && pack.cols && Array.isArray(pack.cols.id)) {
        cachedIndex = decodeEdgePack(pack);
        return cachedIndex;
      }
    }
  } catch {
    // Fall back cleanly to full catalog.json
  }

  const catRes = await fetchAsset("/data/catalog.json");
  if (!catRes || !catRes.ok) {
    throw new Error(`catalog HTTP ${catRes?.status ?? "unreachable"}`);
  }
  const catalog = await catRes.json();
  cachedIndex = buildFallbackIndexFromCatalog(catalog);
  return cachedIndex;
}

/**
 * Stateless Edge search with exact score & tie-break parity with browser `searchIndexed`.
 *
 * Pricing filter contract:
 * - "" / "all" -> no filter
 * - "free" -> exact union of "完全免费" and "开源免费" (MCP/API convenience alias)
 * - canonical tag ("完全免费" | "开源免费" | "免费额度" | "付费订阅") -> exact equality on `(it.pricing || "免费额度")`
 * - other non-empty string -> case-insensitive substring fallback on `doc.priceL`
 */
export function searchEdgeCatalog(
  idx,
  { q = "", category = "", region = "all", pricing = "all", limit = 20 } = {}
) {
  const rawQ = String(q || "").trim().slice(0, 80);
  const { groups } = expandSearchQuery(rawQ);
  const hasQuery = groups.length > 0;

  const catFilter = String(category || "").trim();
  const hasCat = Boolean(catFilter && catFilter !== "全部" && catFilter !== "all");
  const regFilter = String(region || "all").trim().toLowerCase();
  const pricingRaw = String(pricing || "").trim();
  const pricingLower = pricingRaw.toLowerCase();
  const hasPricing = Boolean(pricingLower && pricingLower !== "all");
  const isFreeAlias = pricingLower === "free";
  const isCanonicalPricing = hasPricing && !isFreeAlias && CANONICAL_PRICINGS.has(pricingRaw);
  const effLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0;

  // Zero-allocation Columnar SoA fast path (materializes only the final matched slice!)
  const soa = idx?._soa;
  if (soa) {
    const {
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
    } = soa;

    const targetCatIdx = hasCat ? categories.indexOf(catFilter) : -1;
    if (hasCat && targetCatIdx === -1) return { totalMatches: 0, items: [] };

    let allowedPriceMask = null;
    if (hasPricing) {
      allowedPriceMask = pricings.map((p, idxP) => {
        const pl = priceLow[idxP] || "";
        if (isFreeAlias) return p === "完全免费" || p === "开源免费";
        if (isCanonicalPricing) return p === pricingRaw;
        return pl.includes(pricingLower);
      });
    }

    // Precompute enum hit masks (9 categories + 4 pricings + 3 accessModes) per query term
    // Eliminates ~22,776 redundant string .includes() scans per query on 7,600+ tools!
    let groupMeta = null;
    if (hasQuery) {
      groupMeta = groups.map((alts) =>
        alts.map((term) => ({
          term,
          len: term.length,
          hasSpace: term.includes(" "),
          catHit: catLow.map((c) => c.includes(term)),
          priceHit: priceLow.map((p) => p.includes(term)),
          accessHit: accessHay.map((a) => a.includes(term)),
        }))
      );
    }

    const scored = [];
    for (let i = 0; i < n; i++) {
      const ci = catIdxs[i] ?? 8;
      if (hasCat && ci !== targetCatIdx) continue;

      const ai = accessIdxs[i] ?? 1;
      const domFlag = regionIdxs[i] === 0 || accessModes[ai] === "cn_native";
      if (regFilter === "domestic" && !domFlag) continue;
      if (regFilter === "overseas" && domFlag) continue;
      if (regFilter === "hot" && (srcCounts[i] || 1) < 2) continue;
      if (regFilter === "dev" && !catIsDev[ci]) continue;

      const pi = priceIdxs[i] ?? 1;
      if (allowedPriceMask && !allowedPriceMask[pi]) continue;

      const baseScore = scores[i] || 0;
      if (!hasQuery) {
        scored.push({ sc: baseScore, rank: i, name: names[i] || "" });
      } else {
        const nameL = nameLs[i] !== undefined ? nameLs[i] : (names[i] || "").toLowerCase();
        const domL = domLs[i] !== undefined ? domLs[i] : (domains[i] || "").toLowerCase();
        const descL = descLs[i] !== undefined ? descLs[i] : (descs[i] || "").toLowerCase();
        let rel = 0;
        let allMatched = true;
        for (let g = 0; g < groupMeta.length; g++) {
          const alts = groupMeta[g];
          let matched = false;
          let best = 0;
          for (let a = 0; a < alts.length; a++) {
            const tm = alts[a];
            const term = tm.term;
            if (!term) continue;
            const ni = nameL.indexOf(term);
            if (ni === 0) {
              if (nameL.length === tm.len) {
                best = 1200;
                matched = true;
                break;
              }
              if (650 > best) best = 650;
              matched = true;
              continue;
            }
            if (ni > 0) {
              if (380 > best) best = 380;
              matched = true;
              continue;
            }
            if (best >= 340) continue;

            const di = domL.indexOf(term);
            if (di === 0) {
              best = 340;
              matched = true;
              continue;
            }
            if (best >= 220) continue;

            if (tm.priceHit[pi] || tm.catHit[ci] || tm.accessHit[ai]) {
              best = 220;
              matched = true;
              continue;
            }
            if (best >= 90) continue;
            if (descL.indexOf(term) !== -1) {
              best = 90;
              matched = true;
              continue;
            }
            if (!matched) {
              if (
                di > 0 ||
                (tm.hasSpace && `${nameL} ${domL} ${catLow[ci]} ${priceLow[pi]} ${accessHay[ai]} ${descL}`.includes(term))
              ) {
                if (40 > best) best = 40;
                matched = true;
              }
            }
          }
          if (!matched) {
            allMatched = false;
            break;
          }
          rel += best;
        }
        if (allMatched) {
          scored.push({ sc: rel + baseScore * 0.25, rank: i, name: names[i] || "" });
        }
      }
    }

    const totalMatches = scored.length;
    if (hasQuery) {
      const cmp = (a, b) =>
        b.sc - a.sc ||
        a.name.localeCompare(b.name) ||
        a.rank - b.rank;
      if (effLimit > 0 && effLimit < totalMatches && totalMatches > 64) {
        const top = scored.slice(0, effLimit);
        top.sort(cmp);
        let worst = top[effLimit - 1];
        for (let i = effLimit; i < totalMatches; i++) {
          const cur = scored[i];
          if (cmp(cur, worst) < 0) {
            let pos = effLimit - 1;
            while (pos > 0 && cmp(cur, top[pos - 1]) < 0) {
              top[pos] = top[pos - 1];
              pos--;
            }
            top[pos] = cur;
            worst = top[effLimit - 1];
          }
        }
        return { totalMatches, items: top.map((r) => getItem(r.rank)) };
      }
      scored.sort(cmp);
    }

    const outSlice = effLimit > 0 && totalMatches > effLimit ? scored.slice(0, effLimit) : scored;
    return { totalMatches, items: outSlice.map((r) => getItem(r.rank)) };
  }

  const docs = idx?.docs || [];
  const scored = [];
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i];
    const it = doc.it;

    if (hasCat && it.category !== catFilter) continue;
    if (regFilter === "domestic" && !doc.domFlag) continue;
    if (regFilter === "overseas" && doc.domFlag) continue;
    if (regFilter === "hot" && !doc.isHot) continue;
    if (regFilter === "dev" && !doc.isDev) continue;

    if (hasPricing) {
      const p = it.pricing || "免费额度";
      if (isFreeAlias) {
        if (p !== "完全免费" && p !== "开源免费") continue;
      } else if (isCanonicalPricing) {
        if (p !== pricingRaw) continue;
      } else if (!doc.priceL.includes(pricingLower)) {
        continue;
      }
    }

    if (!hasQuery) {
      scored.push({ sc: it.score || 0, rank: doc.rank, it });
    } else {
      const sc = scoreDoc(doc, groups);
      if (sc >= 0) {
        scored.push({ sc, rank: doc.rank, it });
      }
    }
  }

  const totalMatches = scored.length;

  if (hasQuery) {
    const cmp = (a, b) =>
      b.sc - a.sc ||
      (a.it.name || "").localeCompare(b.it.name || "") ||
      a.rank - b.rank;
    if (effLimit > 0 && effLimit < totalMatches && totalMatches > 64) {
      const top = scored.slice(0, effLimit);
      top.sort(cmp);
      let worst = top[effLimit - 1];
      for (let i = effLimit; i < totalMatches; i++) {
        const cur = scored[i];
        if (cmp(cur, worst) < 0) {
          let pos = effLimit - 1;
          while (pos > 0 && cmp(cur, top[pos - 1]) < 0) {
            top[pos] = top[pos - 1];
            pos--;
          }
          top[pos] = cur;
          worst = top[effLimit - 1];
        }
      }
      return { totalMatches, items: top.map((r) => r.it) };
    }
    scored.sort(cmp);
  }

  const outSlice = effLimit > 0 && totalMatches > effLimit ? scored.slice(0, effLimit) : scored;
  return { totalMatches, items: outSlice.map((r) => r.it) };
}

/**
 * Constant-time X-Admin-Token validation.
 * Fails closed when env.ADMIN_TOKEN is missing/empty or header does not match.
 */
export function isValidAdminToken(request, env) {
  const expected = String(env?.ADMIN_TOKEN || "").trim();
  if (!expected) return false;
  const provided = String(request?.headers?.get("x-admin-token") || "").trim();
  if (!provided) return false;

  const enc = new TextEncoder();
  const a = enc.encode(expected);
  const b = enc.encode(provided);
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a[i % a.length] ^ b[i % b.length]);
  }
  return diff === 0;
}

export const OPS_SESSION_COOKIE = "__Host-ops_session";
export const OPS_SESSION_TTL_SECONDS = 30 * 24 * 3600;

async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function readCookieValue(cookieHeader, name) {
  if (!cookieHeader) return "";
  const parts = String(cookieHeader).split(";");
  for (let i = 0; i < parts.length; i++) {
    const idx = parts[i].indexOf("=");
    if (idx <= 0) continue;
    if (parts[i].slice(0, idx).trim() === name) {
      return parts[i].slice(idx + 1).trim();
    }
  }
  return "";
}

export async function createOpsSessionCookie(secret, ttlSeconds = OPS_SESSION_TTL_SECONDS) {
  const cleanSecret = String(secret || "").trim();
  if (!cleanSecret) return "";
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = await hmacHex(cleanSecret, `ops-v1:${exp}`);
  return `${OPS_SESSION_COOKIE}=v1.${exp}.${sig}; SameSite=Lax; HttpOnly; Secure; Path=/; Max-Age=${ttlSeconds}`;
}

export function clearOpsSessionCookie() {
  return `${OPS_SESSION_COOKIE}=; SameSite=Lax; HttpOnly; Secure; Path=/; Max-Age=0`;
}

/**
 * Unified admin authorization: accepts either valid `X-Admin-Token` header (CLI / CI / curl)
 * OR a valid HMAC-signed `__Host-ops_session` HttpOnly cookie on same-origin browser requests.
 * Rejects cross-site Fetch Metadata (`Sec-Fetch-Site`) on cookie-authenticated calls to prevent CSRF.
 */
export async function isAuthorizedAdmin(request, env) {
  if (isValidAdminToken(request, env)) return true;

  const expected = String(env?.ADMIN_TOKEN || "").trim();
  if (!expected) return false;

  const fetchSite = String(request?.headers?.get("sec-fetch-site") || "").trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }

  const rawVal = readCookieValue(request?.headers?.get("cookie") || "", OPS_SESSION_COOKIE);
  if (!rawVal) return false;

  const parts = rawVal.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number.parseInt(parts[1], 10);
  const providedSig = parts[2];
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  if (!/^[a-f0-9]{64}$/i.test(providedSig)) return false;

  const expectedSig = await hmacHex(expected, `ops-v1:${exp}`);
  return timingSafeHexEqual(expectedSig, providedSig.toLowerCase());
}

export async function sha256Short(input) {
  const buf = new TextEncoder().encode(String(input || ""));
  const hash = await crypto.subtle.digest("SHA-256", buf);
  const bytes = new Uint8Array(hash);
  let hex = "";
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function todayCstDate() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
