import { useLayoutEffect, useState } from 'react';
import { useEscape } from './useEscape';

/** A short first-visit tour: a spotlight on each part of the screen with one line about it. */
const STEPS: { sel?: string; title: string; text: string }[] = [
  { title: "Welcome to Chipper's Poker Night", text: 'You against the bots. Each one has its own style, and they learn how you play. This takes 20 seconds.' },
  { sel: '[data-seat="0"]', title: 'This is you', text: 'On your turn, Fold is on your left and Check or Call on your right.' },
  { sel: '.dock', title: 'Bet and raise', text: 'Raise sits right under your seat, with quick sizes and a slider. All-ins and big bets can be undone for a couple of seconds.' },
  { sel: '.coach-toggle', title: 'Coach and Real table', text: 'The coach shows your chances and a suggested play. Real turns every hint off for a true table feel.' },
  { sel: '.side-panel', title: 'Hand log, history and chat', text: 'Follow each hand, replay old ones with coach tips, and read the table talk.' },
  { sel: '.topbar > button:first-child', title: 'Home and back', text: '☰ jumps to the home screen and back to your game. Your game saves itself after every hand. Save slots and Switch games are in ⚙ Settings, and this tour is under ?.' },
];

export function Tour({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  useEscape(onDone);
  const [box, setBox] = useState<DOMRect | null>(null);
  const step = STEPS[i];
  useLayoutEffect(() => {
    const find = () => {
      const el = step.sel ? document.querySelector(step.sel) : null;
      const r = el?.getBoundingClientRect();
      setBox(r && r.width && r.height ? r : null);
    };
    find();
    window.addEventListener('resize', find);
    return () => window.removeEventListener('resize', find);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = i === STEPS.length - 1;
  const next = () => (last ? onDone() : setI(i + 1));
  // The card goes below the spotlight when there's room, otherwise above it.
  const below = box ? box.bottom + 190 < window.innerHeight : true;
  const cardStyle: React.CSSProperties = box
    ? {
        left: Math.max(8, Math.min(window.innerWidth - 328, box.left + box.width / 2 - 160)),
        ...(below ? { top: box.bottom + 12 } : { bottom: window.innerHeight - box.top + 12 }),
      }
    : { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' };
  return (
    <div className="tour" role="dialog" aria-label="Quick tour">
      {box ? (
        <div className="tour-spot" style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12 }} />
      ) : (
        <div className="tour-dim" />
      )}
      <div className="tour-card" style={cardStyle}>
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
