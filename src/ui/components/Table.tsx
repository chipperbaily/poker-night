import { Card, sameCard, Seat } from '../../engine';
import { BotMeta, getCharacter, getCue, getPersonality } from '../../bots';
import { GameSession, HUMAN_SEAT, RivalRecord, rivalryLabel, visibleSeats } from '../../session';
import { actionBadge, money, streetLabel, youify } from '../describe';
import { CardView, EmptyCardSlot } from './CardView';
import { BetStack, ChipStack, FlightLayer, Pos, POT_POS, PotCounter, useTableEffects } from './Chips';
import { boardTexture, readHand, streetSplash } from '../../lingo';
import { getVariant } from '../../engine';

interface Props {
  session: GameSession;
  thinking: number | null;
  /** A seat whose cards you chose to see after everyone else folded. */
  peekSeat?: number | null;
  /** Your record against the regulars, for rivalry badges. */
  rivals?: Record<string, RivalRecord>;
  /** Practice: show everyone's cards once you've answered. */
  revealAll?: boolean;
  /** What you've learned about each regular's tells. */
  tellNotes?: TellNotes;
  /** Shown in the table's bottom-right corner (coach mode). */
  corner?: React.ReactNode;
}

type TellNotes = Record<string, Record<string, { strong: number; weak: number }>>;

type Corner = 'tl' | 'tr' | 'bl' | 'br';
/** Chat bubbles live in the empty corners around the oval, on the speaker's side, so they never cover cards. */
function cornerFor(p: Pos): Corner {
  // Top-left holds the street banner and bottom-right the coach, so chat uses the other two.
  return p.left < 50 ? 'bl' : 'tr';
}

/** Position seats around an oval, human at the bottom centre. */
function seatPosition(index: number, count: number) {
  const angle = Math.PI / 2 + (index / count) * Math.PI * 2;
  return { left: 50 + 45 * Math.cos(angle), top: 50 + 41 * Math.sin(angle) };
}

export function Table({ session, thinking, peekSeat = null, rivals, revealAll = false, tellNotes, corner }: Props) {
  const { game } = session;
  const hand = game.hand;
  const seats = visibleSeats(session);
  const result = hand?.phase === 'complete' ? hand.result : null;
  const shown = new Map(result?.hands.map((h) => [h.seat, h]) ?? []);
  const variant = getVariant(game.config.variantId);
  const hasBoard = variant.streets.some((st) => st.boardCards > 0);
  const peek = result && peekSeat !== null && !shown.has(peekSeat) ? peekSeat : null;
  const peekLabel = peek !== null ? peekDescription(session, peek) : null;
  const winners = new Set(result?.pots.flatMap((p) => p.winners) ?? []);
  // Cards that make the main pot's winning hand, highlighted at showdown.
  const mainWinner = result?.pots[0]?.winners[0];
  const winningCards: Card[] = mainWinner !== undefined ? shown.get(mainWinner)?.hand.cards ?? [] : [];
  const isWinningCard = (c: Card) => winningCards.some((w) => sameCard(w, c));
  const showdown = result?.reason === 'showdown';
  // Showdown spotlight: the winner's own cards in the middle of the table, the winning five lifted up.
  const spotHand = showdown && mainWinner !== undefined ? shown.get(mainWinner) : undefined;
  const spot = spotHand ? { seat: mainWinner!, description: spotHand.hand.description, cards: game.seats[mainWinner!].holeCards } : null;
  const pot = game.seats.reduce((a, p) => a + p.totalBet, 0);

  const narrow = typeof window !== 'undefined' && window.innerWidth < 900;
  const posOf = new Map<number, Pos>(seats.map((i, k) => [i, seatPosition(k, seats.length)]));
  const seatPos = (i: number): Pos => posOf.get(i) ?? POT_POS;
  const betPos = (i: number): Pos => {
    const p = seatPos(i);
    // On narrow screens bets sit closer to the player so they don't cover the board.
    // Your own bet goes beside your cards rather than on top of them.
    if (i === HUMAN_SEAT) {
      // More cards (Omaha, Stud, Draw) make a wider fan, so the chips move further out.
      const cards = game.seats[HUMAN_SEAT].holeCards.length;
      // Phones: wide hands put the chips beside your name plate, clear of the other seats.
      if (narrow && cards >= 3) return { left: 74, top: p.top + 6 };
      const left = cards >= 5 ? 25 : cards >= 3 ? 32 : narrow ? 29 : 40;
      return { left, top: p.top - 12 };
    }
    const k = narrow ? 0.72 : 0.55;
    return { left: 50 + (p.left - 50) * k, top: 50 + (p.top - 50) * k };
  };
  const fx = useTableEffects(hand, game.seats, seatPos, betPos);

  return (
    <div className="table-wrap">
      <div className="felt">
        <div className="table-center">
          {spot ? (
            <div className="spot-title">
              🏆 {game.seats[spot.seat].name}: <strong>{spot.description}</strong>
            </div>
          ) : (
            <div className="street-label">{hand ? (hand.phase === 'complete' ? 'Hand over' : streetLabel(hand.street)) : 'Ready'}</div>
          )}
          {(hasBoard || spot) && <div className={`board ${spot ? 'board-spot' : ''}`}>
            {spot && (
              <div className={`spot-hole ${hasBoard ? 'spot-hole-split' : ''}`}>
                {spot.cards.map((c, j) => (
                  <CardView key={j} card={c} size={hasBoard ? (narrow && spot.cards.length > 2 ? 'sm' : 'md') : 'lg'} highlight={isWinningCard(c)} raised={isWinningCard(c)} dim={!isWinningCard(c)} />
                ))}
              </div>
            )}
            {hasBoard && Array.from({ length: 5 }, (_, i) =>
              hand?.board[i] ? (
                <CardView key={i} card={hand.board[i]} size="lg" highlight={showdown && isWinningCard(hand.board[i])} raised={!!spot && isWinningCard(hand.board[i])} dim={showdown && !isWinningCard(hand.board[i])} />
              ) : (
                <EmptyCardSlot key={i} size="lg" />
              ),
            )}
          </div>}
          {!hasBoard && hand && !spot && <div className="no-board">{variant.name}: no shared cards</div>}
        </div>
        {((hand && hand.phase !== 'complete') || fx.potShown > 0 || result) && (
          <div className="pot" style={{ left: `${POT_POS.left}%`, top: `${POT_POS.top}%` }}>
            {fx.potShown > 0 && <ChipStack amount={fx.potShown} max={5} columns={3} />}
            {(hand && hand.phase !== 'complete') ? <PotCounter total={pot} /> : result ? <strong>🏆 {winnerNames(session)}</strong> : null}
          </div>
        )}

        {seats.map((i) => {
          const pos = seatPos(i);
          const seat = game.seats[i];
          return (
            <div key={seat.id + i}>
              <SeatView
                seat={seat}
                index={i}
                style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                session={session}
                thinking={thinking === i}
                showCards={revealAll || i === HUMAN_SEAT || shown.has(i) || i === peek}
                winner={winners.has(i)}
                handLabel={shown.get(i)?.hand.description ?? (i === peek ? peekLabel ?? undefined : undefined)}
                manyCards={variant.holeCards > 2 || variant.forcedBets === 'bring-in'}
                open={showdown && shown.has(i) && i !== HUMAN_SEAT}
                isWinningCard={result?.reason === 'showdown' ? isWinningCard : undefined}
                rivals={rivals}
                tellNotes={tellNotes}
              />
              <BetStack amount={(hand && hand.phase !== 'complete') ? seat.betThisStreet : 0} pos={betPos(i)} from={pos} />
              {hand && hand.dealerSeat === i && (
                <div className="dealer-btn" style={{ left: `${pos.left + (pos.left >= 50 ? -13 : 13)}%`, top: `${pos.top + 4}%` }}>
                  D
                </div>
              )}
            </div>
          );
        })}

        <FlightLayer flights={fx.flights} onDone={fx.onFlightDone} />

      </div>
      {hand && !result && hand.streetIndex > 0 && <StreetSplash key={`${hand.number}-${hand.street}`} session={session} center={!hasBoard} />}
      {corner && <div className="table-corner-br">{corner}</div>}
      <ChatCorners session={session} posOf={posOf} />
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
  /** Omaha and other games with more than two hole cards: fan them out. */
  manyCards?: boolean;
  /** Showdown: spread shown cards out so they're easy to read. */
  open?: boolean;
  rivals?: Record<string, RivalRecord>;
  tellNotes?: TellNotes;
}

/** A bot's face and description: the regular's own look, or its personality's for older saves. */
export function botLook(meta: BotMeta | undefined): { avatar: string; title: string } {
  if (!meta) return { avatar: '🙂', title: 'You' };
  const pers = getPersonality(meta.personalityId);
  const c = getCharacter(meta.castId);
  if (!c) return { avatar: pers.avatar, title: `${pers.name}: ${pers.style}` };
  return { avatar: c.avatar, title: `${c.name} "${c.nickname}" (${pers.name}: ${pers.style}). ${c.bio}` };
}

function SeatView({ seat, index, style, session, thinking, showCards, winner, handLabel, isWinningCard, manyCards, open, rivals, tellNotes }: SeatProps) {
  const hand = session.game.hand;
  const meta = seat.meta as BotMeta | undefined;
  const look = botLook(meta);
  const rivalry = meta?.castId ? rivalryLabel(rivals?.[meta.castId]) : null;
  const folded = seat.status === 'folded';
  const badge = hand ? actionBadge(hand.events, index) : null;
  // A tell shown with this seat's latest bet, plus what you've seen behind it before.
  const tell = badge && hand ? session.tells?.find((t) => t.hand === hand.number && t.seat === index && t.eventIndex === badge.at) : undefined;
  const cue = tell ? getCue(tell.cue) : undefined;
  const seen = cue && meta?.castId ? tellNotes?.[meta.castId]?.[cue.id] : undefined;
  const tellTitle = cue
    ? `${seat.name} ${cue.text}.${seen ? ` Your notes: when they did this they were strong ${seen.strong} of ${seen.strong + seen.weak} times.` : ' You have no notes on this yet: see what they show down.'}`
    : '';
  const out = seat.status === 'out';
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
      <div className={`seat-cards ${manyCards ? 'seat-cards-many' : ''} ${open ? 'seat-cards-open' : ''}`}>
        {!out && !folded && seat.holeCards.length > 0
          ? seat.holeCards.map((c, j) => (
              <CardView
                key={j}
                card={c}
                faceDown={!showCards && !seat.faceUp?.[j]}
                size={index === HUMAN_SEAT || (open && !manyCards) ? 'md' : 'sm'}
                highlight={isWinningCard?.(c)}
                private={index === HUMAN_SEAT && seat.faceUp !== undefined && !seat.faceUp[j]}
              />
            ))
          : null}
      </div>
      <div className="seat-plate">
        <div className="seat-avatar" title={look.title}>
          {look.avatar}
        </div>
        <div className="seat-info">
          <div className="seat-name">
            {seat.name}
            {rivalry && <span className="rival-badge" title={`${rivalry.label}: ${rivalry.detail}`}>{rivalry.icon}</span>}
            {meta && <span className={`diff diff-${meta.difficulty}`}>{meta.difficulty[0].toUpperCase()}</span>}
          </div>
          <div className="seat-stack">{out ? (seat.stack === 0 ? 'Busted' : 'Sitting out') : money(seat.stack)}</div>
        </div>
      </div>
      <div className="seat-status">
        {thinking && <span className="badge badge-thinking">thinking<span className="dots" /></span>}
        {!thinking && toAct && index === HUMAN_SEAT && <span className="badge badge-turn">Your turn</span>}
        {!thinking && !toAct && badge && !handLabel && (
          // Keyed on the action, so every new action pops in as a speech bubble, then settles as a badge.
          <span key={`${hand?.number}-${badge.at}`} className={`badge action-pop badge-${badge.kind}`}>
            {badge.text}
          </span>
        )}
        {cue && !handLabel && hand?.phase !== 'complete' && (
          <span key={`tell-${hand?.number}-${tell!.eventIndex}`} className="tell-cue" title={tellTitle}>
            {cue.icon} {cue.text}
            {seen && <b> {seen.strong}/{seen.strong + seen.weak}💪</b>}
          </span>
        )}
        {handLabel && <span className={`badge ${winner ? 'badge-win' : 'badge-hand'}`}>{handLabel}</span>}
        {net !== 0 && <span className={`badge ${net > 0 ? 'badge-win' : 'badge-loss'}`}>{net > 0 ? '+' : '−'}{money(Math.abs(net))}</span>}
      </div>
    </div>
  );
}

/** A splash when the flop, turn or river comes out. */
function StreetSplash({ session, center }: { session: GameSession; center?: boolean }) {
  const h = session.game.hand!;
  const ev = [...h.events].reverse().find((e) => e.kind === 'street');
  const texture = ev && ev.kind === 'street' ? boardTexture(ev.board, ev.newCards) : null;
  return (
    <div className={`street-splash ${center ? 'splash-center' : ''}`}>
      <div className="splash-head">{streetSplash(h.street, h.number)}</div>
      {texture && <div className="splash-sub">{texture}</div>}
    </div>
  );
}

/** What a folded-to winner was holding, and whether it was a bluff. */
function peekDescription(session: GameSession, seat: number): string {
  const g = session.game;
  const h = g.hand!;
  const r = readHand(g.seats[seat].holeCards, h.board, g.config.variantId);
  const lastStreetBet = [...h.events].reverse().find((e) => e.kind === 'action' && (e.action === 'bet' || e.action === 'raise'));
  // A bluff = they made the last bet after the flop holding a weak hand.
  const bluff = lastStreetBet?.kind === 'action' && lastStreetBet.street !== 'preflop' && lastStreetBet.seat === seat && r.tier === 'weak';
  const made = r.made.replace(/ \(.*\)$/, '');
  return bluff ? `Bluff! ${made}` : made;
}

function ChatCorners({ session, posOf }: { session: GameSession; posOf: Map<number, Pos> }) {
  const recent = session.chat.filter((c) => c.seat !== null && c.seat !== HUMAN_SEAT && Date.now() - c.at < 6000 && posOf.has(c.seat)).slice(-4);
  if (!recent.length) return null;
  const by: Record<Corner, typeof recent> = { tl: [], tr: [], bl: [], br: [] };
  for (const c of recent) by[cornerFor(posOf.get(c.seat!)!)].push(c);
  return (
    <>
      {(Object.keys(by) as Corner[]).map((k) =>
        by[k].length ? (
          <div key={k} className={`chat-corner chat-corner-${k}`}>
            {by[k].slice(-2).map((c) => {
              const meta = session.game.seats[c.seat!].meta as BotMeta | undefined;
              const avatar = meta ? botLook(meta).avatar : '';
              return (
                <div key={c.at + c.speaker} className="chat-bubble">
                  <span className="chat-who">
                    {avatar} {c.speaker}
                  </span>
                  {c.text}
                </div>
              );
            })}
          </div>
        ) : null,
      )}
    </>
  );
}

/** Short pot label at the end of a hand, so it never spreads over the board. */
function winnerNames(session: GameSession): string {
  const r = session.game.hand?.result;
  if (!r) return '';
  const won = r.netChange.map((n, i) => ({ n, i })).filter((x) => x.n > 0);
  return won.map(({ n, i }) => `${i === HUMAN_SEAT ? 'You' : session.game.seats[i].name} +${money(n)}`).join(' · ');
}
