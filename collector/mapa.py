"""Genera una sola vez web/data/mapa.json (límites) y lugares.json (localidades).
Uso: python collector/mapa.py provincias.geojson localidades.csv countries-50m.json"""
import csv, json, sys
from pathlib import Path
import topojson
from shapely.geometry import box, mapping, shape
out = Path(__file__).parent.parent / "web/data"
BOX = box(-85, -60, -40, -10)

def r(c):
    return [r(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 2), round(c[1], 2)]

def feat(g, **p):
    m = mapping(g)
    return {"type": "Feature", "properties": p, "geometry": {"type": m["type"], "coordinates": r(m["coordinates"])}}

pv = json.load(open(sys.argv[1]))
pv = json.loads(topojson.Topology(pv, toposimplify=.02, prevent_oversimplify=True).to_geojson())
F = [feat(shape(f["geometry"]).buffer(0).intersection(box(-76, -56, -52, -20)), ar=1) for f in pv["features"]]
w = json.load(open(sys.argv[3]))
(kx, ky), (dx, dy) = w["transform"]["scale"], w["transform"]["translate"]

def arc(i):
    x = y = 0
    pts = []
    for a, b in w["arcs"][i if i >= 0 else ~i]:
        x, y = x + a, y + b
        pts.append((x * kx + dx, y * ky + dy))
    return pts if i >= 0 else pts[::-1]

def ring(ids):
    pts = []
    for i in ids:
        pts += arc(i)[1 if pts else 0:]
    return pts

for g in w["objects"]["countries"]["geometries"]:
    if g["properties"]["name"] in ("Chile", "Bolivia", "Paraguay", "Brazil", "Uruguay", "Peru"):
        s = shape({"type": "MultiPolygon", "coordinates": [[ring(q) for q in poly] for poly in (g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]])]}).buffer(0).intersection(BOX)
        F.insert(0, feat(s, ar=0))
(out / "mapa.json").write_text(json.dumps({"type": "FeatureCollection", "features": F}, separators=(",", ":")))
L = {}
for x in csv.DictReader(open(sys.argv[2])):
    L.setdefault((x["nombre"].strip(), x["provincia_nombre"]), [round(float(x["centroide_lat"]), 3), round(float(x["centroide_lon"]), 3)])
(out / "lugares.json").write_text(json.dumps([[n, p, *c] for (n, p), c in sorted(L.items())], ensure_ascii=False, separators=(",", ":")))
