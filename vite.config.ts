import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { claudeCodeChat } from './server/claudeCodeChat';
import { lanInfo } from './server/lanInfo';

export default defineConfig({
  // claudeCodeChat: optional table talk through Claude Code, only under `npm run dev`.
  plugins: [react(), claudeCodeChat(), lanInfo()],
  // Relative paths so the build also works inside a phone app wrapper (Capacitor).
  base: './',
});
