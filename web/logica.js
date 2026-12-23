// Lógica compartida entre la app (navegador) y avisos/enviar.js (GitHub Actions).
{
const TZ = 'America/Argentina/Buenos_Aires';
const hm = d => new Intl.DateTimeFormat('es-AR', {timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).format(d);
const hourOf = d => +new Intl.DateTimeFormat('en-GB', {timeZone: TZ, hour: '2-digit', hourCycle: 'h23'}).format(d);
const dayKey = d => new Intl.DateTimeFormat('en-CA', {timeZone: TZ}).format(d);
const weekday = d => new Intl.DateTimeFormat('es-AR', {timeZone: TZ, weekday: 'long'}).format(d);
const mm = c => 2 ** (c / 30) - 1, merc = a => Math.asinh(Math.tan(a * Math.PI / 180));
const STALE = 45; // minutos: más viejo que esto ya no es "ahora"
const clave = p => p.a.toFixed(2) + ',' + p.o.toFixed(2);
const POR = {1: 'amarilla', 2: 'naranja', 3: 'roja'};
function con(D, M, A = {items: []}, X = {}) { // X: otros modelos por lugar, ver modelos() en app.js
const age = () => (Date.now() - D.time) / 6e4, stale = () => age() > STALE;
const now = () => stale() ? D.time : new Date(); // con datos viejos todo se cuenta desde la hora de la imagen
const cell = (a, o, w, h) => { const [s, l, n, e] = D.bounds; return [Math.floor((o - l) / (e - l) * w), Math.floor((merc(n) - merc(a)) / (merc(n) - merc(s)) * h)] };
// ---------- cuándo salir
const MEDIA = 30 * 6e4;
/** Próximas 12 horas en tramos de 30 minutos: 0 sin lluvia a la vista, 1 en duda, 2 lluvia o tormenta.
 *  Busca el primer hueco de `mins` minutos. r es el resultado de look(). */
function salir(r, mins, t = now()) {
  if (!r.in || !r.hrs.length) return null;
  const t0 = Math.floor(t / MEDIA) * MEDIA, n = Math.ceil(mins / 30), n0 = Math.ceil((+t + mins * 6e4 - t0) / MEDIA); // n0: saliendo ya, el tramo actual está empezado
  const tramos = [...Array(24)].map((_, i) => {
    const a = t0 + i * MEDIA, b = a + MEDIA, d = new Date(a), q = r.hrs.find(q => a >= +q.d && a < +q.d + 36e5);
    if (r.of.acp && a < new Date(r.of.acp.to)) return {d, s: 2, por: 'aviso del SMN'};
    if (r.tl.some(x => x.v >= 1 && +t + x.t * 6e4 >= a && +t + x.t * 6e4 < b)) return {d, s: 2, por: 'tormenta'};
    if (!q) return {d, s: 1, por: 'sin datos'};
    if (q.llueve) return {d, s: 2, por: 'lluvia'};
    if (q.si) return {d, s: 1, por: `${q.si} de ${q.de} modelos ${q.si > 1 ? 'ven' : 've'} lluvia`};
    const al = r.of.alertas?.find(x => /tormenta|lluvia/i.test(x.ev) && a < new Date(x.to) && b > new Date(x.from));
    if (al) return {d, s: 1, por: `alerta ${['', 'amarilla', 'naranja', 'roja'][al.n]} del SMN`};
    return i === 0 && r.near?.km <= 20 ? {d, s: 1, por: 'tormenta cerca'} : {d, s: 0, por: 'sin lluvia a la vista'};
  });
  const hueco = (desde, max) => { for (let i = desde; i + n <= tramos.length; i++) if (tramos.slice(i, i + (i ? n : n0)).every(x => x.s <= max)) return i; return -1 };
  const fin = i => { const j = tramos.findIndex((x, k) => k > i && x.s === 2); return j < 0 ? null : tramos[j].d };
  const hasta = f => f ? `Tenés hasta las ${hm(f)}` : 'No se ve lluvia en las 12 horas que siguen';
  const seguro = hueco(0, 0), i = seguro === 0 ? 0 : hueco(0, 1) === 0 ? 0 : seguro >= 0 ? seguro : hueco(0, 1);
  if (i < 0) return {tramos, h: 'No veo un buen hueco', p: 'No hay un rato así de largo sin lluvia en las próximas 12 horas.'};
  const f = fin(i), duda = tramos.slice(i, i + (i ? n : n0)).find(x => x.s === 1), nota = duda ? ` Hay algo de duda: ${duda.por}.` : '';
  if (i === 0) { // después de la lluvia, ¿cuándo vuelve a haber lugar?
    const k = f ? hueco(tramos.findIndex(x => +x.d === +f), 0) : -1;
    if (duda) return {tramos, h: 'Podés salir, con algo de duda', p: `${duda.por[0].toUpperCase() + duda.por.slice(1)}.${seguro > 0 ? ` Más seguro desde las ${hm(tramos[seguro].d)}.` : ''}${f ? ` ${hasta(f)}.` : ''}`};
    return {tramos, h: 'Podés salir ahora', p: `${hasta(f)}.${k > 0 ? ` Si no llegás, mejor desde las ${hm(tramos[k].d)}.` : ''}`};
  }
  return {tramos, h: `Mejor desde las ${hm(tramos[i].d)}`, p: `Antes, ${tramos.slice(0, i).find(x => x.s === 2)?.por ?? 'puede llover'}. ${f ? `Después tenés hasta las ${hm(f)}` : 'Después no se ve lluvia en lo que queda de las 12 horas'}.${nota}`};
}
// ---------- alertas oficiales
const inside = (p, q) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const [a, b] = q[i], [d, e] = q[j]; if ((a > p.a) !== (d > p.a) && p.o < (e - b) * (p.a - a) / (d - a) + b) c = !c } return c };
/** Avisos a corto plazo y alertas del SMN para un lugar, los más graves primero. */
function oficial(p, t = now()) {
  const l = A.items.filter(i => new Date(i.to) > t && new Date(i.from) - t < 12 * 36e5 && i.polys.some(q => inside(p, q))).sort((a, b) => (b.k === 'acp') - (a.k === 'acp') || b.n - a.n || new Date(a.from) - new Date(b.from));
  const seen = new Set(), alertas = l.filter(i => i.k !== 'acp' && !seen.has(i.ev) && seen.add(i.ev));
  return {acp: l.find(i => i.k === 'acp'), alertas};
}
const frase = s => s.toLowerCase().replace('rafagas', 'ráfagas').replace('caida', 'caída').replace(/\.$/, '');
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
  for (let i = h0; i < M.hours; i++) out.hrs.push({d: new Date(+M.start + i * 36e5), v: mm(M.code[(i * M.h + my) * M.w + mx]), w: M.viento?.[((i / 3 | 0) * M.h + my) * M.w + mx]});
  const otros = X[clave(p)];
  for (const q of out.hrs) { // cuántos modelos ven lluvia en esa hora, contando el del SMN
    const m = otros?.[q.d / 1000 + 3600], l = [q.v, ...(m?.l ?? [])];
    Object.assign(q, {smn: q.v, de: l.length, si: l.filter(v => v >= .5).length, v: l.reduce((a, b) => a + b) / l.length, g: m?.g});
    q.llueve = q.si * 2 >= q.de && q.si > 0;
  }
  out.of = oficial(p);
  out.next = out.hrs.find(q => q.llueve);
  return out;
}
const compass = (e, n) => ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'][Math.round(Math.atan2(e, n) / (Math.PI / 4) + 8) % 8];
const round5 = m => Math.max(5, Math.round(m / 5) * 5);
const dur = m => m < 55 ? `${round5(m)} minutos` : m < 75 ? '1 hora' : m < 105 ? '1 hora y media' : '2 horas';
const when = d => { const t = now(), k = dayKey(d), h = hourOf(d), a = h === 1 ? 'a la 1' : `a las ${h}`; return (k === dayKey(t) ? 'hoy' : k === dayKey(new Date(+t + 864e5)) ? 'mañana' : 'el ' + weekday(d)) + ' ' + a };
function say(r) {
  if (!r.in) return {s: '', h: 'Ese lugar queda fuera del mapa', p: 'Por ahora cubre Argentina y alrededores.', short: 'sin datos'};
  const strong = r.peak >= 30 ? 'Tormenta fuerte' : 'Tormenta', varios = r.hrs[0]?.de > 1, smn = r.next && (varios ? `Lluvia ${when(r.next.d)}, según ${r.next.si} de ${r.next.de} modelos.` : `El SMN prevé lluvia ${when(r.next.d)}.`);
  const odds = r.hrs.slice(0, 3).some(q => q.smn >= .5) ? '' : ' El modelo del SMN no la muestra: lo que se ve es satélite y rayos.';
  const acp = r.of?.acp, smnp = acp && `Aviso del SMN hasta las ${hm(new Date(acp.to))}: ${frase(acp.txt)}.`;
  if (acp) { // lo oficial manda: lo emite un meteorólogo mirando el radar
    const cuando = r.arrive == null ? '' : r.arrive < 8 ? ' ahora' : ` en ${r.arrive < 55 ? 'unos ' : ''}${dur(r.arrive)}`;
    return {s: 'tormenta', h: cuando ? `Tormenta fuerte${cuando}` : 'Tormentas fuertes en tu zona', p: smnp, short: cuando ? `tormenta${cuando}` : 'aviso del SMN'};
  }
  if (r.arrive != null && r.arrive < 8) return {s: 'tormenta', h: `${strong} ahora`, p: (r.end ? `Aflojaría en ${dur(r.end)}.` : 'Seguiría más de 2 horas.') + odds, short: 'tormenta ahora'};
  if (r.arrive != null) return {s: 'tormenta', h: `${strong} en ${r.arrive < 55 ? 'unos ' : ''}${dur(r.arrive)}`,
    p: `${r.end ? `Duraría cerca de ${dur(r.end - r.arrive)}.` : 'Todavía no se ve cuándo termina.'}${r.from ? ` Viene del ${r.from}.` : ''} Confianza ${r.arrive <= 40 ? 'media' : 'baja, puede desviarse'}.` + odds, short: `tormenta en ${dur(r.arrive)}`};
  const near = r.near && `Hay una a ${r.near.km} km al ${r.near.dir}, pero no viene hacia acá.`, rain = r.next && r.next.d <= now();
  if (rain) return {s: 'lluvia', h: 'Puede estar lloviendo', p: `${varios ? `Lo indican ${r.next.si} de ${r.next.de} modelos` : 'Lo indica el modelo del SMN'} para esta hora. ${near || 'No hay tormentas con rayos cerca.'}`, short: 'posible lluvia'};
  if (r.next && r.next.d - now() < 3 * 36e5) return {s: 'lluvia', h: `Lluvia posible ${when(r.next.d)}`, p: near || (varios ? `Lo prevén ${r.next.si} de ${r.next.de} modelos.` : 'Lo prevé el modelo del SMN.') + ' No hay tormentas con rayos cerca.', short: `posible ${when(r.next.d)}`};
  return {s: '', h: 'Sin tormentas en las próximas 2 horas', p: [near, smn || (varios ? 'La mayoría de los modelos no ve lluvia en los próximos dos días.' : 'El SMN no prevé lluvia en los próximos dos días.')].filter(Boolean).join(' '), short: r.next ? `lluvia ${when(r.next.d)}` : 'sin lluvia a la vista'};
}

function due(p, cfg, r = look(p), t = now()) { // ¿corresponde avisar?
  const h = hourOf(t), noche = cfg.a3 && (h >= 23 || h < 7); if (r.of?.acp) return !noche;
  if (r.arrive == null || r.peak < +cfg.a1 || r.arrive > +cfg.a2) return false;
  return !noche;
}
return {look, say, due, oficial, salir, now, stale, cell};
}
globalThis.Logica = {con, clave, POR, hm, hourOf, weekday, mm, merc, STALE};
}
