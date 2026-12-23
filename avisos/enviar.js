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
  return globalThis.Logica.con(D, M);
}
/** Avisos que corresponden, sin repetir un lugar (por número de orden) antes de 2 horas. */
export function elegir(c, L, hechos, ahora = Date.now()) {
  return c.lugares.flatMap((p, i) => {
    if (ahora - (hechos[i] || 0) < DOS_H) return [];
    const r = L.look(p); if (!L.due(p, c.cfg, r)) return [];
    const t = L.say(r); return [{i, t: `${p.n}: ${t.h.toLowerCase()}`, b: t.p, tag: p.n}];
  });
}
export async function main(mandar = webpush.sendNotification.bind(webpush)) {
  if (!process.env.AVISOS) return console.log('Sin avisos configurados (falta el secreto AVISOS).');
  let c; try { c = JSON.parse(Buffer.from(process.env.AVISOS.trim(), 'base64url')) } catch { throw Error('El secreto AVISOS no es un código válido: generalo de nuevo desde la app.') }
  const opciones = {TTL: 1800, urgency: 'high', timeout: 10000, vapidDetails: {subject: 'https://julianmmz.github.io/seviene/', publicKey: c.vapid.publica, privateKey: c.vapid.privada}};
  if (process.env.PRUEBA === 'true') {
    const r = await mandar(c.sub, JSON.stringify({t: 'Se viene: prueba', b: 'Los avisos con la app cerrada funcionan.', tag: 'prueba'}), opciones).catch(x => { throw Error(`Falló la prueba (${x.statusCode || x.code || 'error'}).`) });
    return console.log(`Prueba aceptada por el servicio de notificaciones (${r?.statusCode}).`);
  }
  const L = preparar(fileURLToPath(new URL('../web/data', import.meta.url)));
  if (L.stale()) return console.log('Datos viejos: no se avisa.');
  let hechos = {}; try { hechos = JSON.parse(fs.readFileSync(HECHOS)) } catch {}
  let ok = 0, mal = '';
  for (const {i, ...a} of elegir(c, L, hechos)) try {
    await mandar(c.sub, JSON.stringify(a), opciones);
    hechos[i] = Date.now(); ok++;
  } catch (x) { mal = String(x.statusCode || x.code || 'error') }
  fs.writeFileSync(HECHOS, JSON.stringify(hechos));
  console.log(`Avisos mandados: ${ok}`);
  if (mal) throw Error(mal === '404' || mal === '410' ? 'El celular ya no está registrado: generá un código nuevo.' : `Falló el envío (${mal}).`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main().catch(e => { console.log('::error::' + e.message); process.exit(1) });
