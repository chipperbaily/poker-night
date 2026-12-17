/** Turn engine events into short human-readable text for the UI. */
import { Card, GameEvent, Seat, SUIT_SYMBOLS, rankChar } from '../engine';

export const money = (n: number) => `$${n.toLocaleString()}`;

export function cardText(c: Card): string {
  return `${rankChar(c.rank).replace('T', '10')}${SUIT_SYMBOLS[c.suit]}`;
}

export function cardsText(cs: Card[]): string {
  return cs.map(cardText).join(' ');
}

const STREET_LABEL: Record<string, string> = {
  preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River',
  third: '3rd Street', fourth: '4th Street', fifth: '5th Street', sixth: '6th Street', seventh: '7th Street (the river)',
  predraw: 'Before the draw', draw: 'After the draw',
  draw1: 'After the 1st draw', draw2: 'After the 2nd draw', draw3: 'After the 3rd draw',
  deal: 'The deal', pass: 'After the passing', roll1: '1st roll-up', roll2: '2nd roll-up', roll3: '3rd roll-up', roll4: '4th roll-up',
};
export const streetLabel = (s: string) => STREET_LABEL[s] ?? s;

export function describeEvent(e: GameEvent, seats: Seat[]): string | null {
  const name = (i: number) => seats[i]?.name ?? `Seat ${i + 1}`;
  switch (e.kind) {
    case 'hand-start':
      return `Hand #${e.handNumber}. ${name(e.dealerSeat)} has the dealer button.`;
    case 'blind':
      return `${name(e.seat)} ${e.blind === 'ante' ? 'antes' : e.blind === 'bring-in' ? 'brings it in for' : `posts the ${e.blind} blind`} ${money(e.amount)}${e.allIn ? ' (all-in)' : ''}`;
    case 'action': {
      const allIn = e.allIn ? ' and is ALL-IN' : '';
      switch (e.action) {
        case 'fold': return `${name(e.seat)} folds`;
        case 'check': return `${name(e.seat)} checks`;
        case 'call': return `${name(e.seat)} calls ${money(e.amount)}${allIn}`;
        case 'bet': return `${name(e.seat)} bets ${money(e.toTotal)}${allIn}`;
        case 'raise': return `${name(e.seat)} raises to ${money(e.toTotal)}${allIn}`;
      }
      return null;
    }
    case 'street':
      return e.newCards.length ? `${streetLabel(e.street)}: ${cardsText(e.newCards)}` : `${streetLabel(e.street)}`;
    case 'deal': {
      const shown = e.cards.filter((c) => c.up.length).map((c) => `${name(c.seat)} ${cardsText(c.up)}`);
      return shown.length ? `Face up: ${shown.join(', ')}` : null;
    }
    case 'draw':
      if (e.mode === 'pass') return `${name(e.seat)} picks ${e.count} to pass`;
      if (e.mode === 'discard') return `${name(e.seat)} throws away ${e.count === 1 ? 'a card' : `${e.count} cards`}`;
      return e.count === 0 ? `${name(e.seat)} stands pat` : `${name(e.seat)} draws ${e.count}`;
    case 'uncalled':
      return `${money(e.amount)} uncalled bet returned to ${name(e.seat)}`;
    case 'showdown':
      return 'Showdown!';
    case 'award':
      if (e.low && e.high) {
        const same = e.high.length === 1 && e.low.seats.length === 1 && e.high[0] === e.low.seats[0];
        if (same) return `${name(e.high[0])} scoops ${money(e.amount)}: high with ${e.description}, low with ${e.low.description}`;
        const hiAmt = e.amount - e.low.amount;
        return `${e.high.map(name).join(' & ')} ${e.high.length > 1 ? 'split' : 'wins'} high (${money(hiAmt)}) with ${e.description}; ${e.low.seats.map(name).join(' & ')} ${e.low.seats.length > 1 ? 'split' : 'wins'} low (${money(e.low.amount)}) with ${e.low.description}`;
      }
      return `${e.seats.map(name).join(' & ')} ${e.seats.length > 1 ? 'split' : 'wins'} ${money(e.amount)}${e.description === 'everyone else folded' ? '' : ` with ${e.description}`}`;
  }
}

/**
 * When the human's name is "You", fix the grammar of engine-made sentences:
 * "You calls" -> "You call", "You's Flush" -> "Your Flush".
 */
export function youify(text: string): string {
  return text
    .replace(/(\w[ (]+)You's\b/g, '$1your')
    .replace(/\bYou's\b/g, 'Your')
    .replace(/\bYou (posts|calls|checks|folds|bets|raises|wins|splits|has|is|was|draws|stands|picks|throws|brings)\b/g, (_, v: string) =>
      `You ${({ posts: 'post', calls: 'call', checks: 'check', folds: 'fold', bets: 'bet', raises: 'raise', wins: 'win', splits: 'split', has: 'have', is: 'are', was: 'were', draws: 'draw', stands: 'stand', picks: 'pick', throws: 'throw', brings: 'bring' } as Record<string, string>)[v]}`,
    )
    .replace(/\b(and|&) You (split|splits)\b/g, '$1 You split')
    .replace(/\bbut You\b/g, 'but you')
    // Mid-sentence "You" reads better lower-case ("the river gave you Two Pair").
    .replace(/([a-z,] )You\b/g, '$1you');
}

/** Short badge shown on a seat for its latest action this street, with the event index (changes on every new action). */
export function actionBadge(events: GameEvent[], seat: number): { text: string; kind: string; at: number } | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind === 'street') return null;
    // Their last bet came back to them unanswered: no bet is left standing in front of them.
    if (e.kind === 'uncalled' && e.seat === seat) return null;
    if (e.kind === 'action' && e.seat === seat) {
      if (e.allIn) return { text: `All-in ${money(e.toTotal)}`, kind: 'allin', at: i };
      switch (e.action) {
        case 'fold': return { text: 'Fold', kind: 'fold', at: i };
        case 'check': return { text: 'Check', kind: 'check', at: i };
        case 'call': return { text: `Call ${money(e.amount)}`, kind: 'call', at: i };
        case 'bet': return { text: `Bet ${money(e.toTotal)}`, kind: 'bet', at: i };
        case 'raise': return { text: `Raise to ${money(e.toTotal)}`, kind: 'raise', at: i };
      }
    }
    if (e.kind === 'draw' && e.seat === seat) {
      if (e.mode === 'pass') return { text: `Passes ${e.count}`, kind: 'check', at: i };
      if (e.mode === 'discard') return { text: `Throws away ${e.count}`, kind: 'check', at: i };
      return { text: e.count ? `Draws ${e.count}` : 'Stands pat', kind: 'check', at: i };
    }
    if (e.kind === 'blind' && e.seat === seat && e.blind !== 'ante') {
      return { text: e.blind === 'small' ? 'Small blind' : e.blind === 'bring-in' ? 'Bring-in' : 'Big blind', kind: 'blind', at: i };
    }
  }
  return null;
}
