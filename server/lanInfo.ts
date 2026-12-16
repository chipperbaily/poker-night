/**
 * Dev server only: tells the Share dialog this PC's Wi-Fi address, so a phone
 * on the same network can open the game (needs `npm run dev -- --host`).
 */
import { networkInterfaces } from 'node:os';
import type { Plugin } from 'vite';

export function lanInfo(): Plugin {
  return {
    name: 'holdem-lan-info',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/lan', (req, res) => {
        const addrs = Object.values(networkInterfaces())
          .flat()
          .filter((n) => n && n.family === 'IPv4' && !n.internal)
          .map((n) => n!.address)
          // Home Wi-Fi ranges first.
          .sort((a, b) => Number(!/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a)) - Number(!/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b)));
        const host = server.config.server.host;
        res.setHeader('Content-Type', 'application/json');
        const port = Number((req.headers.host ?? '').split(':').pop()) || server.config.server.port || 5173;
        res.end(JSON.stringify({ addresses: addrs, port, shared: host === true || host === '0.0.0.0' || host === '::' }));
      });
    },
  };
}
