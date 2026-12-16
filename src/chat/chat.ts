/**
 * Table talk. Bots' DECISIONS come from the built-in AI; this only writes
 * what they say. The chat service sees public information only (actions,
 * shown cards, results), never any player's hidden cards.
 */
import type Anthropic from '@anthropic-ai/sdk';

export interface TalkRequest {
  speaker: string;
  personality: string; // e.g. "Shark: tight and aggressive"
  /** How the character talks. */
  voice?: string;
  /** What the table has learned about each player's style, e.g. "Ava: plays lots of hands, bluffs often". */
  tableReads?: string[];
  /** Plain-English public description of what just happened. */
  situation: string;
  /** Recent chat lines, oldest first, "Name: text". */
  recent: string[];
  /** Set when replying to the human. */
  humanSaid?: string;
}

export interface ChatService {
  readonly enabled: boolean;
  say(req: TalkRequest): Promise<string | null>;
}

export const noChat: ChatService = { enabled: false, say: async () => null };

const KEY_STORAGE = 'holdem.claudeApiKey';
const MODE_STORAGE = 'holdem.chatMode';
export const getStoredApiKey = () => localStorage.getItem(KEY_STORAGE) ?? '';
export const setStoredApiKey = (k: string) =>
  k ? localStorage.setItem(KEY_STORAGE, k.trim()) : localStorage.removeItem(KEY_STORAGE);

/**
 * Where table talk comes from:
 *  - off:   bots stay quiet (they still play the same)
 *  - local: Claude Code on this computer, through the dev server (no API key)
 *  - api:   the Claude API with a key saved in this browser
 */
export type ChatMode = 'off' | 'local' | 'api';
export interface ChatConfig {
  mode: ChatMode;
  apiKey: string;
}

export function getChatConfig(): ChatConfig {
  const apiKey = getStoredApiKey();
  const saved = localStorage.getItem(MODE_STORAGE) as ChatMode | null;
  const mode: ChatMode = saved === 'off' || saved === 'local' || saved === 'api' ? saved : apiKey ? 'api' : 'off';
  return { mode, apiKey };
}

export function saveChatConfig(c: ChatConfig) {
  localStorage.setItem(MODE_STORAGE, c.mode);
  setStoredApiKey(c.apiKey);
}

export function createChat(c: ChatConfig): ChatService {
  if (c.mode === 'local') return new LocalClaudeCodeChat();
  if (c.mode === 'api' && c.apiKey) return new ClaudeChat(c.apiKey);
  return noChat;
}

const SYSTEM = `You voice a character at a friendly home Texas Hold'em game.
Reply with ONE short line of table talk (at most 12 words), in character, as plain text with no quotes or name prefix.
Often comment on another player's style or bluffing using the table reads (e.g. tease the maniac, respect the rock, call out a bluff that was shown).
Keep it light and good-natured. Never reveal or guess specific hidden cards, and never give the human strategy advice unless they ask.`;

/** The user-turn prompt; only public information goes in. */
export function buildTalkPrompt(req: TalkRequest): string {
  return [
    `You are ${req.speaker} (${req.personality}${req.voice ? `; you talk like this: ${req.voice}` : ''}).`,
    `What just happened: ${req.situation}`,
    req.tableReads?.length ? `Table reads:\n${req.tableReads.join('\n')}` : '',
    req.recent.length ? `Recent table chat:\n${req.recent.join('\n')}` : '',
    req.humanSaid ? `The human player just said to the table: "${req.humanSaid}". Respond to them.` : 'Say something about it.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Trim a model reply down to one clean line of talk. */
export function cleanLine(text: string): string | null {
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
    ?.replace(/^["'“]|["'”]$/g, '')
    .trim();
  if (!line) return null;
  // Keep bubbles short: cut at about 16 words.
  const words = line.split(/\s+/);
  return words.length > 16 ? words.slice(0, 16).join(' ') + '…' : line;
}

export interface LocalChatStatus {
  available: boolean;
  version?: string;
  error?: string;
}

/** Ask the dev server whether Claude Code can be used on this computer. */
export async function checkLocalChat(): Promise<LocalChatStatus> {
  try {
    const r = await fetch('api/claude-chat/status');
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) {
      return { available: false, error: 'Only works while running "npm run dev" on your computer.' };
    }
    return (await r.json()) as LocalChatStatus;
  } catch {
    return { available: false, error: 'Only works while running "npm run dev" on your computer.' };
  }
}

/**
 * Table talk through Claude Code on this computer (headless `claude -p`),
 * using your existing Claude Code sign-in. Works only with `npm run dev`.
 */
export class LocalClaudeCodeChat implements ChatService {
  readonly enabled = true;
  private failures = 0;

  async say(req: TalkRequest): Promise<string | null> {
    if (this.failures >= 3) return null; // stop trying if Claude Code isn't working
    try {
      const r = await fetch('api/claude-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: `${SYSTEM}\n\n${buildTalkPrompt(req)}` }),
      });
      if (!r.ok) throw new Error(`status ${r.status}`);
      const { text } = (await r.json()) as { text?: string };
      this.failures = 0;
      return text ? cleanLine(text) : null;
    } catch (e) {
      this.failures++;
      console.warn('Table talk (Claude Code) unavailable', e);
      return null;
    }
  }
}

/** Claude-backed table talk. The API key stays in this browser only (prototype use). */
export class ClaudeChat implements ChatService {
  private client: Promise<Anthropic> | null;
  constructor(apiKey: string) {
    // The SDK is loaded only when chat is switched on, keeping the game itself small.
    this.client = apiKey
      ? import('@anthropic-ai/sdk').then(({ default: A }) => new A({ apiKey, dangerouslyAllowBrowser: true }))
      : null;
  }
  get enabled() {
    return !!this.client;
  }

  async say(req: TalkRequest): Promise<string | null> {
    if (!this.client) return null;
    const prompt = buildTalkPrompt(req);
    try {
      const client = await this.client;
      const res = await client.beta.messages.create({
        model: 'claude-opus-5-5',
        max_tokens: 1024,
        output_config: { effort: 'low' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM,
        messages: [{ role: 'user', content: prompt }],
      });
      if (res.stop_reason === 'refusal') return null;
      return cleanLine(res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(' '));
    } catch (e) {
      console.warn('Table talk unavailable', e);
      return null;
    }
  }
}
