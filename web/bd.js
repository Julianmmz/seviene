// Avisos recibidos en este dispositivo y si se cumplieron. Lo usan la app y sw.js; no sale de acá.
{
const abrir = () => new Promise((ok, no) => { const r = indexedDB.open('seviene', 1); r.onupgradeneeded = () => r.result.createObjectStore('avisos', {keyPath: 'id'}); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) });
async function con(modo, f) {
  const db = await abrir();
  try { return await new Promise((ok, no) => { const t = db.transaction('avisos', modo), q = f(t.objectStore('avisos')); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error) }) } finally { db.close() }
}
const todos = async () => (await con('readonly', s => s.getAll())).sort((a, b) => b.cuando - a.cuando);
async function responder(id, r) { const a = (await todos()).find(a => a.id === id); if (a) await con('readwrite', s => s.put({...a, r})) }
/** Guarda el aviso y devuelve las opciones de la notificación, con los botones para responder. */
async function preparar(d) {
  const o = {body: d.b, icon: 'icono.svg', tag: d.tag};
  if (d.tag === 'prueba') return o;
  const cuando = Date.now(), id = cuando + ' ' + d.tag;
  try { await con('readwrite', s => s.put({id, lugar: d.tag, t: d.t, cuando, r: null})) } catch { return o }
  return {...o, data: {id}, actions: [{action: 'si', title: 'Sí, llovió'}, {action: 'no', title: 'No llovió'}]};
}
globalThis.Bd = {todos, responder, preparar};
}
