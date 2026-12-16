import { useEffect, useRef } from 'react';

// Every open window registers here; Escape closes only the newest one, so a window
// opened on top of another (Rules over Settings, a confirm over Stats) closes first.
const stack: { current: () => void }[] = [];
let listening = false;
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !stack.length) return;
  e.preventDefault();
  e.stopPropagation();
  stack[stack.length - 1].current();
}

/** Closes a window when Escape is pressed. Pass active=false while the window is closed. */
export function useEscape(onClose: () => void, active = true) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!active) return;
    if (!listening) {
      window.addEventListener('keydown', onKey);
      listening = true;
    }
    const entry = close;
    stack.push(entry);
    return () => {
      const i = stack.lastIndexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
}
