#!/usr/bin/env python3
"""Direct 14-platform real-time hotlist fetcher with per-platform uapis.cn fallback."""
from concurrent.futures import ThreadPoolExecutor, as_completed
import datetime
import html
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
CST = datetime.timezone(datetime.timedelta(hours=8))

PLATFORMS = [
    ("bilibili", "哔哩哔哩", "B站", "#00A1D6", "https://www.bilibili.com/favicon.ico", "bilibili"),
    ("weibo", "微博", "微博", "#E6162D", "https://weibo.com/favicon.ico", "weibo"),
    ("zhihu", "知乎", "知乎", "#0084FF", "https://www.zhihu.com/favicon.ico", "zhihu"),
    ("baidu", "百度", "百度", "#2932E1", "https://www.baidu.com/favicon.ico", "baidu"),
    ("douyin", "抖音", "抖音", "#FE2C55", "https://img.dkdun.cn/v1/2025/27/9d7a17b101ebf500.png", "douyin"),
    ("doubannew", "豆瓣", "豆瓣", "#00B51D", "https://www.douban.com/favicon.ico", "douban-movie"),
    ("tieba", "百度贴吧", "贴吧", "#4E6EF2", "https://tieba.baidu.com/favicon.ico", "tieba"),
    ("sspai", "少数派", "少数派", "#D23C2E", "https://img.dkdun.cn/v1/2025/27/9e4b36edf0385214.png", "sspai"),
    ("ithome", "IT之家", "IT之家", "#D23C2E", "https://www.ithome.com/favicon.ico", "ithome"),
    ("thepaper", "澎湃新闻", "澎湃", "#1E88E5", "https://www.thepaper.cn/favicon.ico", "thepaper"),
    ("toutiao", "今日头条", "头条", "#FF6600", "https://img.dkdun.cn/v1/2025/27/61d8b1a67798785a.png", "toutiao"),
    ("36kr", "36氪", "36氪", "#1890FF", "https://36kr.com/favicon.ico", "36kr"),
    ("juejin", "掘金", "掘金", "#007FFF", "https://img.dkdun.cn/v1/2025/27/1e33e734f2dd2a64.png", "juejin"),
    ("csdn", "CSDN", "CSDN", "#FC5531", "https://img.dkdun.cn/v1/2025/27/cd1895eca1727062.png", "csdn"),
]


def _now_cst_str():
    return datetime.datetime.now(CST).strftime("%Y-%m-%d %H:%M:%S")


def _iso_to_cst(raw):
    s = str(raw or "").strip()
    if not s:
        return _now_cst_str()
    try:
        dt = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            return dt.strftime("%Y-%m-%d %H:%M:%S")
        return dt.astimezone(CST).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return s[:19]


def _clean_text(val):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", str(val or "")))).strip()


def _http_get(url, timeout=10, method="GET", body=None, headers=None):
    hdrs = {"User-Agent": UA, "Accept": "application/json,text/plain,*/*"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", "replace")


def _item(title, url, hot="", is_hot=False, is_new=False, is_rising=False):
    t = _clean_text(title)
    u = html.unescape(str(url or "").strip())
    if not t or not u.startswith(("http://", "https://")):
        return None
    return {
        "title": t,
        "url": u,
        "hot_value": str(hot or ""),
        "is_hot": bool(is_hot),
        "is_new": bool(is_new),
        "is_rising": bool(is_rising),
    }


def _fetch_direct(pid):
    updated = _now_cst_str()
    items = []
    if pid == "bilibili":
        d = json.loads(_http_get("https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all", headers={"Referer": "https://www.bilibili.com/"}))
        for it in (d.get("data") or {}).get("list") or []:
            bvid = it.get("bvid") or ""
            stat = it.get("stat") or {}
            row = _item(it.get("title"), f"https://www.bilibili.com/video/{bvid}" if bvid else it.get("short_link_v2"), stat.get("view", ""), is_hot=int(stat.get("his_rank") or 99) <= 3)
            if row:
                items.append(row)
    elif pid == "weibo":
        d = json.loads(_http_get("https://weibo.com/ajax/side/hotSearch", headers={"Referer": "https://weibo.com/"}))
        for it in (d.get("data") or {}).get("realtime") or []:
            if it.get("is_ad") or it.get("ad_channel"):
                continue
            word = _clean_text(it.get("word") or it.get("note") or "")
            label = str(it.get("icon_desc") or it.get("label_name") or "")
            row = _item(it.get("note") or word, f"https://s.weibo.com/weibo?q={urllib.parse.quote(word)}", it.get("num", ""), is_hot=label in ("热", "沸", "爆"), is_new=label == "新")
            if row:
                items.append(row)
    elif pid == "zhihu":
        d = json.loads(_http_get("https://www.zhihu.com/api/v3/feed/topstory/hot-list-web?limit=30&desktop=true", headers={"Referer": "https://www.zhihu.com/hot"}))
        for it in d.get("data") or []:
            tgt = it.get("target") or {}
            lbl = (it.get("card_label") or {}).get("type") or ""
            row = _item((tgt.get("title_area") or {}).get("text"), (tgt.get("link") or {}).get("url"), (tgt.get("metrics_area") or {}).get("text", ""), is_hot=lbl in ("boiling", "hot"), is_new=lbl == "new")
            if row:
                items.append(row)
    elif pid == "baidu":
        d = json.loads(_http_get("https://top.baidu.com/api/board?platform=wise&tab=realtime"))
        cards = (d.get("data") or {}).get("cards") or []
        raw_list = (((cards[0].get("content") or [{}])[0]).get("content") or []) if cards else []
        for it in raw_list:
            if it.get("isTop"):
                continue
            w = _clean_text(it.get("word") or it.get("query") or "")
            tag = str(it.get("hotTag") or "")
            row = _item(w, it.get("url") or f"https://www.baidu.com/s?wd={urllib.parse.quote(w)}", it.get("hotScore", ""), is_hot=tag == "3", is_new=tag == "1")
            if row:
                items.append(row)
    elif pid == "douyin":
        d = json.loads(_http_get("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/"))
        if d.get("active_time"):
            updated = str(d["active_time"])[:19]
        for it in d.get("word_list") or []:
            w = _clean_text(it.get("word") or "")
            lbl = int(it.get("label") or 0)
            row = _item(w, f"https://www.douyin.com/search/{urllib.parse.quote(w)}", it.get("hot_value", ""), is_hot=lbl == 3, is_new=lbl == 1, is_rising=lbl == 2)
            if row:
                items.append(row)
    elif pid == "doubannew":
        d = json.loads(_http_get("https://m.douban.com/rexxar/api/v2/subject_collection/movie_real_time_hotest/items?count=25", headers={"Referer": "https://m.douban.com/movie/"}))
        for it in d.get("subject_collection_items") or []:
            sid = it.get("id") or ""
            rt = it.get("rating") or {}
            hv = f"{rt['value']}分" if (rt.get("value") or 0) > 0 else (f"{rt['count']}人评价" if (rt.get("count") or 0) > 0 else "")
            row = _item(it.get("title"), f"https://movie.douban.com/subject/{sid}/" if sid else it.get("url"), hv)
            if row:
                items.append(row)
    elif pid == "tieba":
        d = json.loads(_http_get("https://tieba.baidu.com/hottopic/browse/topicList"))
        for it in ((d.get("data") or {}).get("bang_topic") or {}).get("topic_list") or []:
            tag = int(it.get("tag") or 0)
            row = _item(it.get("topic_name"), it.get("topic_url"), it.get("discuss_num", ""), is_hot=tag == 2, is_new=tag == 1)
            if row:
                items.append(row)
    elif pid == "sspai":
        d = json.loads(_http_get("https://sspai.com/api/v1/article/tag/page/get?limit=25&tag=%E7%83%AD%E9%97%A8%E6%96%87%E7%AB%A0"))
        for it in d.get("data") or []:
            aid = it.get("id")
            likes = it.get("like_count") or 0
            row = _item(it.get("title"), f"https://sspai.com/post/{aid}" if aid else "", f"{likes}赞" if likes else "")
            if row:
                items.append(row)
    elif pid == "ithome":
        root = ET.fromstring(_http_get("https://www.ithome.com/rss/"))
        for it in root.findall("./channel/item")[:30]:
            row = _item(it.findtext("title"), it.findtext("link"))
            if row:
                items.append(row)
    elif pid == "thepaper":
        d = json.loads(_http_get("https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar"))
        for it in (d.get("data") or {}).get("hotNews") or []:
            cid = it.get("contId")
            row = _item(it.get("name"), f"https://www.thepaper.cn/newsDetail_forward_{cid}" if cid else "", it.get("praiseTimes", ""))
            if row:
                items.append(row)
    elif pid == "toutiao":
        d = json.loads(_http_get("https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc"))
        for it in d.get("data") or []:
            cid = it.get("ClusterIdStr") or it.get("ClusterId") or ""
            lbl = str(it.get("Label") or "").lower()
            url = f"https://www.toutiao.com/trending/{cid}/" if cid else it.get("Url")
            row = _item(it.get("Title"), url, it.get("HotValue", ""), is_hot=lbl in ("hot", "boiling"), is_new=lbl == "new")
            if row:
                items.append(row)
    elif pid == "36kr":
        body = json.dumps({"partner_id": "wap", "param": {"siteId": 1, "platformId": 2}, "timestamp": int(time.time() * 1000)}).encode()
        d = json.loads(_http_get("https://gateway.36kr.com/api/mis/nav/home/nav/rank/hot", method="POST", body=body, headers={"Content-Type": "application/json", "Origin": "https://m.36kr.com", "Referer": "https://m.36kr.com/"}))
        for it in (d.get("data") or {}).get("hotRankList") or []:
            tm = it.get("templateMaterial") or {}
            iid = it.get("itemId") or tm.get("itemId")
            row = _item(tm.get("widgetTitle"), f"https://36kr.com/p/{iid}" if iid else "", tm.get("statRead", ""))
            if row:
                items.append(row)
    elif pid == "juejin":
        d = json.loads(_http_get("https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot"))
        for it in d.get("data") or []:
            c = it.get("content") or {}
            cnt = it.get("content_counter") or {}
            cid = c.get("content_id")
            row = _item(c.get("title"), f"https://juejin.cn/post/{cid}" if cid else "", cnt.get("hot_rank") or cnt.get("view") or "")
            if row:
                items.append(row)
    elif pid == "csdn":
        d = json.loads(_http_get("https://blog.csdn.net/phoenix/web/blog/hot-rank?page=0&pageSize=25"))
        for it in d.get("data") or []:
            row = _item(it.get("articleTitle"), it.get("articleDetailUrl"), it.get("pcHotRankScore") or it.get("hotRankScore") or "")
            if row:
                items.append(row)
    return items[:30], updated


def _fetch_uapis(uapis_slug):
    d = json.loads(_http_get(f"https://uapis.cn/api/v1/misc/hotboard?type={urllib.parse.quote(uapis_slug)}", timeout=9))
    updated = _iso_to_cst(d.get("update_time"))
    items = []
    for it in (d.get("list") or [])[:30]:
        row = _item(it.get("title"), it.get("url"), it.get("hot_value", ""))
        if row:
            items.append(row)
    return items, updated


def _fetch_one(spec):
    pid, name, short_name, color, icon, uapis_slug = spec
    items, updated, src = [], "", "direct"
    try:
        items, updated = _fetch_direct(pid)
    except Exception:
        items = []
    if not items and uapis_slug:
        try:
            items, updated = _fetch_uapis(uapis_slug)
            src = "uapis"
        except Exception:
            items = []
    if not items:
        return None
    return {
        "id": pid,
        "name": name,
        "short_name": short_name,
        "icon": icon,
        "color": color,
        "updated_at": updated or _now_cst_str(),
        "items": items,
        "_src": src,
    }


def fetch_hotlist_platforms():
    results = {}
    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(_fetch_one, spec): spec[0] for spec in PLATFORMS}
        for fut in as_completed(futs):
            pid = futs[fut]
            try:
                res = fut.result()
                if res:
                    results[pid] = res
            except Exception:
                pass
    ordered = []
    for spec in PLATFORMS:
        res = results.get(spec[0])
        if res:
            res.pop("_src", None)
            ordered.append(res)
    return ordered
