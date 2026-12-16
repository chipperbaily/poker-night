import { ReactNode, useState } from 'react';

/** The fold-out "Fun variations" group: newer home-game twists, kept apart from the classic games.
 *  Starts open when the picked game is one of them, so the choice is never hidden. */
export function FunFold({ count, startOpen, children }: { count: number; startOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!!startOpen);
  return (
    <div className={`fun-fold ${open ? 'open' : ''}`}>
      <button type="button" className="fun-fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span aria-hidden>{open ? '▾' : '▸'}</span> 🎉 Fun variations <span className="muted">({count} extras)</span>
      </button>
      {open && <div className="fun-fold-body">{children}</div>}
    </div>
  );
}
