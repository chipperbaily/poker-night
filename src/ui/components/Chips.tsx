/**
 * Chip graphics and table animations: bet stacks, chips flying to the pot
 * and to winners, and pot growth pops. Purely visual:
 * it reads the engine's event log and never changes game state.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GameEvent, HandState, Seat } from '../../engine';
import { money } from '../describe';
import { animFactor } from '../motion';

export interface Pos {
  left: number; // percent of the felt
  top: number;
}

export const POT_POS: Pos = { left: 50, top: 64 };

const DENOMS = [
  { v: 1000, cls: 'chip-1000' },
  { v: 500, cls: 'chip-500' },
  { v: 100, cls: 'chip-100' },
  { v: 25, cls: 'chip-25' },
  { v: 5, cls: 'chip-5' },
  { v: 1, cls: 'chip-1' },
];

/** Break an amount into chip colours, biggest first, at most `max` chips. */
function chipsFor(amount: number, max: number): string[] {
  const out: string[] = [];
  let rest = amount;
  for (const d of DENOMS) {
    while (rest >= d.v && out.length < max) {
      out.push(d.cls);
      rest -= d.v;
    }
  }
  return out;
}

/** A small stack (or a few stacks for big amounts) of chips. */
export function ChipStack({ amount, max = 8, columns = 1 }: { amount: number; max?: number; columns?: number }) {
  if (amount <= 0) return null;
  const chips = chipsFor(amount, max * columns);
  const cols: string[][] = Array.from({ length: columns }, () => []);
  chips.forEach((c, i) => cols[Math.min(columns - 1, Math.floor(i / max))].push(c));
  return (
    <div className="chip-stacks">
      {cols
        .filter((c) => c.length)
        .map((col, ci) => (
          <div key={ci} className="chip-stack" style={{ height: `calc(var(--chip-h) + ${col.length - 1} * var(--chip-step))` }}>
            {col.map((cls, i) => (
              <span key={i} className={`chip ${cls}`} style={{ bottom: `calc(${i} * var(--chip-step))` }} />
            ))}
          </div>
        ))}
    </div>
  );
}

/** A player's bet in front of them. Slides out from the player whenever it grows. */
export function BetStack({ amount, pos, from }: { amount: number; pos: Pos; from: Pos }) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef(0);
  useLayoutEffect(() => {
    if (amount > prev.current && ref.current && animFactor() > 0) {
      ref.current.animate(
        [
          { left: `${from.left}%`, top: `${from.top}%`, opacity: 0.3 },
          { left: `${pos.left}%`, top: `${pos.top}%`, opacity: 1 },
        ],
        { duration: 380 * animFactor(), easing: 'cubic-bezier(.2,.7,.3,1)' },
      );
    }
    prev.current = amount;
  }, [amount, pos.left, pos.top, from.left, from.top]);
  if (amount <= 0) return null;
  return (
    <div ref={ref} className="bet-stack" style={{ left: `${pos.left}%`, top: `${pos.top}%` }}>
      <ChipStack amount={amount} max={6} />
      <span className="bet-amount">{money(amount)}</span>
    </div>
  );
}

interface Flight {
  id: number;
  from: Pos;
  to: Pos;
  amount: number;
  delay: number;
}

function FlyingChips({ f, onDone }: { f: Flight; onDone: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const a = ref.current?.animate(
      [
        { left: `${f.from.left}%`, top: `${f.from.top}%`, opacity: 1 },
        { left: `${f.to.left}%`, top: `${f.to.top}%`, opacity: 1, offset: 0.9 },
        { left: `${f.to.left}%`, top: `${f.to.top}%`, opacity: 0 },
      ],
      { duration: 520 * animFactor(), delay: f.delay * animFactor(), easing: 'ease-in-out', fill: 'both' },
    );
    if (!a) return;
    a.onfinish = () => onDone(f.id);
    return () => a.cancel();
  }, [f, onDone]);
  return (
    <div ref={ref} className="flight">
      <ChipStack amount={f.amount} max={5} />
    </div>
  );
}

/**
 * Watches the hand's event log and plays animations for new events:
 * chips gathering into the pot at the end of a
 * street, and the pot sliding to the winner.
 */
export function useTableEffects(hand: HandState | null, seats: Seat[], seatPos: (seat: number) => Pos, betPos: (seat: number) => Pos) {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [potShown, setPotShown] = useState(0);
  const seen = useRef<{ hand: number; count: number } | null>(null);
  const running = useRef<number[]>([]);
  const nextId = useRef(1);

  const collectedPot = hand ? seats.reduce((a, p) => a + p.totalBet - p.betThisStreet, 0) : 0;

  useEffect(() => {
    if (!hand) return;
    // First look at this hand (e.g. after loading a save): don't replay old events.
    if (!seen.current || seen.current.hand !== hand.number) {
      const fresh = !seen.current || hand.events.length <= 4;
      seen.current = { hand: hand.number, count: fresh ? 0 : hand.events.length };
      running.current = fresh ? seats.map(() => 0) : seats.map((p) => p.betThisStreet);
      if (!fresh) {
        setPotShown(collectedPot);
        return;
      }
    }
    const events = hand.events.slice(seen.current.count);
    seen.current.count = hand.events.length;
    if (!events.length) return;

    const newFlights: Flight[] = [];
    let t = 0; // delay for gathered animations within this batch
    let potAfter: number | null = null;
    const bets = running.current;
    const gather = () => {
      let any = false;
      bets.forEach((b, i) => {
        if (b > 0) {
          newFlights.push({ id: nextId.current++, from: betPos(i), to: POT_POS, amount: b, delay: t });
          any = true;
        }
      });
      bets.fill(0);
      if (any) t += 450;
    };

    for (const e of events as GameEvent[]) {
      switch (e.kind) {
        case 'blind':
          if (e.blind !== 'ante') bets[e.seat] = (bets[e.seat] ?? 0) + e.amount;
          break;
        case 'action': {
          bets[e.seat] = e.toTotal;
          break;
        }
        case 'uncalled':
          bets[e.seat] = Math.max(0, (bets[e.seat] ?? 0) - e.amount);
          newFlights.push({ id: nextId.current++, from: betPos(e.seat), to: seatPos(e.seat), amount: e.amount, delay: t });
          break;
        case 'street':
          gather();
          potAfter = hand.events
            .slice(0, hand.events.indexOf(e))
            .reduce((a, x) => a + (x.kind === 'blind' || x.kind === 'action' ? x.amount : x.kind === 'uncalled' ? -x.amount : 0), 0);
          break;
        case 'award':
          gather();
          t += 250;
          e.seats.forEach((s) =>
            // The pot lands on the winner's chip spot, never on their cards.
            newFlights.push({ id: nextId.current++, from: POT_POS, to: betPos(s), amount: Math.floor(e.amount / e.seats.length), delay: t }),
          );
          potAfter = 0;
          break;
        default:
          break;
      }
    }

    const k = animFactor();
    // Instant speed: no flying chips at all, the pot just updates.
    if (k === 0) {
      setPotShown(potAfter ?? collectedPot);
      return;
    }
    if (newFlights.length) setFlights((f) => [...f, ...newFlights]);
    // The pot in the middle grows when the flying chips land.
    const target = potAfter ?? collectedPot;
    if (target > 0 && newFlights.some((f) => f.to === POT_POS)) {
      setTimeout(() => setPotShown(target), (Math.max(0, t - 450) + 480) * k);
    } else if (potAfter === 0) {
      // Award: keep the pot visible until it has slid to the winner.
      setTimeout(() => setPotShown(0), (t + 450) * k);
    } else {
      setPotShown(collectedPot);
    }
  }, [hand?.number, hand?.events.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = useRef((id: number) => setFlights((f) => f.filter((x) => x.id !== id))).current;
  return { flights, potShown, onFlightDone: done };
}

export function FlightLayer({ flights, onDone }: { flights: Flight[]; onDone: (id: number) => void }) {
  return (
    <>
      {flights.map((f) => (
        <FlyingChips key={f.id} f={f} onDone={onDone} />
      ))}
    </>
  );
}

/** Pot total with a "+$X" pop each time it grows. */
export function PotCounter({ total }: { total: number }) {
  const prev = useRef(total);
  const [pops, setPops] = useState<{ id: number; amount: number }[]>([]);
  const id = useRef(0);
  useEffect(() => {
    const diff = total - prev.current;
    prev.current = total;
    if (diff > 0) {
      const p = { id: ++id.current, amount: diff };
      setPops((x) => [...x, p]);
      setTimeout(() => setPops((x) => x.filter((y) => y.id !== p.id)), 1300);
    }
  }, [total]);
  return (
    <span className="pot-counter">
      Pot <strong key={total} className="pot-total">{money(total)}</strong>
      {pops.map((p) => (
        <span key={p.id} className="pot-pop">+{money(p.amount)}</span>
      ))}
    </span>
  );
}
