// Tells an open app when a newer version has been published. Android can pull down to
// refresh, but an iPhone/iPad home-screen app can't, so: check version.json when the app
// comes back to the front (and every 15 minutes), and show a small "tap to update" pill.

const EVERY_MS = 15 * 60 * 1000;
let shown = false;
let last = 0;

async function check(): Promise<void> {
  if (shown || Date.now() - last < 20_000) return;
  last = Date.now();
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { build } = (await res.json()) as { build?: string };
    if (build && build !== __BUILD__) show();
  } catch {
    // offline: try again later
  }
}

function show(): void {
  shown = true;
  const bar = document.createElement('div');
  bar.className = 'update-pill';
  bar.setAttribute('role', 'status');
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'update-go';
  go.textContent = 'New version ready · Tap to update';
  go.onclick = () => location.reload();
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'update-x';
  x.setAttribute('aria-label', 'Later');
  x.textContent = '×';
  x.onclick = () => bar.remove();
  bar.append(go, x);
  document.body.appendChild(bar);
}

export function startUpdateCheck(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  window.addEventListener('focus', () => void check());
  window.addEventListener('pageshow', () => void check());
  setInterval(() => void check(), EVERY_MS);
  setTimeout(() => void check(), 5000);
}
