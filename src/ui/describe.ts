/** Turn engine events into short human-readable text for the UI. */
import { Card, GameEvent, Seat, SUIT_SYMBOLS, rankChar } from '../engine';

export const money = (n: number) => `$${n.toLocaleString()}`;

export function cardText(c: Card): string {
  return `${rankChar(c.rank).replace('T', '10')}${SUIT_SYMBOLS[c.suit]}`;
}

export function cardsText(cs: Card[]): string {
  return cs.map(cardText).join(' ');
}

const STREET_LABEL: Record<string, string> = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River' };
export const streetLabel = (s: string) => STREET_LABEL[s] ?? s;

export function describeEvent(e: GameEvent, seats: Seat[]): string | null {
  const name = (i: number) => seats[i]?.name ?? `Seat ${i + 1}`;
  switch (e.kind) {
    case 'hand-start':
      return `Hand #${e.handNumber}. ${name(e.dealerSeat)} has the dealer button.`;
    case 'blind':
      return `${name(e.seat)} posts ${e.blind === 'ante' ? 'an ante' : `the ${e.blind} blind`} ${money(e.amount)}${e.allIn ? ' (all-in)' : ''}`;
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
      return `${streetLabel(e.street)}: ${cardsText(e.newCards)}`;
    case 'uncalled':
      return `${money(e.amount)} uncalled bet returned to ${name(e.seat)}`;
    case 'showdown':
      return 'Showdown!';
    case 'award':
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
    .replace(/\bYou (posts|calls|checks|folds|bets|raises|wins|splits|has|is)\b/g, (_, v: string) =>
      `You ${({ posts: 'post', calls: 'call', checks: 'check', folds: 'fold', bets: 'bet', raises: 'raise', wins: 'win', splits: 'split', has: 'have', is: 'are' } as Record<string, string>)[v]}`,
    )
    .replace(/\b(and|&) You (split|splits)\b/g, '$1 You split')
    .replace(/\bbut You\b/g, 'but you');
}

/** Short badge shown on a seat for its latest action this street. */
export function actionBadge(events: GameEvent[], seat: number): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.kind === 'street') return null;
    if (e.kind === 'action' && e.seat === seat) {
      if (e.allIn) return 'All-in';
      switch (e.action) {
        case 'fold': return 'Fold';
        case 'check': return 'Check';
        case 'call': return 'Call';
        case 'bet': return `Bet ${money(e.toTotal)}`;
        case 'raise': return `Raise ${money(e.toTotal)}`;
      }
    }
    if (e.kind === 'blind' && e.seat === seat && e.blind !== 'ante') return e.blind === 'small' ? 'SB' : 'BB';
  }
  return null;
}
