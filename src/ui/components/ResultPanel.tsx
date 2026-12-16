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
}

/** Shows who won, with what, and why: each shown hand and how it compared. */
export function ResultPanel({ game, result, onNext, canDeal, autoDeal, ratingDelta }: Props) {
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
          <strong>{youify(drama.headline)}</strong> {youify(drama.subline)}
        </div>
      )}
      {drama && drama.margin && (
        <div className="margin-row">
          <span className="muted">How close:</span>
          <div className="margin-bar"><div style={{ width: `${drama.closeness}%` }} /></div>
          <strong>{MARGIN_LABEL[drama.margin]}</strong>
        </div>
      )}
      {result.pots.map((p, i) => (
        <div key={i} className="result-pot">
          <div className="result-summary">{youify(result.summary[i])}</div>
          {p.explanation.map((line, j) => (
            <div key={j} className="result-why">
              {youify(line)}
            </div>
          ))}
        </div>
      ))}
      {ranked.length > 0 && (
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
                <td className="rh-desc">{h.hand.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canDeal && (
        <button className="btn btn-raise btn-next" onClick={onNext} autoFocus>
          {autoDeal ? 'Next hand (dealing soon…)' : 'Next hand'}
        </button>
      )}
    </div>
  );
}
