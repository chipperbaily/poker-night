import { useEffect, useMemo, useState } from 'react';
import qrcode from '../../vendor/qrcode';
import { useEscape } from './useEscape';

/** A QR code as an SVG (dark squares on white, with the quiet zone scanners need). */
export function QrCode({ text, size = 220 }: { text: string; size?: number }) {
  const path = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { d, n: n + 8 };
  }, [text]);
  return (
    <svg className="qr" width={size} height={size} viewBox={`0 0 ${path.n} ${path.n}`} shapeRendering="crispEdges" role="img" aria-label={`QR code for ${text}`}>
      <rect width={path.n} height={path.n} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

interface Lan {
  addresses: string[];
  port: number;
  shared: boolean;
}

/** The game online (GitHub Pages), for sharing from a copy that only runs on this PC. */
export const PUBLIC_URL = 'https://chipperbaily.github.io/poker-night/';
/** Every place the game is published online. */
const ONLINE = [PUBLIC_URL, 'https://chipper-poker-night.netlify.app/'];

const isLocal = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/** The link to share: this page, or this PC's Wi-Fi address when it's open as localhost. */
function useShareLink(): { url: string; lan: Lan | null; localOnly: boolean; online: boolean } {
  const [lan, setLan] = useState<Lan | null>(null);
  useEffect(() => {
    if (!isLocal(location.hostname)) return;
    fetch('/api/lan')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: Lan | null) => setLan(j))
      .catch(() => {});
  }, []);
  const here = location.origin + location.pathname;
  if (!isLocal(location.hostname)) return { url: here, lan: null, localOnly: false, online: ONLINE.some((u) => here.startsWith(u)) };
  if (lan?.shared && lan.addresses.length) return { url: `${location.protocol}//${lan.addresses[0]}:${lan.port}${location.pathname}`, lan, localOnly: false, online: false };
  // Running only on this PC: share the online copy instead.
  return { url: PUBLIC_URL, lan, localOnly: true, online: true };
}

export function ShareDialog({ onClose }: { onClose: () => void }) {
  const { url, lan, localOnly, online } = useShareLink();
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === 'function';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the link is shown to copy by hand */
    }
  };
  useEscape(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal share-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Share</h3>
          <button className="btn btn-small" onClick={onClose}>✕</button>
        </div>
        {localOnly ? (
          <div className="share-warn">
            <p>
              <strong>This is the online version</strong>: it works on any phone, anywhere, and gets every update.
            </p>
            <p className="muted">
              To test this PC's own copy on your phone instead, restart the game with <code>npm run dev -- --host</code> and open Share again: the QR code will then point at this PC's Wi-Fi address{lan?.addresses.length ? ` (${lan.addresses[0]})` : ''}.
            </p>
          </div>
        ) : (
          <p className="muted">
            Scan with your phone's camera. {lan ? 'Your phone must be on the same Wi-Fi as this PC.' : online ? 'Works on any phone, anywhere.' : ''}
          </p>
        )}
        <div className="share-qr">
          <QrCode text={url} />
        </div>
        <div className="share-link">
          <input readOnly value={url} onFocus={(e) => e.target.select()} />
          <button className="btn btn-small" onClick={copy}>{copied ? 'Copied ✓' : 'Copy'}</button>
          {canShare && (
            <button className="btn btn-small" onClick={() => navigator.share({ title: "Chipper's Poker Night", text: 'Play poker against bots', url }).catch(() => {})}>
              Share…
            </button>
          )}
        </div>
        <details className="share-install">
          <summary>📲 Put it on your phone's home screen</summary>
          <ul>
            <li><strong>iPhone (Safari):</strong> open the link, tap the Share button, then "Add to Home Screen".</li>
            <li><strong>Android (Chrome):</strong> open the link, tap the ⋮ menu, then "Add to Home screen" or "Install app".</li>
            <li>It then opens full screen like an app, and your stats and saves stay on that phone.</li>
          </ul>
        </details>
      </div>
    </div>
  );
}
