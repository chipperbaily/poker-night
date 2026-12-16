import { Card, sameCard, Seat } from '../../engine';
import { BotMeta, getPersonality } from '../../bots';
import { GameSession, HUMAN_SEAT, visibleSeats } from '../../session';
import { actionBadge, money, streetLabel, youify } from '../describe';
import { CardView, EmptyCardSlot } from './CardView';

interface Props {
  session: GameSession;
  thinking: number | null;
}

/** Position seats around an oval, human at the bottom centre. */
function seatPosition(index: number, count: number) {
  const angle = Math.PI / 2 + (index / count) * Math.PI * 2;
  return { left: 50 + 45 * Math.cos(angle), top: 50 + 41 * Math.sin(angle) };
}

export function Table({ session, thinking }: Props) {
  const { game } = session;
  const hand = game.hand;
  const seats = visibleSeats(session);
  const result = hand?.phase === 'complete' ? hand.result : null;
  const shown = new Map(result?.hands.map((h) => [h.seat, h]) ?? []);
  const winners = new Set(result?.pots.flatMap((p) => p.winners) ?? []);
  // Cards that make the main pot's winning hand, highlighted at showdown.
  const mainWinner = result?.pots[0]?.winners[0];
  const winningCards: Card[] = mainWinner !== undefined ? shown.get(mainWinner)?.hand.cards ?? [] : [];
  const isWinningCard = (c: Card) => winningCards.some((w) => sameCard(w, c));
  const pot = game.seats.reduce((a, p) => a + p.totalBet, 0);
  const potBeforeStreet = game.seats.reduce((a, p) => a + p.totalBet - p.betThisStreet, 0);

  return (
    <div className="table-wrap">
      <div className="felt">
        <div className="table-center">
          <div className="street-label">{hand ? (hand.phase === 'complete' ? 'Hand over' : streetLabel(hand.street)) : 'Ready'}</div>
          <div className="board">
            {Array.from({ length: 5 }, (_, i) =>
              hand?.board[i] ? (
                <CardView key={i} card={hand.board[i]} size="lg" highlight={result?.reason === 'showdown' && isWinningCard(hand.board[i])} dim={!!result && result.reason === 'showdown' && !isWinningCard(hand.board[i])} />
              ) : (
                <EmptyCardSlot key={i} size="lg" />
              ),
            )}
          </div>
          <div className="pot">
            {hand?.phase === 'betting' ? (
              <>
                Pot <strong>{money(pot)}</strong>
                {potBeforeStreet !== pot && <span className="pot-sub"> (in the middle {money(potBeforeStreet)})</span>}
              </>
            ) : result ? (
              <strong>{youify(result.summary[0])}</strong>
            ) : null}
          </div>
        </div>

        {seats.map((i, k) => {
          const pos = seatPosition(k, seats.length);
          const betPos = { left: 50 + (pos.left - 50) * 0.55, top: 50 + (pos.top - 50) * 0.55 };
          const seat = game.seats[i];
          return (
            <div key={seat.id + i}>
              <SeatView
                seat={seat}
                index={i}
                style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                session={session}
                thinking={thinking === i}
                showCards={i === HUMAN_SEAT || shown.has(i)}
                winner={winners.has(i)}
                handLabel={shown.get(i)?.hand.description}
                isWinningCard={result?.reason === 'showdown' ? isWinningCard : undefined}
              />
              {seat.betThisStreet > 0 && hand?.phase === 'betting' && (
                <div className="bet-chip" style={{ left: `${betPos.left}%`, top: `${betPos.top}%` }}>
                  <span className="chip-icon" />
                  {money(seat.betThisStreet)}
                </div>
              )}
              {hand && hand.dealerSeat === i && (
                <div className="dealer-btn" style={{ left: `${50 + (pos.left - 50) * 0.72 + 7}%`, top: `${50 + (pos.top - 50) * 0.72}%` }}>
                  D
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface SeatProps {
  seat: Seat;
  index: number;
  style: React.CSSProperties;
  session: GameSession;
  thinking: boolean;
  showCards: boolean;
  winner: boolean;
  handLabel?: string;
  isWinningCard?: (c: Card) => boolean;
}

function SeatView({ seat, index, style, session, thinking, showCards, winner, handLabel, isWinningCard }: SeatProps) {
  const hand = session.game.hand;
  const meta = seat.meta as BotMeta | undefined;
  const pers = meta ? getPersonality(meta.personalityId) : null;
  const folded = seat.status === 'folded';
  const out = seat.status === 'out';
  const badge = hand ? actionBadge(hand.events, index) : null;
  const toAct = hand?.toAct === index;
  const net = hand?.phase === 'complete' ? hand.result?.netChange[index] ?? 0 : 0;
  const cls = [
    'seat',
    index === HUMAN_SEAT ? 'seat-human' : '',
    folded ? 'seat-folded' : '',
    out ? 'seat-out' : '',
    toAct ? 'seat-active' : '',
    winner ? 'seat-winner' : '',
  ].join(' ');

  return (
    <div className={cls} style={style}>
      <div className="seat-cards">
        {!out && !folded && seat.holeCards.length > 0
          ? seat.holeCards.map((c, j) => (
              <CardView key={j} card={c} faceDown={!showCards} size={index === HUMAN_SEAT ? 'md' : 'sm'} highlight={isWinningCard?.(c)} />
            ))
          : null}
      </div>
      <div className="seat-plate">
        <div className="seat-avatar" title={pers ? `${pers.name}: ${pers.style}` : 'You'}>
          {pers ? pers.avatar : '🙂'}
        </div>
        <div className="seat-info">
          <div className="seat-name">
            {seat.name}
            {meta && <span className={`diff diff-${meta.difficulty}`}>{meta.difficulty[0].toUpperCase()}</span>}
          </div>
          <div className="seat-stack">{out ? (seat.stack === 0 ? 'Busted' : 'Sitting out') : money(seat.stack)}</div>
        </div>
      </div>
      <div className="seat-status">
        {thinking && <span className="badge badge-thinking">thinking<span className="dots" /></span>}
        {!thinking && toAct && index === HUMAN_SEAT && <span className="badge badge-turn">Your turn</span>}
        {!thinking && !toAct && badge && !handLabel && (
          <span className={`badge badge-${badge.split(' ')[0].toLowerCase().replace('-', '')}`}>{badge}</span>
        )}
        {handLabel && <span className={`badge ${winner ? 'badge-win' : 'badge-hand'}`}>{handLabel}</span>}
        {net !== 0 && <span className={`badge ${net > 0 ? 'badge-win' : 'badge-loss'}`}>{net > 0 ? '+' : '−'}{money(Math.abs(net))}</span>}
      </div>
    </div>
  );
}
