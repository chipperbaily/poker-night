import { Card, rankName } from './cards';

export enum HandCategory {
  HighCard = 0,
  OnePair = 1,
  TwoPair = 2,
  ThreeOfAKind = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  FourOfAKind = 7,
  StraightFlush = 8,
  /** Only possible with wild cards. */
  FiveOfAKind = 9,
}

export const CATEGORY_NAMES: Record<HandCategory, string> = {
  [HandCategory.HighCard]: 'High Card',
  [HandCategory.OnePair]: 'Pair',
  [HandCategory.TwoPair]: 'Two Pair',
  [HandCategory.ThreeOfAKind]: 'Three of a Kind',
  [HandCategory.Straight]: 'Straight',
  [HandCategory.Flush]: 'Flush',
  [HandCategory.FullHouse]: 'Full House',
  [HandCategory.FourOfAKind]: 'Four of a Kind',
  [HandCategory.StraightFlush]: 'Straight Flush',
  [HandCategory.FiveOfAKind]: 'Five of a Kind',
};

export interface EvaluatedHand {
  category: HandCategory;
  /** Ranks used to break ties within a category, most significant first. */
  tiebreak: number[];
  /** Single comparable number: higher is better. */
  score: number;
  /** The five cards that make the hand, ordered by importance. */
  cards: Card[];
  /** e.g. "Full House, Kings full of Sevens" */
  description: string;
}

function scoreOf(category: number, tiebreak: number[]): number {
  let s = category;
  for (let i = 0; i < 5; i++) s = s * 15 + (tiebreak[i] ?? 0);
  return s;
}

/** Evaluate exactly five cards. */
export function evaluate5(cards: Card[]): EvaluatedHand {
  if (cards.length !== 5) throw new Error('evaluate5 needs exactly 5 cards');
  const sorted = cards.slice().sort((a, b) => b.rank - a.rank);
  const isFlush = sorted.every((c) => c.suit === sorted[0].suit);

  // Group by rank: sort groups by size desc, then rank desc.
  const counts = new Map<number, Card[]>();
  for (const c of sorted) {
    const g = counts.get(c.rank) ?? [];
    g.push(c);
    counts.set(c.rank, g);
  }
  const groups = [...counts.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);
  const groupRanks = groups.map((g) => g[0]);
  const ordered = groups.flatMap((g) => g[1]);

  // Straight detection (including A-2-3-4-5 "wheel").
  let straightHigh = 0;
  if (groups.length === 5) {
    const r = sorted.map((c) => c.rank);
    if (r[0] - r[4] === 4) straightHigh = r[0];
    else if (r[0] === 14 && r[1] === 5 && r[4] === 2) straightHigh = 5;
  }
  const straightCards =
    straightHigh === 5 ? [...sorted.slice(1), sorted[0]] : sorted; // wheel: ace goes last

  let category: HandCategory;
  let tiebreak: number[];
  let used: Card[] = ordered;
  if (groups[0][1].length === 5) {
    category = HandCategory.FiveOfAKind;
    tiebreak = [groupRanks[0]];
  } else if (straightHigh && isFlush) {
    category = HandCategory.StraightFlush;
    tiebreak = [straightHigh];
    used = straightCards;
  } else if (groups[0][1].length === 4) {
    category = HandCategory.FourOfAKind;
    tiebreak = groupRanks;
  } else if (groups[0][1].length === 3 && groups[1][1].length === 2) {
    category = HandCategory.FullHouse;
    tiebreak = groupRanks;
  } else if (isFlush) {
    category = HandCategory.Flush;
    tiebreak = sorted.map((c) => c.rank);
    used = sorted;
  } else if (straightHigh) {
    category = HandCategory.Straight;
    tiebreak = [straightHigh];
    used = straightCards;
  } else if (groups[0][1].length === 3) {
    category = HandCategory.ThreeOfAKind;
    tiebreak = groupRanks;
  } else if (groups[0][1].length === 2 && groups[1][1].length === 2) {
    category = HandCategory.TwoPair;
    tiebreak = groupRanks;
  } else if (groups[0][1].length === 2) {
    category = HandCategory.OnePair;
    tiebreak = groupRanks;
  } else {
    category = HandCategory.HighCard;
    tiebreak = groupRanks;
  }
  return {
    category,
    tiebreak,
    score: scoreOf(category, tiebreak),
    cards: used,
    description: describe(category, tiebreak),
  };
}

function describe(cat: HandCategory, t: number[]): string {
  switch (cat) {
    case HandCategory.FiveOfAKind:
      return `Five of a Kind, ${rankName(t[0], true)}`;
    case HandCategory.StraightFlush:
      return t[0] === 14 ? 'Royal Flush' : `Straight Flush, ${rankName(t[0])} high`;
    case HandCategory.FourOfAKind:
      return `Four of a Kind, ${rankName(t[0], true)}`;
    case HandCategory.FullHouse:
      return `Full House, ${rankName(t[0], true)} full of ${rankName(t[1], true)}`;
    case HandCategory.Flush:
      return `Flush, ${rankName(t[0])} high`;
    case HandCategory.Straight:
      return `Straight, ${rankName(t[0])} high`;
    case HandCategory.ThreeOfAKind:
      return `Three of a Kind, ${rankName(t[0], true)}`;
    case HandCategory.TwoPair:
      return `Two Pair, ${rankName(t[0], true)} and ${rankName(t[1], true)}`;
    case HandCategory.OnePair:
      return `Pair of ${rankName(t[0], true)}`;
    case HandCategory.HighCard:
      return `High Card, ${rankName(t[0])}`;
  }
}

/** All k-sized combinations of items. */
export function combinations<T>(items: T[], k: number): T[][] {
  const out: T[][] = [];
  const combo: T[] = [];
  const rec = (start: number) => {
    if (combo.length === k) {
      out.push(combo.slice());
      return;
    }
    for (let i = start; i <= items.length - (k - combo.length); i++) {
      combo.push(items[i]);
      rec(i + 1);
      combo.pop();
    }
  };
  rec(0);
  return out;
}

/** Best five-card hand from any number (>=5) of cards. */
export function bestHand(cards: Card[]): EvaluatedHand {
  if (cards.length < 5) throw new Error('Need at least 5 cards');
  let best: EvaluatedHand | null = null;
  for (const combo of combinations(cards, 5)) {
    const h = evaluate5(combo);
    if (!best || h.score > best.score) best = h;
  }
  return best!;
}

export function compareHands(a: EvaluatedHand, b: EvaluatedHand): number {
  return a.score - b.score;
}

/**
 * Plain-English explanation of why `winner` beats (or ties) `loser`.
 * e.g. "Flush beats Straight" or "Both have Pair of Aces; King kicker beats Queen kicker".
 */
export function explainComparison(winner: EvaluatedHand, loser: EvaluatedHand): string {
  if (winner.score === loser.score) return `Both have ${winner.description}: split pot`;
  if (winner.category !== loser.category) {
    return `${CATEGORY_NAMES[winner.category]} beats ${CATEGORY_NAMES[loser.category]}`;
  }
  const i = winner.tiebreak.findIndex((r, idx) => r !== loser.tiebreak[idx]);
  const w = winner.tiebreak[i];
  const l = loser.tiebreak[i];
  const cat = winner.category;
  if (winner.description !== loser.description) {
    // Difference is in the named part of the hand (e.g. Pair of Aces vs Pair of Kings)
    return `${winner.description} beats ${loser.description}`;
  }
  // Same described hand: decided by a kicker or later card.
  const what =
    cat === HandCategory.Flush || cat === HandCategory.HighCard ? 'card' : 'kicker';
  return `Both have ${winner.description}; ${rankName(w)} ${what} beats ${rankName(l)} ${what}`;
}
