// Δείχνει τις ειδοποιήσεις και ανοίγει τη σελίδα με το πάτημα. Δεν κρατά αντίγραφα σελίδων ή στοιχείων.
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(registration.showNotification(d.title || 'Αίας Ευόσμου Volleyball', { body: d.body || '', icon: '/images/app-192.png', badge: '/images/app-192.png', lang: 'el', data: d.url === '/proponites' ? '/proponites' : '/goneis' }));
});
addEventListener('notificationclick', e => {
  e.notification.close(); const u = e.notification.data;
  e.waitUntil(clients.matchAll({ type: 'window' }).then(l => { const c = l.find(x => new URL(x.url).pathname === u); return c ? c.focus().then(w => w.navigate(u)) : clients.openWindow(u); }));
});
