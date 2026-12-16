/**
 * Poker lingo for a player's own hand as it develops: "Top pair, Aces,
 * King kicker", "Open-ended straight draw (8 outs)", "Pocket Rockets".
 * Uses only the player's own cards and the public board.
 */
import { bestHand, Card, fullDeck, getVariant, HandCategory, PokerVariant, rankName, sameCard, WildRule, isWild } from '../engine';
import { omahaPercentile, preflopPercentile } from '../bots/preflop';
import { chooseDiscards, startPercentile } from '../bots/games';
import { cardToInt } from '../engine';

export interface HandReading {
  /** Main line, e.g. "Top pair, Aces (King kicker)" */
  made: string;
  /** Extra notes such as draws, e.g. ["Nut flush draw: 9 outs"] */
  draws: string[];
  /** Total clean-ish outs to improve, 0 if none. */
  outs: number;
  /** Chance to hit one of the outs by the river, 0..1 (null preflop / on the river). */
  hitChance: number | null;
  /** Rough strength label for colour coding. */
  tier: 'monster' | 'strong' | 'good' | 'marginal' | 'weak';
}

const NICKNAMES: Record<string, string> = {
  AA: 'Pocket Rockets', KK: 'Cowboys', QQ: 'Ladies', JJ: 'Hooks', TT: 'Dimes', '99': 'Popeyes', '88': 'Snowmen',
  '77': 'Hockey Sticks', '66': 'Route 66', '55': 'Speed Limit', '44': 'Sailboats', '33': 'Crabs', '22': 'Ducks',
  AK: 'Big Slick', AQ: 'Big Chick', AJ: 'Blackjack', KQ: 'Royal Couple', KJ: 'Kojak', QJ: 'Maverick', J5: 'Motown',
  T2: 'Doyle Brunson', '72': 'the worst hand in poker', '32': 'Mighty Mouse', K9: 'Canine', Q7: 'Computer Hand',
};

const R = (r: number) => (r === 14 ? 'A' : r === 13 ? 'K' : r === 12 ? 'Q' : r === 11 ? 'J' : r === 10 ? 'T' : String(r));

export function readPreflop(hole: Card[]): HandReading {
  const [a, b] = [...hole].sort((x, y) => y.rank - x.rank);
  const suited = a.suit === b.suit;
  const key = R(a.rank) + R(b.rank);
  const nick = NICKNAMES[key];
  const pct = preflopPercentile(cardToInt(a), cardToInt(b));
  let made: string;
  if (a.rank === b.rank) made = `Pocket ${rankName(a.rank, true)}`;
  else {
    const gap = a.rank - b.rank;
    const shape = gap === 1 ? (suited ? 'suited connectors' : 'connectors') : suited ? 'suited' : 'offsuit';
    made = `${rankName(a.rank)}-${rankName(b.rank)} ${shape}`;
  }
  if (nick) made += ` ("${nick}")`;
  const tier = pct >= 0.95 ? 'monster' : pct >= 0.85 ? 'strong' : pct >= 0.65 ? 'good' : pct >= 0.4 ? 'marginal' : 'weak';
  const advice = {
    monster: 'Premium starting hand',
    strong: 'Strong starting hand',
    good: 'Playable hand',
    marginal: 'Marginal: careful facing raises',
    weak: 'Weak: usually a fold',
  }[tier];
  const rank = pct >= 0.5 ? `top ${Math.max(1, Math.round((1 - pct) * 100))}%` : `bottom ${Math.max(1, Math.round(pct * 100))}%`;
  return { made, draws: [`${advice} (${rank} of hands)`], outs: 0, hitChance: null, tier };
}

function straightHighFromMask(mask: number): number {
  for (let hi = 14; hi >= 5; hi--) {
    let ok = true;
    for (let r = hi; r > hi - 5; r--) {
      const rr = r === 1 ? 14 : r;
      if (!(mask & (1 << rr))) { ok = false; break; }
    }
    if (ok) return hi;
  }
  return 0;
}

function rankMask(cards: Card[]): number {
  let m = 0;
  for (const c of cards) m |= 1 << c.rank;
  if (m & (1 << 14)) m |= 1 << 1; // ace plays low too
  return m;
}

/** Ranks that would complete a straight (that uses a hole card and beats any board-only straight). */
function straightOutRanks(hole: Card[], board: Card[]): number[] {
  const all = [...hole, ...board];
  if (straightHighFromMask(rankMask(all))) return [];
  const out: number[] = [];
  for (let r = 2; r <= 14; r++) {
    const add = 1 << r | (r === 14 ? 2 : 0);
    const withCard = straightHighFromMask(rankMask(all) | add);
    if (!withCard) continue;
    const boardOnly = straightHighFromMask(rankMask(board) | add);
    if (withCard > boardOnly) out.push(r);
  }
  return out;
}

/**
 * Reading for any variant. Texas Hold'em gets the detailed reader below;
 * other games use a general one built on the variant's own hand rules.
 */
export function readHand(hole: Card[], board: Card[], variantId = 'holdem', drawPhase = false, wild?: WildRule | null): HandReading {
  if (variantId === 'holdem' && !wild) return readHoldem(hole, board);
  const r = readGeneric(hole, board, getVariant(variantId), drawPhase, wild);
  // Before any shared cards, a wild card in hand changes everything.
  const w = wild ? hole.filter((c) => isWild(c, wild)).length : 0;
  if (w && board.length < 3 && hole.length + board.length < 5) {
    return { ...r, made: `${r.made} with ${w === 1 ? 'a wild card' : `${w} wild cards`}`, draws: [`${w === 1 ? 'A wild card' : 'Wild cards'} can be any card you need: a strong start`], tier: w > 1 ? 'monster' : 'strong' };
  }
  return r;
}

const TIER_BY_CATEGORY = (c: HandCategory): HandReading['tier'] =>
  c >= HandCategory.Straight ? 'monster' : c >= HandCategory.ThreeOfAKind ? 'strong' : c === HandCategory.TwoPair ? 'good' : c === HandCategory.OnePair ? 'marginal' : 'weak';

function readOmahaStart(hole: Card[]): HandReading {
  const pct = omahaPercentile(hole.map(cardToInt));
  const bySuit = new Map<string, number>();
  const byRank = new Map<number, number>();
  for (const c of hole) {
    bySuit.set(c.suit, (bySuit.get(c.suit) ?? 0) + 1);
    byRank.set(c.rank, (byRank.get(c.rank) ?? 0) + 1);
  }
  const suitedPairs = [...bySuit.values()].filter((n) => n >= 2).length;
  const pairs = [...byRank.entries()].filter(([, n]) => n === 2).map(([r]) => r).sort((a, b) => b - a);
  const ranks = [...byRank.keys()].sort((a, b) => b - a);
  const bits: string[] = [];
  if (pairs.length) bits.push(pairs.map((r) => `pair of ${rankName(r, true)}`).join(' and '));
  if (ranks.length === 4 && ranks[0] - ranks[3] <= 4) bits.push('a rundown (four connected cards)');
  bits.push(suitedPairs === 2 ? 'double-suited' : suitedPairs === 1 ? 'single-suited' : 'no suits together');
  const made = bits[0].charAt(0).toUpperCase() + bits.join(', ').slice(1);
  const tier = pct >= 0.93 ? 'monster' : pct >= 0.8 ? 'strong' : pct >= 0.6 ? 'good' : pct >= 0.35 ? 'marginal' : 'weak';
  const advice = { monster: 'Premium Omaha hand', strong: 'Strong Omaha hand', good: 'Playable', marginal: 'Marginal', weak: 'Weak: usually a fold' }[tier];
  return { made, draws: [`${advice} (top ${Math.max(1, Math.round((1 - pct) * 100))}%)`], outs: 0, hitChance: null, tier };
}

/** Works for any variant: describes the made hand, then counts outs by trying every unseen card. */
function readGeneric(hole: Card[], board: Card[], v: PokerVariant, drawPhase = false, wild?: WildRule | null): HandReading {
  if (v.usesExactlyTwoHoleCards && board.length < 3) return readOmahaStart(hole);
  if ((v.id === 'short-deck' || (v.id === 'holdem' && wild)) && board.length < 3) return readPreflop(hole);
  if (hole.length + board.length < 5) return readPartial(hole, v);
  const best = v.bestHand(hole, board, wild);
  let made = best.description + (best.category >= HandCategory.Straight ? '!' : '');
  if (v.usesExactlyTwoHoleCards) made += ' (2 from your hand + 3 from the board)';
  let tier = TIER_BY_CATEGORY(best.category);
  const draws: string[] = [];
  let outs = 0;
  if (v.id === 'draw') return readDraw(hole, made, tier, drawPhase, wild);
  if (v.lowHand) {
    const low = v.lowHand(hole, board);
    if (low) draws.push(`Low: ${low.description}`);
  }
  // Cards still to come: shared board cards, or (Stud) your own cards.
  const cardsToCome = v.streets.reduce((a, s) => a + s.boardCards, 0) - board.length + (v.forcedBets === 'bring-in' ? 7 - hole.length : 0);
  if (cardsToCome > 0 && best.category < HandCategory.Flush) {
    const seen = [...hole, ...board];
    const unseen = (v.deck?.() ?? fullDeck()).filter((c) => !seen.some((x) => sameCard(x, c)));
    let flush = 0, straight = 0, boat = 0;
    for (const c of unseen) {
      const cat = v.bestHand(hole, [...board, c], wild).category;
      if ((cat === HandCategory.Flush || cat === HandCategory.StraightFlush) && best.category < HandCategory.Flush) flush++;
      else if (cat === HandCategory.Straight && best.category < HandCategory.Straight) straight++;
      else if (cat >= HandCategory.FullHouse && best.category < HandCategory.FullHouse) boat++;
    }
    if (flush) draws.push(`Flush draw: ${flush} outs`);
    if (straight) draws.push(`${straight >= 8 ? 'Big straight draw' : 'Straight draw'}: ${straight} outs`);
    if (boat) draws.push(`Outs to a full house: ${boat}`);
    outs = flush + straight + boat;
    if (outs && tier === 'weak') tier = outs >= 12 ? 'good' : 'marginal';
    const n = unseen.length;
    const hitChance = outs ? (cardsToCome >= 2 ? 1 - ((n - outs) * (n - outs - 1)) / (n * (n - 1)) : outs / n) : null;
    return { made, draws, outs, hitChance, tier };
  }
  return { made, draws, outs, hitChance: null, tier };
}

/** Stud's early streets: fewer than five cards so far. */
function readPartial(hole: Card[], v: PokerVariant): HandReading {
  const counts = new Map<number, number>();
  for (const c of hole) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const suitMax = Math.max(...['c', 'd', 'h', 's'].map((su) => hole.filter((c) => c.suit === su).length));
  const pct = v.forcedBets === 'bring-in' && hole.length === 3 ? startPercentile(v.id, hole.map(cardToInt)) : null;
  let made: string;
  let tier: HandReading['tier'];
  if (groups[0][1] === 3) {
    made = `Three ${rankName(groups[0][0], true)}${hole.length === 3 ? ' (rolled up!)' : ''}`;
    tier = 'monster';
  } else if (groups[0][1] === 2 && groups[1]?.[1] === 2) {
    made = `Two pair, ${rankName(groups[0][0], true)} and ${rankName(groups[1][0], true)}`;
    tier = 'strong';
  } else if (groups[0][1] === 2) {
    made = `Pair of ${rankName(groups[0][0], true)}`;
    tier = groups[0][0] >= 10 ? 'good' : 'marginal';
  } else {
    made = `${rankName(groups[0][0])} high`;
    tier = 'weak';
  }
  const draws: string[] = [];
  if (suitMax >= 3) draws.push(`${suitMax} to a flush`);
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  if (ranks.length >= 3 && ranks[ranks.length - 1] - ranks[0] <= 4 && ranks.length === hole.length) draws.push(`${ranks.length} to a straight`);
  if (pct !== null) draws.push(`Starting hand: top ${Math.max(1, Math.round((1 - pct) * 100))}%`);
  if (draws.length && tier === 'weak') tier = 'marginal';
  return { made, draws, outs: 0, hitChance: null, tier };
}

/** Five Card Draw: what you have and, before the draw, what to keep. */
function readDraw(hole: Card[], made: string, tier: HandReading['tier'], drawPhase: boolean, wild?: WildRule | null): HandReading {
  const draws: string[] = [];
  if (drawPhase) {
    const toss = chooseDiscards(hole.map(cardToInt), () => 0.9, wild);
    const keep = hole.filter((_, k) => !toss.includes(k));
    draws.push(
      toss.length === 0
        ? 'Suggestion: stand pat (keep all five)'
        : `Suggestion: keep ${keep.map((c) => `${R(c.rank)}`).join(' ') || 'nothing'}, draw ${toss.length}`,
    );
  }
  return { made, draws, outs: 0, hitChance: null, tier };
}

function readHoldem(hole: Card[], board: Card[]): HandReading {
  if (hole.length < 2) return { made: '', draws: [], outs: 0, hitChance: null, tier: 'weak' };
  if (board.length < 3) return readPreflop(hole);

  const best = bestHand([...hole, ...board]);
  const boardBest = board.length >= 5 ? bestHand(board) : null;
  const boardRanks: number[] = [...new Set<number>(board.map((c) => c.rank))].sort((a, b) => b - a);
  const holeRanks: number[] = hole.map((c) => c.rank).sort((a, b) => b - a);
  const pocketPair = holeRanks[0] === holeRanks[1];
  const playingBoard = boardBest && boardBest.score === best.score;
  let made = best.description;
  let tier: HandReading['tier'] = 'weak';

  switch (best.category) {
    case HandCategory.HighCard: {
      const overs = holeRanks.filter((r) => r > boardRanks[0]).length;
      made = `${rankName(holeRanks[0])} high${overs === 2 ? ', two overcards' : overs === 1 ? ', one overcard' : ''}`;
      tier = 'weak';
      break;
    }
    case HandCategory.OnePair: {
      const r = best.tiebreak[0];
      if (pocketPair && r === holeRanks[0]) {
        made = r > boardRanks[0] ? `Overpair, ${rankName(r, true)}` : `Pocket ${rankName(r, true)} (underpair)`;
        tier = r > boardRanks[0] ? 'strong' : 'marginal';
      } else if (holeRanks.includes(r)) {
        const kicker = holeRanks.find((x) => x !== r) ?? 0;
        const pos = boardRanks.indexOf(r);
        const where = pos === 0 ? 'Top pair' : pos === boardRanks.length - 1 ? 'Bottom pair' : 'Middle pair';
        made = `${where}, ${rankName(r, true)} (${rankName(kicker)} kicker)`;
        tier = pos === 0 ? (kicker >= 11 ? 'good' : 'marginal') : 'marginal';
      } else {
        made = `Pair of ${rankName(r, true)} on the board, ${rankName(holeRanks[0])} high`;
        tier = 'weak';
      }
      break;
    }
    case HandCategory.TwoPair: {
      const [p1, p2] = best.tiebreak;
      const used = [p1, p2].filter((p) => holeRanks.includes(p)).length;
      made = used === 2 ? `Two pair, ${rankName(p1, true)} and ${rankName(p2, true)}` : `Two pair (one pair on the board), ${rankName(p1, true)} and ${rankName(p2, true)}`;
      tier = used === 2 ? 'strong' : 'marginal';
      break;
    }
    case HandCategory.ThreeOfAKind: {
      const r = best.tiebreak[0];
      if (pocketPair && holeRanks[0] === r) made = `A set of ${rankName(r, true)}!`;
      else if (holeRanks.includes(r)) made = `Trips, ${rankName(r, true)}`;
      else made = `Trips on the board (${rankName(r, true)})`;
      tier = holeRanks.includes(r) ? 'strong' : 'marginal';
      break;
    }
    case HandCategory.Flush: {
      const suit = best.cards[0].suit;
      const nut = hole.some((c) => c.suit === suit && c.rank === 14);
      made = nut ? `The nut flush! (${best.description})` : best.description;
      tier = 'monster';
      break;
    }
    case HandCategory.StraightFlush:
      made = best.tiebreak[0] === 14 ? 'ROYAL FLUSH!!' : `${best.description}!`;
      tier = 'monster';
      break;
    default:
      made = best.description + (best.category >= HandCategory.FullHouse ? '!' : '');
      tier = best.category >= HandCategory.Straight ? 'monster' : 'strong';
  }
  if (playingBoard) {
    made = `Playing the board: ${best.description}`;
    tier = 'weak';
  }

  // ---- Draws (only with cards still to come)
  const draws: string[] = [];
  let outs = 0;
  if (board.length < 5 && best.category < HandCategory.Flush) {
    for (const suit of ['c', 'd', 'h', 's'] as const) {
      const holeOfSuit = hole.filter((c) => c.suit === suit);
      if (!holeOfSuit.length) continue;
      const n = holeOfSuit.length + board.filter((c) => c.suit === suit).length;
      if (n === 4) {
        const nut = holeOfSuit.some((c) => c.rank === 14);
        draws.push(`${nut ? 'Nut flush draw' : 'Flush draw'}: 9 outs`);
        outs += 9;
      } else if (n === 3 && board.length === 3 && holeOfSuit.length === 2) {
        draws.push('Backdoor flush draw');
      }
    }
    if (best.category < HandCategory.Straight) {
      const ranks = straightOutRanks(hole, board);
      if (ranks.length >= 2) {
        draws.push(`Open-ended straight draw: ${ranks.length * 4} outs`);
        outs += ranks.length * 4 - (outs ? 2 : 0);
      } else if (ranks.length === 1) {
        draws.push(`Gutshot straight draw (needs a ${rankName(ranks[0])}): 4 outs`);
        outs += 4 - (outs ? 1 : 0);
      }
    }
    if (best.category === HandCategory.HighCard) {
      const overs = holeRanks.filter((r) => r > boardRanks[0]).length;
      if (overs) {
        draws.push(`${overs === 2 ? 'Two overcards' : 'An overcard'}: ${overs * 3} outs to top pair`);
        outs += overs * 3;
      }
    }
    if (best.category === HandCategory.TwoPair || best.category === HandCategory.ThreeOfAKind) {
      const fh = best.category === HandCategory.TwoPair ? 4 : 7;
      draws.push(`Outs to a full house: ${fh}`);
    }
    if (draws.length && tier === 'weak') tier = outs >= 12 ? 'good' : 'marginal';
  }
  const unseen = 52 - hole.length - board.length;
  const hitChance =
    outs > 0 && board.length < 5
      ? board.length === 3
        ? 1 - ((unseen - outs) * (unseen - outs - 1)) / (unseen * (unseen - 1))
        : outs / unseen
      : null;
  return { made, draws, outs, hitChance, tier };
}

/**
 * What the newest shared card did for YOUR hand, for the street banner: a better made hand or a
 * new draw. Null when it changed nothing for you (or the game has no shared cards).
 */
export function whatChangedForYou(hole: Card[], board: Card[], newCount: number, variantId: string, wild?: WildRule | null): string | null {
  const v = getVariant(variantId);
  if (board.length < 3 || hole.length < 2 || !v.streets.some((s) => s.boardCards > 0)) return null;
  const prev = board.slice(0, board.length - newCount);
  const after = readHand(hole, board, variantId, false, wild);
  const cat = (b: Card[]) => (b.length >= 3 ? v.bestHand(hole, b, wild).category : -1);
  const drawName = (d: string) => d.split(':')[0].trim();
  const isDraw = (d: string) => /draw/i.test(d) && !/backdoor/i.test(d);
  if (prev.length < 3) {
    // The flop: what you have now.
    const draws = after.draws.filter(isDraw).map(drawName);
    if (after.tier !== 'weak') return `For you: ${after.made.replace(/!$/, '')}${draws.length ? `, plus ${lower(draws.join(' and '))}` : ''}`;
    return draws.length ? `For you: ${lower(draws.join(' and '))}` : null;
  }
  const before = readHand(hole, prev, variantId, false, wild);
  if (cat(board) > cat(prev)) return `You improve: ${after.made.replace(/!$/, '')}`;
  const had = new Set(before.draws.filter(isDraw).map(drawName));
  const fresh = after.draws.filter(isDraw).map(drawName).filter((d) => !had.has(d));
  return fresh.length ? `You pick up a ${lower(fresh.join(' and a '))}` : null;
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
