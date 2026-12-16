/**
 * Table talk must be TRUE to the hand. This builds a plain fact sheet of a
 * finished hand (public information only: who won, how, the hands that were
 * shown, who folded when), and checks a line of talk against it so a line
 * that gets the facts wrong is thrown away instead of shown.
 */
import { CATEGORY_NAMES, cardToString, describeWild, getVariant, HandCategory, isDrawGame, isPassGame, isStudGame, wildRuleFor } from '../engine';
import type { GameState } from '../engine';

export interface HandFacts {
  /** The fact sheet, for the prompt. */
  text: string;
  speaker: string;
  /** Lower-case names of everyone at the table. */
  names: string[];
  winners: string[];
  /** Ended with everyone else folding (no cards shown). */
  uncontested: boolean;
  /** Hand categories that were shown at showdown. */
  shown: HandCategory[];
  /** Category of the human's shown hand, and the speaker's. */
  humanCat: HandCategory | null;
  speakerCat: HandCategory | null;
  speakerWon: boolean;
  /** Betting-round words this game doesn't have. */
  badStreets: string[];
  /** Lowball game: high-hand words (pair, flush...) mean something else, so they aren't checked. */
  lowball?: boolean;
}

const HUMAN = 0;

const ORDINAL: Record<string, string> = { draw1: 'first', draw2: 'second', draw3: 'third', roll1: 'first', roll2: 'second', roll3: 'third', roll4: 'fourth' };

function streetWord(variantId: string, street: string): string {
  const v = getVariant(variantId);
  const first = v.streets[0].name;
  if (isDrawGame(v)) {
    if (street === first) return v.streets.filter((x) => x.draw).length > 1 ? 'before the first draw' : 'before the draw';
    return ORDINAL[street] ? `after the ${ORDINAL[street]} draw` : 'after the draw';
  }
  if (isStudGame(v)) return street === first ? 'on third street' : `on ${street} street`;
  if (isPassGame(v)) {
    if (street === first) return 'before the passing';
    if (street === 'pass') return 'after the passing';
    return `after the ${ORDINAL[street] ?? ''} roll-up`.replace('  ', ' ');
  }
  if (street === first) return 'before the flop';
  return `on the ${street}`;
}

function article(cat: HandCategory, desc: string): string {
  return cat === HandCategory.HighCard ? desc : `a ${desc}`.replace(/^a (Two|Three|Four|Five)/, '$1');
}

/** Facts of the hand that just finished, from `speaker`'s point of view. */
export function handFacts(g: GameState, speaker: number): HandFacts | null {
  const h = g.hand;
  const r = h?.result;
  if (!h || !r) return null;
  const name = (i: number) => (i === HUMAN ? `${g.seats[i].name} (the human player)` : g.seats[i].name);
  const v = g.config.variantId;
  const winners = [...new Set(r.pots.flatMap((p) => [...p.winners, ...(p.lowWinners ?? [])]))];
  const uncontested = r.reason === 'uncontested';
  const lines: string[] = [];
  const handOf = (i: number) => r.hands.find((x) => x.seat === i);

  if (uncontested) {
    lines.push(`How it ended: everyone else folded, so ${name(winners[0])} won $${r.pots.reduce((n, p) => n + p.amount, 0)} without showing any cards. There was NO showdown, and nobody's hand is known.`);
  } else {
    lines.push('How it ended: a showdown (the players left showed their cards).');
    for (const p of r.pots) {
      const ws = p.winners.map(name).join(' and ');
      lines.push(`${ws} ${p.winners.length > 1 ? 'split' : 'won'} a pot of $${p.amount}${p.winningHand ? ` with ${p.winningHand}` : ''}${p.lowWinners?.length ? `; the low half went to ${p.lowWinners.map(name).join(' and ')} (${p.lowHand})` : ''}.`);
    }
    lines.push(`Hands shown: ${r.hands.map((x) => `${name(x.seat)} had ${article(x.hand.category, x.hand.description)} (${x.holeCards.map(cardToString).join(' ')})`).join('; ')}.`);
    const losers = r.hands.filter((x) => !winners.includes(x.seat)).map((x) => name(x.seat));
    if (losers.length) lines.push(`Lost at the showdown: ${losers.join(', ')}.`);
  }
  if (h.board.length) lines.push(`Board: ${h.board.map(cardToString).join(' ')}.`);
  const wr = wildRuleFor(g.config, h);
  if (wr) lines.push(`Wild cards this hand: ${describeWild(wr)}.`);
  const folds = h.events.flatMap((e) => (e.kind === 'action' && e.action === 'fold' ? [`${name(e.seat)} ${streetWord(v, e.street)}`] : []));
  if (folds.length) lines.push(`Folded: ${folds.join(', ')}.`);

  const n = r.netChange[speaker] ?? 0;
  const mine = handOf(speaker);
  const folded = h.events.find((e) => e.kind === 'action' && e.action === 'fold' && e.seat === speaker);
  lines.push(
    `You are ${g.seats[speaker].name}. This hand you ${winners.includes(speaker) ? 'WON' : folded ? `folded ${streetWord(v, (folded as { street: string }).street)}` : mine ? 'lost at the showdown' : 'were not involved'}${mine ? ` holding ${article(mine.hand.category, mine.hand.description)}` : ''}; your chips changed by ${n >= 0 ? '+' : '-'}$${Math.abs(n)}.`,
  );

  const human = handOf(HUMAN);
  const streets = getVariant(v).streets.map((s) => s.name);
  // Seventh street is also called the river.
  const badStreets = ['flop', 'turn', 'river'].filter((w) => !streets.includes(w) && !(isStudGame(getVariant(v)) && w === 'river'));
  return {
    text: lines.join('\n'),
    speaker: g.seats[speaker].name.toLowerCase(),
    names: g.seats.map((p) => p.name.toLowerCase()),
    winners: winners.map((i) => g.seats[i].name.toLowerCase()),
    uncontested,
    shown: r.hands.map((x) => x.hand.category),
    humanCat: human ? human.hand.category : null,
    speakerCat: mine ? mine.hand.category : null,
    speakerWon: winners.includes(speaker),
    badStreets,
    lowball: !!getVariant(v).lowball,
  };
}

/** Words for each hand category, longest first so "two pair" is found before "pair". */
const CAT_WORDS: [RegExp, HandCategory][] = [
  [/\bstraight flush\b|\broyal\b/, HandCategory.StraightFlush],
  [/\bfive of a kind\b|\bfive (aces|kings|queens|jacks|tens|nines|eights|sevens|sixes|fives|fours|threes|twos|deuces)\b/, HandCategory.FiveOfAKind],
  [/\bfour of a kind\b|\bquads\b/, HandCategory.FourOfAKind],
  [/\bfull house\b|\bboat\b|\bfull of\b/, HandCategory.FullHouse],
  [/\bflush\b/, HandCategory.Flush],
  [/\bstraight\b/, HandCategory.Straight],
  [/\bthree of a kind\b|\btrips\b|\bset of\b/, HandCategory.ThreeOfAKind],
  [/\btwo pairs?\b/, HandCategory.TwoPair],
  [/\b(one )?pair of\b|\ba pair\b/, HandCategory.OnePair],
  [/\b(ace|king|queen|jack|ten|nine|eight|seven|six|five)[- ]high\b|\bhigh card\b|\bnothing\b/, HandCategory.HighCard],
];

/** Hand categories a line mentions, each with the word just before it ("your", "my"...). */
function mentions(t: string): { cat: HandCategory; owner: string }[] {
  const out: { cat: HandCategory; owner: string }[] = [];
  let rest = t;
  for (const [re, cat] of CAT_WORDS) {
    const g = new RegExp(re.source, 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(rest))) {
      const before = rest.slice(Math.max(0, m.index - 12), m.index);
      const owner = /\byour\b[^.!?]*$/.test(before) ? 'your' : /\b(my|i had|i've got)\b[^.!?]*$/.test(before) ? 'my' : '';
      // "Straight flush" must not also count as "flush" and "straight".
      if (!(cat === HandCategory.HighCard && m[0] === 'nothing')) out.push({ cat, owner });
    }
    rest = rest.replace(g, ' ');
  }
  return out;
}

/** Why a line of table talk gets the hand wrong, or null when it fits the facts. */
export function lineProblem(line: string, f: HandFacts): string | null {
  const t = line.toLowerCase().replace(/[’`]/g, "'");
  if (new RegExp(`\\b${f.speaker}\\b`).test(t)) return `it calls you by your own name (${f.speaker}); talk as yourself`;
  for (const w of f.badStreets) if (new RegExp(`\\b${w}\\b`).test(t)) return `this game has no ${w}`;

  // Who won.
  for (const nm of f.names) {
    const re = new RegExp(`\\b${nm}('s)? (wins|won|takes|took|scoops?|scooped|rakes?|raked|drags?|dragged)\\b|\\b${nm}'s (pot|money)\\b`);
    if (re.test(t) && !f.winners.includes(nm)) return `${nm} did not win`;
  }
  if (!f.speakerWon && /\b(i|i've|i just) (win|won|take|took|scoop|scooped|rake|raked)\b|\bmy pot\b|\bthank(s| you) for the chips\b/.test(t)) return 'you did not win this hand';
  if (f.speakerWon && /\bi (lost|lose)\b|\byou got me\b/.test(t)) return 'you won this hand';

  // How it ended.
  if (f.uncontested) {
    if (/\bshowdown\b|\bshowed\b|\bshown\b/.test(t)) return 'there was no showdown: everyone folded';
    if (mentions(t).length) return 'nobody showed a hand: everyone else folded';
  } else {
    if (/\b(folded|fold) (quick|fast)|\b(y'all|you all|everyone|everybody|all of you) folded\b|\bnobody called\b|\bno one called\b|\bwithout a fight\b|\bfolded like\b/.test(t))
      return 'it went to a showdown; not everyone folded';
    for (const m of f.lowball ? [] : mentions(t)) {
      if (m.owner === 'your' && f.humanCat === null) return "the human's cards were not shown";
      if (m.owner === 'my' && f.speakerCat === null) return 'your cards were not shown';
      if (m.owner === 'your' && f.humanCat !== null && m.cat !== f.humanCat)
        return `the human had ${CATEGORY_NAMES[f.humanCat]}, not ${CATEGORY_NAMES[m.cat]}`;
      if (m.owner === 'my' && m.cat !== f.speakerCat) return `you had ${CATEGORY_NAMES[f.speakerCat!]}, not ${CATEGORY_NAMES[m.cat]}`;
      if (!m.owner && !f.shown.includes(m.cat)) return `nobody showed ${CATEGORY_NAMES[m.cat]}`;
    }
  }
  return null;
}
