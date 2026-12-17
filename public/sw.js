// Offline play: every page and file is fetched fresh when online (so updates show up
// right away) and kept in a cache, which is used when there's no connection.
const CACHE = 'poker-night-v3';
// (Servers may send "Vary: Origin"; module scripts carry an Origin header, so matches ignore Vary.)

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './icons/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Only this site's own files; never the table-talk or API calls.
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreVary: true }).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./', { ignoreVary: true }) : undefined)).then((r) => r || Response.error())),
  );
});

// Phone notifications: a friend invites you, or sits down at a table (see src/online/socialHub.ts).
// The message is { title, body, tag, room }; tapping it opens that room.
self.addEventListener('push', (e) => {
  let note = {};
  try {
    note = e.data ? e.data.json() : {};
  } catch {
    // Not ours to read: still show something, as browsers require.
  }
  const room = /^\d{5}$/.test(note.room || '') ? note.room : null;
  e.waitUntil(
    self.registration.showNotification(note.title || 'Poker Night', {
      body: note.body || 'Something happened with your friends.',
      tag: note.tag || 'poker-night',
      renotify: true,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      data: { room },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const room = e.notification.data && e.notification.data.room;
  const url = new URL(room ? `./?room=${room}` : './', self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      // The game is already open: bring it forward and send it to the room.
      const open = list.find((c) => c.url.startsWith(self.registration.scope));
      if (open) {
        if (room) open.postMessage({ t: 'open-room', room });
        return open.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
