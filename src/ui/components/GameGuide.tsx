import { getWildOption } from '../../engine';
import { getBettingStructure, getVariant, PokerVariant, TableConfig } from '../../engine';

const money = (n: number) => `$${n.toLocaleString()}`;

const STREET_LABEL: Record<string, string> = {
  preflop: 'preflop',
  flop: 'the flop',
  turn: 'the turn',
  river: 'the river',
  third: '3rd street',
  fourth: '4th street',
  fifth: '5th street',
  sixth: '6th street',
  seventh: '7th street',
  predraw: 'before the draw',
  draw: 'after the draw',
};

/** The setup of a game at this table: deck, deal, forced bets, betting, how a hand is made. */
export function setupLines(v: PokerVariant, config?: TableConfig): [string, string][] {
  const lines: [string, string][] = [];
  const deckSize = v.deck?.().length ?? 52;
  lines.push(['Deck', deckSize === 52 ? '52 cards' : `${deckSize} cards (2s to 5s removed)`]);

  const stud = v.streets.some((s) => s.downCards || s.upCards);
  if (stud) {
    const parts = v.streets.map((s) => {
      const d = s.downCards ?? 0;
      const u = s.upCards ?? 0;
      return [d && `${d} down`, u && `${u} up`].filter(Boolean).join(' + ');
    });
    lines.push(['Deal', `Seven cards each, no shared cards: ${parts.join(', then ')}.`]);
  } else {
    lines.push(['Deal', `${v.holeCards} cards each, face down.`]);
    const board = v.streets.filter((s) => s.boardCards > 0);
    if (board.length) {
      const total = board.reduce((n, s) => n + s.boardCards, 0);
      lines.push(['Shared cards', `${total} on the table: ${board.map((s) => `${s.boardCards} on ${STREET_LABEL[s.name] ?? s.name}`).join(', ')}.`]);
    }
    const draw = v.streets.find((s) => s.draw);
    if (draw) lines.push(['Draw', `One draw: throw away up to ${draw.draw} cards and get new ones.`]);
  }

  if (config) {
    lines.push([
      'Forced bets',
      v.forcedBets === 'bring-in'
        ? `Ante ${money(config.ante)} each; the lowest face-up card brings it in for ${money(config.smallBlind)}.`
        : `Blinds ${money(config.smallBlind)} / ${money(config.bigBlind)}.`,
    ]);
    const b = getBettingStructure(config.bettingId);
    const big = config.bettingId === 'fixed-limit' ? ` Bets are ${money(config.bigBlind)} early and ${money(config.bigBlind * 2)} from ${STREET_LABEL[v.streets[v.bigBetFromStreet ?? 2]?.name] ?? 'later streets'}.` : '';
    lines.push(['Betting', `${b.name}, ${v.streets.length} betting rounds.${big}`]);
  }

  lines.push([
    'Your hand',
    v.usesExactlyTwoHoleCards
      ? 'Exactly 2 of your cards plus exactly 3 from the table.'
      : stud
        ? 'Best five of your seven cards.'
        : v.holeCards === 5 && !v.streets.some((s) => s.boardCards)
          ? 'Your five cards after the draw.'
          : `Best five of your ${v.holeCards} cards and the table, in any mix.`,
  ]);
  if (v.lowHand) lines.push(['Split pot', 'Half to the best high hand, half to the best low (five different cards 8 or lower). No low: high takes it all.']);
  if (v.id === 'short-deck') lines.push(['Rankings', 'Flush beats full house; three of a kind beats a straight.']);
  if (config?.wild && config.wild !== 'none') {
    const w = getWildOption(config.wild);
    lines.push(['Wild cards', `${w.name}. ${w.rules.join(' ')} Five of a kind beats a straight flush.`]);
  }
  return lines;
}

/** How the game on the table is set up and played. */
export function GameGuide({ variantId, config }: { variantId: string; config?: TableConfig }) {
  const v = getVariant(variantId);
  return (
    <div className="game-guide">
      <p className="muted">{v.summary}</p>
      <h4>Setup</h4>
      <dl className="setup-list">
        {setupLines(v, config).map(([k, d]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{d}</dd>
          </div>
        ))}
      </dl>
      <h4>How to play</h4>
      <ol>
        {v.rules.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ol>
    </div>
  );
}
