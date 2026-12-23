self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.openWindow('./')) });
self.addEventListener('push', e => {
  const d = e.data?.json() ?? {t: 'Se viene', b: 'Hay novedades del tiempo.'};
  e.waitUntil(self.registration.showNotification(d.t, {body: d.b, icon: 'icono.svg', tag: d.tag}));
});
