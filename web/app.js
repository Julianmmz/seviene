{
const $ = i => document.getElementById(i), {hm, hourOf, weekday, mm, merc, STALE, POR, clave} = Logica;
const store = {get(k, d) { try { return JSON.parse(localStorage.getItem('seviene-' + k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem('seviene-' + k, JSON.stringify(v)) } catch {} }};
const CITIES = [['Buenos Aires', -34.61, -58.44], ['Rosario', -32.95, -60.65], ['Córdoba', -31.42, -64.18], ['Mendoza', -32.89, -68.85], ['Tucumán', -26.83, -65.2], ['Salta', -24.79, -65.41], ['Santa Fe', -31.63, -60.7], ['Resistencia', -27.45, -58.99], ['Posadas', -27.37, -55.9], ['Mar del Plata', -38, -57.56], ['Bahía Blanca', -38.72, -62.27], ['Neuquén', -38.95, -68.06], ['Santa Rosa', -36.62, -64.29], ['Bariloche', -41.13, -71.31], ['Comodoro Rivadavia', -45.86, -67.48], ['Río Gallegos', -51.62, -69.22], ['Ushuaia', -54.8, -68.3], ['San Juan', -31.54, -68.53], ['La Rioja', -29.41, -66.86], ['Paraná', -31.73, -60.53]]
  .map(([n, a, o]) => ({n, a, o}));
let D, M, A, places = [], favs = store.get('lugares', CITIES.slice(0, 4)), P = store.get('actual', favs[0] || CITIES[0]), fi = 6, timer, overlay, pin, marks, sel = 0, alerted = {};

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
  if (m.wind) { m.viento = await pixels(m.wind, m.w, m.h * Math.ceil(m.hours / 3)); delete m.wind }
  A = await fetch('data/alertas.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null) || {time: 0, items: []};
  D?.frames.forEach(f => URL.revokeObjectURL(f.url));
  D = d; M = m; ({look, say, due, oficial, salir, now, stale, cell} = Logica.con(D, M, A, X));
}

// Otros modelos del tiempo (Open-Meteo). Si no responde, la app sigue solo con el del SMN.
const X = {}, MODELOS = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'gem_seamless'], pedido = {};
async function modelos() {
  const l = [P, ...favs].filter((p, i, t) => Date.now() - (pedido[clave(p)] || 0) > 36e5 && t.findIndex(q => clave(q) === clave(p)) === i).slice(0, 11);
  if (!l.length) return;
  l.forEach(p => pedido[clave(p)] = Date.now());
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${l.map(p => p.a.toFixed(2))}&longitude=${l.map(p => p.o.toFixed(2))}&hourly=precipitation,wind_gusts_10m&models=${MODELOS}&forecast_hours=60&timeformat=unixtime&timezone=GMT`);
    if (!r.ok) throw Error(r.status);
    [await r.json()].flat().forEach((d, i) => { const h = d.hourly, num = v => typeof v === 'number';
      X[clave(l[i])] = Object.fromEntries(h.time.map((t, j) => { const g = MODELOS.map(m => h['wind_gusts_10m_' + m]?.[j]).filter(num).sort((a, b) => a - b);
        return [t, {l: MODELOS.map(m => h['precipitation_' + m]?.[j]).filter(num), g: g.length ? Math.round(g[g.length >> 1]) : null}] })) });
    if (D) draw();
  } catch (e) { console.warn('otros modelos:', e.message); l.forEach(p => pedido[clave(p)] = Date.now() - 30 * 6e4) } // reintenta en media hora
}
let look, say, due, oficial, salir, now, stale, cell;

// ---------- pantalla ----------
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e };
function draw() {
  const r = look(P), t = say(r);
  $('ans').dataset.s = t.s; $('where').textContent = P.n; $('h').textContent = t.h; $('sub').textContent = t.p;
  $('old').hidden = !stale();
  if (stale()) $('old').textContent = `Imagen de las ${hm(D.time)} del ${weekday(D.time)}. Todo se cuenta desde esa hora: no es el estado actual.`;
  const g = stale() ? null : salir(r, +$('sm').value);
  $('sh').textContent = g ? g.h : 'No puedo decirte ahora'; $('sp').textContent = g ? g.p : 'Los datos están viejos o el lugar queda fuera del mapa.';
  $('st').hidden = $('sk').hidden = !g;
  if (g) $('st').replaceChildren(...g.tramos.map((x, i) => { const b = el('span', {title: `${hm(x.d)}: ${x.por}`}, el('i', {className: 's' + x.s}), el('small', {textContent: i % 4 ? '' : hm(x.d)})); return b })), $('st').setAttribute('aria-label', g.h + '. ' + g.p);
  const al = r.of?.alertas ?? [], sin = Date.now() - new Date(A.time) > 6e4 * 60 && !stale();
  $('al').hidden = !al.length && !sin;
  $('al').replaceChildren(...al.map(i => { const d = new Date(i.from), f = new Date(i.to), dia = x => x.toDateString() === now().toDateString() ? '' : ' del ' + weekday(x);
    return el('details', {}, el('summary', {}, el('i', {className: 'n' + i.n}), `Alerta ${POR[i.n]} por ${i.ev.toLowerCase()}, ${d > now() ? `desde las ${hm(d)}${dia(d)}` : `hasta las ${hm(f)}${dia(f)}`}`), el('p', {className: 'soft', textContent: i.txt})) }),
    ...sin ? [el('p', {className: 'soft', textContent: 'No pude leer las alertas oficiales. Miralas en smn.gob.ar/alertas.'})] : []);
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
    if (q.de > 1) bar.style.opacity = .3 + .7 * q.si / q.de; const h = hourOf(q.d), b = el('button', {ariaLabel: detail(q)}, el('span', {className: 'b'}, bar), el('small', {textContent: h === 0 ? weekday(q.d).slice(0, 3) : h % 3 ? '' : h}));
    b.setAttribute('aria-pressed', i === sel); b.onclick = b.onpointerenter = () => { sel = i; $('hd').textContent = detail(q);[...$('hrs').children].forEach((c, j) => c.setAttribute('aria-pressed', j === i)) };
    return b;
  })); $('hrs').scrollLeft = lh;
  $('hd').textContent = r.hrs.length ? detail(r.hrs[sel]) : 'Sin datos del modelo para este lugar.';
  const same = f => f.n === P.n && f.a === P.a; $('fav').setAttribute('aria-pressed', favs.some(same)); $('fav').ariaLabel = favs.some(same) ? 'Quitar de tus lugares' : 'Guardar este lugar';
  $('favs').replaceChildren(...favs.map(f => { const s = say(look(f)); const b = el('button', {className: s.s === 'tormenta' ? 'st' : ''}, el('b', {textContent: f.n}), el('span', {textContent: s.short})); b.onclick = () => go(f); return b }));
  if (!favs.length) $('favs').append(el('p', {className: 'soft', textContent: 'Tocá el corazón para guardar el lugar que estás viendo.'}));
  $('run').textContent = `${hm(new Date(M.run))} del ${weekday(new Date(M.run))}`;
}
const detail = q => `${weekday(q.d)} ${hourOf(q.d)} a ${(hourOf(q.d) + 1) % 24} h: ${q.v < .1 ? 'sin lluvia' : q.v < 1 ? 'menos de 1 mm' : Math.round(q.v) + ' mm'}${q.de > 1 && q.si ? `, la ve${q.si > 1 ? 'n' : ''} ${q.si} de ${q.de} modelos` : ''}${q.g ? `, ráfagas de ${q.g} km/h` : q.w ? `, viento hasta ${q.w} km/h` : ''}`.replace(/^./, c => c.toUpperCase());
function go(p, fly = true) { P = p; store.set('actual', p); sel = 0; $('hrs').scrollLeft = 0; pin.setLatLng([p.a, p.o]); if (fly) map.setView([p.a, p.o], Math.max(map.getZoom(), 8)); draw(); modelos() }
function frame(i) {
  fi = i; const f = D.frames[i]; $('ps').value = i; overlay.setUrl(f.url);
  const t = hm(new Date(+D.time + f.t * 6e4)); $('po').textContent = f.t < 0 ? `${t}, lo que pasó` : f.t === 0 ? `${t}, última imagen` : `${t}, pronóstico a ${f.t} min`;
  if (f.t > 0) map.removeLayer(marks.z); else marks.z.addTo(map);
}

// ---------- mapa ----------
const map = L.map('map', {zoomControl: false, minZoom: 4, maxZoom: 17, maxBounds: [[-60, -90], [-12, -38]]}).setView([P.a, P.o], 8);
L.control.zoom({position: 'topleft', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar'}).addTo(map);
map.attributionControl.setPrefix(false).addAttribution('NOAA GOES-19, SMN, <a href="https://www.ign.gob.ar/">IGN</a>, <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
// De lejos se usa el mapa propio, liviano; de cerca, calles y rutas del IGN. El propio queda debajo
// mientras cargan o si el IGN no responde.
map.createPane('fondo').style.zIndex = 150;
L.tileLayer('https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/capabaseargenmap@EPSG%3A3857@png/{z}/{x}/{-y}.png', {minZoom: 8, maxZoom: 17, className: 'ign'}).addTo(map);
map.createPane('lluvia').style.zIndex = 420; map.createPane('rayos').style.zIndex = 430;
const bolt = L.canvas({pane: 'rayos'});
map.on('click', e => go({n: 'Punto del mapa', a: +e.latlng.lat.toFixed(3), o: +e.latlng.lng.toFixed(3)}, false));
function layers() {
  overlay?.remove(); marks?.z.remove(); marks?.s.remove(); marks?.a.remove();
  const [s, w, n, e] = D.bounds; overlay = L.imageOverlay(D.frames[6].url, [[s, w], [n, e]], {pane: 'lluvia'}).addTo(map);
  marks = {z: L.layerGroup(D.lightning.map(([a, o, m]) => L.circleMarker([a, o], {renderer: bolt, interactive: false, radius: m < 7 ? 2.6 : 1.8, weight: .6, color: '#5a4300', fillColor: '#ffc400', fillOpacity: m < 7 ? 1 : .6, opacity: .7}))).addTo(map), a: L.layerGroup().addTo(map),
    s: L.layerGroup(A.items.filter(i => i.k === 'acp' && new Date(i.to) > now()).flatMap(i => i.polys.map(q => L.polygon(q, {pane: 'rayos', interactive: false, className: 'acp', weight: 3, fill: false})))).addTo(map)};
  $('kz').hidden = !marks.s.getLayers().length;
  const f0 = D.frames.find(f => f.t === 0).code, q = D.motion;
  q.e.forEach((ve, i) => { const x = (i % q.cols) * q.step + 12, y = (i / q.cols | 0) * q.step + 12, v = Math.hypot(ve, q.n[i]); if (v < 10 || f0[y * D.w + x] < 30) return;
    const lat = Math.atan(Math.sinh(merc(n) - (y + .5) / D.h * (merc(n) - merc(s)))) * 180 / Math.PI;
    L.marker([lat, w + (x + .5) / D.w * (e - w)], {interactive: false, icon: L.divIcon({className: 'arr', iconSize: [26, 26], html: `<svg width="26" height="26" viewBox="0 0 26 26" style="transform:rotate(${Math.round(Math.atan2(ve, q.n[i]) * 180 / Math.PI)}deg)"><path d="M13 2l6 9h-4v12h-4V11H7z"/></svg>`})}).addTo(marks.a) });
}
function cities() { const z = map.getZoom(); CITIES.forEach((c, i) => { c.m ??= L.marker([c.a, c.o], {interactive: false, icon: L.divIcon({className: 'city', iconSize: null, iconAnchor: [-7, 10], html: c.n})}); z < 8 && (z >= 6 || i < 5) ? c.m.addTo(map) : c.m.remove() }) }
const cerca = () => { const z = map.getZoom(); map.getPane('lluvia').style.opacity = z < 8 ? 1 : z < 11 ? .6 : .32; $('kp').hidden = z < 11 };
map.on('zoomend', () => { cities(); cerca() }); cerca();

// ---------- avisos ----------
const cfg = store.get('avisos', {on: false, a1: '1', a2: '60', a3: true}); for (const k of ['a1', 'a2']) $(k).value = cfg[k]; $('a3').checked = cfg.a3;
['a1', 'a2', 'a3'].forEach(k => $(k).onchange = e => { cfg[k] = k === 'a3' ? e.target.checked : e.target.value; store.set('avisos', cfg); check() });
const bell = () => $('on').textContent = cfg.on ? 'Desactivar avisos' : 'Activar avisos';
const LISTO = 'Listo. Vigila tus lugares guardados mientras la app está abierta.';
async function permiso() { // devuelve qué falta, o nada si ya hay permiso
  if (!('Notification' in window)) return /iPhone|iPad/.test(navigator.userAgent) ? 'En iPhone, primero agregá la app a inicio (Compartir, Agregar a inicio) y abrila desde ahí.' : 'Este navegador no permite notificaciones.';
  if (await Notification.requestPermission() !== 'granted') return 'El navegador no dio permiso para mostrar notificaciones.';
}
$('on').onclick = async () => {
  if (cfg.on) { cfg.on = false; $('an').textContent = 'Avisos desactivados en este dispositivo.' }
  else { const falta = await permiso().catch(() => 'Este visor no permite notificaciones.'); if (falta) return $('an').textContent = falta; cfg.on = true; $('an').textContent = LISTO }
  store.set('avisos', cfg); bell(); check();
};
// Avisos con la app cerrada: arma un código con este dispositivo, los lugares y la configuración.
// Se pega como secreto AVISOS en GitHub, que es quien manda los avisos (avisos/enviar.js).
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
$('gen').onclick = async () => {
  const m = $('gm');
  try {
    if (!favs.length) return m.textContent = 'Primero guardá un lugar con el corazón.';
    const falta = await permiso(); if (falta) return m.textContent = falta;
    const g = await navigator.serviceWorker.ready; let k = store.get('vapid', null);
    if (!k) {
      const p = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
      k = {publica: b64u(await crypto.subtle.exportKey('raw', p.publicKey)), privada: (await crypto.subtle.exportKey('jwk', p.privateKey)).d};
      await (await g.pushManager.getSubscription())?.unsubscribe(); store.set('vapid', k);
    }
    const sub = await g.pushManager.getSubscription() || await g.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: k.publica});
    $('cod').value = b64u(new TextEncoder().encode(JSON.stringify({vapid: k, sub: sub.toJSON(), lugares: favs.slice(0, 10).map(({n, a, o}) => ({n, a, o})), cfg: {a1: cfg.a1, a2: cfg.a2, a3: cfg.a3}})));
    $('cod').hidden = $('cop').hidden = false; m.textContent = 'Código listo. Si cambiás tus lugares o la configuración, generá uno nuevo y reemplazalo.';
  } catch (e) { console.warn(e); m.textContent = 'No pude registrar este dispositivo. Probá abrir la app desde su propia dirección.' }
};
$('cop').onclick = async () => { try { await navigator.clipboard.writeText($('cod').value); $('gm').textContent = 'Copiado. Pegalo en GitHub como secreto AVISOS, o AVISOS_2 si es tu segundo dispositivo.' } catch { $('cod').select() } };
async function check() {
  if (!cfg.on || !D || stale()) return;
  for (const p of favs) if (due(p, cfg) && Date.now() - (alerted[p.n] || 0) > 2 * 36e5) {
    const s = say(look(p));
    try { const g = await navigator.serviceWorker.ready, d = {t: `${p.n}: ${s.h.toLowerCase()}`, b: s.p, tag: p.n}; await g.showNotification(d.t, await Bd.preparar(d)); mine(); alerted[p.n] = Date.now() } catch { $('an').textContent = 'No pude mostrar el aviso. Revisá el permiso de notificaciones del navegador.' }
  }
}

// ---------- aciertos ----------
const de10 = (a, n) => `${Math.round(a / n * 10)} de cada 10`;
async function scores() {
  const r = await fetch('data/aciertos.json', {cache: 'no-cache'}); if (!r.ok) throw Error(r.status);
  const dias = Object.entries((await r.json()).dias).slice(-7), [n, a, b, c, e] = dias.reduce((s, [, v]) => s.map((x, i) => x + v[i]), [0, 0, 0, 0, 0]);
  const pocos = n < 100 || a + b < 100; // menos de un día de mediciones no alcanza para prometer nada
  $('ac').textContent = a + b && a + c ? `Se cumplieron ${de10(a, a + b)} avisos a 1 hora, y avisó ${de10(a, a + c)} tormentas.` : 'Todavía no hubo tormentas para medir.';
  $('ad').textContent = `${pocos ? 'Recién empieza a medir, puede cambiar mucho. ' : ''}${a ? `La hora de llegada erró ${Math.round(e / a)} minutos en promedio. ` : ''}${n} ${n === 1 ? 'medición' : 'mediciones'} en los últimos 7 días sobre localidades de todo el país, comparando con lo que después vio el satélite, no con lluvia en el suelo.`;
}
async function mine() {
  const l = await Bd.todos(), si = l.filter(a => a.r === 'si').length, n = l.filter(a => a.r).length;
  $('mis').hidden = !l.length; $('mt').textContent = n ? `Llovió en ${si} de los ${n} que respondiste. Queda guardado solo en este dispositivo.` : 'Tus respuestas dicen si sirve donde vos estás. Quedan solo en este dispositivo.';
  $('ml').replaceChildren(...l.slice(0, 8).map(a => { const d = new Date(a.cuando);
    return el('div', {}, el('span', {textContent: `${a.t} (${weekday(d)} ${hm(d)})`}), ...[['si', 'Sí'], ['no', 'No']].map(([v, t]) => { const b = el('button', {textContent: t, ariaLabel: `${t}, ${a.t}`}); b.setAttribute('aria-pressed', a.r === v); b.onclick = () => Bd.responder(a.id, a.r === v ? null : v).then(mine); return b })) }));
}
addEventListener('visibilitychange', () => document.hidden || mine().catch(() => {}));

// ---------- controles ----------
$('sm').value = store.get('salida', '60'); $('sm').onchange = e => { store.set('salida', e.target.value); if (D) draw() };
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

async function refresh() { await load(); layers(); $('ps').max = D.frames.length - 1; frame(D.frames.findIndex(f => f.t === 0)); draw(); modelos(); check(); mine().catch(() => {}); scores().catch(() => $('ac').textContent = 'Todavía no hay mediciones.') }
(async () => {
  bell(); if (location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker?.register('sw.js').catch(() => {});
  fetch('data/mapa.json').then(r => r.json()).then(g => L.geoJSON(g, {pane: 'fondo', interactive: false, style: f => ({className: f.properties.ar ? 'ar' : 'ot', weight: 1, fillOpacity: 1})}).addTo(map));
  fetch('data/lugares.json').then(r => r.json()).then(l => places = l.map(([n, p, a, o]) => ({n: `${n}, ${p}`, b: n, k: plain(n), a, o})));
  pin = L.marker([P.a, P.o], {interactive: false, zIndexOffset: 999, icon: L.divIcon({className: 'pin', iconSize: [20, 20]})}).addTo(map); cities();
  try { await refresh() } catch (e) { console.error(e); $('h').textContent = 'No pude cargar los datos'; $('sub').textContent = 'Revisá la conexión y volvé a abrir la app.' }
  setInterval(() => refresh().catch(() => {}), 5 * 6e4);
})();
window.seviene = {get look() { return look }, get say() { return say }, get due() { return due }, get salir() { return salir }, set P(p) { go(p) }, get D() { return D }};
}
