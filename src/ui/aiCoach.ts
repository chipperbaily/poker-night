/**
 * The AI coach: a longer, friendlier review written by Claude, when table talk
 * has an AI set up (Claude Code on this PC, or an API key). It only ever sees
 * what you saw: your own cards, the cards that were shown, the betting, and the
 * built-in coach's numbers.
 */
import { GameState, getVariant, Seat } from '../engine';
import { LEAKS } from '../bots';
import { HandRecord, PlayerProfile } from '../session';
import { gameTerms } from './useGame';
import { cardsText, describeEvent } from './describe';

export const AI_COACH_SYSTEM = `You are a friendly, expert poker coach helping a learning player improve.
Write in plain, encouraging English for someone still learning. Be concrete: name the street, the cards and the amounts.
Use only the game's own terms. Use the numbers you are given (chances to win, pot odds) rather than inventing new ones.
Keep it short: no headings, at most 6 sentences or 4 short bullet points.`;

/** One finished hand, as the coach sees it. */
export function handPrompt(record: HandRecord, seats: Seat[], game: GameState): string {
  const variantId = record.variantId ?? game.config.variantId;
  const me = record.players.find((p) => p.seat === 0);
  const shown = record.players.filter((p) => p.seat !== 0 && p.holeCards.length);
  const log = record.events.map((e) => describeEvent(e, seats)).filter(Boolean) as string[];
  const decisions = (record.decisions ?? []).map(
    (d) =>
      `- ${d.street}: you chose ${d.move}. Built-in coach: ${d.advice.move} (chance to win about ${Math.round(d.advice.equity * 100)}%${d.advice.callAmount > 0 ? `, needed ${Math.round(d.advice.potOdds * 100)}% to call` : ''}). Verdict: ${d.verdict}. ${d.tip}`,
  );
  return [
    `Game: ${gameTerms(variantId)} Blinds ${record.blinds}.`,
    `The player is "You". Their cards: ${me ? cardsText(me.holeCards) : 'unknown'}.${record.board.length ? ` Board: ${cardsText(record.board)}.` : ''}`,
    shown.length ? `Cards shown by others: ${shown.map((p) => `${p.name}: ${cardsText(p.holeCards)}`).join('; ')}.` : 'No other hands were shown.',
    `What happened:\n${log.join('\n')}`,
    `Result: ${record.summary.join('; ')}. You ${me && me.net >= 0 ? 'won' : 'lost'} $${Math.abs(me?.net ?? 0)}.`,
    decisions.length ? `The player's decisions:\n${decisions.join('\n')}` : '',
    `Review how the player played this hand: what was good, the one most important thing to do differently (if anything), and why. ${getVariant(variantId).name}-specific advice is welcome.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The player's long-term picture, for a study plan. */
export function profilePrompt(p: PlayerProfile): string {
  const g = p.coachGrades;
  const total = g.good + g.ok + g.mistake;
  const leaks = p.leaks
    ? Object.entries(p.leaks.counts)
        .map(([id, n]) => ({ id, rate: n / Math.max(1, p.leaks!.decisions) }))
        .sort((a, b) => b.rate - a.rate)
        .slice(0, 4)
        .map((l) => `- ${LEAKS[l.id as keyof typeof LEAKS]?.title ?? l.id}: in about ${Math.round(l.rate * 100)}% of recent decisions`)
    : [];
  const games = Object.entries(p.byGame)
    .map(([id, t]) => `- ${getVariant(id).name}: ${t.hands} hands, won ${t.won}, net ${t.net >= 0 ? '+' : '-'}$${Math.abs(Math.round(t.net))}`)
    .join('\n');
  const s = p.style;
  const style = s && s.hands
    ? `Plays ${Math.round((s.vpip / s.hands) * 100)}% of hands, raises first round ${Math.round((s.pfr / s.hands) * 100)}%.`
    : 'Not enough hands yet to describe a style.';
  return [
    `Player rating ${Math.round(p.rating)} after ${p.handsPlayed} hands; lifetime ${p.netChips >= 0 ? '+' : '-'}$${Math.abs(Math.round(p.netChips))}; won ${p.showdownsWon} of ${p.showdowns} showdowns.`,
    `Built-in coach grades over ${total} decisions: ${g.good} good, ${g.ok} fine, ${g.mistake} mistakes.`,
    leaks.length ? `Most common leaks lately:\n${leaks.join('\n')}` : 'No clear leaks found yet.',
    games ? `Results by game:\n${games}` : '',
    `Style: ${style}`,
    'Give this player a short study plan: the two or three habits that would win them the most chips, each with a simple rule of thumb they can use at the table.',
  ]
    .filter(Boolean)
    .join('\n\n');
}
