import { useEffect, useState } from 'react';
import { useEscape } from './useEscape';

/** Asks the AI coach once and shows the answer (or why it couldn't). */
export function AiCoachDialog({ title, ask, onClose }: { title: string; ask: () => Promise<string | null>; onClose: () => void }) {
  const [text, setText] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void ask().then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEscape(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>🤖 {title}</h3>
          <button className="btn btn-small" onClick={onClose}>✕</button>
        </div>
        {text === undefined ? (
          <p className="muted">The coach is thinking… (this can take a little while)</p>
        ) : text === null ? (
          <p className="muted">
            The AI coach couldn't answer. Check ⚙ Settings → Bot table talk: it needs Claude Code on this PC (with "npm run dev") or an API key.
          </p>
        ) : (
          <div className="ai-coach-text">
            {text.split('\n').filter((l) => l.trim()).map((l, i) => (
              <p key={i}>{l.replace(/^\s*[-*•]\s*/, '• ').replace(/\*\*(.+?)\*\*/g, '$1')}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
