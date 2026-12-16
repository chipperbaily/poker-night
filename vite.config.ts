import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { claudeCodeChat } from './server/claudeCodeChat';
import { lanInfo } from './server/lanInfo';
import { execSync } from 'node:child_process';

// A short build label (commit + date) shown in the ? window, so it's easy to tell which version a device runs.
function buildLabel(): string {
  let sha = (process.env.GITHUB_SHA ?? '').slice(0, 7);
  if (!sha) {
    try {
      sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      sha = 'dev';
    }
  }
  return `${sha} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export default defineConfig({
  // claudeCodeChat: optional table talk through Claude Code, only under `npm run dev`.
  plugins: [react(), claudeCodeChat(), lanInfo()],
  // Relative paths so the build also works inside a phone app wrapper (Capacitor).
  base: './',
  define: { __BUILD__: JSON.stringify(buildLabel()) },
});
