importScripts('bd.js');
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('push', e => {
  const d = e.data?.json() ?? {t: 'Se viene', b: 'Hay novedades del tiempo.', tag: 'prueba'};
  e.waitUntil(Bd.preparar(d).then(o => self.registration.showNotification(d.t, o)));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data?.id;
  e.waitUntil(e.action && id ? Bd.responder(id, e.action) : clients.openWindow('./'));
});
