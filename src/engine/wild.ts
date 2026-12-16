/**
 * Wild cards: deuces wild, the joker ("the bug"), one-eyed jacks and Follow the Queen.
 *
 * A wild card stands for whatever card makes the best hand, so five of a kind
 * becomes possible (it beats a straight flush). The bug is a weaker joker: it
 * counts as an ace, or fills a straight or a flush.
 *
 * Two evaluators share the same scores:
 *  - evaluate5Wild / bestHandWild on Card objects (showdowns, hand readers)
 *  - fastScoreWild on integer cards (bot simulations)
 */
import { Card, Suit } from './cards';
import { bestHand, combinations, EvaluatedHand, evaluate5 } from './evaluator';
import { fastScore, JOKER_INT } from './fastEval';
import type { HandState, TableConfig } from './types';

export type WildId = 'none' | 'deuces' | 'joker' | 'one-eyed-jacks' | 'follow-queen';

export interface WildOption {
  id: WildId;
  name: string;
  short: string;
  rules: string[];
  /** Games it can be played with. */
  games: string[];
}

const PLAIN_GAMES = ['holdem', 'omaha', 'stud', 'draw'];

export const WILD_OPTIONS: WildOption[] = [
  { id: 'none', name: 'No wild cards', short: 'No wilds', rules: [], games: PLAIN_GAMES },
  {
    id: 'deuces',
    name: 'Deuces wild',
    short: 'Deuces wild',
    rules: ['All four 2s are wild: each can be any card you like.', 'Hands get much stronger: three of a kind is often not enough, and five of a kind is possible.'],
    games: PLAIN_GAMES,
  },
  {
    id: 'joker',
    name: 'Joker (the bug)',
    short: 'Joker wild (bug)',
    rules: [
      'One joker is added to the deck (53 cards).',
      'The joker is "the bug": it counts as an ace, or as any card to complete a straight or a flush. It can\'t make other pairs or trips.',
      'Four aces plus the joker is five aces, the best hand.',
    ],
    games: PLAIN_GAMES,
  },
  {
    id: 'one-eyed-jacks',
    name: 'One-eyed jacks',
    short: 'One-eyed jacks wild',
    rules: ['The two jacks drawn in profile, J♠ and J♥, are wild. The other two jacks are ordinary.'],
    games: PLAIN_GAMES,
  },
  {
    id: 'follow-queen',
    name: 'Follow the Queen',
    short: 'Follow the Queen',
    rules: [
      'Seven Card Stud only. Queens are always wild.',
      'When a queen is dealt face up, the next face-up card dealt sets a new wild rank: all cards of that rank are wild too.',
      'Another face-up queen later changes it to the card that follows that queen. If a queen is the last face-up card, only queens are wild.',
    ],
    games: ['stud'],
  },
];

export function getWildOption(id: WildId | undefined): WildOption {
  return WILD_OPTIONS.find((w) => w.id === (id ?? 'none')) ?? WILD_OPTIONS[0];
}

/** Can this wild-card rule be played with this game? (Short Deck and Hi-Lo play without wilds.) */
export function wildAllowed(id: WildId | undefined, variantId: string): boolean {
  return !id || id === 'none' || getWildOption(id).games.includes(variantId);
}

export interface WildRule {
  /** Ranks where every card is wild. */
  ranks: number[];
  oneEyedJacks: boolean;
  joker: boolean;
  /** The joker is the bug: an ace, or a straight/flush filler. */
  bug: boolean;
}

/** The wild cards in play for a table's hand (null: none). */
export function wildRuleFor(config: TableConfig, hand?: Pick<HandState, 'followRank'> | null): WildRule | null {
  switch (config.wild ?? 'none') {
    case 'deuces':
      return { ranks: [2], oneEyedJacks: false, joker: false, bug: false };
    case 'joker':
      return { ranks: [], oneEyedJacks: false, joker: true, bug: true };
    case 'one-eyed-jacks':
      return { ranks: [], oneEyedJacks: true, joker: false, bug: false };
    case 'follow-queen': {
      const f = hand?.followRank;
      return { ranks: f && f !== 12 ? [12, f] : [12], oneEyedJacks: false, joker: false, bug: false };
    }
    default:
      return null;
  }
}

export function isWild(c: Card, rule: WildRule | null | undefined): boolean {
  if (!rule) return false;
  if (c.joker) return rule.joker;
  if (rule.ranks.includes(c.rank)) return true;
  return rule.oneEyedJacks && c.rank === 11 && (c.suit === 's' || c.suit === 'h');
}

/** Short words for what's wild, e.g. "2s and 7s wild". */
export function describeWild(rule: WildRule | null): string {
  if (!rule) return '';
  if (rule.joker) return 'Joker wild (the bug)';
  if (rule.oneEyedJacks) return 'One-eyed jacks wild';
  const names: Record<number, string> = { 2: 'Deuces', 3: '3s', 4: '4s', 5: '5s', 6: '6s', 7: '7s', 8: '8s', 9: '9s', 10: '10s', 11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces' };
  return `${rule.ranks.map((r) => names[r]).join(' and ')} wild`;
}

// ---------------------------------------------------------------- Card objects

const WINDOWS: number[][] = [];
for (let hi = 14; hi >= 6; hi--) WINDOWS.push([hi, hi - 1, hi - 2, hi - 3, hi - 4]);
WINDOWS.push([5, 4, 3, 2, 14]); // the wheel

/** Best five-card hand from exactly five cards, some of them wild. */
export function evaluate5Wild(cards: Card[], rule: WildRule | null | undefined): EvaluatedHand {
  const wild = cards.filter((c) => isWild(c, rule));
  if (!wild.length) return evaluate5(cards);
  const nat = cards.filter((c) => !isWild(c, rule));
  const natRanks = nat.map((c) => c.rank as number);
  const oneSuit: Suit | null = nat.length === 0 ? 's' : nat.every((c) => c.suit === nat[0].suit) ? nat[0].suit : null;
  // Stand-ins get a suit that can't accidentally make a flush.
  const off: Suit = oneSuit === 'c' ? 'd' : 'c';
  const candidates: Card[][] = [];

  // Pairs, trips, quads, five of a kind: wilds join the biggest group (the bug is always an ace).
  let groupRank = 14;
  if (!rule!.bug && nat.length) {
    const count = new Map<number, number>();
    for (const r of natRanks) count.set(r, (count.get(r) ?? 0) + 1);
    groupRank = [...count.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  }
  candidates.push(wild.map(() => ({ rank: groupRank, suit: off }) as Card));

  // Straights and straight flushes.
  const distinct = new Set(natRanks).size === natRanks.length;
  if (distinct) {
    for (const suit of oneSuit ? [oneSuit, off] : [off]) {
      const win = WINDOWS.find((w) => natRanks.every((r) => w.includes(r)));
      if (win) candidates.push(win.filter((r) => !natRanks.includes(r)).map((rank) => ({ rank, suit }) as Card));
    }
  }
  // Flushes: wilds become the highest cards missing from the suit.
  if (oneSuit && distinct) {
    const fill: Card[] = [];
    for (let r = 14; r >= 2 && fill.length < wild.length; r--) if (!natRanks.includes(r)) fill.push({ rank: r, suit: oneSuit } as Card);
    candidates.push(fill);
  }

  let best: { e: EvaluatedHand; subs: Card[] } | null = null;
  for (const subs of candidates) {
    if (subs.length !== wild.length) continue;
    const e = evaluate5([...nat, ...subs]);
    if (!best || e.score > best.e.score) best = { e, subs };
  }
  // Show the real wild cards in place of their stand-ins.
  const queue = wild.slice();
  const shown = best!.e.cards.map((c) => (best!.subs.includes(c) ? queue.shift()! : c));
  return { ...best!.e, cards: shown };
}

/** Best five-card hand from five or more cards with wilds. */
export function bestHandWild(cards: Card[], rule: WildRule | null | undefined): EvaluatedHand {
  if (!rule || !cards.some((c) => isWild(c, rule))) return bestHand(cards);
  let best: EvaluatedHand | null = null;
  for (const combo of combinations(cards, 5)) {
    const h = evaluate5Wild(combo, rule);
    if (!best || h.score > best.score) best = h;
  }
  return best!;
}

// ---------------------------------------------------------------- integers (bots)

/** Which of the 53 integer cards are wild under a rule (index 52 is the joker). */
export function wildFlags(rule: WildRule | null): Uint8Array | null {
  if (!rule) return null;
  const f = new Uint8Array(53);
  for (let c = 0; c < 52; c++) {
    const rank = (c >> 2) + 2;
    const suit = c & 3; // c d h s
    if (rule.ranks.includes(rank) || (rule.oneEyedJacks && rank === 11 && (suit === 3 || suit === 2))) f[c] = 1;
  }
  if (rule.joker) f[JOKER_INT] = 1;
  return f;
}

const rc = new Int8Array(16);
const suitMask = new Int32Array(4);
const kick: number[] = [];

function sc(cat: number, a = 0, b = 0, c = 0, d = 0, e = 0): number {
  return ((((cat * 15 + a) * 15 + b) * 15 + c) * 15 + d) * 15 + e;
}

function popcount(x: number): number {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
}

/** Highest straight reachable with `w` wilds filling gaps in `mask` (bit r set = rank r present). */
function straightWith(mask: number, w: number): number {
  for (const win of WINDOWS) {
    let have = 0;
    for (const r of win) if (mask & (1 << r)) have++;
    if (have + w >= 5) return win[0];
  }
  return 0;
}

/** Highest ranks present (rc > 0), skipping `a` and `b`, into kick[]. */
function kickers(n: number, a = 0, b = 0): void {
  kick.length = 0;
  for (let r = 14; r >= 2 && kick.length < n; r--) if (rc[r] > 0 && r !== a && r !== b) kick.push(r);
}

/** Pair-type hands (high card up to five of a kind) with `w` wilds added. */
function countsScore(w: number): number {
  for (let r = 14; r >= 2; r--) if (rc[r] + w >= 5 && (rc[r] > 0 || r === 14)) return sc(9, r);
  for (let r = 14; r >= 2; r--)
    if (rc[r] + w >= 4 && (rc[r] > 0 || r === 14)) {
      kickers(1, r);
      return sc(7, r, kick[0] ?? (r === 14 ? 13 : 14));
    }
  for (let t = 14; t >= 2; t--) {
    if (rc[t] === 0) continue;
    const needT = Math.max(0, 3 - rc[t]);
    if (needT > w) continue;
    for (let p = 14; p >= 2; p--) {
      if (p === t || rc[p] === 0) continue;
      if (needT + Math.max(0, 2 - rc[p]) <= w) return sc(6, t, p);
    }
  }
  for (let r = 14; r >= 2; r--)
    if (rc[r] > 0 && rc[r] + w >= 3) {
      kickers(2, r);
      return sc(3, r, kick[0], kick[1]);
    }
  let p1 = 0;
  let p2 = 0;
  for (let r = 14; r >= 2; r--)
    if (rc[r] >= 2) {
      if (!p1) p1 = r;
      else if (!p2) p2 = r;
    }
  if (p1 && p2) {
    kickers(1, p1, p2);
    return sc(2, p1, p2, kick[0]);
  }
  for (let r = 14; r >= 2; r--)
    if (rc[r] > 0 && rc[r] + w >= 2) {
      kickers(3, r);
      return sc(1, r, kick[0], kick[1], kick[2]);
    }
  kickers(5);
  return sc(0, kick[0], kick[1], kick[2], kick[3], kick[4]);
}

/**
 * Best score from 5-7 integer cards with wilds; equal to bestHandWild(...).score.
 * `flags` comes from wildFlags(); `bug` limits the joker to an ace or a straight/flush filler.
 */
export function fastScoreWild(cards: ArrayLike<number>, count: number, flags: Uint8Array | null, bug = false): number {
  let w = 0;
  if (flags) for (let i = 0; i < count; i++) if (flags[cards[i]]) w++;
  if (!w) return fastScore(cards, count);
  rc.fill(0);
  suitMask.fill(0);
  let mask = 0;
  for (let i = 0; i < count; i++) {
    const c = cards[i];
    if (flags![c]) continue;
    const r = (c >> 2) + 2;
    rc[r]++;
    suitMask[c & 3] |= 1 << r;
    mask |= 1 << r;
  }
  let best: number;
  if (bug) {
    rc[14] += w;
    best = countsScore(0);
    rc[14] -= w;
  } else best = countsScore(w);
  // Straight flushes and flushes.
  for (let s = 0; s < 4; s++) {
    const m = suitMask[s];
    if (popcount(m) + w < 5) continue;
    const sf = straightWith(m, w);
    if (sf) best = Math.max(best, sc(8, sf));
    const t: number[] = [];
    let left = w;
    for (let r = 14; r >= 2 && t.length < 5; r--) {
      if (m & (1 << r)) t.push(r);
      else if (left > 0) {
        t.push(r);
        left--;
      }
    }
    best = Math.max(best, sc(5, t[0], t[1], t[2], t[3], t[4]));
  }
  // All wild (five or more wilds and nothing else) is a royal flush at worst, but five aces is better.
  if (count - w === 0) best = Math.max(best, sc(8, 14));
  const st = straightWith(mask, w);
  if (st) best = Math.max(best, sc(4, st));
  return best;
}
