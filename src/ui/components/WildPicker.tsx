import type { ReactNode } from 'react';
import { getVariant, getWildOption, WILD_OPTIONS, WildId, wildAllowed } from '../../engine';

/** One short line under each choice. */
const WILD_BLURB: Record<WildId, string> = {
  none: 'Regular poker, no wilds.',
  deuces: 'All four 2s are wild.',
  joker: 'A joker joins the deck: an ace, or fills a straight or flush.',
  'one-eyed-jacks': 'J♠ and J♥ are wild.',
  'follow-queen': 'Stud only. Queens wild, plus the card after a face-up queen.',
};

/** Choose the wild cards: deuces, the joker (bug), one-eyed jacks or Follow the Queen. */
export function WildPicker({ value, variantId, games, onChange, help }: { value: WildId | undefined; variantId: string; games?: string[]; onChange: (w: WildId) => void; help?: ReactNode }) {
  const played = games ?? [variantId];
  const usable = (id: WildId) => played.some((g) => wildAllowed(id, g));
  const cur = value ?? 'none';
  const opt = getWildOption(cur);
  const fits = wildAllowed(cur, variantId);
  return (
    <div className="field">
      <span className="field-head">
        {help ? (
          <span>
            Wild cards: <span className="next-pick">{opt.name}</span>
          </span>
        ) : (
          'Wild cards'
        )}
        {help}
      </span>
      <div className="game-grid option-grid">
        {WILD_OPTIONS.map((w) => (
          <button
            type="button"
            key={w.id}
            className={`game-pick ${cur === w.id ? 'on' : ''}`}
            disabled={!usable(w.id)}
            title={usable(w.id) ? undefined : `Only for ${w.games.map((g) => getVariant(g).name).join(', ')}`}
            onClick={() => onChange(w.id)}
          >
            <strong>{w.name}</strong>
            <small className="game-blurb">{usable(w.id) ? WILD_BLURB[w.id] : `Only for ${w.games.map((g) => getVariant(g).name).join(', ')}.`}</small>
          </button>
        ))}
      </div>
      {!fits && (
        <small className="muted">
          Not used in {getVariant(variantId).name}: it only applies to {opt.games.map((g) => getVariant(g).name).join(', ')}.
        </small>
      )}
    </div>
  );
}
