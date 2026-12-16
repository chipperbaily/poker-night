import { fastScore, omahaFastScore } from '../engine';
import { startingPercentile } from './preflop';

export interface EquityInput {
  hole: number[];
  board: number[];
  /** One entry per opponent still in the hand: the weakest preflop percentile they are assumed to hold (0 = any two cards). */
  opponentFloors: number[];
  /**
   * Optional, per opponent: chance (0..1) that their hand "connects" with the
   * current board (made a pair or better using a hole card, or holds a flush
   * draw). Used to read betting: someone who bets big usually has something.
   */
  opponentConnect?: number[];
  iterations: number;
  random: () => number;
  /** Omaha rules: 4 hole cards each, hands use exactly 2 of them. */
  omaha?: boolean;
}

/**
 * Monte Carlo estimate of the chance to win (ties count as a share).
 * Uses only the bot's own cards and the public board: unknown cards are
 * simulated, never read from the real deck.
 */
const CAT = 15 ** 5;
const tmpHand = new Int32Array(7);

/** Does this hole pair improve on the board (pair+ using a hole card) or hold a flush draw? */
function connects(a: number, b: number, board: number[], boardCat: number): boolean {
  tmpHand[0] = a;
  tmpHand[1] = b;
  for (let i = 0; i < board.length; i++) tmpHand[i + 2] = board[i];
  const cat = Math.floor(fastScore(tmpHand, board.length + 2) / CAT);
  if (cat > boardCat) return true;
  let sa = 0, sb = 0;
  for (const c of board) {
    if ((c & 3) === (a & 3)) sa++;
    if ((c & 3) === (b & 3)) sb++;
  }
  return (a & 3) === (b & 3) ? sa >= 2 : sa >= 3 || sb >= 3;
}

/** Omaha version of `connects`: two pair or better, a hole card pairing the board, or a flush draw. */
function connectsOmaha(cards: number[], board: number[]): boolean {
  if (Math.floor(omahaFastScore(cards, board) / CAT) >= 2) return true;
  for (const c of cards) for (const b of board) if (c >> 2 === b >> 2) return true;
  for (let s = 0; s < 4; s++) {
    let h = 0, bd = 0;
    for (const c of cards) if ((c & 3) === s) h++;
    for (const c of board) if ((c & 3) === s) bd++;
    if (h >= 2 && bd >= 2) return true;
  }
  return false;
}

export function estimateEquity({ hole, board, opponentFloors, opponentConnect, iterations, random, omaha }: EquityInput): number {
  const boardCat = board.length ? Math.floor(fastScore(board) / CAT) : 0;
  const known = new Set([...hole, ...board]);
  const deck: number[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) deck.push(c);
  const nOpp = opponentFloors.length;
  if (nOpp === 0) return 1;
  const holeCount = omaha ? 4 : 2;
  const need = 5 - board.length;
  const mine = new Int32Array(7);
  const theirs = new Int32Array(7);
  const fullBoard = new Int32Array(5);
  const used = new Uint8Array(52);
  let total = 0;

  const draw = (): number => {
    for (;;) {
      const c = deck[Math.floor(random() * deck.length)];
      if (!used[c]) {
        used[c] = 1;
        return c;
      }
    }
  };
  const dealHole = (): number[] => {
    const h: number[] = [];
    for (let k = 0; k < holeCount; k++) h.push(draw());
    return h;
  };
  const score = (cards: number[] | ArrayLike<number>, out: Int32Array): number => {
    if (omaha) return omahaFastScore(cards, fullBoard, 5);
    out[0] = cards[0];
    out[1] = cards[1];
    for (let i = 0; i < 5; i++) out[i + 2] = fullBoard[i];
    return fastScore(out);
  };
  const connected = (cards: number[]) =>
    omaha ? connectsOmaha(cards, board) : connects(cards[0], cards[1], board, boardCat);

  for (let it = 0; it < iterations; it++) {
    used.fill(0);
    for (let i = 0; i < board.length; i++) fullBoard[i] = board[i];
    // Opponent hands first (with range filtering), then the rest of the board.
    const opp: number[][] = [];
    for (let o = 0; o < nOpp; o++) {
      const floor = opponentFloors[o];
      let cards = dealHole();
      const wantConnect = board.length >= 3 && (opponentConnect?.[o] ?? 0) > random();
      for (
        let tries = 0;
        tries < 30 && ((floor > 0 && startingPercentile(cards) < floor) || (wantConnect && !connected(cards)));
        tries++
      ) {
        for (const c of cards) used[c] = 0;
        cards = dealHole();
      }
      opp.push(cards);
    }
    for (let i = 0; i < need; i++) fullBoard[board.length + i] = draw();

    const my = score(hole, mine);
    let best = true;
    let ties = 0;
    for (let o = 0; o < nOpp && best; o++) {
      const s = score(opp[o], theirs);
      if (s > my) best = false;
      else if (s === my) ties++;
    }
    if (best) total += 1 / (ties + 1);
  }
  return total / iterations;
}
