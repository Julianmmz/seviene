// Decide y manda los avisos personales. Corre en GitHub Actions después de actualizar los datos.
// El registro de Actions es público: acá no se imprimen lugares ni datos del dispositivo.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import webpush from 'web-push';
import '../web/logica.js';

const DOS_H = 2 * 36e5, HECHOS = fileURLToPath(new URL('enviados.json', import.meta.url));

export function preparar(dir) {
  const leer = n => JSON.parse(fs.readFileSync(`${dir}/${n}.json`)), D = leer('ahora'), M = leer('smn');
  const px = b => { const d = PNG.sync.read(Buffer.from(b, 'base64')).data, o = new Uint8Array(d.length / 4); for (let i = 0; i < o.length; i++) o[i] = d[i * 4]; return o };
  D.frames.forEach(f => f.code = px(f.png)); M.code = px(M.png); D.time = new Date(D.time); M.start = new Date(M.start);
  let A; try { A = leer('alertas') } catch {}
  return globalThis.Logica.con(D, M, A);
}
/** Avisos que corresponden, sin repetir un lugar (por dispositivo y número de orden) antes de 2 horas. */
export function elegir(c, L, hechos, d = 0, ahora = Date.now()) {
  return c.lugares.flatMap((p, n) => {
    const i = d ? `${d}:${n}` : n;
    const r = L.look(p), k = r.of?.acp ? i + 'a' : i; // un aviso oficial nuevo pasa aunque ya se haya avisado por satélite
    if (ahora - (hechos[k] || 0) < DOS_H) return [];
    if (!L.due(p, c.cfg, r)) return [];
    const t = L.say(r); return [{i: k, t: `${p.n}: ${t.h.toLowerCase()}`, b: t.p, tag: p.n}];
  });
}
export async function main(mandar = webpush.sendNotification.bind(webpush)) {
  // un secreto por dispositivo: AVISOS y AVISOS_2
  const codigos = [process.env.AVISOS, process.env.AVISOS_2].map((v, d) => ({v: (v || '').trim(), d})).filter(x => x.v);
  if (!codigos.length) return console.log('Sin avisos configurados (falta el secreto AVISOS).');
  const prueba = process.env.PRUEBA === 'true', L = prueba ? null : preparar(fileURLToPath(new URL('../web/data', import.meta.url)));
  if (L?.stale()) return console.log('Datos viejos: no se avisa.');
  let hechos = {}, ok = 0; const fallas = [];
  try { hechos = JSON.parse(fs.readFileSync(HECHOS)) } catch {}
  for (const {v, d} of codigos) { // si falla un dispositivo, el otro recibe igual
    const quien = `Dispositivo ${d + 1}`;
    let c; try { c = JSON.parse(Buffer.from(v, 'base64url')) } catch { fallas.push(`${quien}: el código no es válido, generalo de nuevo desde la app.`); continue }
    const opciones = {TTL: 1800, urgency: 'high', timeout: 10000, vapidDetails: {subject: 'https://julianmmz.github.io/seviene/', publicKey: c.vapid.publica, privateKey: c.vapid.privada}};
    const lista = prueba ? [{t: 'Se viene: prueba', b: 'Los avisos con la app cerrada funcionan.', tag: 'prueba'}] : elegir(c, L, hechos, d);
    for (const {i, ...a} of lista) try {
      await mandar(c.sub, JSON.stringify(a), opciones); ok++;
      if (!prueba) hechos[i] = Date.now();
    } catch (x) {
      const e = x.statusCode || x.code || 'error';
      fallas.push(`${quien}: ` + (e === 404 || e === 410 ? 'ya no está registrado, generá un código nuevo.' : `falló el envío (${e}).`)); break;
    }
  }
  if (!prueba) fs.writeFileSync(HECHOS, JSON.stringify(hechos));
  console.log(`${prueba ? 'Pruebas mandadas' : 'Avisos mandados'}: ${ok}, dispositivos: ${codigos.length}`);
  if (fallas.length) throw Error(fallas.join(' '));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main().catch(e => { console.log('::error::' + e.message); process.exit(1) });
