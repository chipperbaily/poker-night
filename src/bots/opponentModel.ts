/**
 * Learns players' habits from PUBLIC information only: the actions everyone
 * saw and the cards shown at showdown. Plain JSON so it saves with the game.
 */
import { GameEvent, HandResult } from '../engine';

export interface PlayerStats {
  hands: number;
  /** Voluntarily put money in preflop (call or raise, not just blinds). */
  vpip: number;
  /** Raised preflop. */
  pfr: number;
  bets: number; // bets + raises (all streets)
  calls: number;
  checks: number;
  /** Times faced a bet/raise after the flop, and how often folded to it. */
  facedBet: number;
  foldedToBet: number;
  showdowns: number;
  showdownWins: number;
  /** Showed down a weak hand (pair or worse) after betting/raising on the river. */
  riverBluffsShown: number;
  riverBetsShown: number;
}

export interface OpponentModel {
  players: Record<string, PlayerStats>;
}

export function emptyModel(): OpponentModel {
  return { players: {} };
}

function blank(): PlayerStats {
  return {
    hands: 0, vpip: 0, pfr: 0, bets: 0, calls: 0, checks: 0, facedBet: 0, foldedToBet: 0,
    showdowns: 0, showdownWins: 0, riverBluffsShown: 0, riverBetsShown: 0,
  };
}

/** Update the model with a finished hand. `seatIds[i]` is the player id at seat i. */
export function observeHand(
  model: OpponentModel,
  seatIds: string[],
  events: GameEvent[],
  result: HandResult | null,
): OpponentModel {
  const m: OpponentModel = structuredClone(model);
  const get = (seat: number) => (m.players[seatIds[seat]] ??= blank());
  const dealt = new Set<number>();
  const vpip = new Set<number>();
  const pfr = new Set<number>();
  const riverAggressor = new Set<number>();
  let streetBet = false;
  let street = 'preflop';

  for (const e of events) {
    if (e.kind === 'blind') dealt.add(e.seat);
    if (e.kind === 'street') {
      street = e.street;
      streetBet = false;
    }
    if (e.kind !== 'action') continue;
    dealt.add(e.seat);
    const st = get(e.seat);
    if (street === 'preflop') {
      if (e.action === 'call' || e.action === 'raise' || e.action === 'bet') vpip.add(e.seat);
      if (e.action === 'raise' || e.action === 'bet') pfr.add(e.seat);
    } else {
      if (streetBet) {
        st.facedBet++;
        if (e.action === 'fold') st.foldedToBet++;
      }
    }
    if (e.action === 'bet' || e.action === 'raise') {
      st.bets++;
      streetBet = true;
      if (street === 'river') riverAggressor.add(e.seat);
    } else if (e.action === 'call') st.calls++;
    else if (e.action === 'check') st.checks++;
  }
  for (const seat of dealt) {
    const st = get(seat);
    st.hands++;
    if (vpip.has(seat)) st.vpip++;
    if (pfr.has(seat)) st.pfr++;
  }
  if (result?.reason === 'showdown') {
    const winners = new Set(result.pots.flatMap((p) => p.winners));
    for (const h of result.hands) {
      const st = get(h.seat);
      st.showdowns++;
      if (winners.has(h.seat)) st.showdownWins++;
      if (riverAggressor.has(h.seat)) {
        st.riverBetsShown++;
        if (h.hand.category <= 1) st.riverBluffsShown++;
      }
    }
  }
  return m;
}

/** Derived tendencies with sensible defaults while there is little data. */
export interface Tendencies {
  /** Fraction of hands played, 0..1 */
  looseness: number;
  /** Bets+raises vs calls, 0..1 */
  aggression: number;
  /** How often they fold when bet into after the flop, 0..1 */
  foldToBet: number;
  /** How often their river aggression was a bluff, 0..1 */
  bluffiness: number;
  /** 0..1 how much data backs these numbers */
  confidence: number;
}

export function tendencies(model: OpponentModel, playerId: string): Tendencies {
  const s = model.players[playerId];
  const prior = { looseness: 0.3, aggression: 0.45, foldToBet: 0.45, bluffiness: 0.2 };
  if (!s) return { ...prior, confidence: 0 };
  // Blend observed rates with priors (Bayesian-ish smoothing).
  const blend = (num: number, den: number, p: number, weight: number) => (num + p * weight) / (den + weight);
  return {
    looseness: blend(s.vpip, s.hands, prior.looseness, 10),
    aggression: blend(s.bets, s.bets + s.calls, prior.aggression, 8),
    foldToBet: blend(s.foldedToBet, s.facedBet, prior.foldToBet, 8),
    bluffiness: blend(s.riverBluffsShown, s.riverBetsShown, prior.bluffiness, 4),
    confidence: Math.min(1, s.hands / 40),
  };
}
