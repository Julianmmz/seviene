// Lógica compartida entre la app (navegador) y avisos/enviar.js (GitHub Actions).
{
const TZ = 'America/Argentina/Buenos_Aires';
const hm = d => new Intl.DateTimeFormat('es-AR', {timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).format(d);
const hourOf = d => +new Intl.DateTimeFormat('en-GB', {timeZone: TZ, hour: '2-digit', hourCycle: 'h23'}).format(d);
const dayKey = d => new Intl.DateTimeFormat('en-CA', {timeZone: TZ}).format(d);
const weekday = d => new Intl.DateTimeFormat('es-AR', {timeZone: TZ, weekday: 'long'}).format(d);
const mm = c => 2 ** (c / 30) - 1, merc = a => Math.asinh(Math.tan(a * Math.PI / 180));
const STALE = 45; // minutos: más viejo que esto ya no es "ahora"
function con(D, M) {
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

function due(p, cfg, r = look(p), t = now()) { // ¿corresponde avisar?
  const h = hourOf(t); if (r.arrive == null || r.peak < +cfg.a1 || r.arrive > +cfg.a2) return false;
  return !(cfg.a3 && (h >= 23 || h < 7));
}
return {look, say, due, now, stale, cell};
}
globalThis.Logica = {con, hm, hourOf, weekday, mm, merc, STALE};
}
