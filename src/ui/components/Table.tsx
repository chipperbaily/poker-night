import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card, sameCard, Seat } from '../../engine';
import { BotMeta, getCharacter, getCue, getPersonality } from '../../bots';
import { GameSession, HUMAN_SEAT, rankOf, RivalRecord, rivalryLabel, visibleSeats } from '../../session';
import { actionBadge, money, streetLabel, youify } from '../describe';
import { CardView, EmptyCardSlot } from './CardView';
import { BetStack, ChipStack, FlightLayer, Pos, POT_POS, PotCounter, useTableEffects } from './Chips';
import { boardTexture, readHand, streetSplash, whatChangedForYou } from '../../lingo';
import { CATEGORY_NAMES, getVariant, wildRuleFor } from '../../engine';
import { animFactor } from '../motion';

interface Props {
  session: GameSession;
  thinking: number | null;
  /** A seat whose cards you chose to see after everyone else folded. */
  peekSeat?: number | null;
  /** Your record against the regulars, for rivalry badges. */
  rivals?: Record<string, RivalRecord>;
  /** Your rating, for the rank badge on your seat (solo games; online seats carry their own). */
  myRating?: number;
  /** Practice: show everyone's cards once you've answered. */
  revealAll?: boolean;
  /** What you've learned about each regular's tells. */
  tellNotes?: TellNotes;
  /** Shown in the table's bottom-right corner (coach mode). */
  corner?: React.ReactNode;
  /** Shown in the bottom-left corner (your hand). */
  cornerLeft?: React.ReactNode;
  /** Online: quick reactions shown beside seats for a few seconds. */
  emotes?: Record<number, string>;
  /** Your turn: buttons on either side of your seat. */
  seatActions?: { left: React.ReactNode; right: React.ReactNode } | null;
}

type TellNotes = Record<string, Record<string, { strong: number; weak: number }>>;

type Corner = 'tl' | 'tr' | 'bl' | 'br';
/** Chat bubbles live in the empty corners around the oval, on the speaker's side, so they never cover cards. */
function cornerFor(p: Pos): Corner {
  // Bottom-left holds your hand and bottom-right the coach, so chat uses the top corners (left one under the street banner).
  return p.left < 50 ? 'tl' : 'tr';
}

/** Position seats around an oval, human at the bottom centre. */
function seatPosition(index: number, count: number, narrow = false) {
  // Phones: the others sit around the top part of the tall oval, leaving the bottom to you,
  // your cards and your Fold / Call buttons.
  if (narrow && index > 0 && count > 2) {
    const from = (62 / 180) * Math.PI, to = (298 / 180) * Math.PI;
    const a = Math.PI / 2 + from + ((index - 1) / (count - 2)) * (to - from);
    return { left: 50 + 45 * Math.cos(a), top: 47 + 42 * Math.sin(a) };
  }
  const angle = Math.PI / 2 + (index / count) * Math.PI * 2;
  return { left: 50 + 45 * Math.cos(angle), top: 50 + 41 * Math.sin(angle) };
}

export function Table({ session, thinking, peekSeat = null, rivals, myRating, revealAll = false, tellNotes, corner, cornerLeft, seatActions, emotes }: Props) {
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
  // Hi-Lo: seats that won only a low half show their low hand, not their (losing) high hand.
  const lowOnly = new Set(
    result?.pots.flatMap((p) => (p.lowWinners ?? []).filter((w) => !result.pots.some((q) => q.winners.includes(w) && shown.get(w)?.hand.description === q.winningHand))) ?? [],
  );
  const showdownLabel = (i: number): string | undefined => {
    const h = shown.get(i);
    if (!h) return undefined;
    if (lowOnly.has(i) && h.low) return h.low.description;
    return narrow ? (variant.lowball ? h.hand.description.split(' (')[0] : CATEGORY_NAMES[h.hand.category]) : h.hand.description;
  };
  // Cards that make the main pot's winning hand, highlighted at showdown.
  const mainWinner = result?.pots[0]?.winners[0];
  const winningCards: Card[] = mainWinner !== undefined ? shown.get(mainWinner)?.hand.cards ?? [] : [];
  const isWinningCard = (c: Card) => winningCards.some((w) => sameCard(w, c));
  const showdown = result?.reason === 'showdown';
  const pot = game.seats.reduce((a, p) => a + p.totalBet, 0);

  // Phones held sideways use the wide oval layout, like a desktop.
  const landscapePhone = typeof window !== 'undefined' && window.innerHeight <= 500 && window.innerWidth > window.innerHeight;
  const narrow = typeof window !== 'undefined' && window.innerWidth < 900 && !landscapePhone;
  // Phones held sideways: the felt is too short for the pot under the board, so it sits to the board's right.
  const bigMode = typeof document !== 'undefined' && document.documentElement.classList.contains('big');
  const stackBoard = narrow && (seats.length >= 5 || (bigMode && seats.length >= 4)) && (typeof window === 'undefined' || window.innerWidth < 600);
  // Where the pot sits. Phones held sideways: the felt is too short for it under the board, so it goes
  // to the board's right. A two-row board on a phone pushes it a little lower.
  Object.assign(POT_POS, landscapePhone ? { left: 79, top: 47 } : stackBoard ? { left: 50, top: 67 } : { left: 50, top: 64 });
  // Measure the space so seats, cards and chips scale down on smaller screens instead of overlapping.
  const wrapRef = useRef<HTMLDivElement>(null);
  const feltRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 1000, h: 560, fw: 800, fh: 400 });
  useEffect(() => {
    const measure = () => {
      const w = wrapRef.current, f = feltRef.current;
      if (!w || !f) return;
      setBox({ w: w.clientWidth, h: w.clientHeight, fw: f.clientWidth, fh: f.clientHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (wrapRef.current) ro.observe(wrapRef.current);
    if (feltRef.current) ro.observe(feltRef.current);
    return () => ro.disconnect();
  }, []);
  // Dealing: each new hand's cards fly out from the dealer button, and new board cards follow.
  // Transforms only, so nothing else on the table moves. Off at Instant speed.
  const dealtFor = useRef<number | null>(null);
  const boardSeen = useRef(0);
  useLayoutEffect(() => {
    const felt = feltRef.current;
    if (!felt || !hand) return;
    const k = animFactor();
    const src = (felt.querySelector('.dealer-btn') ?? felt).getBoundingClientRect();
    const fx = src.left + src.width / 2;
    const fy = src.top + src.height / 2;
    const fly = (el: Element, delay: number) => {
      const he = el as HTMLElement;
      const r = he.getBoundingClientRect();
      const sc = he.offsetWidth ? r.width / he.offsetWidth : 1;
      const dx = (fx - (r.left + r.width / 2)) / sc;
      const dy = (fy - (r.top + r.height / 2)) / sc;
      he.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(0.35) rotate(-12deg)`, opacity: 0 },
          { opacity: 1, offset: 0.25 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 340 * k, delay: delay * k, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' },
      );
    };
    if (dealtFor.current !== hand.number) {
      const first = dealtFor.current === null; // just opened or loaded: don't replay the deal
      dealtFor.current = hand.number;
      boardSeen.current = hand.board.length;
      if (first || k === 0) return;
      const holders = [...felt.querySelectorAll('.seat .seat-cards')].filter((e) => e.children.length);
      holders.forEach((el, i) => [...el.querySelectorAll('.card')].forEach((c, j) => fly(c, (j * holders.length + i) * 55)));
      return;
    }
    if (hand.board.length > boardSeen.current && k > 0) {
      [...felt.querySelectorAll('.board [aria-label]')].slice(boardSeen.current, hand.board.length).forEach((c, i) => fly(c, i * 90));
    }
    boardSeen.current = hand.board.length;
  }, [hand?.number, hand?.board.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nothing may cover a card. After each render, if any label, chip pile, plate or other card
  // touches a card, shrink the other players' seats and the middle of the table a step at a time
  // (down to 60%) until it all fits. Runs before paint, so there is no flicker. Your own seat keeps its size.
  // The size only ever steps down during a hand (it starts over on a new hand, a resize or a
  // change of seats), so it can't bounce between sizes when chips or cards move. Anything still
  // flying (dealt cards, chips) is ignored until it lands, then checked again.
  const fit = useRef({ key: '', v: 1, m: 1 });
  useLayoutEffect(() => {
    const felt = feltRef.current;
    if (!felt) return;
    const set = (v: number) => felt.style.setProperty('--squeeze', String(v));
    const setMe = (v: number) => felt.style.setProperty('--squeeze-me', String(v));
    const key = `${hand?.number ?? '-'}|${Math.round(box.w)}x${Math.round(box.h)}|${seats.join(',')}|${bigMode}|${stackBoard}|${window.innerWidth}`;
    if (fit.current.key !== key) fit.current = { key, v: 1, m: 1 };
    set(fit.current.v);
    setMe(fit.current.m);
    const run = (): void => {
      const anims = (felt.getAnimations?.({ subtree: true }) ?? [])
        // Only things flown by script (dealt cards, chips in flight); CSS pop-ins count as they are.
        .filter((a) => a.playState === 'running' && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().iterations ?? 1));
      const moving = anims.map((a) => (a.effect as KeyframeEffect | null)?.target).filter((t): t is Element => !!t);
      const still = (e: Element) => !moving.some((t) => t.contains(e) || e.contains(t));
      // A seat showing its cards at the very edge of a phone can poke off screen: slide it in.
      // Done before measuring, so a hand at the edge is moved rather than shrinking the whole table.
      const slideIn = () =>
        felt.querySelectorAll<HTMLElement>('.seat').forEach((seat) => {
          seat.style.translate = '';
          const cs = [...seat.querySelectorAll('.card')].filter(still).map((c) => c.getBoundingClientRect()).filter((r) => r.width > 2);
          if (!cs.length) return;
          const over = Math.max(...cs.map((r) => r.right)) - (window.innerWidth - 2);
          const under = 2 - Math.min(...cs.map((r) => r.left));
          if (over > 0) seat.style.translate = `${-Math.ceil(over)}px 0`;
          else if (under > 0) seat.style.translate = `${Math.ceil(under)}px 0`;
        });
      // Cards also may not run under the hand line at the top of a phone's table.
      const info = document.querySelector('.table-info');
      const infoRect = info && info.getBoundingClientRect().width > 2 ? info.getBoundingClientRect() : null;
      const hits = () => {
        const rect = (e: Element) => e.getBoundingClientRect();
        const live = (e: Element) => { const r = rect(e); return r.width > 2 && r.height > 2 && still(e); };
        const cards = [...felt.querySelectorAll('.card')].filter(live);
        const others = [...felt.querySelectorAll('.seat-plate, .seat-status > *, .bet-stack, .pot, .tell-cue, .seat-actions-side > *')].filter(live);
        const group = (e: Element) => e.closest('.seat-down, .seat-cards, .board, .board-row');
        const touch = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
        for (let i = 0; i < cards.length; i++) {
          const ra = rect(cards[i]);
          if (infoRect && touch(ra, infoRect)) return true;
          for (let j = i + 1; j < cards.length; j++) if (group(cards[i]) !== group(cards[j]) && touch(ra, rect(cards[j]))) return true;
          for (const o of others) if (!o.contains(cards[i]) && touch(ra, rect(o))) return true;
        }
        const plates = [...felt.querySelectorAll('.seat-plate')].filter(live).map(rect);
        for (let i = 0; i < plates.length; i++) for (let j = i + 1; j < plates.length; j++) if (touch(plates[i], plates[j])) return true;
        return false;
      };
      // Phones already draw seats small, so they never go below 80% (smaller can't be read).
      const floor = narrow ? 0.8 : 0.6;
      let v = fit.current.v;
      slideIn();
      while (v > floor && hits()) { set((v = Math.round((v - 0.05) * 100) / 100)); slideIn(); }
      // Still touching: your own seat gives a little too (never below 80%).
      let m = fit.current.m;
      while (m > 0.8 && hits()) { setMe((m = Math.round((m - 0.05) * 100) / 100)); slideIn(); }
      fit.current.v = v;
      fit.current.m = m;
      // Check again once everything has landed.
      if (anims.length) Promise.allSettled(anims.map((a) => a.finished)).then(() => { if (fit.current.key === key) run(); });
    };
    run();
  });
  const scale = narrow ? 1 : Math.max(0.6, Math.min(1.4, box.h / 560, box.w / 1050));
  const posOf = new Map<number, Pos>(seats.map((i, k) => [i, seatPosition(k, seats.length, narrow)]));
  const seatPos = (i: number): Pos => posOf.get(i) ?? POT_POS;
  const betPos = (i: number): Pos => {
    const p = seatPos(i);
    // On narrow screens bets sit closer to the player so they don't cover the board.
    // Your own bet goes beside your cards rather than on top of them.
    if (i === HUMAN_SEAT) {
      // Your chips go in the open space toward the middle: between the pot and your cards when
      // there's room, otherwise just right of the pot.
      const { fw, fh } = box;
      const cardsTop = (p.top / 100) * fh - (narrow ? 55 : 70) * scale;
      const potBottom = (POT_POS.top / 100) * fh + 16 * scale;
      if (narrow || cardsTop - potBottom >= 56 * scale) return { left: 50, top: (((cardsTop + potBottom) / 2) / fh) * 100 };
      // Phones: beside your name plate; bigger screens: just right of the pot.
      if (narrow) return { left: 50 + (88 / fw) * 100, top: p.top + 3 };
      return { left: 50 + ((105 * scale) / fw) * 100, top: POT_POS.top };
    }
    if (betFix[i]) return betFix[i];
    const k = narrow ? 0.72 : 0.55;
    return { left: 50 + (p.left - 50) * k, top: 50 + (p.top - 50) * k };
  };
  // Chip piles must never cover a seat, its tags, the cards, the board or the pot. After each
  // render, measure what's on the felt and move any pile that would overlap to a clear spot.
  const [betFix, setBetFix] = useState<Record<number, Pos>>({});
  useLayoutEffect(() => {
    const felt = feltRef.current;
    if (!felt) return;
    const next = placeBets(felt, seats.filter((i) => i !== HUMAN_SEAT && (game.seats[i].betThisStreet ?? 0) > 0 && !!hand && hand.phase !== 'complete'), narrow, scale, betPos(HUMAN_SEAT), (game.seats[HUMAN_SEAT]?.betThisStreet ?? 0) > 0);
    if (JSON.stringify(next) !== JSON.stringify(betFix)) setBetFix(next);
  });
  const fx = useTableEffects(hand, game.seats, seatPos, betPos);
  // Half the width of your cards (or name plate), so the Fold and Call buttons sit just outside them.
  const myCards = game.seats[HUMAN_SEAT]?.holeCards.length ?? 0;
  const humanGap = Math.round(Math.max(narrow ? 62 : 80, (myCards * (narrow ? 38 : 58) + 8) / 2) * scale);

  return (
    <div
      className="table-wrap"
      ref={wrapRef}
      style={narrow ? undefined : ({ '--s': scale, padding: `${Math.round(46 * scale)}px ${Math.round(88 * scale)}px ${Math.round(30 * scale)}px` } as React.CSSProperties)}
    >
      <div className="felt" ref={feltRef}>
        <div className="table-center" style={stackBoard ? { top: '37%' } : undefined}>
          <div className="street-label">{hand ? (hand.phase === 'complete' ? 'Hand over' : hand.phase === 'draw' ? (hand.drawMode === 'pass' ? 'Passing cards' : hand.drawMode === 'discard' ? 'Throwing away' : 'The draw') : streetLabel(hand.street)) : 'Ready'}</div>
          {hasBoard && (() => {
            const slot = (i: number) =>
              hand?.board[i] ? (
                <CardView key={i} card={hand.board[i]} size="lg" highlight={showdown && isWinningCard(hand.board[i])} raised={showdown && isWinningCard(hand.board[i])} dim={showdown && !isWinningCard(hand.board[i])} />
              ) : (
                <EmptyCardSlot key={i} size="lg" />
              );
            // Phones with a full table: the side seats leave too little room for five cards in a row,
            // so the board goes in two rows (flop, then turn and river) at full size instead of shrinking.
            return stackBoard ? (
              <div className="board board-stacked">
                <div className="board-row">{[0, 1, 2].map(slot)}</div>
                <div className="board-row">{[3, 4].map(slot)}</div>
              </div>
            ) : (
              <div className="board">{[0, 1, 2, 3, 4].map(slot)}</div>
            );
          })()}
          {!hasBoard && hand && <div className="no-board">{variant.name}: no shared cards</div>}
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
                handLabel={shown.get(i) ? showdownLabel(i) : i === peek ? peekLabel ?? undefined : undefined}
                manyCards={variant.holeCards > 2 || variant.forcedBets === 'bring-in'}
                open={showdown && shown.has(i)}
                best={showdown ? (lowOnly.has(i) ? shown.get(i)?.low?.cards : undefined) ?? shown.get(i)?.hand.cards : undefined}
                rivals={rivals}
                rating={(game.seats[i].meta as { rating?: number } | undefined)?.rating ?? (i === HUMAN_SEAT && !game.seats.some((p) => p.meta?.online) ? myRating : undefined)}
                tellNotes={tellNotes}
                dealer={!!hand && hand.dealerSeat === i}
                emote={emotes?.[i]}
                emoteSide={pos.left > 55 ? 'left' : 'right'}
              />
              <BetStack amount={(hand && hand.phase !== 'complete') ? seat.betThisStreet : 0} pos={betPos(i)} from={pos} />
            </div>
          );
        })}

        <FlightLayer flights={fx.flights} onDone={fx.onFlightDone} />
        {seatActions && (
          <div className="seat-actions" style={{ left: `${seatPos(HUMAN_SEAT).left}%`, top: `${seatPos(HUMAN_SEAT).top}%`, '--gap': `${humanGap}px` } as React.CSSProperties}>
            <div className="seat-actions-side seat-actions-left">{seatActions.left}</div>
            <div className="seat-actions-side seat-actions-right">{seatActions.right}</div>
          </div>
        )}

      </div>
      {hand && !result && hand.streetIndex > 0 && (
        // The banner lives in its own clipped layer, so while it grows in it can never push the page or table around.
        <div className="splash-layer">
          <StreetSplash key={`${hand.number}-${hand.street}`} session={session} center={!hasBoard} />
        </div>
      )}
      {cornerLeft && <div className="table-corner-bl">{cornerLeft}</div>}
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
  /** Showdown: the five cards this seat played. */
  best?: Card[];
  /** Omaha and other games with more than two hole cards: fan them out. */
  manyCards?: boolean;
  dealer?: boolean;
  /** Showdown: spread shown cards out so they're easy to read. */
  open?: boolean;
  /** People only: their rating, shown as a rank badge. */
  rating?: number;
  rivals?: Record<string, RivalRecord>;
  tellNotes?: TellNotes;
  emote?: string;
  emoteSide?: 'left' | 'right';
}

/** A bot's face and description: the regular's own look, or its personality's for older saves. */
export function botLook(meta: BotMeta | undefined): { avatar: string; title: string } {
  if (!meta) return { avatar: '🙂', title: 'You' };
  // Online: another person at the table.
  if (meta.online) return meta.connected === false ? { avatar: '💤', title: 'A friend (connection lost; the game checks or folds for them)' } : { avatar: '🧑', title: 'A friend playing online' };
  const pers = getPersonality(meta.personalityId);
  const c = getCharacter(meta.castId);
  if (!c) return { avatar: pers.avatar, title: `${pers.name}: ${pers.style}` };
  return { avatar: c.avatar, title: `${c.name} "${c.nickname}" (${pers.name}: ${pers.style}). ${c.bio}` };
}

function SeatView({ seat, index, style, session, thinking, showCards, winner, handLabel, best, manyCards, open, dealer, rivals, rating, tellNotes, emote, emoteSide = 'right' }: SeatProps) {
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
  const inBest = (c: Card) => !!best?.some((b) => sameCard(b, c));
  const out = seat.status === 'out';
  const toAct = hand?.toAct === index;
  const net = hand?.phase === 'complete' ? hand.result?.netChange[index] ?? 0 : 0;
  // What this seat took from the pot(s), from the award lines (a split pot counts their share).
  const collected = hand?.phase === 'complete'
    ? hand.events.reduce((sum, e) => {
        if (e.kind !== 'award' || !e.seats.includes(index)) return sum;
        if (e.low && e.high) {
          const hiAmt = e.amount - e.low.amount;
          return sum + (e.high.includes(index) ? Math.floor(hiAmt / e.high.length) : 0) + (e.low.seats.includes(index) ? Math.floor(e.low.amount / e.low.seats.length) : 0);
        }
        return sum + Math.floor(e.amount / e.seats.length);
      }, 0)
    : 0;
  // Online tables mix people and bots: say plainly which is which.
  const onlineTable = session.game.seats.some((p) => p.meta?.online);
  const person = onlineTable && seat.isHuman;
  const cls = [
    'seat',
    person ? 'seat-person' : '',
    index === HUMAN_SEAT ? 'seat-human' : '',
    folded ? 'seat-folded' : '',
    out ? 'seat-out' : '',
    toAct ? 'seat-active' : '',
    winner ? 'seat-winner' : '',
    // Side seats: a long shown hand grows toward the middle of the table, never off the screen.
    parseFloat(String(style.left)) > 70 ? 'seat-at-right' : parseFloat(String(style.left)) < 30 ? 'seat-at-left' : '',
  ].join(' ');

  return (
    <div className={cls} style={style} data-seat={index}>
      <div className={`seat-cards ${manyCards ? 'seat-cards-many' : ''} ${open ? 'seat-cards-open' : ''}`}>
        {!out && !folded && seat.holeCards.length > 0
          ? (() => {
              const card = (c: Card, j: number) => (
                <CardView
                  key={j}
                  card={c}
                  faceDown={!showCards && !seat.faceUp?.[j]}
                  size={index === HUMAN_SEAT || (open && seat.holeCards.length <= 4) ? 'md' : 'sm'}
                  highlight={winner && inBest(c)}
                  raised={winner && inBest(c)}
                  dim={!!best && !inBest(c)}
                  private={index === HUMAN_SEAT && seat.faceUp !== undefined && !seat.faceUp[j]}
                />
              );
              // Stud: other players' face-up cards sit side by side, never overlapped; their
              // hidden cards stack up tight beside them.
              // Once the cards are shown they are all face up, so they lie side by side like any shown hand.
              if (seat.faceUp && index !== HUMAN_SEAT && !showCards) {
                const idx = seat.holeCards.map((_, j) => j);
                const down = idx.filter((j) => !seat.faceUp![j]);
                const up = idx.filter((j) => seat.faceUp![j]);
                return (
                  <>
                    <span className="seat-down">{down.map((j) => card(seat.holeCards[j], j))}</span>
                    <span className="seat-up">{up.map((j) => card(seat.holeCards[j], j))}</span>
                  </>
                );
              }
              return seat.holeCards.map(card);
            })()
          : null}
      </div>
      <div className="seat-plate">
        {winner && hand?.phase === 'complete' && (
          // Flashes over the winner's name plate (never over cards), then fades. It shows what they
          // took from the pot; the badge underneath shows their profit.
          <div key={`wins-${hand.number}`} className="wins-flash" aria-hidden>
            WINS{collected > 0 ? ` ${money(collected)}` : ''}
          </div>
        )}
        {dealer && <span className="dealer-btn" title="Dealer button">D</span>}
        {emote && <span key={emote} className={`emote-bubble emote-${emoteSide} ${[...emote].length <= 2 ? 'emote-big' : ''}`}>{emote}</span>}
        <div className="seat-avatar" title={look.title}>
          {look.avatar}
        </div>
        <div className="seat-info">
          <div className="seat-name">
            {seat.name}
            {rivalry && <span className="rival-badge" title={`${rivalry.label}: ${rivalry.detail}`}>{rivalry.icon}</span>}
            {rating !== undefined && (() => {
              const r = rankOf(rating);
              return <span className="rank-tag" title={`${r.title}: rated ${Math.round(rating).toLocaleString()}`}>{r.icon}<span className="rank-name"> {r.title}</span></span>;
            })()}
            {onlineTable && !seat.isHuman && <span className="bot-tag" title="A bot, played by the game">🤖 BOT</span>}
            {onlineTable && !!meta?.owner && <span className="owner-tag" title="Room owner: picks the game and table settings">{index === HUMAN_SEAT ? '👑' : '👑 OWNER'}</span>}
            {meta?.difficulty && <span className={`diff diff-${meta.difficulty}`}>{meta.difficulty[0].toUpperCase()}</span>}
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
        {handLabel && <span className={`badge ${winner ? 'badge-win' : 'badge-hand'}`}>{winner && open ? '🏆 ' : ''}{handLabel}</span>}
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
  const me = session.game.seats[HUMAN_SEAT];
  const you =
    ev && ev.kind === 'street' && me && me.status !== 'folded' && me.status !== 'out'
      ? whatChangedForYou(me.holeCards, ev.board, ev.newCards.length, session.game.config.variantId, wildRuleFor(session.game.config, h))
      : null;
  // The banner is a frill: it sits in the top-left corner and shrinks, then hides, rather than touch anything.
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const wrap = el?.closest('.table-wrap');
    if (!el || !wrap) return;
    const check = () => {
      const blocks = [...wrap.querySelectorAll('.seat, .board, .table-center, .pot, .bet-stack, .chat-corner, .seat-actions-side > *, .table-corner-bl, .table-corner-br'), ...document.querySelectorAll('.table-info, .replay-flag')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width && r.height);
      // Layout size and place, untouched by the current scale.
      const parent = (el.offsetParent as HTMLElement | null)?.getBoundingClientRect();
      if (!parent) return;
      const w0 = el.offsetWidth, h0 = el.offsetHeight;
      const left0 = parent.left + el.offsetLeft, top0 = parent.top + el.offsetTop;
      const fromRight = parseFloat(getComputedStyle(el).transformOrigin) > w0 / 2;
      for (const s of [1, 0.85, 0.7, 0.58]) {
        const left = fromRight ? left0 + w0 * (1 - s) : left0;
        const r = { left, top: top0, right: left + w0 * s, bottom: top0 + h0 * s };
        if (!blocks.some((b) => b.left < r.right + 4 && b.right > r.left - 4 && b.top < r.bottom + 4 && b.bottom > r.top - 4)) return setFit(s);
      }
      setFit(0);
    };
    check();
    const t = setInterval(check, 400);
    return () => clearInterval(t);
  }, []);
  return (
    <div ref={ref} className={`street-splash ${center ? 'splash-center' : ''}`} style={{ '--fit': fit ?? 1, visibility: fit === 0 ? 'hidden' : undefined, opacity: fit === null ? 0 : undefined } as React.CSSProperties}>
      <div className="splash-head">{streetSplash(h.street, h.number)}</div>
      {texture && <div className="splash-sub">{texture}</div>}
      {you && <div className="splash-sub splash-you">{you}</div>}
    </div>
  );
}

/** What a folded-to winner was holding, and whether it was a bluff. */
function peekDescription(session: GameSession, seat: number): string {
  const g = session.game;
  const h = g.hand!;
  const r = readHand(g.seats[seat].holeCards, h.board, g.config.variantId, false, wildRuleFor(g.config, h));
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

type Box = { l: number; t: number; r: number; b: number };
const hits = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/**
 * Where each bot's chip pile goes: the first spot (toward the middle first, then beside the seat,
 * then further out) that stays on the felt and clears every seat, tag, card, the board, the pot,
 * your Fold/Call buttons and the other piles.
 */
function placeBets(felt: HTMLElement, betting: number[], narrow: boolean, scale: number, humanBet: Pos, humanBetting: boolean): Record<number, Pos> {
  const fr = felt.getBoundingClientRect();
  const fw = felt.clientWidth, fh = felt.clientHeight;
  if (!fw || !fh) return {};
  // getBoundingClientRect includes the rail border; positions are measured inside it.
  const ox = fr.left + (fr.width - fw) / 2, oy = fr.top + (fr.height - fh) / 2;
  const rel = (e: Element): Box => {
    const r = e.getBoundingClientRect();
    return { l: r.left - ox, t: r.top - oy, r: r.right - ox, b: r.bottom - oy };
  };
  const pad = 4;
  const obstacles: Box[] = [...felt.querySelectorAll('.seat, .seat-status > *, .table-center, .street-label, .board, .pot, .seat-actions-side > *')]
    .map(rel)
    .filter((b) => b.r > b.l && b.b > b.t)
    .map((b) => ({ l: b.l - pad, t: b.t - pad, r: b.r + pad, b: b.b + pad }));
  const W = (narrow ? 46 : 64) * scale, H = (narrow ? 42 : 56) * scale;
  const boxAt = (x: number, y: number): Box => ({ l: x - W / 2, t: y - H / 2, r: x + W / 2, b: y + H / 2 });
  const placed: Box[] = humanBetting ? [boxAt((humanBet.left / 100) * fw, (humanBet.top / 100) * fh)] : [];
  // Inside the oval (with a little margin from the rail).
  const onFelt = (b: Box) =>
    [[b.l, b.t], [b.r, b.t], [b.l, b.b], [b.r, b.b]].every(([x, y]) => ((x - fw / 2) / (fw / 2 - 4)) ** 2 + ((y - fh / 2) / (fh / 2 - 4)) ** 2 <= 1);
  const out: Record<number, Pos> = {};
  for (const i of betting) {
    const el = felt.querySelector(`.seat[data-seat="${i}"]`);
    if (!el) continue;
    const s = rel(el);
    const cx = (s.l + s.r) / 2, cy = (s.t + s.b) / 2;
    const mx = fw / 2, my = fh / 2;
    const toMiddle = cx <= mx ? 1 : -1;
    const along = (k: number): [number, number] => [mx + (cx - mx) * k, my + (cy - my) * k];
    const beside = (side: number): [number, number] => [side > 0 ? s.r + W / 2 + 6 : s.l - W / 2 - 6, cy];
    const cands: [number, number][] = [
      along(narrow ? 0.72 : 0.55),
      along(narrow ? 0.62 : 0.45),
      along(narrow ? 0.8 : 0.65),
      beside(toMiddle),
      [cx, s.b + H / 2 + 6],
      along(0.35),
      along(0.85),
      beside(-toMiddle),
      [cx, s.t - H / 2 - 6],
    ];
    // Also try sliding sideways from the first choices.
    for (const [x, y] of cands.slice(0, 3)) for (const dx of [W, -W, 2 * W, -2 * W]) cands.push([x + dx, y]);
    // Then any clear spot on the felt, nearest to the seat first.
    const grid: [number, number][] = [];
    for (let gx = W / 2; gx < fw; gx += W / 3) for (let gy = H / 2; gy < fh; gy += H / 3) grid.push([gx, gy]);
    grid.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    const near = grid.filter(([gx, gy]) => Math.hypot(gx - cx, gy - cy) < Math.max(fw, fh) * 0.45);
    const overlap = (b: Box) =>
      [...obstacles, ...placed].reduce((n, o) => n + Math.max(0, Math.min(b.r, o.r) - Math.max(b.l, o.l)) * Math.max(0, Math.min(b.b, o.b) - Math.max(b.t, o.t)), 0);
    const all = [...cands, ...near];
    const ok = all.find(([x, y]) => {
      const b = boxAt(x, y);
      return onFelt(b) && overlap(b) === 0;
    });
    // Nowhere fully clear (a very crowded small screen): the spot that covers the least.
    const [x, y] = ok ?? all.filter(([x, y]) => onFelt(boxAt(x, y))).reduce((best, c) => (overlap(boxAt(c[0], c[1])) < overlap(boxAt(best[0], best[1])) ? c : best), cands[0]);
    placed.push(boxAt(x, y));
    out[i] = { left: Math.round((x / fw) * 1000) / 10, top: Math.round((y / fh) * 1000) / 10 };
  }
  return out;
}
