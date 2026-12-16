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
  /** What the table has learned about each player's style, e.g. "Arthur: plays lots of hands, bluffs often". */
  tableReads?: string[];
  /** The game being played and its own words for the betting rounds. */
  game?: string;
  /** Plain-English public description of what just happened. */
  situation: string;
  /** The facts of the hand that just ended (see handFacts). Talk must agree with them. */
  facts?: string;
  /** A previous try got the facts wrong; why. */
  fix?: string;
  /** Recent chat lines, oldest first, "Name: text". */
  recent: string[];
  /** Set when replying to the human. */
  humanSaid?: string;
}

export interface ChatService {
  readonly enabled: boolean;
  say(req: TalkRequest): Promise<string | null>;
  /** Longer free-form answer (the AI coach). Null when unavailable. */
  ask(system: string, prompt: string): Promise<string | null>;
}

export const noChat: ChatService = { enabled: false, say: async () => null, ask: async () => null };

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
/** Which Claude model writes the lines: Haiku is quickest, Opus the most capable. */
export type ChatModel = 'haiku' | 'sonnet' | 'opus';
export interface ChatConfig {
  mode: ChatMode;
  apiKey: string;
  /** Unset: Haiku through Claude Code (quick), Opus through the API. */
  model?: ChatModel;
}

export const CHAT_MODELS: { id: ChatModel; label: string; api: string; name: string }[] = [
  { id: 'haiku', label: 'Haiku (fastest)', api: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
  { id: 'sonnet', label: 'Sonnet (balanced)', api: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
  { id: 'opus', label: 'Opus (smartest)', api: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
];
const MODEL_STORAGE = 'holdem.chatModel';

/** The model a mode actually uses. */
export function chatModelFor(c: ChatConfig): ChatModel {
  return c.model ?? (c.mode === 'api' ? 'opus' : 'haiku');
}

/**
 * "Claude Code (this PC)" only works under `npm run dev`, opened on the PC itself:
 * not on the hosted copy (GitHub Pages) and not from a phone on the Wi-Fi.
 */
export function localChatPossible(): boolean {
  if (!import.meta.env.DEV || typeof location === 'undefined') return false;
  const h = location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

export function getChatConfig(): ChatConfig {
  const apiKey = getStoredApiKey();
  const saved = localStorage.getItem(MODE_STORAGE) as ChatMode | null;
  let mode: ChatMode = saved === 'off' || saved === 'local' || saved === 'api' ? saved : apiKey ? 'api' : 'off';
  // Hosted or on a phone: fall back from Claude Code to the API key (if there is one) or off.
  if (mode === 'local' && !localChatPossible()) mode = apiKey ? 'api' : 'off';
  const m = localStorage.getItem(MODEL_STORAGE);
  const model = CHAT_MODELS.some((x) => x.id === m) ? (m as ChatModel) : undefined;
  return { mode, apiKey, model };
}

export function saveChatConfig(c: ChatConfig) {
  localStorage.setItem(MODE_STORAGE, c.mode);
  if (c.model) localStorage.setItem(MODEL_STORAGE, c.model);
  else localStorage.removeItem(MODEL_STORAGE);
  setStoredApiKey(c.apiKey);
}

export function createChat(c: ChatConfig): ChatService {
  if (c.mode === 'local' && localChatPossible()) return new LocalClaudeCodeChat(chatModelFor(c));
  if (c.mode === 'api' && c.apiKey) return new ClaudeChat(c.apiKey, chatModelFor(c));
  return noChat;
}

const SYSTEM = `You voice a character at a friendly home poker game.
Reply with ONE short line of table talk (at most 12 words), in character, as plain text with no quotes or name prefix.
Talk as yourself in the first person ("I"), and never say your own name.
Be TRUE to the facts you are given: who won, whether it went to a showdown or everyone folded, and exactly which hand each player showed. If you're not sure of something, don't mention it.
Use only the game's own terms (no "flop" or "river" in games that don't have them).
Don't copy other players' catchphrases from the recent chat; they talk their own way.
Often comment on another player's style or bluffing using the table reads (e.g. tease the maniac, respect the rock, call out a bluff that was shown).
Keep it light and good-natured. Never reveal or guess specific hidden cards, and never give the human strategy advice unless they ask.`;

/** The user-turn prompt; only public information goes in. */
export function buildTalkPrompt(req: TalkRequest): string {
  return [
    `You are ${req.speaker} (${req.personality}${req.voice ? `; you talk like this: ${req.voice}` : ''}).`,
    req.game ? `Game: ${req.game}` : '',
    `What just happened: ${req.situation}`,
    req.facts ? `FACTS of the hand that just ended (the only things you know about it):\n${req.facts}` : '',
    req.fix ? `Your last line was wrong because ${req.fix}. Write a new line that fits the facts.` : '',
    req.tableReads?.length ? `Table reads:\n${req.tableReads.join('\n')}` : '',
    req.recent.length ? `Recent table chat:\n${req.recent.join('\n')}` : '',
    req.humanSaid ? `The human player just said to the table: "${req.humanSaid}". Respond to them.` : 'Say something about it.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Ask for a line and keep it only if it fits the facts: one retry with the
 * reason it was wrong, then nothing (silence beats a wrong line).
 */
export async function sayTrue(chat: ChatService, req: TalkRequest, check: (line: string) => string | null): Promise<string | null> {
  let fix: string | undefined;
  for (let tries = 0; tries < 2; tries++) {
    const line = await chat.say(fix ? { ...req, fix } : req);
    if (!line) return null;
    const problem = check(line);
    if (!problem) return line;
    fix = problem;
  }
  return null;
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
  constructor(private model: ChatModel = 'haiku') {}

  async ask(system: string, prompt: string): Promise<string | null> {
    try {
      const r = await fetch('api/claude-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: `${system}\n\n${prompt}`, model: this.model }),
      });
      if (!r.ok) throw new Error(`status ${r.status}`);
      const { text } = (await r.json()) as { text?: string };
      return text?.trim() || null;
    } catch (e) {
      console.warn('AI coach (Claude Code) unavailable', e);
      return null;
    }
  }

  async say(req: TalkRequest): Promise<string | null> {
    if (this.failures >= 3) return null; // stop trying if Claude Code isn't working
    try {
      const r = await fetch('api/claude-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: `${SYSTEM}\n\n${buildTalkPrompt(req)}`, model: this.model }),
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
  async ask(system: string, prompt: string): Promise<string | null> {
    if (!this.client) return null;
    try {
      const client = await this.client;
      const modelId = CHAT_MODELS.find((m) => m.id === this.model)!.api;
      const res = await client.beta.messages.create({
        model: modelId,
        max_tokens: 2048,
        output_config: { effort: 'medium' },
        ...(this.model === 'haiku' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
        system,
        messages: [{ role: 'user', content: prompt }],
      });
      if (res.stop_reason === 'refusal') return null;
      return res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim() || null;
    } catch (e) {
      console.warn('AI coach unavailable', e);
      return null;
    }
  }

  private client: Promise<Anthropic> | null;
  constructor(apiKey: string, private model: ChatModel = 'opus') {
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
      const modelId = CHAT_MODELS.find((m) => m.id === this.model)!.api;
      const res = await client.beta.messages.create({
        model: modelId,
        max_tokens: 1024,
        output_config: { effort: 'low' },
        // Opus and Sonnet can fall back to another model if a line is declined; Haiku has no fallback.
        ...(this.model === 'haiku' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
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
