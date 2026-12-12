// IT Paradise CRM — shows push notifications even when the CRM tab / app is closed
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch (x) { d = { title: 'IT Paradise', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'IT Paradise', { body: d.body || '', icon: d.icon, badge: d.icon, tag: 'itp-' + (d.id || Date.now()), data: { link: d.link || '/crm#/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data && e.notification.data.link || '/crm#/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.includes('/crm') || c.url.includes('/app')) { c.focus(); c.navigate && c.navigate(url); return; }
    return self.clients.openWindow(url);
  }));
});
