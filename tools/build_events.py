"""Build the Events tab data from events/world.json (the curated list).

- Finds photos of past editions on Wikimedia Commons (freely licensed; credit kept with each photo).
- Writes events/data.json (what the app reads) and one calendar file per event in events/ics/.

Runs in GitHub Actions (.github/workflows/events.yml). Standard library only.
If Wikimedia can't be reached, the photos found last time are kept.
"""
from __future__ import annotations

import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "events" / "world.json"
OUT = ROOT / "events" / "data.json"
ICS = ROOT / "events" / "ics"
UA = "events-page-builder/1.0 (GitHub Actions; static site)"
MAX_PHOTOS = 5
SKIP = re.compile(r"logo|icon|flag|map|locator|signature|coat[_ ]of[_ ]arms|wappen|emblem|diagram|chart|plan\b|seal|poster|\.svg$|\.gif$|\.tif", re.I)
CATEGORY = {"classic": "Classic cars", "new": "New cars", "moto": "Motorcycles", "whisky": "Whisky",
            "wine": "Wine", "cigars": "Cigars", "movies": "Movies",
            "edm": "Electronic music"}


# ── Wikimedia ───────────────────────────────────────────────

_last = [0.0]
PAUSE = 1.5  # seconds between requests: Wikimedia throttles bursts


def get(url: str, params: dict) -> dict:
    q = url + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": "2", "maxlag": 5})
    req = urllib.request.Request(q, headers={"User-Agent": UA, "Accept-Encoding": "identity"})
    for attempt in range(6):
        wait = _last[0] + PAUSE - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.monotonic()
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.load(r)
            if "error" not in d:
                return d
            # a busy server answers 200 with an "error" body (maxlag): that is not "no results"
            code = d["error"].get("code", "")
            if attempt == 5 or code not in ("maxlag", "ratelimited", "readonly", "cirrussearch-too-busy-error"):
                raise RuntimeError(f"Wikimedia: {code} {d['error'].get('info', '')[:120]}")
            time.sleep(8 * (attempt + 1))
        except urllib.error.HTTPError as e:
            if attempt == 5 or e.code not in (429, 500, 502, 503, 504):
                raise
            retry = e.headers.get("Retry-After")
            time.sleep(min(int(retry) if retry and retry.isdigit() else 15 * (attempt + 1), 90))
        except OSError:
            if attempt == 5:
                raise
            time.sleep(5 * (attempt + 1))
    return {}


def strip_tags(s: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


def photo(page: dict) -> dict | None:
    info = (page.get("imageinfo") or [None])[0]
    if not info or SKIP.search(page.get("title", "")):
        return None
    if info.get("mime") not in ("image/jpeg", "image/png", "image/webp"):
        return None
    if (info.get("width") or 0) < 640 or (info.get("height") or 0) < 360:
        return None
    meta = info.get("extmetadata") or {}
    lic = strip_tags((meta.get("LicenseShortName") or {}).get("value", ""))
    if not lic:
        return None
    return {
        "src": info.get("thumburl") or info["url"],
        "w": info.get("thumbwidth") or info.get("width"), "h": info.get("thumbheight") or info.get("height"),
        "credit": strip_tags((meta.get("Artist") or {}).get("value", ""))[:80] or "Unknown author",
        "license": lic, "page": info.get("descriptionurl"),
    }


IMGPROPS = {"prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 1200,
            "iiextmetadatafilter": "Artist|LicenseShortName"}


def commons_search(query: str) -> list[dict]:
    d = get("https://commons.wikimedia.org/w/api.php", {
        "action": "query", "generator": "search", "gsrnamespace": 6, "gsrlimit": 12,
        "gsrsearch": f"{query} filetype:bitmap", **IMGPROPS})
    pages = sorted(d.get("query", {}).get("pages", []), key=lambda p: p.get("index", 99))
    return [p for p in (photo(pg) for pg in pages) if p]


def article_photos(wiki: str) -> list[dict]:
    lang, _, title = wiki.partition(":")
    d = get(f"https://{lang}.wikipedia.org/w/api.php", {
        "action": "query", "titles": title, "redirects": 1, "generator": "images", "gimlimit": 30, **IMGPROPS})
    pages = d.get("query", {}).get("pages", [])
    return [p for p in (photo(pg) for pg in pages) if p]


def find_photos(ev: dict) -> list[dict]:
    found, seen = [], set()
    c = ev.get("commons") or f'"{ev["name"]}"'
    queries = c if isinstance(c, list) else [c]
    skip = re.compile(ev["photo_skip"], re.I) if ev.get("photo_skip") else None
    for getter, arg in [(commons_search, q) for q in queries] + ([(article_photos, ev["wiki"])] if ev.get("wiki") else []):
        try:
            for p in getter(arg):
                if p["page"] not in seen and not (skip and skip.search(p["page"])):
                    seen.add(p["page"])
                    found.append(p)
        except Exception as e:  # keep going; old photos are kept by the caller
            print(f"  {ev['id']}: {getter.__name__} failed: {e}")
            raise  # all-or-nothing, so a throttled run never replaces good photos with fewer
        if len(found) >= MAX_PHOTOS:
            break
    return found[:MAX_PHOTOS]


# ── calendar files ──────────────────────────────────────────

def esc(s: str) -> str:
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def fold(line: str) -> str:
    out, cur = [], ""
    for ch in line:
        if len((cur + ch).encode("utf-8")) > 74:
            out.append(cur)
            cur = " " + ch
        else:
            cur += ch
    return "\r\n".join(out + [cur])


def span(nxt: dict) -> tuple[date, date, bool]:
    """(first day, last day, month_only)"""
    s = nxt["start"]
    if len(s) == 7:
        d = date.fromisoformat(s + "-01")
        return d, d, True
    first = date.fromisoformat(s)
    return first, date.fromisoformat(nxt.get("end") or s), False


def ics(ev: dict) -> str:
    """One calendar file per event; an edition with more dates (a second weekend) gets one entry for each."""
    nxt = ev["next"]
    body = [l for d in [nxt, *nxt.get("more", [])] for l in vevent(ev, {**nxt, **d})]
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tracker app//World events//EN", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", *body, "END:VCALENDAR"]
    return "\r\n".join(fold(l) for l in lines) + "\r\n"


def vevent(ev: dict, nxt: dict) -> list[str]:
    first, last, month_only = span(nxt)
    title = ev["name"]
    if month_only:
        title += f" — dates TBA ({first:%B %Y})"
    elif nxt["status"] != "confirmed":
        title += " (expected dates)"
    status = {"confirmed": "Dates confirmed by the organisers.",
              "expected": "Expected dates, based on the usual timing — check the official site.",
              "uncertain": "This edition is uncertain."}[nxt["status"]]
    desc = "\n\n".join(x for x in [ev["desc"], status, nxt.get("note"), f"Usually: {ev['usual']}", ev.get("url")] if x)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    alarms = ([("-P30D", "in 30 days"), ("-P1D", "tomorrow")] if not month_only
              else [("PT9H", "this month — check the dates")])
    lines = [
        "BEGIN:VEVENT", f"UID:{ev['id']}-{nxt['start']}@events.tracker-app", f"DTSTAMP:{stamp}",
        f"DTSTART;VALUE=DATE:{first:%Y%m%d}", f"DTEND;VALUE=DATE:{last + timedelta(days=1):%Y%m%d}",
        f"SUMMARY:{esc(title)}", f"LOCATION:{esc(', '.join(x for x in [ev.get('venue'), ev['city']] if x))}",
        f"DESCRIPTION:{esc(desc)}", *([f"URL:{ev['url']}"] if ev.get("url") else []),
        "TRANSP:TRANSPARENT",
    ]
    for trig, when in alarms:
        lines += ["BEGIN:VALARM", "ACTION:DISPLAY", f"TRIGGER:{trig}", f"DESCRIPTION:{esc(ev['name'] + ' ' + when)}", "END:VALARM"]
    return lines + ["END:VEVENT"]


# ── main ────────────────────────────────────────────────────

def main(fetch_photos: bool = True, only_changed: bool = False) -> None:
    """only_changed: look up photos just for events that have none or whose photo settings changed (fast, used on pushes)."""
    src = json.loads(SRC.read_text(encoding="utf-8"))
    old, prev = {}, {}
    if OUT.exists():
        prev = {e["id"]: e for e in json.loads(OUT.read_text(encoding="utf-8")).get("events", [])}
        old = {k: e.get("photos", []) for k, e in prev.items()}
    ids = [e["id"] for e in src["events"]]
    assert len(ids) == len(set(ids)), "duplicate event ids"
    ICS.mkdir(parents=True, exist_ok=True)
    events, failures, looked = [], 0, 0
    for ev in src["events"]:
        for c in ev["cats"]:
            assert c in CATEGORY, f"{ev['id']}: unknown category {c}"
        for d in [ev["next"], *ev["next"].get("more", [])]:
            span(d)  # validates dates
        photos = old.get(ev["id"], [])
        if ev.get("photo_skip"):
            photos = [p for p in photos if not re.search(ev["photo_skip"], p["page"], re.I)]
        same = all(ev.get(k) == prev.get(ev["id"], {}).get(k) for k in ("commons", "wiki", "photo_skip", "name"))
        if fetch_photos and not (only_changed and photos and same and not prev[ev["id"]].get("photos_stale")):
            looked += 1
            try:
                photos = find_photos(ev) or photos
            except Exception:
                failures += 1
                ev["photos_stale"] = True  # the next push run looks again
        events.append({**ev, "photos": photos, "ics": f"events/ics/{ev['id']}.ics"})
        (ICS / f"{ev['id']}.ics").write_bytes(ics(ev).encode("utf-8"))
        print(f"{ev['id']}: {len(photos)} photos")
    for f in ICS.glob("*.ics"):
        if f.stem not in ids:
            f.unlink()
    OUT.write_text(json.dumps({"generated_at": datetime.now(timezone.utc).isoformat(timespec="minutes"),
                               "checked": src.get("checked"), "checked_cats": src.get("checked_cats", {}), "about": src.get("about"), "events": events},
                              ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(events)} events, {sum(bool(e['photos']) for e in events)} with photos, {failures} lookups failed")
    if looked and failures == looked:
        sys.exit("Wikimedia could not be reached")


if __name__ == "__main__":
    main(fetch_photos="--no-photos" not in sys.argv, only_changed="--changed" in sys.argv)
