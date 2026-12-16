import { getVariant, getWildOption, WILD_OPTIONS, WildId, wildAllowed } from '../../engine';

/** Choose the wild cards: deuces, the joker (bug), one-eyed jacks or Follow the Queen. */
export function WildPicker({ value, variantId, onChange }: { value: WildId | undefined; variantId: string; onChange: (w: WildId) => void }) {
  const cur = value ?? 'none';
  const opt = getWildOption(cur);
  const fits = wildAllowed(cur, variantId);
  return (
    <div className="field">
      <span>Wild cards</span>
      <div className="choice">
        {WILD_OPTIONS.map((w) => (
          <button type="button" key={w.id} className={cur === w.id ? 'on' : ''} onClick={() => onChange(w.id)}>
            {w.name}
          </button>
        ))}
      </div>
      <small className="muted">
        {cur === 'none'
          ? 'Wild cards can stand for any card, and five of a kind becomes the best hand.'
          : `${opt.rules[0]}${fits ? '' : ` Not used in ${getVariant(variantId).name}: it only applies to ${opt.games.map((g) => getVariant(g).name).join(', ')}.`}`}
      </small>
    </div>
  );
}
