/**
 * Practice spots and the daily challenge: a hand set up to reach one
 * decision for you. The coach grades your answer, then the hand plays out.
 */
import {
  advanceAll, applyAction, cardToString, fullDeck, GameState, getLegalActions, getPlayerView, parseCards, PlayerAction, Rng, sameCard, shuffle,
  startHand,
} from '../engine';
import { CoachAdvice, CoachMove, getCoachAdvice, reviewDecision, Verdict } from '../bots';
import { createSession, GameSession, HUMAN_SEAT } from './session';
import { DEFAULT_SETTINGS } from './settings';

export interface Spot {
  id: string;
  title: string;
  /** What the lesson is about, shown before you act. */
  lesson: string;
  /** Your cards, e.g. "Ah Kh". */
  mine: string;
  /** Opponents' cards, one string each (sets how many opponents). */
  theirs: string[];
  /** All five board cards in order (only the first ones are seen at the decision). */
  board: string;
  /** 0 preflop, 1 flop, 2 turn, 3 river. */
  street: number;
  /** The first opponent to act bets this fraction of the pot on the decision street (0: they check to you). Preflop: raise to this many big blinds. */
  bet: number;
}

export const SPOTS: Spot[] = [
  { id: 'aces', title: 'Pocket aces', lesson: 'The best starting hand, and it is your move first. What do you do?', mine: 'As Ad', theirs: ['9c 8c', 'Kd 4s'], board: '2h 7c Jd 3s 5h', street: 0, bet: 0 },
  { id: 'junk-vs-raise', title: 'Junk facing a raise', lesson: 'Seven-deuce offsuit and an opponent raises 3x. Do you defend?', mine: '7d 2c', theirs: ['Qs Qh'], board: 'Kc 9d 4h 8s Ah', street: 0, bet: 3 },
  { id: 'value-bet', title: 'Top pair, checked to you', lesson: 'You flopped top pair with a good kicker and your opponent checks.', mine: 'Ah Qd', theirs: ['Qc Td'], board: 'Qs 8h 3c 2d 6s', street: 1, bet: 0 },
  { id: 'flush-draw', title: 'Big draw facing a bet', lesson: 'Nut flush draw plus two overcards. Your opponent bets half the pot.', mine: 'Ah Kh', theirs: ['Jc Js'], board: 'Th 6h 2c 9s 4d', street: 1, bet: 0.5 },
  { id: 'gutshot', title: 'Gutshot facing a pot bet', lesson: 'Only four cards help you, and the bet is the size of the pot.', mine: '9c 8d', theirs: ['Ac Kd'], board: 'Qs Jh 3d 2c 4h', street: 2, bet: 1 },
  { id: 'set-wet', title: 'A set on a scary board', lesson: 'You hit three of a kind, but straights and flushes are possible. They bet.', mine: '7s 7d', theirs: ['Ks Qs'], board: '7h 8h 9c 2s Ad', street: 1, bet: 0.6 },
  { id: 'river-overbet', title: 'Weak pair facing a big river bet', lesson: 'Bottom pair on the river and your opponent bets more than the pot.', mine: '4c 4d', theirs: ['Ac Jd'], board: 'Ah Td 6s 9c Kh', street: 3, bet: 1.3 },
  { id: 'nut-river', title: 'The nuts on the river', lesson: 'You have the best possible hand and your opponent checks. Make them pay.', mine: 'Kd Qd', theirs: ['Ah Jc'], board: 'Ad Jd 5d 2s 9c', street: 3, bet: 0 },
];

export interface PracticeTable {
  session: GameSession;
}

/**
 * Builds the table at the moment of your decision. Everyone checks or calls
 * through the earlier streets; on the decision street the first opponent
 * bets (or checks), and if you act first you check to them.
 */
export function buildSpot(spot: Spot, seed = 7): GameSession {
  const s = createSession({ ...DEFAULT_SETTINGS, opponents: spot.theirs.length, difficulty: 'medium', startingStack: 1000 }, seed);
  let g = startHand(s.game);
  const hole = [parseCards(spot.mine), ...spot.theirs.map(parseCards)];
  const board = parseCards(spot.board);
  const used = [...hole.flat(), ...board];
  const rest = shuffle(fullDeck().filter((c) => !used.some((u) => sameCard(u, c))), new Rng(seed));
  g.seats.forEach((seat, i) => (seat.holeCards = hole[i]));
  g.hand!.deck = [...board, ...rest];
  g = advanceAll(g);
  let betDone = false;
  for (let guard = 0; guard < 60; guard++) {
    const l = getLegalActions(g);
    if (!l) {
      g = advanceAll(g);
      continue;
    }
    const street = g.hand!.streetIndex;
    if (street === spot.street) {
      // Stop at your turn once the bet is in (or when there's no bet to wait for).
      if (l.seat === HUMAN_SEAT && (betDone || spot.bet === 0)) break;
      if (l.seat !== HUMAN_SEAT && !betDone && spot.bet > 0) {
        const target = street === 0 ? spot.bet * g.config.bigBlind : l.currentBet + (l.potTotal + l.callAmount) * spot.bet;
        g = advanceAll(applyAction(g, l.seat, { type: 'raise', to: Math.min(l.maxRaiseTo!, Math.max(l.minRaiseTo!, Math.round(target / 5) * 5)) }));
        betDone = true;
        continue;
      }
    }
    g = advanceAll(applyAction(g, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' }));
  }
  return { ...s, game: g };
}

export interface SpotResult {
  advice: CoachAdvice;
  move: CoachMove;
  verdict: Verdict;
  tip: string;
  /** The hand played out to the end after your choice (others check or call). */
  finished: GameState;
}

/** Grade your choice, then play the hand out so you can see what would have happened. */
export function answerSpot(s: GameSession, action: PlayerAction): SpotResult {
  const legal = getLegalActions(s.game)!;
  const advice = getCoachAdvice(getPlayerView(s.game, HUMAN_SEAT), HUMAN_SEAT, legal, s.model);
  const move: CoachMove = action.type === 'raise' ? (legal.isOpeningBet ? 'bet' : 'raise') : action.type;
  const { verdict, tip } = reviewDecision(advice, move);
  let g = advanceAll(applyAction(s.game, HUMAN_SEAT, action));
  for (let guard = 0; guard < 80 && g.hand!.phase !== 'complete'; guard++) {
    const l = getLegalActions(g);
    if (!l) g = advanceAll(g);
    else g = advanceAll(applyAction(g, l.seat, l.canCheck ? { type: 'check' } : { type: 'call' }));
  }
  return { advice, move, verdict, tip, finished: g };
}

// ---------------------------------------------------------------- daily challenge

/** Today's date as YYYY-MM-DD in the player's own time zone. */
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The same spot for everyone on a given day: a random deal and a bet to face. */
export function dailySpot(day = todayKey()): Spot {
  let seed = 0;
  for (const ch of day) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rng = new Rng(seed);
  const deck = shuffle(fullDeck(), rng);
  const take = (n: number) => deck.splice(0, n).map(cardToString).join(' ');
  const opponents = 1 + Math.floor(rng.next() * 2);
  const street = 1 + Math.floor(rng.next() * 3);
  const bets = [0.33, 0.5, 0.75, 1, 1.5];
  return {
    id: `daily-${day}`,
    title: `Daily challenge · ${day}`,
    lesson: 'A fresh spot every day. Everyone gets the same cards. Find the best play.',
    mine: take(2),
    theirs: Array.from({ length: opponents }, () => take(2)),
    board: take(5),
    street,
    bet: bets[Math.floor(rng.next() * bets.length)],
  };
}


