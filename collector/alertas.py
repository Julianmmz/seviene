"""Alertas oficiales del SMN en formato CAP (CC BY 4.0): avisos a muy corto plazo y alertas por color."""
import concurrent.futures as cf, datetime as dt, json, re, sys
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path

import requests
from shapely.geometry import Polygon

BASE = "https://ssl.smn.gob.ar/"
ACP, ALL = BASE + "feeds/CAP/avisocortoplazo/rss_acpCAP.xml", BASE + "CAP/AR.php"
UTC, H = dt.timezone.utc, dt.timedelta(hours=1)
LEVEL = {"Moderate": 1, "Severe": 2, "Extreme": 3}


def get(url):
    r = requests.get(url, timeout=25)
    r.raise_for_status()
    return r


def parse(url):
    r = get(url)
    root = ET.fromstring(r.content.strip())
    g = lambda t: next(((e.text or "").strip() for e in root.iter() if e.tag.rsplit("}", 1)[-1] == t), "")
    polys = []
    for e in root.iter():
        if e.tag.endswith("polygon") and e.text:
            pts = [tuple(map(float, p.split(","))) for p in e.text.split()]
            if len(pts) > 3:
                p = Polygon(pts).buffer(0).simplify(.02)
                polys += [[[round(a, 2), round(b, 2)] for a, b in q.exterior.coords] for q in getattr(p, "geoms", [p]) if not q.is_empty]
    lm = r.headers.get("last-modified")
    return {"k": "acp" if "avisocortoplazo" in url else "alerta", "ev": g("event").capitalize(), "n": LEVEL.get(g("severity"), 0),
            "txt": g("description"), "sent": g("sent"), "from": g("onset") or g("sent"), "to": g("expires"),
            "vale": g("status") == "Actual" and g("msgType") != "Cancel",
            "lm": parsedate_to_datetime(lm).isoformat() if lm else None, "polys": polys}


def mislabeled(items):
    """El SMN escribe la hora UTC con el rótulo -03:00. Se comprueba contra la fecha real del archivo,
    para seguir andando bien si un día lo corrigen."""
    d = sorted((dt.datetime.fromisoformat(i["lm"]) - dt.datetime.fromisoformat(i["sent"])) / H for i in items if i["k"] == "acp" and i["lm"])
    return d[len(d) // 2] < -1.5 if d else True


def update(out, now):
    path, cache_path = out / "alertas.json", out.parent.parent / "collector/cap-cache.json"
    cache = json.loads(cache_path.read_text()) if cache_path.exists() else {}
    urls = dict.fromkeys(re.findall(r"https://ssl\.smn\.gob\.ar/feeds/CAP/[\w/]+_es\.xml|https://ssl\.smn\.gob\.ar/feeds/CAP/xml_generados/[\w-]+\.xml",
                                    get(ACP).text + get(ALL).text))
    new, bad = [u for u in urls if u not in cache], 0
    with cf.ThreadPoolExecutor(6) as ex:  # cada archivo se baja una sola vez
        for u, f in [(u, ex.submit(parse, u)) for u in new]:
            try:
                cache[u] = f.result()
            except Exception:
                bad += 1
    cache = {u: cache[u] for u in urls if u in cache}
    if bad > len(urls) / 10:
        raise RuntimeError(f"fallaron {bad} de {len(urls)} alertas")
    items, wrong = list(cache.values()), mislabeled(cache.values())

    def t(s):
        d = dt.datetime.fromisoformat(s)
        return d.replace(tzinfo=UTC) if wrong else d.astimezone(UTC)
    live = [{**{k: i[k] for k in ("k", "ev", "n", "txt", "polys")}, "from": t(i["from"]).isoformat(), "to": t(i["to"]).isoformat()}
            for i in items if i["vale"] and i["n"] and i["polys"] and t(i["to"]) > now and t(i["from"]) < now + 24 * H]
    cache_path.write_text(json.dumps(cache))
    path.write_text(json.dumps({"time": now.isoformat(), "items": live}, ensure_ascii=False, separators=(",", ":")))
    print("alertas SMN:", sum(i["k"] == "acp" for i in live), "avisos a corto plazo,", sum(i["k"] != "acp" for i in live),
          "alertas; bajadas", len(new), "fallidas", bad, "hora mal rotulada", wrong)


if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / "web/data")
    try:
        update(out, dt.datetime.now(UTC))
    except Exception as e:  # sin alertas la app avisa que faltan; los demás datos siguen
        print("::warning::no se pudieron leer las alertas del SMN:", type(e).__name__, e)
