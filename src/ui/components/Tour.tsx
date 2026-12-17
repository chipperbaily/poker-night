import { useLayoutEffect, useRef, useState } from 'react';
import { useEscape } from './useEscape';

/** A short first-visit tour: a spotlight on each part of the screen with one line about it. */
type Step = { sel?: string[]; title: string; text: string };
/**
 * The steps for the kind of table you're at. Ranked tables have no coach or
 * undo, so the tour doesn't promise them there.
 */
function stepsFor(ranked: boolean, online: boolean): Step[] {
  return [
    { title: "Welcome to Chipper's Poker Night", text: online ? 'An online room: friends play against each other, and bots fill the empty seats. This takes 20 seconds.' : ranked ? 'A ranked table: you against bots picked for your tier. Every hand counts toward your week. This takes 20 seconds.' : 'You against the bots. Each one has its own style, and they learn how you play. This takes 20 seconds.' },
    { sel: ['[data-seat="0"]'], title: 'This is you', text: 'On your turn, Fold is on your left and Check or Call on your right.' },
    { sel: ['.dock .action-bar', '.dock'], title: 'Bet and raise', text: ranked ? 'Raise lives in this panel, with quick sizes and a slider.' : 'Raise lives in this panel, with quick sizes and a slider. All-ins and big bets can be undone for a couple of seconds.' },
    ranked
      ? { sel: ['.ranked-badge'], title: 'Ranked', text: 'Ranked plays like a real table: no coach, hints or undo. Your tier and skill rating are here; see the board under 🏆 Ranked on the home screen.' }
      : { sel: ['.coach-toggle'], title: 'Coach and Real table', text: 'The coach shows your chances and a suggested play. Real turns every hint off for a true table feel.' },
    { sel: ['.side-panel'], title: 'Hand log, history and chat', text: ranked ? 'Follow each hand, replay old ones, and read the table talk.' : 'Follow each hand, replay old ones with coach tips, and read the table talk.' },
    online
      ? { sel: ['.topbar > button:first-child'], title: 'The room', text: '☰ opens the room: invite friends, see who is here, or leave. This tour is under ?.' }
      : { sel: ['.topbar > button:first-child'], title: 'Home and back', text: '☰ jumps to the home screen and back to your game. Your game saves itself after every hand. Save slots and Switch games are in ⚙ Settings, and this tour is under ?.' },
  ];
}

export function Tour({ onDone, ranked = false, online = false }: { onDone: () => void; ranked?: boolean; online?: boolean }) {
  const STEPS = stepsFor(ranked, online);
  const [i, setI] = useState(0);
  useEscape(onDone);
  const [box, setBox] = useState<DOMRect | null>(null);
  const step = STEPS[i];
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardH, setCardH] = useState(190);
  useLayoutEffect(() => {
    const find = () => {
      const el = step.sel?.map((q) => document.querySelector(q)).find((e) => e && e.getBoundingClientRect().width > 0);
      const r = el?.getBoundingClientRect();
      setBox(r && r.width && r.height ? r : null);
    };
    find();
    window.addEventListener('resize', find);
    return () => window.removeEventListener('resize', find);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const h = cardRef.current?.offsetHeight;
    if (h && Math.abs(h - cardH) > 2) setCardH(h);
  });
  const last = i === STEPS.length - 1;
  const next = () => (last ? onDone() : setI(i + 1));
  const cardStyle = placeCard(box, cardH);
  return (
    <div className="tour" role="dialog" aria-label="Quick tour">
      {box ? (
        <div className="tour-spot" style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12 }} />
      ) : (
        <div className="tour-dim" />
      )}
      <div className="tour-card" ref={cardRef} style={cardStyle}>
        <div className="tour-title">{step.title}</div>
        <div className="tour-text">{step.text}</div>
        <div className="tour-foot">
          <span className="muted">
            {i + 1} / {STEPS.length}
          </span>
          <button className="btn btn-small" onClick={onDone}>
            Skip
          </button>
          <button className="btn btn-small btn-raise" onClick={next} autoFocus>
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Where the tour card goes: below, above, left or right of the spotlight, whichever fits on
 * screen first without covering the spotlight, your cards or your Fold and Call buttons.
 */
function placeCard(box: DOMRect | null, h: number): React.CSSProperties {
  const W = Math.min(320, window.innerWidth - 16);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const m = 8;
  const rects = (q: string) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 2);
  // Never your cards, seat or buttons; and if at all possible, nobody's cards.
  const must = [...rects('[data-seat="0"] .card, [data-seat="0"] .seat-plate, .seat-actions-side > *'), ...(box ? [box] : [])];
  const nice = [...must, ...rects('.felt .card')];
  const clash = (list: DOMRect[], x: number, y: number) => list.some((r) => x < r.right + 6 && x + W > r.left - 6 && y < r.bottom + 6 && y + h > r.top - 6);
  const fits = (x: number, y: number) => x >= m && y >= m && x + W <= vw - m && y + h <= vh - m;
  const clampX = (x: number) => Math.max(m, Math.min(vw - W - m, x));
  const clampY = (y: number) => Math.max(m, Math.min(vh - h - m, y));
  const spots: [number, number][] = box
    ? [
        [clampX(box.left + box.width / 2 - W / 2), box.bottom + 12],
        [clampX(box.left + box.width / 2 - W / 2), box.top - 12 - h],
        [box.left - 12 - W, clampY(box.top + box.height / 2 - h / 2)],
        [box.right + 12, clampY(box.top + box.height / 2 - h / 2)],
        [box.left - 12 - W, clampY(box.top)],
        [box.right + 12, clampY(box.top)],
      ]
    : [
        [clampX(vw / 2 - W / 2), clampY(vh * 0.18)],
        [clampX(vw / 2 - W / 2), clampY(vh / 2 - h / 2)],
        [m, m + 52],
        [vw - W - m, m + 52],
      ];
  // A whole grid of spots as a last resort, so the card never sits on your cards.
  for (let y = m + 52; y + h <= vh - m; y += 40) for (let x = m; x + W <= vw - m; x += 60) spots.push([x, y]);
  const pick = spots.find(([x, y]) => fits(x, y) && !clash(nice, x, y)) ?? spots.find(([x, y]) => fits(x, y) && !clash(must, x, y)) ?? spots.find(([x, y]) => fits(x, y)) ?? [clampX(vw / 2 - W / 2), clampY(vh / 2 - h / 2)];
  return { left: pick[0], top: pick[1], width: W };
}
