/**
 * Table talk. Bots' DECISIONS come from the built-in AI; this only writes
 * what they say. The chat service sees public information only (actions,
 * shown cards, results), never any player's hidden cards.
 */
import type Anthropic from '@anthropic-ai/sdk';

export interface TalkRequest {
  speaker: string;
  personality: string; // e.g. "Shark: tight and aggressive"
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
export const getStoredApiKey = () => localStorage.getItem(KEY_STORAGE) ?? '';
export const setStoredApiKey = (k: string) =>
  k ? localStorage.setItem(KEY_STORAGE, k.trim()) : localStorage.removeItem(KEY_STORAGE);

const SYSTEM = `You voice a character at a friendly home Texas Hold'em game.
Reply with ONE short line of table talk (under 18 words), in character, as plain text with no quotes or name prefix.
Keep it light and good-natured. Never reveal or guess specific hidden cards, and never give the human strategy advice unless they ask.`;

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
    const prompt = [
      `You are ${req.speaker} (${req.personality}).`,
      `What just happened: ${req.situation}`,
      req.recent.length ? `Recent table chat:\n${req.recent.join('\n')}` : '',
      req.humanSaid ? `The human player just said to the table: "${req.humanSaid}". Respond to them.` : 'Say something about it.',
    ]
      .filter(Boolean)
      .join('\n\n');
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
      const text = res.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join(' ')
        .trim()
        .replace(/^["']|["']$/g, '');
      return text ? text.slice(0, 200) : null;
    } catch (e) {
      console.warn('Table talk unavailable', e);
      return null;
    }
  }
}
