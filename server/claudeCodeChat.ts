/**
 * Local-only table talk through Claude Code.
 *
 * When you run `npm run dev` on your own computer, this Vite plugin adds two
 * endpoints to the dev server:
 *   GET  /api/claude-chat/status  -> { available, version?, error? }
 *   POST /api/claude-chat         -> { text }   body: { prompt }
 *
 * Each chat line runs `claude -p` (Claude Code in headless mode) using the
 * sign-in you already have, so no API key is needed. It is never part of the
 * built app or the phone app; there the API-key option is used instead.
 *
 * Safety: Claude Code runs with every tool turned off, in a temp folder, with
 * no saved session, and requests from other web pages are refused.
 */
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const IS_WIN = process.platform === 'win32';
const TIMEOUT_MS = 90_000;
const MAX_PROMPT = 12000;
const MODEL = process.env.HOLDEM_CHAT_MODEL || 'haiku';
/** Models the game may ask for (Claude Code's aliases for the latest of each). */
const MODELS = new Set(['haiku', 'sonnet', 'opus']);

interface RunResult {
  ok: boolean;
  out: string;
  err: string;
}

function runClaude(args: string[], input?: string, timeoutMs = TIMEOUT_MS): Promise<RunResult> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok, out: out.trim(), err: err.trim() });
    };
    let child;
    try {
      // On Windows `claude` is a .cmd shim, which needs a shell to start.
      child = spawn('claude', args, { cwd: tmpdir(), shell: IS_WIN, windowsHide: true });
    } catch (e) {
      err = String(e);
      return finish(false);
    }
    const timer = setTimeout(() => {
      err = 'timed out';
      child.kill();
      finish(false);
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('error', (e: Error) => {
      err = e.message;
      finish(false);
    });
    child.on('close', (code: number | null) => finish(code === 0));
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

let status: Promise<{ available: boolean; version?: string; error?: string }> | null = null;
function checkStatus() {
  status ??= runClaude(['--version'], undefined, 15_000).then((r) =>
    r.ok ? { available: true, version: r.out.split('\n')[0] } : { available: false, error: r.err || 'Claude Code (the `claude` command) was not found' },
  );
  return status;
}

// One line at a time: table talk is light, and this keeps the PC responsive.
let queue: Promise<unknown> = Promise.resolve();
function talk(prompt: string, model = MODEL): Promise<RunResult> {
  const args = ['-p', '--model', MODELS.has(model) ? model : MODEL, '--output-format', 'text', '--no-session-persistence', '--tools', IS_WIN ? '""' : ''];
  const next = queue.then(() => runClaude(args, prompt));
  queue = next.catch(() => undefined);
  return next;
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin GETs and tools like curl
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function fromThisPc(req: IncomingMessage): boolean {
  const a = req.socket.remoteAddress ?? '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function send(res: ServerResponse, code: number, body: unknown) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c: Buffer) => {
      data += c.toString();
      if (data.length > MAX_PROMPT * 2) reject(new Error('too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

export function claudeCodeChat(): Plugin {
  return {
    name: 'holdem-claude-code-chat',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/claude-chat', async (req, res) => {
        if (!sameOrigin(req)) return send(res, 403, { error: 'forbidden' });
        // Claude Code runs on this PC with your sign-in: only this PC may use it, even when the
        // game is shared on your Wi-Fi with `npm run dev -- --host`.
        if (!fromThisPc(req)) return send(res, 403, { error: 'Table talk through Claude Code only works on the PC running the game' });
        if (req.method === 'GET' && (req.url === '/status' || req.url?.startsWith('/status?'))) {
          return send(res, 200, await checkStatus());
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (!String(req.headers['content-type'] ?? '').includes('application/json')) {
          return send(res, 415, { error: 'json only' });
        }
        try {
          const { prompt, model } = JSON.parse(await readBody(req)) as { prompt?: unknown; model?: unknown };
          if (typeof prompt !== 'string' || !prompt.trim()) return send(res, 400, { error: 'prompt required' });
          const r = await talk(prompt.slice(0, MAX_PROMPT), typeof model === 'string' ? model : undefined);
          if (!r.ok) {
            // Claude Code prints some errors (like "not signed in") on stdout.
            const why = (r.err || r.out || 'claude failed').slice(0, 300);
            server.config.logger.warn(`[table talk] claude -p failed: ${why}`);
            return send(res, 502, { error: why });
          }
          return send(res, 200, { text: r.out });
        } catch (e) {
          return send(res, 400, { error: String(e) });
        }
      });
    },
  };
}
