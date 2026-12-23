{
const $ = i => document.getElementById(i), TZ = 'America/Argentina/Buenos_Aires';
const hm = d => new Intl.DateTimeFormat('es-AR', {timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).format(d);
const hourOf = d => +new Intl.DateTimeFormat('en-GB', {timeZone: TZ, hour: '2-digit', hourCycle: 'h23'}).format(d);
const dayKey = d => new Intl.DateTimeFormat('en-CA', {timeZone: TZ}).format(d);
const weekday = d => new Intl.DateTimeFormat('es-AR', {timeZone: TZ, weekday: 'long'}).format(d);
const store = {get(k, d) { try { return JSON.parse(localStorage.getItem('seviene-' + k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem('seviene-' + k, JSON.stringify(v)) } catch {} }};
const mm = c => 2 ** (c / 30) - 1, merc = a => Math.asinh(Math.tan(a * Math.PI / 180));
const STALE = 45; // minutos: más viejo que esto ya no es "ahora"
const CITIES = [['Buenos Aires', -34.61, -58.44], ['Rosario', -32.95, -60.65], ['Córdoba', -31.42, -64.18], ['Mendoza', -32.89, -68.85], ['Tucumán', -26.83, -65.2], ['Salta', -24.79, -65.41], ['Santa Fe', -31.63, -60.7], ['Resistencia', -27.45, -58.99], ['Posadas', -27.37, -55.9], ['Mar del Plata', -38, -57.56], ['Bahía Blanca', -38.72, -62.27], ['Neuquén', -38.95, -68.06], ['Santa Rosa', -36.62, -64.29], ['Bariloche', -41.13, -71.31], ['Comodoro Rivadavia', -45.86, -67.48], ['Río Gallegos', -51.62, -69.22], ['Ushuaia', -54.8, -68.3], ['San Juan', -31.54, -68.53], ['La Rioja', -29.41, -66.86], ['Paraná', -31.73, -60.53]]
  .map(([n, a, o]) => ({n, a, o}));
let D, M, places = [], favs = store.get('lugares', CITIES.slice(0, 4)), P = store.get('actual', favs[0] || CITIES[0]), fi = 6, timer, overlay, pin, marks, sel = 0, alerted = {};

// ---------- datos ----------
async function pixels(b64, w, h) {
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bin], {type: 'image/png'}), {colorSpaceConversion: 'none'});
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', {willReadFrequently: true});
  x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, w, h).data, o = new Uint8Array(w * h);
  for (let i = 0; i < o.length; i++) o[i] = d[i * 4];
  return o;
}
const STOPS = [[134, 178, 255], [43, 95, 227], [16, 31, 122]];
async function paint(code, w, h) {
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d'), im = x.createImageData(w, h);
  for (let i = 0; i < code.length; i++) {
    const v = code[i]; if (v < 18) continue;
    const t = Math.min(1, (v - 18) / 140) * 2, k = Math.min(1, t | 0), f = t - k;
    for (let j = 0; j < 3; j++) im.data[i * 4 + j] = STOPS[k][j] + (STOPS[k + 1][j] - STOPS[k][j]) * f;
    im.data[i * 4 + 3] = Math.min(225, 90 + v * 2);
  }
  x.putImageData(im, 0, 0);
  return URL.createObjectURL(await c.convertToBlob());
}
async function load() {
  const [d, m] = await Promise.all(['ahora', 'smn'].map(async n => { const r = await fetch(`data/${n}.json`, {cache: 'no-cache'}); if (!r.ok) throw Error(r.status); return r.json() }));
  await Promise.all(d.frames.map(async f => { f.code = await pixels(f.png, d.w, d.h); f.url = await paint(f.code, d.w, d.h); delete f.png }));
  m.code = await pixels(m.png, m.w, m.h * m.hours); delete m.png;
  d.time = new Date(d.time); m.start = new Date(m.start);
  D?.frames.forEach(f => URL.revokeObjectURL(f.url));
  D = d; M = m;
}
const age = () => (Date.now() - D.time) / 6e4, stale = () => age() > STALE;
const now = () => stale() ? D.time : new Date(); // con datos viejos todo se cuenta desde la hora de la imagen
const cell = (a, o, w, h) => { const [s, l, n, e] = D.bounds; return [Math.floor((o - l) / (e - l) * w), Math.floor((merc(n) - merc(a)) / (merc(n) - merc(s)) * h)] };

// ---------- qué pasa en un lugar ----------
function look(p) {
  const [x, y] = cell(p.a, p.o, D.w, D.h), out = {in: x > 1 && y > 1 && x < D.w - 2 && y < D.h - 2, tl: [], hrs: []};
  if (!out.in) return out;
  const off = stale() ? 0 : Math.max(0, age());
  for (const f of D.frames) {
    if (f.t < 0) continue;
    let v = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) v = Math.max(v, f.code[(y + j) * D.w + x + i]);
    if (f.t - off > -10) out.tl.push({t: Math.max(0, Math.round(f.t - off)), v: mm(v)});
  }
  const hit = out.tl.findIndex(q => q.v >= 1);
  if (hit >= 0) {
    const end = out.tl.findIndex((q, i) => i > hit && q.v < 1);
    Object.assign(out, {arrive: out.tl[hit].t, end: end < 0 ? null : out.tl[end].t, peak: Math.max(...out.tl.slice(hit, end < 0 ? undefined : end).map(q => q.v))});
  } else { // la tormenta más cercana, hasta 150 km
    const f0 = D.frames.find(f => f.t === 0).code, k = (D.bounds[3] - D.bounds[1]) / D.w * 111.32 * Math.cos(p.a * Math.PI / 180), R = Math.ceil(150 / k); let best = 150;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const X = x + i, Y = y + j, d = Math.hypot(i, j) * k;
      if (d < best && X >= 0 && Y >= 0 && X < D.w && Y < D.h && f0[Y * D.w + X] >= 30) { best = d; out.near = {km: Math.max(5, Math.round(d / 5) * 5), dir: compass(i, -j)} }
    }
  }
  const s = D.motion, mi = Math.min(s.cols - 1, x / s.step | 0) + s.cols * Math.min(s.e.length / s.cols - 1, y / s.step | 0), e = s.e[mi], n = s.n[mi];
  if (Math.hypot(e, n) > 8) out.from = compass(-e, -n);
  const [mx, my] = cell(p.a, p.o, M.w, M.h), h0 = Math.max(0, Math.floor((now() - M.start) / 36e5));
  for (let i = h0; i < M.hours; i++) out.hrs.push({d: new Date(+M.start + i * 36e5), v: mm(M.code[(i * M.h + my) * M.w + mx])});
  out.next = out.hrs.find(q => q.v >= .5);
  return out;
}
const compass = (e, n) => ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'][Math.round(Math.atan2(e, n) / (Math.PI / 4) + 8) % 8];
const round5 = m => Math.max(5, Math.round(m / 5) * 5);
const dur = m => m < 55 ? `${round5(m)} minutos` : m < 75 ? '1 hora' : m < 105 ? '1 hora y media' : '2 horas';
const when = d => { const t = now(), k = dayKey(d), h = hourOf(d), a = h === 1 ? 'a la 1' : `a las ${h}`; return (k === dayKey(t) ? 'hoy' : k === dayKey(new Date(+t + 864e5)) ? 'mañana' : 'el ' + weekday(d)) + ' ' + a };
function say(r) {
  if (!r.in) return {s: '', h: 'Ese lugar queda fuera del mapa', p: 'Por ahora cubre Argentina y alrededores.', short: 'sin datos'};
  const strong = r.peak >= 30 ? 'Tormenta fuerte' : 'Tormenta', smn = r.next && `El SMN prevé lluvia ${when(r.next.d)}.`;
  const odds = r.hrs.slice(0, 3).some(q => q.v >= .5) ? '' : ' El modelo del SMN no la muestra: lo que se ve es satélite y rayos.';
  if (r.arrive != null && r.arrive < 8) return {s: 'tormenta', h: `${strong} ahora`, p: (r.end ? `Aflojaría en ${dur(r.end)}.` : 'Seguiría más de 2 horas.') + odds, short: 'tormenta ahora'};
  if (r.arrive != null) return {s: 'tormenta', h: `${strong} en ${r.arrive < 55 ? 'unos ' : ''}${dur(r.arrive)}`,
    p: `${r.end ? `Duraría cerca de ${dur(r.end - r.arrive)}.` : 'Todavía no se ve cuándo termina.'}${r.from ? ` Viene del ${r.from}.` : ''} Confianza ${r.arrive <= 40 ? 'media' : 'baja, puede desviarse'}.` + odds, short: `tormenta en ${dur(r.arrive)}`};
  const near = r.near && `Hay una a ${r.near.km} km al ${r.near.dir}, pero no viene hacia acá.`, rain = r.next && r.next.d <= now();
  if (rain) return {s: 'lluvia', h: 'Puede estar lloviendo', p: `Lo indica el modelo del SMN para esta hora. ${near || 'No hay tormentas con rayos cerca.'}`, short: 'posible lluvia'};
  if (r.next && r.next.d - now() < 3 * 36e5) return {s: 'lluvia', h: `Lluvia posible ${when(r.next.d)}`, p: near || 'Lo prevé el modelo del SMN. No hay tormentas con rayos cerca.', short: `posible ${when(r.next.d)}`};
  return {s: '', h: 'Sin tormentas en las próximas 2 horas', p: [near, smn || 'El SMN no prevé lluvia en los próximos dos días.'].filter(Boolean).join(' '), short: r.next ? `lluvia ${when(r.next.d)}` : 'sin lluvia a la vista'};
}

// ---------- pantalla ----------
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e };
function draw() {
  const r = look(P), t = say(r);
  $('ans').dataset.s = t.s; $('where').textContent = P.n; $('h').textContent = t.h; $('sub').textContent = t.p;
  $('old').hidden = !stale();
  if (stale()) $('old').textContent = `Imagen de las ${hm(D.time)} del ${weekday(D.time)}. Todo se cuenta desde esa hora: no es el estado actual.`;
  const has = r.arrive != null; $('tl').hidden = $('tx').hidden = !has;
  if (has) {
    $('tl').replaceChildren(...r.tl.map(q => { const i = el('i', {className: q.v >= 1 ? 'on' : '', title: `${hm(new Date(+now() + q.t * 6e4))}: ${q.v >= 30 ? 'fuerte' : q.v >= 1 ? 'tormenta' : 'sin tormenta'}`}); i.style.height = Math.min(100, q.v < 1 ? 0 : 25 + 75 * Math.log2(1 + q.v) / 6) + '%'; return i }));
    $('tl').setAttribute('aria-label', t.h + '. ' + t.p);
    $('tx').replaceChildren(...[0, 60, 120].map((m, i) => el('span', {textContent: i ? hm(new Date(+now() + m * 6e4)) : stale() ? hm(D.time) : 'Ahora'})));
  }
  const top = Math.max(5, ...r.hrs.map(q => q.v)); sel = Math.min(sel, Math.max(0, r.hrs.length - 1));
  const lh = $('hrs').scrollLeft;
  $('hrs').replaceChildren(...r.hrs.map((q, i) => {
    const bar = el('i'); bar.style.height = q.v < .1 ? '0' : Math.max(4, q.v / top * 100) + '%';
    const h = hourOf(q.d), b = el('button', {ariaLabel: detail(q)}, el('span', {className: 'b'}, bar), el('small', {textContent: h === 0 ? weekday(q.d).slice(0, 3) : h % 3 ? '' : h}));
    b.setAttribute('aria-pressed', i === sel); b.onclick = b.onpointerenter = () => { sel = i; $('hd').textContent = detail(q);[...$('hrs').children].forEach((c, j) => c.setAttribute('aria-pressed', j === i)) };
    return b;
  })); $('hrs').scrollLeft = lh;
  $('hd').textContent = r.hrs.length ? detail(r.hrs[sel]) : 'Sin datos del modelo para este lugar.';
  const same = f => f.n === P.n && f.a === P.a; $('fav').setAttribute('aria-pressed', favs.some(same)); $('fav').ariaLabel = favs.some(same) ? 'Quitar de tus lugares' : 'Guardar este lugar';
  $('favs').replaceChildren(...favs.map(f => { const s = say(look(f)); const b = el('button', {className: s.s === 'tormenta' ? 'st' : ''}, el('b', {textContent: f.n}), el('span', {textContent: s.short})); b.onclick = () => go(f); return b }));
  if (!favs.length) $('favs').append(el('p', {className: 'soft', textContent: 'Tocá el corazón para guardar el lugar que estás viendo.'}));
  $('run').textContent = `${hm(new Date(M.run))} del ${weekday(new Date(M.run))}`;
  $('chk').textContent = D.check?.csi != null ? `Autoevaluación: el pronóstico hecho 1 hora antes coincidió en un ${Math.round(D.check.csi * 100)} % con las tormentas que después vio el satélite (suponer que no se mueven: ${Math.round(D.check.persist * 100)} %).` : '';
}
const detail = q => `${weekday(q.d)} ${hourOf(q.d)} a ${(hourOf(q.d) + 1) % 24} h: ${q.v < .1 ? 'sin lluvia' : q.v < 1 ? 'menos de 1 mm' : Math.round(q.v) + ' mm'}`.replace(/^./, c => c.toUpperCase());
function go(p, fly = true) { P = p; store.set('actual', p); sel = 0; $('hrs').scrollLeft = 0; pin.setLatLng([p.a, p.o]); if (fly) map.setView([p.a, p.o], Math.max(map.getZoom(), 7)); draw() }
function frame(i) {
  fi = i; const f = D.frames[i]; $('ps').value = i; overlay.setUrl(f.url);
  const t = hm(new Date(+D.time + f.t * 6e4)); $('po').textContent = f.t < 0 ? `${t}, lo que pasó` : f.t === 0 ? `${t}, última imagen` : `${t}, pronóstico a ${f.t} min`;
  if (f.t > 0) map.removeLayer(marks.z); else marks.z.addTo(map);
}

// ---------- mapa ----------
const map = L.map('map', {zoomControl: false, minZoom: 4, maxZoom: 10, maxBounds: [[-60, -90], [-12, -38]], zoomSnap: .5}).setView([P.a, P.o], 6.5);
L.control.zoom({position: 'topleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar'}).addTo(map);
map.attributionControl.setPrefix(false).addAttribution('NOAA GOES-19, SMN, IGN');
map.createPane('lluvia').style.zIndex = 420; map.createPane('rayos').style.zIndex = 430;
const bolt = L.canvas({pane: 'rayos'});
map.on('click', e => go({n: 'Punto del mapa', a: +e.latlng.lat.toFixed(3), o: +e.latlng.lng.toFixed(3)}, false));
function layers() {
  overlay?.remove(); marks?.z.remove(); marks?.a.remove();
  const [s, w, n, e] = D.bounds; overlay = L.imageOverlay(D.frames[6].url, [[s, w], [n, e]], {pane: 'lluvia'}).addTo(map);
  marks = {z: L.layerGroup(D.lightning.map(([a, o, m]) => L.circleMarker([a, o], {renderer: bolt, interactive: false, radius: m < 7 ? 2.6 : 1.8, weight: .6, color: '#5a4300', fillColor: '#ffc400', fillOpacity: m < 7 ? 1 : .6, opacity: .7}))).addTo(map), a: L.layerGroup().addTo(map)};
  const f0 = D.frames.find(f => f.t === 0).code, q = D.motion;
  q.e.forEach((ve, i) => { const x = (i % q.cols) * q.step + 12, y = (i / q.cols | 0) * q.step + 12, v = Math.hypot(ve, q.n[i]); if (v < 10 || f0[y * D.w + x] < 30) return;
    const lat = Math.atan(Math.sinh(merc(n) - (y + .5) / D.h * (merc(n) - merc(s)))) * 180 / Math.PI;
    L.marker([lat, w + (x + .5) / D.w * (e - w)], {interactive: false, icon: L.divIcon({className: 'arr', iconSize: [26, 26], html: `<svg width="26" height="26" viewBox="0 0 26 26" style="transform:rotate(${Math.round(Math.atan2(ve, q.n[i]) * 180 / Math.PI)}deg)"><path d="M13 2l6 9h-4v12h-4V11H7z"/></svg>`})}).addTo(marks.a) });
}
function cities() { const z = map.getZoom(); CITIES.forEach((c, i) => { c.m ??= L.marker([c.a, c.o], {interactive: false, icon: L.divIcon({className: 'city', iconSize: null, iconAnchor: [-7, 10], html: c.n})}); (z >= 5.5 || i < 5) ? c.m.addTo(map) : c.m.remove() }) }
map.on('zoomend', cities);

// ---------- avisos ----------
const cfg = store.get('avisos', {on: false, a1: '1', a2: '60', a3: true}); for (const k of ['a1', 'a2']) $(k).value = cfg[k]; $('a3').checked = cfg.a3;
['a1', 'a2', 'a3'].forEach(k => $(k).onchange = e => { cfg[k] = k === 'a3' ? e.target.checked : e.target.value; store.set('avisos', cfg); check() });
const bell = () => $('on').textContent = cfg.on ? 'Desactivar avisos' : 'Activar avisos';
$('on').onclick = async () => {
  if (cfg.on) cfg.on = false;
  else {
    let ok = 'denied'; try { ok = await Notification.requestPermission() } catch {}
    if (ok !== 'granted') return $('an').textContent = 'Este visor no permite notificaciones. Van a funcionar cuando la app tenga su propia dirección web.';
    cfg.on = true; $('an').textContent = 'Listo. Vigila tus lugares guardados mientras la app está abierta.';
  }
  store.set('avisos', cfg); bell(); check();
};
function due(p, r = look(p), t = now()) { // ¿corresponde avisar?
  const h = hourOf(t); if (r.arrive == null || r.peak < +cfg.a1 || r.arrive > +cfg.a2) return false;
  return !(cfg.a3 && (h >= 23 || h < 7));
}
async function check() {
  if (!cfg.on || !D || stale()) return;
  for (const p of favs) if (due(p) && Date.now() - (alerted[p.n] || 0) > 2 * 36e5) {
    const s = say(look(p));
    try { const g = await navigator.serviceWorker.ready; await g.showNotification(`${p.n}: ${s.h.toLowerCase()}`, {body: s.p, icon: 'icono.svg', tag: p.n}); alerted[p.n] = Date.now() } catch { $('an').textContent = 'No pude mostrar el aviso. Revisá el permiso de notificaciones del navegador.' }
  }
}

// ---------- controles ----------
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
$('q').oninput = () => {
  const q = plain($('q').value.trim()); $('res').hidden = q.length < 2; if (q.length < 2) return;
  const big = CITIES.filter(c => plain(c.n).startsWith(q)), hits = places.filter(c => c.k.includes(q) && !big.some(b => b.n === c.b && Math.abs(b.a - c.a) < .3)).sort((a, b) => b.k.startsWith(q) - a.k.startsWith(q) || a.k.length - b.k.length);
  const list = [...big, ...hits].slice(0, 7);
  $('res').replaceChildren(...list.map(c => { const b = el('button', {textContent: c.n}); b.onclick = () => { $('q').value = ''; $('res').hidden = true; go({n: c.n, a: c.a, o: c.o}) }; return b }));
  if (!list.length) $('res').append(el('p', {className: 'soft', style: 'padding:12px 18px', textContent: 'No encontré ese lugar. También podés tocar el mapa.'}));
};
$('q').onkeydown = e => { if (e.key === 'Enter') $('res').querySelector('button')?.click(); if (e.key === 'Escape') $('res').hidden = true };
$('gps').onclick = () => { const no = () => { $('res').hidden = false; $('res').replaceChildren(el('p', {className: 'soft', style: 'padding:12px 18px', textContent: 'No pude leer tu ubicación. Buscá tu ciudad o tocá el mapa.'})); setTimeout(() => $('res').hidden = true, 5000) };
  navigator.geolocation ? navigator.geolocation.getCurrentPosition(g => go({n: 'Tu ubicación', a: +g.coords.latitude.toFixed(3), o: +g.coords.longitude.toFixed(3)}), no, {timeout: 8000}) : no() };
$('fav').onclick = () => { const i = favs.findIndex(f => f.n === P.n && f.a === P.a); i >= 0 ? favs.splice(i, 1) : favs.push({n: P.n, a: P.a, o: P.o}); store.set('lugares', favs.map(({n, a, o}) => ({n, a, o}))); draw() };
const stop = () => { clearInterval(timer); timer = 0; $('pi').setAttribute('d', 'M8 5l11 7-11 7z'); $('pl').ariaLabel = 'Reproducir' };
$('pl').onclick = () => { if (timer) return stop(); $('pi').setAttribute('d', 'M8 5v14M16 5v14'); $('pl').ariaLabel = 'Pausar'; if (fi === 18) fi = -1; timer = setInterval(() => fi >= D.frames.length - 1 ? stop() : frame(fi + 1), 450) };
$('ps').oninput = e => { stop(); frame(+e.target.value) };

async function refresh() { await load(); layers(); $('ps').max = D.frames.length - 1; frame(D.frames.findIndex(f => f.t === 0)); draw(); check() }
(async () => {
  bell(); if (location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker?.register('sw.js').catch(() => {});
  fetch('data/mapa.json').then(r => r.json()).then(g => L.geoJSON(g, {interactive: false, style: f => ({className: f.properties.ar ? 'ar' : 'ot', weight: 1, fillOpacity: 1})}).addTo(map));
  fetch('data/lugares.json').then(r => r.json()).then(l => places = l.map(([n, p, a, o]) => ({n: `${n}, ${p}`, b: n, k: plain(n), a, o})));
  pin = L.marker([P.a, P.o], {interactive: false, zIndexOffset: 999, icon: L.divIcon({className: 'pin', iconSize: [20, 20]})}).addTo(map); cities();
  try { await refresh() } catch (e) { console.error(e); $('h').textContent = 'No pude cargar los datos'; $('sub').textContent = 'Revisá la conexión y volvé a abrir la app.' }
  setInterval(() => refresh().catch(() => {}), 5 * 6e4);
})();
window.seviene = {look, say, due, set P(p) { go(p) }, get D() { return D }};
}
