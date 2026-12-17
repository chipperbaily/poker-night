/**
 * Saved games. The SaveStore interface hides where saves live, so browser
 * localStorage can later be swapped for phone storage or a server.
 */
import { GameSession, HUMAN_SEAT } from '../session';

export const SLOT_IDS = ['auto', '1', '2', '3'] as const;
export type SlotId = (typeof SLOT_IDS)[number];

export interface SaveSummary {
  slot: SlotId;
  savedAt: number;
  playerName: string;
  chips: number;
  handsPlayed: number;
  opponents: number;
  mode: string;
  stakes: string;
  /** Casual or Ranked (read from the saved game, so older saves show it too). */
  play: 'casual' | 'ranked';
}

interface SaveEnvelope {
  format: 'poker-save';
  version: 1;
  summary: SaveSummary;
  session: GameSession;
}

export interface SaveStore {
  list(): SaveSummary[];
  load(slot: SlotId): GameSession | null;
  save(slot: SlotId, session: GameSession): void;
  clear(slot: SlotId): void;
}

function summarize(slot: SlotId, s: GameSession): SaveSummary {
  const me = s.game.seats[HUMAN_SEAT];
  return {
    slot,
    savedAt: Date.now(),
    playerName: me.name,
    chips: me.stack + me.totalBet,
    handsPlayed: s.game.handsPlayed,
    opponents: s.game.seats.filter((p, i) => i !== HUMAN_SEAT && p.stack > 0).length,
    mode: s.settings.mode,
    play: s.settings.play === 'ranked' ? 'ranked' : 'casual',
    stakes: `$${s.game.config.smallBlind}/$${s.game.config.bigBlind} ${s.settings.bettingId}`,
  };
}

/** Basic shape checks so a corrupted save can't crash the app. */
function isValidSession(x: unknown): x is GameSession {
  const s = x as GameSession;
  return (
    !!s && s.schemaVersion === 1 && !!s.game && Array.isArray(s.game.seats) && s.game.seats.length >= 2 &&
    !!s.settings && Array.isArray(s.history) && !!s.model
  );
}

export class LocalSaveStore implements SaveStore {
  constructor(
    private storage: Storage = window.localStorage,
    private prefix = 'holdem.save.',
  ) {}

  private key(slot: SlotId) {
    return this.prefix + slot;
  }

  private read(slot: SlotId): SaveEnvelope | null {
    try {
      const raw = this.storage.getItem(this.key(slot));
      if (!raw) return null;
      const env = JSON.parse(raw) as SaveEnvelope;
      if (env.format !== 'poker-save' || !isValidSession(env.session)) return null;
      return env;
    } catch {
      return null;
    }
  }

  list(): SaveSummary[] {
    return SLOT_IDS.flatMap((s) => {
      const env = this.read(s);
      return env ? [{ ...env.summary, play: env.session.settings.play === 'ranked' ? ('ranked' as const) : ('casual' as const) }] : [];
    });
  }

  load(slot: SlotId): GameSession | null {
    return this.read(slot)?.session ?? null;
  }

  save(slot: SlotId, session: GameSession): void {
    const env: SaveEnvelope = { format: 'poker-save', version: 1, summary: summarize(slot, session), session };
    try {
      this.storage.setItem(this.key(slot), JSON.stringify(env));
    } catch {
      // Storage full: keep less history and try once more.
      const slim = { ...env, session: { ...session, history: session.history.slice(-20), chat: session.chat.slice(-30) } };
      this.storage.setItem(this.key(slot), JSON.stringify(slim));
    }
  }

  clear(slot: SlotId): void {
    this.storage.removeItem(this.key(slot));
  }
}
