/**
 * Browser-only zero-dependency Bitset Inverted-Index Search Engine for AI Nav Hub.
 * Imports stateless query/scoring primitives from ./search-core.js (zero duplication).
 *
 * Performance Architecture:
 * - Compact Int32Array n-gram posting lists + reusable ~1 KB Uint32Array bitsets for O(N/32) ops
 * - Precomputed region/category/pricing bitsets + O(1) facet count tables
 * - `buildSearchIndexChunked` follows modern-web-guidance (break-up-long-tasks):
 *   yields every 50ms via `scheduler.yield()` with `setTimeout(0)` fallback to keep INP < 50ms.
 *
 * IMPORTANT: Never call `buildSearchIndex*` on Cloudflare Edge Free Tier (10ms CPU cap).
 * Edge Functions import stateless `./search-core.js` over pre-built `catalog-edge.json`.
 */

import {
  CATEGORY_META,
  CAT_BY_RAW,
  DEV_CATEGORIES,
  SYNONYM_MAP,
  isDomesticTool,
  formatAccessLabel,
  expandTermGroup,
  expandSearchQuery,
  buildSearchDoc,
  scoreDoc,
  decodeEdgePack,
} from "./search-core.js?v=1";

export {
  CATEGORY_META,
  CAT_BY_RAW,
  DEV_CATEGORIES,
  SYNONYM_MAP,
  isDomesticTool,
  formatAccessLabel,
  expandTermGroup,
  expandSearchQuery,
  buildSearchDoc,
  scoreDoc,
  decodeEdgePack,
};

function defaultYieldToMain() {
  if (typeof globalThis !== "undefined" && "scheduler" in globalThis && typeof globalThis.scheduler?.yield === "function") {
    return globalThis.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function isAsciiWordChar(code) {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}

function addIndexGrams(hay, docId, postings, seenStamp, stamp) {
  const len = hay.length;
  let i = 0;
  while (i < len) {
    const c0 = hay.charCodeAt(i);
    if (isAsciiWordChar(c0)) {
      let j = i + 1;
      while (j < len && isAsciiWordChar(hay.charCodeAt(j))) j++;
      const runLen = j - i;
      if (runLen >= 3) {
        for (let k = i; k <= j - 3; k++) {
          const g = "3" + hay.slice(k, k + 3);
          if (seenStamp.get(g) !== stamp) {
            seenStamp.set(g, stamp);
            let list = postings.get(g);
            if (!list) {
              list = [];
              postings.set(g, list);
            }
            list.push(docId);
          }
        }
      }
      if (runLen >= 2) {
        for (let k = i; k <= j - 2; k++) {
          const g = "2" + hay.slice(k, k + 2);
          if (seenStamp.get(g) !== stamp) {
            seenStamp.set(g, stamp);
            let list = postings.get(g);
            if (!list) {
              list = [];
              postings.set(g, list);
            }
            list.push(docId);
          }
        }
      }
      i = j;
    } else if (c0 > 127) {
      if (i + 1 < len && hay.charCodeAt(i + 1) > 127) {
        const g = "c" + hay.slice(i, i + 2);
        if (seenStamp.get(g) !== stamp) {
          seenStamp.set(g, stamp);
          let list = postings.get(g);
          if (!list) {
            list = [];
            postings.set(g, list);
          }
          list.push(docId);
        }
      }
      i++;
    } else {
      i++;
    }
  }
}

function queryGramsForTerm(term) {
  const grams = [];
  const len = term.length;
  let i = 0;
  while (i < len) {
    const c0 = term.charCodeAt(i);
    if (isAsciiWordChar(c0)) {
      let j = i + 1;
      while (j < len && isAsciiWordChar(term.charCodeAt(j))) j++;
      const runLen = j - i;
      if (runLen >= 3) {
        for (let k = i; k <= j - 3; k++) grams.push("3" + term.slice(k, k + 3));
      } else if (runLen === 2) {
        grams.push("2" + term.slice(i, j));
      }
      i = j;
    } else if (c0 > 127) {
      if (i + 1 < len && term.charCodeAt(i + 1) > 127) {
        grams.push("c" + term.slice(i, i + 2));
      }
      i++;
    } else {
      i++;
    }
  }
  return grams;
}

function intersectSorted(a, b) {
  const out = [];
  let i = 0;
  let j = 0;
  const la = a.length;
  const lb = b.length;
  while (i < la && j < lb) {
    const va = a[i];
    const vb = b[j];
    if (va === vb) {
      out.push(va);
      i++;
      j++;
    } else if (va < vb) {
      i++;
    } else {
      j++;
    }
  }
  return out;
}

function initIndexState(items) {
  const n = items.length;
  const words = (n + 31) >>> 5;
  return {
    items,
    n,
    words,
    docs: new Array(n),
    byId: new Map(),
    postingsRaw: new Map(),
    seenStamp: new Map(),
    regionBuckets: { all: items, hot: [], domestic: [], overseas: [], dev: [] },
    regionBits: {
      hot: new Uint32Array(words),
      domestic: new Uint32Array(words),
      overseas: new Uint32Array(words),
      dev: new Uint32Array(words),
    },
    catBits: new Map(),
    priceBits: new Map(),
    catCountsByRegion: {
      all: new Map(),
      hot: new Map(),
      domestic: new Map(),
      overseas: new Map(),
      dev: new Map(),
    },
  };
}

function indexSingleDoc(st, i) {
  const it = st.items[i];
  const doc = buildSearchDoc(it, i);
  const cat = it.category || "其他工具";
  const pricing = it.pricing || "免费额度";

  st.docs[i] = doc;
  if (it.id) st.byId.set(it.id, it);
  addIndexGrams(doc.hay, i, st.postingsRaw, st.seenStamp, i + 1);

  const w = i >>> 5;
  const bit = 1 << (i & 31);

  let cbs = st.catBits.get(cat);
  if (!cbs) {
    cbs = new Uint32Array(st.words);
    st.catBits.set(cat, cbs);
  }
  cbs[w] |= bit;

  let pbs = st.priceBits.get(pricing);
  if (!pbs) {
    pbs = new Uint32Array(st.words);
    st.priceBits.set(pricing, pbs);
  }
  pbs[w] |= bit;

  const bump = (reg) => {
    const m = st.catCountsByRegion[reg];
    m.set(cat, (m.get(cat) || 0) + 1);
  };
  bump("all");
  if (doc.isHot) {
    st.regionBuckets.hot.push(it);
    st.regionBits.hot[w] |= bit;
    bump("hot");
  }
  if (doc.domFlag) {
    st.regionBuckets.domestic.push(it);
    st.regionBits.domestic[w] |= bit;
    bump("domestic");
  } else {
    st.regionBuckets.overseas.push(it);
    st.regionBits.overseas[w] |= bit;
    bump("overseas");
  }
  if (doc.isDev) {
    st.regionBuckets.dev.push(it);
    st.regionBits.dev[w] |= bit;
    bump("dev");
  }
}

function finalizeRanks(st) {
  const { n, items, docs } = st;
  const order = new Int32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => (items[a].name || "").localeCompare(items[b].name || ""));
  for (let r = 0; r < n; r++) {
    docs[order[r]].rank = r;
  }
}

function packPostingEntry(arr, words) {
  if (arr.length >= 256) {
    const bs = new Uint32Array(words);
    for (let i = 0; i < arr.length; i++) {
      const id = arr[i];
      bs[id >>> 5] |= 1 << (id & 31);
    }
    return bs;
  }
  return Int32Array.from(arr);
}

function buildFinalIndexObject(st, postings) {
  return {
    items: st.items,
    docs: st.docs,
    byId: st.byId,
    words: st.words,
    postings,
    regionBuckets: st.regionBuckets,
    regionBits: st.regionBits,
    catBits: st.catBits,
    priceBits: st.priceBits,
    catCountsByRegion: st.catCountsByRegion,
    _accBits: new Uint32Array(st.words),
    _grpBits: new Uint32Array(st.words),
    _tmpBits: new Uint32Array(st.words),
    regionCounts: {
      all: st.n,
      hot: st.regionBuckets.hot.length,
      domestic: st.regionBuckets.domestic.length,
      overseas: st.regionBuckets.overseas.length,
      dev: st.regionBuckets.dev.length,
    },
  };
}

export function buildSearchIndex(items) {
  const st = initIndexState(items);
  for (let i = 0; i < st.n; i++) {
    indexSingleDoc(st, i);
  }
  finalizeRanks(st);
  const postings = new Map();
  for (const [k, arr] of st.postingsRaw.entries()) {
    postings.set(k, packPostingEntry(arr, st.words));
  }
  return buildFinalIndexObject(st, postings);
}

/**
 * Chunked async builder obeying the 50ms main-thread budget (modern-web-guidance: break-up-long-tasks).
 * Uses `scheduler.yield()` when available with `setTimeout(0)` fallback.
 */
export async function buildSearchIndexChunked(items, yieldFn = defaultYieldToMain, budgetMs = 50) {
  const st = initIndexState(items);
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const safeBudget = Math.max(10, budgetMs - 5);
  let deadline = now() + safeBudget;

  for (let i = 0; i < st.n; i++) {
    indexSingleDoc(st, i);
    if ((i & 31) === 31 && now() >= deadline) {
      await yieldFn();
      deadline = now() + safeBudget;
    }
  }

  if (now() >= deadline - 10) {
    await yieldFn();
    deadline = now() + safeBudget;
  }
  finalizeRanks(st);

  if (now() >= deadline - 5) {
    await yieldFn();
    deadline = now() + safeBudget;
  }

  const postings = new Map();
  let packed = 0;
  for (const [k, arr] of st.postingsRaw.entries()) {
    postings.set(k, packPostingEntry(arr, st.words));
    packed++;
    if ((packed & 255) === 255 && now() >= deadline) {
      await yieldFn();
      deadline = now() + safeBudget;
    }
  }

  return buildFinalIndexObject(st, postings);
}

/**
 * Computes candidate doc bitset into index._accBits using zero-allocation O(N/32) bitwise ops.
 * Returns: 0 = empty, 1 = _accBits populated, -1 = unindexable query (caller scans filtered docs).
 */
function populateCandidateBitset(index, groups, region, category, pricing) {
  const words = index.words;
  const acc = index._accBits;
  const grp = index._grpBits;
  const tmp = index._tmpBits;
  let accInit = false;

  const applyMask = (mask) => {
    if (!mask) return false;
    if (!accInit) {
      acc.set(mask);
      accInit = true;
    } else {
      for (let w = 0; w < words; w++) acc[w] &= mask[w];
    }
    return true;
  };

  if (region && region !== "all" && region !== "favorites") {
    if (!applyMask(index.regionBits[region])) return 0;
  }
  if (category && category !== "全部") {
    if (!applyMask(index.catBits.get(category))) return 0;
  }
  if (pricing && pricing !== "all") {
    if (!applyMask(index.priceBits.get(pricing))) return 0;
  }

  for (let g = 0; g < groups.length; g++) {
    const alts = groups[g];
    grp.fill(0);
    let anyHit = false;
    for (let a = 0; a < alts.length; a++) {
      const grams = queryGramsForTerm(alts[a]);
      if (grams.length === 0) return -1;
      let sparse = null;
      let dense = null;
      let empty = false;
      for (let k = 0; k < grams.length; k++) {
        const pl = index.postings.get(grams[k]);
        if (!pl) {
          empty = true;
          break;
        }
        if (pl instanceof Uint32Array) {
          if (!dense) dense = [pl];
          else dense.push(pl);
        } else {
          if (!sparse) sparse = [pl];
          else sparse.push(pl);
        }
      }
      if (empty) continue;
      if (sparse) {
        if (sparse.length > 1) sparse.sort((x, y) => x.length - y.length);
        let cur = sparse[0];
        const cap = Math.min(sparse.length, 4);
        for (let k = 1; k < cap && cur.length > 0; k++) {
          cur = intersectSorted(cur, sparse[k]);
        }
        if (cur.length === 0) continue;
        if (dense) {
          const d0 = dense[0];
          const d1 = dense.length > 1 ? dense[1] : null;
          for (let p = 0; p < cur.length; p++) {
            const id = cur[p];
            const w = id >>> 5;
            const b = 1 << (id & 31);
            if ((d0[w] & b) && (!d1 || (d1[w] & b))) {
              grp[w] |= b;
              anyHit = true;
            }
          }
        } else {
          for (let p = 0; p < cur.length; p++) {
            const id = cur[p];
            grp[id >>> 5] |= 1 << (id & 31);
          }
          anyHit = true;
        }
      } else if (dense) {
        if (dense.length === 1) {
          const d0 = dense[0];
          for (let w = 0; w < words; w++) grp[w] |= d0[w];
          anyHit = true;
        } else {
          tmp.set(dense[0]);
          const cap = Math.min(dense.length, 4);
          for (let k = 1; k < cap; k++) {
            const dk = dense[k];
            for (let w = 0; w < words; w++) tmp[w] &= dk[w];
          }
          let nz = 0;
          for (let w = 0; w < words; w++) {
            const v = tmp[w];
            grp[w] |= v;
            nz |= v;
          }
          if (nz !== 0) anyHit = true;
        }
      }
    }
    if (!anyHit) return 0;
    if (!accInit) {
      acc.set(grp);
      accInit = true;
    } else {
      let nonZero = 0;
      for (let w = 0; w < words; w++) {
        const v = acc[w] & grp[w];
        acc[w] = v;
        nonZero |= v;
      }
      if (nonZero === 0) return 0;
    }
  }

  return accInit ? 1 : -1;
}

function hasAnyTrendingBoost(trendingById) {
  if (!trendingById) return false;
  for (const k in trendingById) {
    if (trendingById[k] > 0) return true;
  }
  return false;
}

/**
 * High-speed search with optional filters, click-boost, and top-K partial selection.
 * Guarantees 100% result, order & score equivalence with brute-force linear scan.
 */
export function searchIndexed(
  index,
  { groups = [], region = "all", category = "全部", pricing = "all", favorites = null, trendingById = null, trendingOnly = false, limit = 0 } = {}
) {
  const docs = index.docs;
  const hasQuery = groups.length > 0;
  const hasBoost = hasAnyTrendingBoost(trendingById);
  const scored = [];
  const favOnly = region === "favorites";

  const status = hasQuery || region !== "all" || (category && category !== "全部") || (pricing && pricing !== "all")
    ? populateCandidateBitset(index, groups, region, category, pricing)
    : -1;

  if (status === 0) {
    scored.totalCount = 0;
    return scored;
  }

  if (status === 1) {
    const acc = index._accBits;
    const words = index.words;
    for (let w = 0; w < words; w++) {
      let bits = acc[w];
      const base = w << 5;
      while (bits !== 0) {
        const lsb = bits & -bits;
        const idx = base + 31 - Math.clz32(lsb);
        bits ^= lsb;
        const doc = docs[idx];
        const it = doc.it;
        if (favOnly && (!favorites || !favorites.has(it.id))) continue;
        if (!hasQuery) {
          const boost = hasBoost ? (trendingById[it.id] || 0) * 25 : 0;
          scored.push({ sc: (it.score || 0) + boost, rank: doc.rank, it });
        } else {
          const sc = scoreDoc(doc, groups);
          if (sc >= 0) {
            const boost = hasBoost ? (trendingById[it.id] || 0) * 15 : 0;
            scored.push({ sc: sc + boost, rank: doc.rank, it });
          }
        }
      }
    }
  } else {
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      const it = doc.it;
      if (region === "domestic" && !doc.domFlag) continue;
      if (region === "overseas" && doc.domFlag) continue;
      if (region === "hot" && !doc.isHot) continue;
      if (region === "dev" && !doc.isDev) continue;
      if (favOnly && (!favorites || !favorites.has(it.id))) continue;
      if (category && category !== "全部" && it.category !== category) continue;
      if (pricing && pricing !== "all" && (it.pricing || "免费额度") !== pricing) continue;
      if (!hasQuery) {
        const boost = hasBoost ? (trendingById[it.id] || 0) * 25 : 0;
        scored.push({ sc: (it.score || 0) + boost, rank: doc.rank, it });
      } else {
        const sc = scoreDoc(doc, groups);
        if (sc >= 0) {
          const boost = hasBoost ? (trendingById[it.id] || 0) * 15 : 0;
          scored.push({ sc: sc + boost, rank: doc.rank, it });
        }
      }
    }
  }

  const needsSort = hasQuery || trendingOnly || hasBoost;
  if (needsSort) {
    const cmp = trendingOnly && trendingById
      ? (a, b) => (trendingById[b.it.id] || 0) - (trendingById[a.it.id] || 0) || b.sc - a.sc || a.rank - b.rank
      : (a, b) => b.sc - a.sc || a.rank - b.rank;

    if (limit > 0 && limit < scored.length && scored.length > 64) {
      const top = scored.slice(0, limit);
      top.sort(cmp);
      let worst = top[limit - 1];
      for (let i = limit; i < scored.length; i++) {
        const cur = scored[i];
        if (cmp(cur, worst) < 0) {
          let pos = limit - 1;
          while (pos > 0 && cmp(cur, top[pos - 1]) < 0) {
            top[pos] = top[pos - 1];
            pos--;
          }
          top[pos] = cur;
          worst = top[limit - 1];
        }
      }
      top.totalCount = scored.length;
      return top;
    }
    scored.sort(cmp);
  }

  if (limit > 0 && scored.length > limit) {
    const sliced = scored.slice(0, limit);
    sliced.totalCount = scored.length;
    return sliced;
  }

  scored.totalCount = scored.length;
  return scored;
}
