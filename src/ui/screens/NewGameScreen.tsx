import { useEscape } from '../components/useEscape';
import { WildPicker } from '../components/WildPicker';
import { useState } from 'react';
import { getVariant, groupVariants, listBettingStructures } from '../../engine';
import { FunFold } from '../components/FunFold';

import { BOT_SPEEDS, DEFAULT_SETTINGS, GameSettings, USUAL_BETTING } from '../../session';
import { DEFAULT_TURN_SECONDS, TURN_CHOICES } from '../../online/protocol';

interface Props {
  initial?: Partial<GameSettings>;
  onStart: (s: GameSettings, turnSeconds: number) => void;
  onBack: () => void;
  /** Setting up an online room instead of a game against bots. */
  online?: boolean;
  busy?: boolean;
}

const STAKES = [
  [1, 2],
  [5, 10],
  [10, 20],
  [25, 50],
  [50, 100],
];

function Choice<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: string; cls?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="choice">
      {options.map((o) => (
        <button key={String(o.v)} type="button" className={`${o.cls ?? ''} ${o.v === value ? 'on' : ''}`} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function NewGameScreen({ initial, onStart, onBack, online, busy }: Props) {
  const [s, setS] = useState<GameSettings>({ ...DEFAULT_SETTINGS, ...initial });
  const [turnSeconds, setTurnSeconds] = useState<number>(DEFAULT_TURN_SECONDS);
  useEscape(onBack);
  // Each game starts on the betting style it is usually played with.
  const pickGame = (v: string) => setS({ ...s, variantId: v, bettingId: USUAL_BETTING[v] ?? 'no-limit' });
  const set = <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => setS((cur) => ({ ...cur, [k]: v }));

  return (
    <form
      className="setup"
      onSubmit={(e) => {
        e.preventDefault();
        onStart(s, turnSeconds);
      }}
    >
      <h2>{online ? 'New room' : 'New game'}</h2>
      <label className="field">
        <span>Your name</span>
        <input value={s.playerName} maxLength={16} onChange={(e) => set('playerName', e.target.value)} />
      </label>
      <div className="field">
        <span>{online ? 'Other seats' : 'Opponents'}</span>
        <Choice value={s.opponents} options={[1, 2, 3, 4, 5, 6].map((n) => ({ v: n, label: String(n) }))} onChange={(v) => set('opponents', v)} />
        {online && <small className="muted">Friends who join take these seats first; bots fill the rest. More friends than seats? The table grows (up to 7).</small>}
      </div>
      {online && (
        <div className="field">
          <span>Time to act</span>
          <Choice value={turnSeconds} options={TURN_CHOICES.map((t) => ({ v: t, label: t ? `${t}s` : 'No limit' }))} onChange={setTurnSeconds} />
          <small className="muted">When time runs out the game checks or folds for that player. Anyone who loses their connection gets a few seconds.</small>
        </div>
      )}
      <div className="field">
        <span>Bot difficulty</span>
        <Choice
          value={s.difficulty}
          options={[
            { v: 'easy', label: 'Easy' },
            { v: 'medium', label: 'Medium' },
            { v: 'hard', label: 'Hard' },
            { v: 'mixed', label: 'Mixed' },
          ]}
          onChange={(v) => set('difficulty', v)}
        />
      </div>
      <div className="field">
        <span>Game type</span>
        <Choice
          value={s.mode}
          options={[
            { v: 'cash', label: 'Cash game' },
            { v: 'tournament', label: 'Tournament' },
          ]}
          onChange={(v) => set('mode', v)}
        />
        <small className="muted">
          {s.mode === 'cash'
            ? 'Blinds stay the same. Play as long as you like; rebuy if you go broke.'
            : 'Blinds rise over time, no rebuys. Last player with chips wins.'}
        </small>
      </div>
      <div className="field">
        <span>Game</span>
        <Choice
          value={s.variantId}
          options={groupVariants().classic.map((v) => ({ v: v.id, label: v.name }))}
          onChange={pickGame}
        />
        <FunFold count={groupVariants().fun.length} startOpen={getVariant(s.variantId).fun}>
          <Choice value={s.variantId} options={groupVariants().fun.map((v) => ({ v: v.id, label: v.name, cls: 'fun' }))} onChange={pickGame} />
        </FunFold>
        <small className="muted">{getVariant(s.variantId).summary}</small>
      </div>
      <div className="field">
        <span>Betting</span>
        <Choice value={s.bettingId} options={listBettingStructures().map((b) => ({ v: b.id, label: b.name }))} onChange={(v) => set('bettingId', v)} />
      </div>
      <div className="field">
        <span>Game changes</span>
        <Choice
          value={s.gameSwitch ?? 'fixed'}
          options={[
            { v: 'fixed', label: 'Stay on this game' },
            { v: 'rotate', label: 'Rotate each orbit' },
            { v: 'dealer', label: "Dealer's choice" },
          ]}
          onChange={(v) => set('gameSwitch', v)}
        />
        <small className="muted">
          {(s.gameSwitch ?? 'fixed') === 'fixed'
            ? 'You can still switch games between hands with the 🔀 button.'
            : s.gameSwitch === 'rotate'
              ? 'Every game takes a turn, changing each time the button goes round the table.'
              : 'Whoever deals calls the game. On your deal, you pick.'}
        </small>
      </div>
      <WildPicker value={s.wild} variantId={s.variantId} onChange={(w) => set('wild', w)} />
      <div className="field">
        <span>Starting chips</span>
        <Choice value={s.startingStack} options={[500, 1000, 2000, 5000].map((n) => ({ v: n, label: `$${n.toLocaleString()}` }))} onChange={(v) => set('startingStack', v)} />
      </div>
      <div className="field">
        <span>Blinds{s.mode === 'tournament' ? ' (starting)' : ''}</span>
        <Choice
          value={`${s.smallBlind}/${s.bigBlind}`}
          options={STAKES.map(([a, b]) => ({ v: `${a}/${b}`, label: `$${a}/$${b}` }))}
          onChange={(v) => {
            const [a, b] = v.split('/').map(Number);
            setS((cur) => ({ ...cur, smallBlind: a, bigBlind: b }));
          }}
        />
      </div>
      {s.mode === 'cash' ? (
        <div className="field">
          <span>When a bot goes broke</span>
          <Choice
            value={s.bustPolicy}
            options={[
              { v: 'replace', label: 'New bot sits down' },
              { v: 'leave', label: 'Table gets smaller' },
            ]}
            onChange={(v) => set('bustPolicy', v)}
          />
        </div>
      ) : (
        <div className="field">
          <span>Blinds go up every</span>
          <Choice value={s.handsPerLevel} options={[5, 10, 15, 20].map((n) => ({ v: n, label: `${n} hands` }))} onChange={(v) => set('handsPerLevel', v)} />
        </div>
      )}
      <div className="field">
        <span>Bot speed</span>
        <Choice value={s.botDelayMs} options={BOT_SPEEDS.map((b) => ({ v: b.ms, label: b.label }))} onChange={(v) => set('botDelayMs', v)} />
      </div>
      {!online && (
        <label className="field field-check">
          <input type="checkbox" checked={s.autoDeal} onChange={(e) => set('autoDeal', e.target.checked)} />
          <span>Deal the next hand automatically</span>
        </label>
      )}
      <div className="setup-btns">
        <button type="button" className="btn btn-fold" onClick={onBack}>Back</button>
        <button type="submit" className="btn btn-raise btn-big" disabled={busy}>{online ? (busy ? 'Creating…' : 'Create room') : 'Deal me in'}</button>
      </div>
    </form>
  );
}
