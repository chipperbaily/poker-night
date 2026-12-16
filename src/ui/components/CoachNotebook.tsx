import { useState } from 'react';
import { getVariant } from '../../engine';
import { LEAKS } from '../../bots';
import { PlayerProfile } from '../../session';
import { ChatService } from '../../chat/chat';
import { AiCoachDialog } from './AiCoachDialog';
import { AI_COACH_SYSTEM, profilePrompt } from '../aiCoach';

/** Long-term lessons for each game: the habits that win the most chips over time. */
export const STRATEGY: Record<string, string[]> = {
  holdem: [
    'Position is power: play more hands near the button, fewer from the first seats.',
    'Raise your good hands before the flop instead of just calling. It wins the blinds and thins the field.',
    "Top pair is good, not great. Against big bets on the turn and river, it's often beaten.",
    'Bet your strong hands. Most of your profit comes from worse hands paying you off.',
  ],
  'short-deck': [
    'Hands run closer than in Hold\'em: big pairs are less of a favourite, so don\'t go broke with one pair.',
    'Remember: flushes beat full houses, and three of a kind beats a straight.',
    'Straight draws are stronger here (with fewer ranks), so connected cards gain value.',
  ],
  omaha: [
    'You need the best hand, not just a good one: with four cards each, the nuts show up a lot.',
    'Play hands where all four cards work together (pairs, suits, connected ranks). Hands with a "dangler" are weak.',
    'Draw to the best straight or flush. Drawing to a small flush in Omaha costs a lot of money.',
  ],
  'omaha-hilo': [
    'Aim to win both halves (scoop). Hands with A-2 plus high cards are the best starts.',
    'Avoid hands that can only win the high half on a low board: you often get half the pot or less.',
    'If no low is possible (three high cards on the board), the high hand takes everything.',
  ],
  stud: [
    'Watch the face-up cards: if the cards you need are already showing, your draw is much worse.',
    'Start with pairs, three to a flush or straight with high cards, or rolled-up trips. Fold the rest early.',
    'A high pair showing is strength; play fast with it before others catch up.',
  ],
  draw: [
    'Open with jacks or better, or a strong draw. Small pairs lose to the hands that open.',
    'How many cards someone draws tells you a lot: one card is usually two pair or a draw, three cards is a pair.',
    "After the draw, bet your improved hands and fold the misses. Don't chase with a busted draw.",
  ],
};

export function CoachNotebook({ p, chat }: { p: PlayerProfile; chat?: ChatService }) {
  const [asking, setAsking] = useState(false);
  const leaks = p.leaks;
  const rows = leaks
    ? Object.entries(leaks.counts)
        .map(([id, n]) => ({ id: id as keyof typeof LEAKS, rate: n / Math.max(1, leaks.decisions), lifetime: leaks.lifetime[id] ?? 0 }))
        .filter((r) => LEAKS[r.id] && r.rate >= 0.02)
        .sort((a, b) => b.rate - a.rate)
        .slice(0, 3)
    : [];
  const g = p.coachGrades;
  const graded = g.good + g.ok + g.mistake;
  // The game you play most, for its strategy notes.
  const main = Object.entries(p.byGame).sort((a, b) => b[1].hands - a[1].hands)[0]?.[0] ?? 'holdem';
  return (
    <>
      {graded < 20 ? (
        <p className="muted">Play a few more hands: after about 20 decisions the coach starts spotting patterns in your play.</p>
      ) : rows.length === 0 ? (
        <p>No big leaks lately: {Math.round((g.good / graded) * 100)}% of your decisions match the coach. Keep it up.</p>
      ) : (
        <>
          <p className="muted">Your most common mistakes lately (recent hands count most, so these improve as you do):</p>
          {rows.map((r) => (
            <div key={r.id} className="leak-row">
              <div className="leak-head">
                <strong>{LEAKS[r.id].title}</strong>
                <span className="muted">{Math.round(r.rate * 100)}% of decisions</span>
              </div>
              <div className="leak-tip">{LEAKS[r.id].tip}</div>
            </div>
          ))}
        </>
      )}
      <h4>Strategy notes: {getVariant(main).name}</h4>
      <ul className="strategy-list">
        {(STRATEGY[main] ?? getVariant(main).strategy ?? STRATEGY.holdem).map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      {chat?.enabled && graded >= 5 && (
        <button className="btn btn-small ai-coach-btn" onClick={() => setAsking(true)}>
          🤖 Ask the AI coach for a study plan
        </button>
      )}
      {asking && chat && <AiCoachDialog title="Your study plan" onClose={() => setAsking(false)} ask={() => chat.ask(AI_COACH_SYSTEM, profilePrompt(p))} />}
    </>
  );
}
