import type { DecisionReview } from '../../bots';
import { useState } from 'react';
import { GameState, HandResult } from '../../engine';
import { describeShowdown, MARGIN_LABEL } from '../../lingo';
import { HUMAN_SEAT } from '../../session';
import { money, youify } from '../describe';
import { CardView } from './CardView';

interface Props {
  game: GameState;
  result: HandResult;
  onNext: () => void;
  canDeal: boolean;
  autoDeal: boolean;
  ratingDelta: number | null;
  /** Offered when everyone folded to a bot: reveal what it had. */
  onPeek?: () => void;
  /** Opens the replay of this hand, with coach tips. */
  onReview?: () => void;
  /** The coach's notes on your decisions this hand. */
  decisions?: DecisionReview[];
  /** Ask the AI coach about this hand (only when an AI is set up). */
  onAskAi?: () => void;
  /** Opens the switch-games window (⋯). */
  onGames?: () => void;
  /** Dealer's choice and you deal next: you pick the game. */
  yourDeal?: boolean;
}

/** Shows who won, with what, and why: each shown hand and how it compared. */
const COMPARE_KEY = 'holdem.showCompare';

export function ResultPanel({ game, result, onNext, canDeal, autoDeal, ratingDelta, onPeek, onReview, decisions = [], onAskAi, onGames, yourDeal }: Props) {
  const [compare, setCompare] = useState(() => localStorage.getItem(COMPARE_KEY) === '1');
  const toggleCompare = () => {
    localStorage.setItem(COMPARE_KEY, compare ? '0' : '1');
    setCompare(!compare);
  };
  const seats = game.seats;
  const net = result.netChange[HUMAN_SEAT];
  const ranked = [...result.hands].sort((a, b) => b.hand.score - a.hand.score);
  const winners = new Set(result.pots.flatMap((p) => p.winners));
  const drama = describeShowdown(game);
  return (
    <div className="result-panel">
      <div className="result-top">
        <div className={`result-head ${net > 0 ? 'good' : net < 0 ? 'bad' : ''}`}>
          {net > 0 ? `You won ${money(net)}!` : net < 0 ? `You lost ${money(-net)}` : 'Hand over'}
        </div>
        {ratingDelta !== null && Math.abs(ratingDelta) >= 0.05 && (
          <span className={`rating-delta ${ratingDelta > 0 ? 'pos' : 'neg'}`}>
            Rating {ratingDelta > 0 ? '+' : '−'}{Math.abs(ratingDelta).toFixed(1)}
          </span>
        )}
      </div>
      {drama && (
        <div className={`result-drama banner-${drama.tag}`}>
          <div className="result-big">{youify(drama.headline)}</div>
          {drama.tag !== 'uncontested' && <span className="drama-sub">{youify(drama.subline)}</span>}
        </div>
      )}
      {drama && drama.margin && (
        <div
          className="margin-row"
          title="How close the losing hand came to winning. Left end: a tie or decided by the last kicker. Right end: a completely different class of hand."
        >
          <span className="muted">How close:</span>
          <div className="margin-bar"><div style={{ width: `${drama.closeness}%` }} /></div>
          <strong>{MARGIN_LABEL[drama.margin]}</strong>
        </div>
      )}
      {result.pots.map((p, i) => (
        <div key={i} className="result-pot">
          <div className="result-summary">{youify(result.summary[i])}</div>
          {compare && p.explanation.map((line, j) => (
            <div key={j} className="result-why">
              {youify(line)}
            </div>
          ))}
        </div>
      ))}
      {ranked.length > 0 && compare && (
        <table className="result-hands">
          <thead>
            <tr>
              <th />
              <th>Cards</th>
              <th>Best five (their own cards outlined)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ranked.map((h) => (
              <tr key={h.seat} className={winners.has(h.seat) ? 'win' : ''}>
                <td className="rh-name">{seats[h.seat].name}</td>
                <td>
                  <div className="rh-cards">
                    {h.holeCards.map((c, k) => (
                      <CardView key={k} card={c} size="sm" />
                    ))}
                  </div>
                </td>
                <td>
                  <div className="rh-best">
                    {h.hand.cards.map((c, k) => (
                      <CardView key={k} card={c} size="sm" highlight={h.holeCards.some((x) => x.rank === c.rank && x.suit === c.suit)} />
                    ))}
                  </div>
                </td>
                <td className="rh-desc">
                  {h.hand.description}
                  {h.low && <div className="muted">{h.low.description}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {decisions.length > 0 && (
        <div className="result-review">
          {decisions.length > 0 && (
            <span className="result-review-marks" title={decisions.map((d) => d.tip).join('\n')}>
              Coach:{' '}
              {(['good', 'ok', 'mistake'] as const).map((v) => {
                const n = decisions.filter((d) => d.verdict === v).length;
                return n ? <span key={v} className={`v-${v}`}>{{ good: '✓', ok: '≈', mistake: '✗' }[v]}{n} </span> : null;
              })}
            </span>
          )}
          {decisions.find((d) => d.verdict === 'mistake') && <span className="result-review-tip">{decisions.find((d) => d.verdict === 'mistake')!.tip}</span>}
        </div>
      )}
      <div className="result-actions">
          {onReview && (
            <button className="btn btn-small" onClick={onReview}>
              🎬 Replay<span className="hide-narrow"> on table</span>
            </button>
          )}
          {onAskAi && (
            <button className="btn btn-small ai-coach-btn" onClick={onAskAi} title="A longer review of this hand from the AI coach">
              🤖 Ask<span className="hide-narrow"> the coach</span>
            </button>
          )}
        {onGames && (
          <button className={`btn btn-small ${yourDeal ? 'btn-on' : ''}`} onClick={onGames} title="Switch games">
            {yourDeal ? 'Your deal: pick ⋯' : '⋯'}
          </button>
        )}
        {ranked.length > 0 && (
          <button className="btn btn-small" onClick={toggleCompare}>
            {compare ? <>Hide<span className="hide-narrow"> hands</span> ▴</> : <>Compare<span className="hide-narrow"> hands</span> ▾</>}
          </button>
        )}
        {onPeek && (
          <button className="btn btn-small" onClick={onPeek}>
            👀 Show their cards
          </button>
        )}
        {canDeal && (
          <button className="btn btn-raise btn-next" onClick={onNext} autoFocus>
            {autoDeal ? 'Next hand (dealing soon…)' : 'Next hand'}
          </button>
        )}
      </div>
    </div>
  );
}
