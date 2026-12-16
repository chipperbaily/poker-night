import { LowRankingTable, RANKING_FOR } from './LowRanking';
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
  draw1: 'after the first draw',
  draw2: 'after the second draw',
  draw3: 'after the third draw',
  deal: 'the deal',
  pass: 'after the passing',
  roll1: 'the first roll-up',
  roll2: 'the second roll-up',
  roll3: 'the third roll-up',
  roll4: 'the fourth roll-up',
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
    const draws = v.streets.filter((s) => s.draw);
    if (draws.length === 1) lines.push(['Draw', `One draw: throw away up to ${draws[0].draw} cards and get new ones.`]);
    if (draws.length > 1) lines.push(['Draws', `${draws.length} draws, each after a betting round: throw away any of your cards and get new ones.`]);
    for (const s of v.streets.filter((x) => x.discard)) {
      const before = s.boardCards ? STREET_LABEL[s.name] ?? s.name : 'the roll-ups';
      if (s.reveal) lines.push(['Keep five', `Before ${before}, everyone throws away ${s.discard} cards, keeping five.`]);
      else lines.push(['Throw away', `Before ${before}, everyone throws away ${s.discard === 1 ? 'one card' : `${s.discard} cards`}, with no replacement.`]);
    }
    const pass = v.streets.find((s) => s.pass?.length);
    if (pass) lines.push(['Passing', `Pass ${pass.pass![0]} cards, then ${pass.pass!.slice(1).join(', then ')}, to the player on your left, everyone at once.`]);
    const rolls = v.streets.filter((s) => s.reveal);
    if (rolls.length) lines.push(['Roll-ups', `${rolls.length} times, everyone turns one card face up (lowest first), then a betting round.`]);
  }

  if (config) {
    lines.push([
      'Forced bets',
      v.forcedBets === 'bring-in'
        ? `Ante ${money(config.ante)} each; the ${v.bringInValue ? 'highest' : 'lowest'} face-up card brings it in for ${money(config.smallBlind)}.`
        : `Blinds ${money(config.smallBlind)} / ${money(config.bigBlind)}.`,
    ]);
    const b = getBettingStructure(config.bettingId);
    const big = config.bettingId === 'fixed-limit' ? ` Bets are ${money(config.bigBlind)} early and ${money(config.bigBlind * 2)} from ${STREET_LABEL[v.streets[v.bigBetFromStreet ?? 2]?.name] ?? 'later streets'}.` : '';
    lines.push(['Betting', `${b.name}, ${v.streets.length} betting rounds.${big}`]);
  }

  lines.push([
    'Your hand',
    v.handRule
      ? v.handRule
      : v.usesExactlyTwoHoleCards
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
      {RANKING_FOR[v.id] && <LowRankingTable ranking={RANKING_FOR[v.id]} heading />}
    </div>
  );
}
