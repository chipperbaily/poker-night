import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import { applyDeckStyle } from './ui/prefs';
import { applyBack, applyTheme } from './ui/look';
import { applyBigMode, applyRealTable, applyStreetBanner } from './ui/prefs';
import { startUpdateCheck } from './ui/updateCheck';

applyDeckStyle();
applyTheme();
applyBack();
applyRealTable();
applyStreetBanner();
applyBigMode();

// iPhone / iPad home-screen app: iOS 26 draws a blurred bar over the top of the page and
// often reports a zero safe area (WebKit bug 301994). When that happens, start the page lower.
if ((navigator as Navigator & { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches) {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top);visibility:hidden';
    document.body.appendChild(probe);
    const inset = probe.offsetHeight;
    probe.remove();
    document.documentElement.classList.add('ios-app');
    if (inset < 10) document.documentElement.classList.add('ios-top-fix');
  }
}

if (import.meta.env.PROD && !('Capacitor' in window)) startUpdateCheck();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Installed on a phone's home screen, the built game also works offline. Service workers
// need https (or localhost), and they're left out of `npm run dev` so they never serve stale code.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext && !('Capacitor' in window)) {
  // A new version takes over as soon as it's installed: reload once so the open app shows it.
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !hadController) return;
    reloaded = true;
    location.reload();
  });
  const hadController = !!navigator.serviceWorker.controller;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then(() => {
        // Files loaded before the worker started aren't cached yet: add them now, so the first visit already works offline.
        const files = performance
          .getEntriesByType('resource')
          .map((e) => e.name)
          .filter((u) => u.startsWith(location.origin) && !u.includes('/api/'));
        return caches.open('poker-night-v3').then((c) => c.addAll([location.href.split('#')[0], ...files]));
      })
      .catch(() => {});
  });
}
