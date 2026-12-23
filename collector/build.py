"""Arma los datos de la app: lluvia por satélite, su movimiento, rayos y modelo del SMN.

Uso: python collector/build.py [carpeta_salida]   (por defecto web/data)
Fuentes abiertas: GOES-19 (NOAA) y WRF-SMN (SMN Argentina, CC BY 2.5 AR), en AWS.
"""
import base64, concurrent.futures as cf, datetime as dt, io, json, math, re, sys
from pathlib import Path

import cv2, fsspec, h5py, numpy as np, requests
from pyproj import Transformer
from scipy.spatial import cKDTree

GOES = "https://noaa-goes19.s3.amazonaws.com"
WRF = "https://smn-ar-wrf.s3.amazonaws.com"
UTC = dt.timezone.utc
W, LON0, LON1, LAT0, LAT1 = 600, -76.0, -52.0, -56.0, -20.0
PAST, BACK, LEADS, HOURS = 7, 10, range(10, 121, 10), 48


def merc(lat):
    return np.arcsinh(np.tan(np.radians(lat)))


def grid(w):
    """Centros de celda de una grilla Mercator (la proyección que usa el mapa)."""
    h = round(w * (merc(LAT1) - merc(LAT0)) / math.radians(LON1 - LON0))
    lon = LON0 + (np.arange(w) + .5) / w * (LON1 - LON0)
    m = merc(LAT1) - (np.arange(h) + .5) / h * (merc(LAT1) - merc(LAT0))
    return np.meshgrid(lon, np.degrees(np.arctan(np.sinh(m))))


def s3_list(base, prefix):
    out, tok = [], ""
    while True:
        r = requests.get(base, params={"list-type": 2, "prefix": prefix,
                                       **({"continuation-token": tok} if tok else {})}, timeout=30)
        r.raise_for_status()
        out += re.findall(r"<Key>([^<]+)", r.text)
        m = re.search(r"<NextContinuationToken>([^<]+)", r.text)
        if not m:
            return out
        tok = m[1]


def goes_time(key):
    return dt.datetime.strptime(re.search(r"_s(\d{13})", key)[1], "%Y%j%H%M%S").replace(tzinfo=UTC)


def goes_keys(product, now, hours, match=""):
    ks = []
    for h in range(hours, -1, -1):
        ks += s3_list(GOES, f"{product}/{(now - dt.timedelta(hours=h)):%Y/%j/%H}/{match}")
    return sorted(ks, key=goes_time)


def read_remote(url, fn, tries=3):
    """Abre un netCDF remoto leyendo solo los bloques que hacen falta."""
    for i in range(tries):
        try:
            with fsspec.filesystem("http", client_kwargs={"trust_env": True}).open(url, block_size=1 << 20) as f, h5py.File(f) as h:
                return fn(h)
        except Exception:
            if i == tries - 1:
                raise


def read_bt(key, lon, lat):
    """Temperatura de tope de nube (banda 13) llevada a la grilla."""
    def fn(h):
        p = h["goes_imager_projection"].attrs
        H = float(np.ravel(p["perspective_point_height"])[0])
        lon0 = float(np.ravel(p["longitude_of_projection_origin"])[0])
        x, y = (h[k][()] * h[k].attrs["scale_factor"][0] + h[k].attrs["add_offset"][0] for k in "xy")
        X, Y = Transformer.from_crs("EPSG:4326", f"+proj=geos +h={H} +lon_0={lon0} +sweep=x +ellps=GRS80",
                                    always_xy=True).transform(lon, lat)
        cx, cy = (X / H - x[0]) / (x[1] - x[0]), (Y / H - y[0]) / (y[1] - y[0])
        x0, x1, y0, y1 = int(cx.min()) - 2, int(cx.max()) + 3, int(cy.min()) - 2, int(cy.max()) + 3
        d = h["CMI"]
        raw = d[y0:y1, x0:x1]
        bt = raw * d.attrs["scale_factor"][0] + d.attrs["add_offset"][0]
        bt = np.where(raw == d.attrs["_FillValue"][0], 300, bt).astype("f4")
        return cv2.remap(bt, (cx - x0).astype("f4"), (cy - y0).astype("f4"), cv2.INTER_LINEAR)
    return read_remote(f"{GOES}/{key}", fn)


def ir_rain(bt, k=1.0):
    """mm/h desde infrarrojo (Vicente et al. 1998, Auto-Estimator). Sobreestima en nubes altas sin
    lluvia: se resta el entorno para quedarse con los núcleos fríos y no con todo el yunque."""
    r = 1.1183e11 * np.exp(-3.6382e-2 * np.power(np.clip(bt, 180, 320), 1.2))
    core = cv2.GaussianBlur(bt, (0, 0), 12) - bt
    r = np.where(core > -2, r * np.clip((core + 2) / 6, 0, 1), 0) * k
    r = cv2.GaussianBlur(np.clip(r, 0, 80).astype("f4"), (0, 0), 1)
    return np.where(r < .5, 0, r)


def flow(bts):
    """Movimiento medio (píxeles por cuadro) de las nubes frías."""
    g = [np.clip((285 - cv2.GaussianBlur(b, (0, 0), 2)) * 2.8, 0, 255).astype("u1") for b in bts]
    fs = [cv2.calcOpticalFlowFarneback(a, b, None, .5, 5, 45, 4, 7, 1.5, 0) for a, b in zip(g, g[1:])]
    wt = (g[-1] / 255.0).astype("f4") + 1e-3
    f = np.median(fs, axis=0).astype("f4")
    den = cv2.GaussianBlur(wt, (0, 0), 15)
    return np.dstack([cv2.GaussianBlur(f[..., i] * wt, (0, 0), 15) / den for i in (0, 1)])


def advect(r, f, steps):
    h, w = r.shape
    x, y = np.meshgrid(np.arange(w, dtype="f4"), np.arange(h, dtype="f4"))
    X, Y = x.copy(), y.copy()
    for _ in range(steps):
        X -= cv2.remap(f[..., 0], X, Y, 1, borderMode=cv2.BORDER_REPLICATE)
        Y -= cv2.remap(f[..., 1], X, Y, 1, borderMode=cv2.BORDER_REPLICATE)
    return cv2.remap(r, X, Y, 1)


def csi(pred, obs, thr=1.0):
    p, o = pred >= thr, obs >= thr
    n = (p | o).sum()
    return round(float((p & o).sum() / n), 2) if n else None


def alarm_score(bts, rain, times, out):
    """¿Una alarma a 1 hora habría acertado? Se pronostica desde la imagen de hace 60 minutos, en cada
    localidad que no tenía tormenta, y se compara con lo que el satélite vio después. Devuelve
    [avisos cumplidos, avisos falsos, tormentas sin aviso, suma del error de llegada en minutos].
    Es algo optimista: no cuenta los ~10 minutos que tarda en llegar cada imagen."""
    if len(bts) < 10 or any(abs((b - a).total_seconds() - 600) > 120 for a, b in zip(times, times[1:])):
        return None
    h, w = bts[0].shape
    pts = np.array([[a, o] for _, _, a, o in json.loads((out / "lugares.json").read_text())])
    x = ((pts[:, 1] - LON0) / (LON1 - LON0) * w).astype(int)
    y = ((merc(LAT1) - merc(np.clip(pts[:, 0], -80, 80))) / (merc(LAT1) - merc(LAT0)) * h).astype(int)
    ok = (x > 1) & (y > 1) & (x < w - 2) & (y < h - 2)
    x, y = x[ok], y[ok]

    def storm(r):  # misma regla que la app: 1 mm/h en la celda o sus vecinas
        return cv2.dilate(r.astype("f4"), np.ones((3, 3)))[y, x] >= 1
    f = flow(bts[-10:-6])
    pred = np.array([storm(advect(rain[-7], f, k)) for k in range(1, 7)])
    seen = np.array([storm(r) for r in rain[-6:]])
    calm = ~storm(rain[-7])
    p, o = pred.any(0) & calm, seen.any(0) & calm
    err = np.abs(pred.argmax(0) - seen.argmax(0))[p & o] * 10
    return [int((p & o).sum()), int((p & ~o).sum()), int((~p & o).sum()), int(err.sum())]


def update_scores(out, score, t):
    """Suma por día en aciertos.json. El archivo anterior viene de la caché o de la web publicada."""
    path, last = out / "aciertos.json", t.isoformat()
    if path.exists():
        d = json.loads(path.read_text())
    else:
        r = requests.get("https://julianmmz.github.io/seviene/data/aciertos.json", timeout=20)
        if r.status_code != 404:
            r.raise_for_status()
        d = r.json() if r.ok else {"ultima": "", "dias": {}}
    if score and last > d["ultima"]:
        day = f"{t - dt.timedelta(hours=3):%Y-%m-%d}"
        d["dias"][day] = [a + b for a, b in zip(d["dias"].get(day, [0] * 5), [1, *score])]
        d["dias"] = dict(sorted(d["dias"].items())[-60:])
        d["ultima"] = last
    path.write_text(json.dumps(d, separators=(",", ":")))


def png(r):
    """mm/h -> un byte por celda: 30·log2(1+r)."""
    return gray(30 * np.log2(1 + r))


def gray(v):
    code = np.clip(np.round(v), 0, 255).astype("u1")
    ok, b = cv2.imencode(".png", code, [cv2.IMWRITE_PNG_COMPRESSION, 9])
    return base64.b64encode(b).decode()


def lightning(now, minutes=125):
    """Rayos recientes: [lat, lon, segundos epoch]."""
    ks = [k for k in goes_keys("GLM-L2-LCFA", now, 2) if (now - goes_time(k)).total_seconds() < minutes * 60]

    def one(k):
        with h5py.File(io.BytesIO(requests.get(f"{GOES}/{k}", timeout=30).content)) as h:
            la, lo, q = h["flash_lat"][()], h["flash_lon"][()], h["flash_quality_flag"][()]
        m = (la > LAT0) & (la < LAT1) & (lo > LON0) & (lo < LON1) & (q == 0)
        return np.c_[la[m], lo[m], np.full(m.sum(), goes_time(k).timestamp())]
    with cf.ThreadPoolExecutor(24) as ex:
        return np.vstack([np.empty((0, 3)), *ex.map(one, ks)])


def storm_only(r, fl, t, shape):
    """Deja solo la lluvia con rayos cerca (~30 km, 15 min). Sin esto, contra radar real, más del
    80 % de lo que marca el infrarrojo son nubes altas sin lluvia."""
    a = fl[(fl[:, 2] <= t.timestamp() + 420) & (fl[:, 2] > t.timestamp() - 480)]
    h, w = shape
    x = ((a[:, 1] - LON0) / (LON1 - LON0) * w).astype(int)
    y = ((merc(LAT1) - merc(a[:, 0])) / (merc(LAT1) - merc(LAT0)) * h).astype(int)
    m = np.zeros(shape, "u1")
    m[np.clip(y, 0, h - 1), np.clip(x, 0, w - 1)] = 1
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))).astype("f4")
    r = r * cv2.GaussianBlur(m, (0, 0), 2)
    return np.where(r < .5, 0, r)


def smn_model(now, old=None):
    """Lluvia horaria del WRF-SMN, en una lámina con las horas una debajo de otra."""
    run = None
    for back in range(0, 36, 6):
        t = now - dt.timedelta(hours=back)
        t = t.replace(hour=t.hour // 6 * 6, minute=0, second=0, microsecond=0)
        pre = f"DATA/WRF/DET/{t:%Y/%m/%d/%H}/WRFDETAR_01H_"
        ks = {int(k[-6:-3]): k for k in s3_list(WRF, pre)}
        first = int((now - t).total_seconds() // 3600) + 1
        if all(first + i in ks for i in range(HOURS)):
            run = t
            break
    if run is None:
        raise RuntimeError("no hay corrida completa del WRF-SMN")
    if old and "wind" in old and old["run"] == run.isoformat():  # sale cada 6 h: no se vuelve a bajar
        return old
    lon, lat = grid(160)
    latlon = read_remote(f"{WRF}/{ks[first]}", lambda h: (h["lat"][()], h["lon"][()]))
    c = np.cos(np.radians(38))
    dist, idx = cKDTree(np.c_[latlon[0].ravel(), latlon[1].ravel() * c]).query(np.c_[lat.ravel(), lon.ravel() * c])

    def one(i):
        pp, ws = read_remote(f"{WRF}/{ks[first + i]}", lambda h: (h["PP"][0], h["magViento10"][0]))
        ws = cv2.blur(np.where(ws > 200, 0, ws), (5, 5)).ravel()[idx] * 3.6
        pp = cv2.blur(np.where(pp > 1e4, 0, np.maximum(pp, 0)), (5, 5))  # ~20 km: a escala de barrio no acierta
        return [np.where(dist < .3, v, 0).reshape(lon.shape) for v in (pp.ravel()[idx], ws)]
    with cf.ThreadPoolExecutor(16) as ex:
        hrs = list(ex.map(one, range(HOURS)))
    start = run + dt.timedelta(hours=first - 1)
    return {"run": run.isoformat(), "start": start.isoformat(), "hours": HOURS, "w": 160,
            "h": lon.shape[0], "png": png(np.vstack([r for r, _ in hrs])),
            "wind": gray(np.vstack([np.max([w for _, w in hrs[i:i + 3]], 0) for i in range(0, HOURS, 3)]))}  # km/h, máximo cada 3 h


def main(out):
    now = dt.datetime.now(UTC)
    prev = out / "smn.json"
    prev = json.loads(prev.read_text()) if prev.exists() else None
    lon, lat = grid(W)
    ks = goes_keys("ABI-L2-CMIPF", now, 2, "OR_ABI-L2-CMIPF-M6C13")[-BACK:]
    with cf.ThreadPoolExecutor(5) as ex:
        ft_l, ft_w = cf.ThreadPoolExecutor(1).submit(lightning, now), cf.ThreadPoolExecutor(1).submit(smn_model, now, prev)
        bts = list(ex.map(lambda k: read_bt(k, lon, lat), ks))
    times, fl = [goes_time(k) for k in ks], ft_l.result()
    rain = [storm_only(ir_rain(b), fl, t, b.shape) for b, t in zip(bts, times)]
    f = flow(bts[-4:])
    # Autoevaluación: pronosticar la última imagen con lo que se sabía 60 min antes.
    past = advect(rain[-7], flow(bts[-10:-6]), 6) if len(bts) >= 10 else None
    check = {"lead": 60, "csi": csi(past, rain[-1]), "persist": csi(rain[-7], rain[-1])} if past is not None else None
    score = alarm_score(bts, rain, times, out)
    try:
        update_scores(out, score, times[-1])
    except Exception as e:  # medir no puede frenar la actualización
        print("no se pudo guardar la medición:", e)
    # El barrido llega a estas latitudes unos 7 minutos después de empezar.
    t0 = times[-1] + dt.timedelta(minutes=7)
    frames = [{"t": round((t - times[-1]).total_seconds() / 60), "png": png(r)} for t, r in zip(times[-PAST:], rain[-PAST:])]
    frames += [{"t": m, "png": png(advect(rain[-1], f, m // 10))} for m in LEADS]
    s = 25
    km = (LON1 - LON0) / W * 111.32
    vel = [[round(float(v), 1) for v in (f[..., 0] * km * 6 * np.cos(np.radians(lat)))[s // 2::s, s // 2::s].ravel()],
           [round(float(v), 1) for v in (-f[..., 1] * km * 6 * np.cos(np.radians(lat)))[s // 2::s, s // 2::s].ravel()]]
    recent = fl[fl[:, 2] > now.timestamp() - 1200]
    last = {}
    for la, lo, t in recent:  # un punto por celda de ~7 km, con el rayo más nuevo
        k = (round(la / .06), round(lo / .06))
        last[k] = max(last.get(k, 0), t)
    bolts = [[round(a * .06, 2), round(b * .06, 2), round((now.timestamp() - t) / 60)] for (a, b), t in last.items()]
    data = {"generated": now.isoformat(), "time": t0.isoformat(), "bounds": [LAT0, LON0, LAT1, LON1],
            "w": W, "h": lon.shape[0], "frames": frames, "check": check,
            "motion": {"step": s, "cols": len(range(s // 2, W, s)), "e": vel[0], "n": vel[1]},
            "lightning": bolts, "flashes": int(len(recent)), "source": "satelite"}
    out.mkdir(parents=True, exist_ok=True)
    for name, d in (("ahora.json", data), ("smn.json", ft_w.result())):
        (out / name).write_text(json.dumps(d, separators=(",", ":")))
        print(name, (out / name).stat().st_size // 1024, "KB")
    print("imagen", t0, "rayos", len(data["lightning"]), data["flashes"], "autoevaluación", check, "alarmas", score)
    return bts, rain, times


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / "web/data"))
