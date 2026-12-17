import { useEffect, useState } from 'react';
import { WildPicker } from './WildPicker';
import { LowRankingTable, RANKING_FOR } from './LowRanking';
import { getVariant, groupVariants, listVariants, PokerVariant, WildId, wildAllowed } from '../../engine';
import { FunFold } from './FunFold';
import { bettingFor, GameSession, GameSettings, GameSwitch, handInProgress, mixGames, nextDealerSeat } from '../../session';
import { useEscape } from './useEscape';

const SWITCH_MODES: { v: GameSwitch; label: string; what: string }[] = [
  { v: 'fixed', label: 'Stay on one game', what: 'Same game every hand, until you pick another.' },
  { v: 'rotate', label: 'Rotate each orbit', what: 'Moves to the next game each time the button goes round.' },
  { v: 'dealer', label: "Dealer's choice", what: 'Whoever deals picks the game. On your deal, you pick.' },
];

/** Between hands: what the next hand will be, and a quick way to change it. */
export function NextGameRow({ session, onPick, onMore }: { session: GameSession; onPick: (id: string | null) => void; onMore: () => void }) {
  const mode = session.settings.gameSwitch ?? 'fixed';
  const dealer = session.game.seats[nextDealerSeat(session.game)];
  const current = session.nextGame ?? session.game.config.variantId;
  // Dealer's choice with a bot dealing: the bot calls the game.
  if (mode === 'dealer' && !dealer.isHuman) {
    return (
      <div className="next-game-row">
        <span className="muted">Dealer's choice: {dealer.name} deals next and calls the game.</span>
      </div>
    );
  }
  return (
    <div className={`next-game-row ${mode === 'dealer' ? 'your-deal' : ''} ${mode === 'fixed' && !session.nextGame ? 'next-game-optional' : ''}`}>
      <span>{mode === 'dealer' ? 'Your deal! Pick the game:' : 'Next hand:'}</span>
      <select value={current} onChange={(e) => onPick(e.target.value)} aria-label="Game for the next hand">
        <optgroup label="Classic games">
          {groupVariants().classic.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </optgroup>
        {session.settings.play !== 'ranked' && (
          <optgroup label="🎉 Fun variations">
            {groupVariants().fun.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <button className="btn btn-small" onClick={onMore} title="Game switching options">
        ⋯
      </button>
    </div>
  );
}

/** One line under each game in the picker. */
const GAME_BLURB: Record<string, string> = {
  holdem: '2 cards each, 5 shared. Best 5 of 7.',
  'short-deck': 'No 2s–5s. A flush beats a full house.',
  omaha: '4 cards each: use exactly 2, plus 3 from the board.',
  'omaha-hilo': 'Omaha, but the pot splits between best high and best low.',
  stud: '7 cards each, some face up. No shared cards.',
  draw: '5 cards each, swap up to 3 once.',
};

/** The longer story behind each way of changing games, unfolded from "More about this" (only the one picked). */
const MODE_HELP: Record<GameSwitch, string[]> = {
  fixed: ['You keep playing the same game. It changes only when you pick another one here.'],
  rotate: [
    'An "orbit" is one full trip of the dealer button around the table, so everyone deals once. After each orbit the table moves on to the next game in the mix, like a mixed-game night at a casino.',
    'Games in the mix: the games the table switches between. Keep at least two.',
  ],
  dealer: [
    'Whoever has the button calls the game for that hand, from the games in the mix. Bots pick games that suit their style. On your deal you choose, so look for "Your deal" before the hand starts.',
    'Games in the mix: the games the dealer can pick from. Keep at least two.',
  ],
};

/** Wild-card words in plain English, for the wild-card rule that is picked. */
const FIVE_KIND = 'Five of a kind: only possible with wild cards, like four kings plus a wild. It beats a straight flush. Equal hands split the pot; a hand without wilds (a "natural") wins nothing extra.';
const WILD_HELP: Record<WildId, string[]> = {
  none: ['Regular poker: every card is just itself. A wild card, when used, can stand for any card you want to make your best hand.'],
  deuces: ['"Deuce" is poker talk for a 2. All four 2s are wild: each can be any card you like.', 'Hands get much stronger, so three of a kind is often not enough.', FIVE_KIND],
  joker: ['"The bug" is a joker added to the deck. It is only half wild: it can be an ace, or fill in a straight or a flush, but not make other pairs.', 'So two kings plus the bug is just a pair of kings with an ace kicker.'],
  'one-eyed-jacks': ['Two jacks are drawn side-on, so you only see one eye: J♠ and J♥. Those two are wild; the other jacks are normal.', FIVE_KIND],
  'follow-queen': ['A Seven Card Stud game. Queens are wild, and when a queen is dealt face up, the next face-up card\'s rank becomes wild too. If another queen shows, the wild rank changes again.', FIVE_KIND],
};

/** Bring a just-opened explanation into view (it can open below the fold, above the sticky buttons). */
const showHelp = (el: HTMLDivElement | null) => el?.scrollIntoView({ block: el.offsetHeight > 300 ? 'start' : 'nearest', behavior: 'smooth' });

export function GameSwitchDialog({
  session,
  onPick,
  onChange,
  onClose,
  onCancel,
  onRules,
}: {
  session: GameSession;
  onPick: (id: string | null) => void;
  onChange: (p: Partial<GameSettings>) => void;
  onClose: () => void;
  /** Escape, ✕, Cancel or a tap outside: back where you came from (Settings, when opened there). */
  onCancel?: () => void;
  onRules: () => void;
}) {
  const cancel = onCancel ?? onClose;
  const { settings } = session;
  const cur = session.game.config.variantId;
  // Everything here is a draft: nothing changes until "Start with next hand". Cancel or ✕ leaves the table as it was.
  const [mode, setMode] = useState<GameSwitch>(settings.gameSwitch ?? 'fixed');
  const [next, setNext] = useState<string>(session.nextGame ?? cur);
  const [mix, setMix] = useState<string[]>(mixGames(settings));
  const [wild, setWild] = useState<WildId | undefined>(settings.wild);
  const changed =
    mode !== (settings.gameSwitch ?? 'fixed') ||
    next !== (session.nextGame ?? cur) ||
    mix.join() !== mixGames(settings).join() ||
    (wild ?? 'none') !== (settings.wild ?? 'none');
  const apply = () => {
    onChange({ gameSwitch: mode, mixGames: mix, wild });
    if (next !== (session.nextGame ?? cur)) onPick(next === cur && !handInProgress(session) ? null : next);
    onClose();
  };
  useEscape(cancel);
  return (
    <div className="modal-bg" onClick={cancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Switch games</h3>
          <button className="btn btn-small" onClick={cancel} aria-label="Close without changes">✕</button>
        </div>
        <p className="muted">
          Playing <strong>{getVariant(cur).name}</strong>.{' '}
          <button className="link-btn" onClick={onRules}>How to play it</button>
        </p>
        <GameChoices
          heading="Next hand"
          game={next}
          onGame={setNext}
          mode={mode}
          onMode={setMode}
          mix={mix}
          onMix={setMix}
          wild={wild}
          onWild={setWild}
          betting={(id) => bettingFor(settings, id)}
          ranked={settings.play === 'ranked'}
        />
        <div className="switch-foot">
          <button type="button" className="btn" onClick={cancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-raise" onClick={apply} disabled={!changed}>
            Start with next hand
          </button>
        </div>
        <small className="muted switch-note">Same table, same chips. Nothing changes until you press Start with next hand.</small>
      </div>
    </div>
  );
}

/**
 * The game, how games change, and wild cards, as cards with a line each and a "More about this"
 * unfold. Used by Switch games (between hands) and by the New game screen.
 */
export function GameChoices({
  heading,
  game: next,
  onGame: setNext,
  mode,
  onMode: setMode,
  mix,
  onMix: setMix,
  wild,
  onWild: setWild,
  betting,
  onBlackjack,
  ranked,
}: {
  heading: string;
  game: string;
  onGame: (id: string) => void;
  mode: GameSwitch;
  onMode: (m: GameSwitch) => void;
  mix: string[];
  onMix: (ids: string[]) => void;
  wild: WildId | undefined;
  onWild: (w: WildId) => void;
  /** The betting each game is played with here, shown on its card. */
  betting: (variantId: string) => string;
  /** New game only: a Blackjack card among the fun variations, which opens its own table. */
  onBlackjack?: () => void;
  /** Ranked: classic games only, no wild cards. */
  ranked?: boolean;
}) {
  const [help, setHelp] = useState<null | 'games' | 'modes' | 'wild'>(null);
  const toggleMix = (id: string) => {
    const set = mix.includes(id) ? mix.filter((x) => x !== id) : [...mix, id];
    // Keep at least two games in the mix.
    if (set.length >= 2) setMix(listVariants().map((v) => v.id).filter((x) => set.includes(x)));
  };
  // A wild-card rule none of the games being played can use is switched back off, so it's
  // never picked and then silently ignored.
  const played = mode === 'fixed' ? [next] : [...new Set([next, ...mix])];
  useEffect(() => {
    if (wild && wild !== 'none' && !played.some((g) => wildAllowed(wild, g))) setWild('none');
  }, [wild, played.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = groupVariants();
  const pick = (v: PokerVariant) => (
    <button key={v.id} type="button" className={`game-pick ${v.fun ? 'fun' : ''} ${next === v.id ? 'on' : ''}`} onClick={() => setNext(v.id)}>
      <strong>{v.name}</strong>
      <small className="game-blurb">{(GAME_BLURB[v.id] ?? v.blurb) ?? v.summary}</small>
      <small className="muted">{betting(v.id).replace('-', ' ')}</small>
    </button>
  );
  const mixBox = (v: PokerVariant) => (
    <label key={v.id} className="field-check">
      <input type="checkbox" checked={mix.includes(v.id)} onChange={() => toggleMix(v.id)} />
      <span>{v.name}</span>
    </label>
  );
  return (
    <>
        <div className="field">
          <span className="field-head">
            <span>
              {heading}: <span className="next-pick">{getVariant(next).name}</span>
            </span>
            <button type="button" className="link-btn" onClick={() => setHelp(help === 'games' ? null : 'games')}>
              {help === 'games' ? 'Less' : 'More about this'}
            </button>
          </span>
          <div className="game-grid">{groups.classic.map(pick)}</div>
          {ranked ? <small className="muted">🏆 Ranked counts the classic games only. Fun variations and wild cards are in Casual.</small> : (
          <FunFold count={groups.fun.length + (onBlackjack ? 1 : 0)} startOpen={getVariant(next).fun}>
            <div className="game-grid">
              {groups.fun.map(pick)}
              {onBlackjack && (
                <button type="button" className="game-pick fun" onClick={onBlackjack}>
                  <strong>Blackjack ↗</strong>
                  <small className="game-blurb">Not poker: you vs the dealer, get closer to 21. Opens its own table.</small>
                  <small className="muted">own play money</small>
                </button>
              )}
            </div>
          </FunFold>
          )}
          {help === 'games' && (
            <div className="help-pop" ref={showHelp}>
              <p className="muted">{getVariant(next).summary}</p>
              <ol>
                {getVariant(next).rules.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ol>
              {RANKING_FOR[next] && <LowRankingTable ranking={RANKING_FOR[next]} heading />}
            </div>
          )}
        </div>
        <div className="field">
          <span className="field-head">
            <span>
              Game changes: <span className="next-pick">{SWITCH_MODES.find((m) => m.v === mode)!.label}</span>
            </span>
            <button type="button" className="link-btn" onClick={() => setHelp(help === 'modes' ? null : 'modes')}>
              {help === 'modes' ? 'Less' : 'More about this'}
            </button>
          </span>
          <div className="game-grid option-grid">
            {SWITCH_MODES.map((m) => (
              <button type="button" key={m.v} className={`game-pick ${mode === m.v ? 'on' : ''}`} onClick={() => setMode(m.v)}>
                <strong>{m.label}</strong>
                <small className="game-blurb">{m.what}</small>
              </button>
            ))}
          </div>
          {help === 'modes' && (
            <div className="help-pop" ref={showHelp}>
              {MODE_HELP[mode].map((t) => (
                <p key={t}>{t}</p>
              ))}
            </div>
          )}
        </div>
        {mode !== 'fixed' && (
          <div className="field">
            <span>Games in the mix</span>
            <div className="mix-list">{groups.classic.map(mixBox)}</div>
            {!ranked && (
            <FunFold count={groups.fun.length} startOpen={groups.fun.some((v) => mix.includes(v.id))}>
              <div className="mix-list fun-mix">{groups.fun.map(mixBox)}</div>
            </FunFold>
            )}
          </div>
        )}
        {!ranked && <WildPicker
          value={wild}
          variantId={next}
          games={mode === 'fixed' ? [next] : [...new Set([next, ...mix])]}
          onChange={setWild}
          help={
            <button type="button" className="link-btn" onClick={() => setHelp(help === 'wild' ? null : 'wild')}>
              {help === 'wild' ? 'Less' : 'More about this'}
            </button>
          }
        />}
        {!ranked && help === 'wild' && (
          <div className="help-pop" ref={showHelp}>
            {WILD_HELP[wild ?? 'none'].map((t) => (
              <p key={t}>{t}</p>
            ))}
          </div>
        )}
    </>
  );
}
