/**
 * Shared hand-strength reading: the chance a seat's hand wins, judged only
 * from that seat's own view of the table. Used by the built-in bot and by
 * the coach that advises the human player.
 */
import { cardToInt, GameState, getVariant, isDrawGame, isPassGame, isStudGame, PokerVariant, wildRuleFor } from '../engine';
import { estimateEquity } from './equity';
import { estimateGameEquity, pickExactly } from './games';
import { OpponentModel, tendencies } from './opponentModel';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Seats that voluntarily put money in preflop this hand, and those that raised. */
export function preflopActions(view: GameState) {
  const vpip = new Set<number>();
  const raised = new Set<number>();
  // The first betting round: preflop in Hold'em, before the draw in Draw, third street in Stud.
  const first = getVariant(view.config.variantId).streets[0].name;
  for (const e of view.hand!.events) {
    if (e.kind !== 'action' || e.street !== first) continue;
    if (e.action === 'call' || e.action === 'raise' || e.action === 'bet') vpip.add(e.seat);
    if (e.action === 'raise' || e.action === 'bet') raised.add(e.seat);
  }
  return { vpip, raised };
}

/** Seats that bet/raised or called after the flop this hand. */
export function postflopActions(view: GameState) {
  const aggressors = new Set<number>();
  const callers = new Set<number>();
  const first = getVariant(view.config.variantId).streets[0].name;
  for (const e of view.hand!.events) {
    if (e.kind !== 'action' || e.street === first) continue;
    if (e.action === 'bet' || e.action === 'raise') aggressors.add(e.seat);
    if (e.action === 'call') callers.add(e.seat);
  }
  return { aggressors, callers };
}

/** Draw games: how strong an opponent's hand probably is, judged by how many cards they took last time. */
export function drawFloor(view: GameState, seat: number): number {
  const d = [...view.hand!.events].reverse().find((e) => e.kind === 'draw' && e.seat === seat);
  if (!d || d.kind !== 'draw') return 0.3;
  if (getVariant(view.config.variantId).lowball) {
    // Lowball: pat is a made low, one card is close, more is a long way off.
    return d.count === 0 ? 0.85 : d.count === 1 ? 0.55 : d.count === 2 ? 0.35 : 0.15;
  }
  // After drawing: standing pat usually means a made hand; one card is two pair or a draw that may miss;
  // two cards is usually trips; three is a pair that may or may not have improved.
  return d.count === 0 ? 0.85 : d.count === 1 ? 0.4 : d.count === 2 ? 0.7 : 0.45;
}

/** Draw games: how many draws `seat` still gets this hand (a draw under way counts if they haven't drawn yet). */
export function drawsLeft(view: GameState, variant: PokerVariant, seat: number): number {
  const h = view.hand!;
  let n = variant.streets.filter((st, k) => k > h.streetIndex && st.draw).length;
  if (h.phase === 'draw' && (h.drawMode ?? 'draw') === 'draw' && h.drawQueue?.includes(seat)) n++;
  return n;
}

export interface StrengthOptions {
  /** Monte Carlo samples (Hold'em scale; other games use fewer). */
  iterations: number;
  /** Use learned opponent tendencies. */
  usesModel: boolean;
  /** Hard: weigh how aggressive each bettor usually is when reading their bets. */
  exploits?: boolean;
  /** How much to read strength into opponents' bets and calls, 0..1 */
  readsBets: number;
}

/** Opponents still in the hand, from `seat`'s point of view. */
export function liveOpponents(view: GameState, seat: number) {
  return view.seats
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => i !== seat && (s.status === 'active' || s.status === 'allin'));
}

/**
 * Chance (0..1) that `seat` ends up with the best hand (split pots count as a
 * share), against ranges guessed from how each opponent has played.
 * `view` must be getPlayerView(state, seat): nothing hidden is used.
 */
export function seatEquity(view: GameState, seat: number, model: OpponentModel, opts: StrengthOptions, random: () => number): number {
  const h = view.hand!;
  const me = view.seats[seat];
  const opponents = liveOpponents(view, seat);
  const hole = me.holeCards.map(cardToInt);
  const variantId = view.config.variantId;
  const variant = getVariant(variantId);
  const omaha = variantId === 'omaha';
  const wild = wildRuleFor(view.config, h);
  // Hold'em and Omaha use the specialised simulator (with hand reading); other games the general one.
  const generic = (variantId !== 'holdem' && variantId !== 'omaha') || !!wild;
  const { vpip, raised } = preflopActions(view);

  const floors = opponents.map(({ s, i }) => {
    if (!vpip.has(i)) return 0; // only in via blinds: any two cards
    let looseness = 0.35;
    if (opts.usesModel) looseness = tendencies(model, s.id).looseness;
    const base = clamp(1 - looseness - 0.1, 0, 0.8);
    return raised.has(i) ? clamp(base + 0.15, 0, 0.9) : base * 0.8;
  });
  // Hand reading: players who bet or called after the flop usually hold something.
  const postflopRole = postflopActions(view);
  const connect = opponents.map(({ s, i }) => {
    if (opts.readsBets === 0) return 0;
    const t = opts.usesModel ? tendencies(model, s.id) : null;
    const bluffy = t ? t.bluffiness : 0.2;
    if (postflopRole.aggressors.has(i)) {
      let read = clamp(1 - bluffy, 0.4, 0.95);
      // A usually-passive player who bets means it; a habitual aggressor bets with more air.
      if (opts.exploits && t) read = clamp(read + (0.45 - t.aggression) * 0.5 * t.confidence, 0.35, 0.98);
      return opts.readsBets * read;
    }
    if (postflopRole.callers.has(i)) return opts.readsBets * 0.6;
    return 0;
  });
  // Pineapple games: you end up with two cards, so after the throw-away it is Hold'em (with Hold'em's
  // hand reading). On Crazy Pineapple's flop, judge the two you'd keep (scoring all three would pick
  // the best pair in hindsight); opponents' kept pairs are a bit better than random.
  if (!wild && variant.streets.some((st) => st.discard) && !isPassGame(variant)) {
    let mine = hole;
    let kept = false;
    if (hole.length === 3 && h.board.length >= 3) {
      const toss = pickExactly(variantId, 'discard', hole, h.board.map(cardToInt), 1, random)[0];
      mine = hole.filter((_, k) => k !== toss);
      kept = true;
    }
    if (mine.length === 2) {
      return estimateEquity({
        hole: mine,
        board: h.board.map(cardToInt),
        opponentFloors: floors.map((f) => (kept || hole.length === 2 ? clamp(f + 0.1, 0, 0.9) : f)),
        opponentConnect: connect,
        iterations: opts.iterations,
        random,
        omaha: false,
      });
    }
  }
  if (generic) {
    const isDraw = isDrawGame(variant);
    // Stud, Razz and Pass the Trash: some of each player's cards are face up, the rest hidden.
    const upDown = isStudGame(variant) || isPassGame(variant);
    return estimateGameEquity({
      meDraws: isDraw ? drawsLeft(view, variant, seat) : 0,
      looseChance: isDraw ? 0.2 : 0,
      wild,
      variantId,
      mine: hole,
      board: h.board.map(cardToInt),
      privateSize: isPassGame(variant) ? me.holeCards.length : undefined,
      opponents: opponents.map(({ s, i }, k) => ({
        known: s.holeCards.map(cardToInt), // Stud: their face-up cards (nothing hidden is ever visible)
        // Everyone holds as many cards as you do (Pineapple after the throw-away, Pass the Trash after passing).
        hidden: upDown ? me.holeCards.length - s.holeCards.length : me.holeCards.length || variant.holeCards,
        // Draw games: their starting range; their draws are replayed from there (see estimateGameEquity).
        floor: isDraw ? floors[k] : floors[k] * (upDown ? 0.6 : 1),
        drawsLeft: isDraw ? drawsLeft(view, variant, i) : 0,
        pastDraws: isDraw ? h.events.flatMap((e) => (e.kind === 'draw' && e.seat === i && !e.mode ? [e.count] : [])) : undefined,
        // Pass the Trash after the throw-away: they kept their best five of seven.
        thrown: isPassGame(variant) && me.holeCards.length < 7 ? 7 - me.holeCards.length : 0,
        passes: isPassGame(variant) ? h.events.flatMap((e) => (e.kind === 'draw' && e.seat === i && e.mode === 'pass' ? [e.count] : [])) : undefined,
        connect: connect[k],
      })),
      dead: view.seats.flatMap((s, i) => (i !== seat && s.status === 'folded' ? s.holeCards.map(cardToInt) : [])),
      // Lowball and Pass the Trash hands take longer to score.
      iterations: Math.ceil(opts.iterations / (variant.lowball || isPassGame(variant) ? 6 : 4)),
      random,
    });
  }
  return estimateEquity({
    hole,
    board: h.board.map(cardToInt),
    opponentFloors: floors,
    opponentConnect: connect,
    // Omaha hands take ~60 evaluations each, so fewer samples keep things quick.
    iterations: omaha ? Math.ceil(opts.iterations / 3) : opts.iterations,
    random,
    omaha,
  });
}
