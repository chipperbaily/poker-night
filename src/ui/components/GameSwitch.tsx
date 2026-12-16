import { useState } from 'react';
import { WildPicker } from './WildPicker';
import { getVariant, listVariants, WildId } from '../../engine';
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
        {listVariants().map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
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

/** The fuller description of each game, unfolded from "More about these" under Next hand. */
const GAME_MORE: { label: string; text: string }[] = [
  { label: "Texas Hold'em", text: 'The most popular game. You get 2 private cards, then 5 shared cards come out in the middle: 3 (the flop), 1 (the turn), 1 (the river). Make your best 5-card hand from any of your 2 plus the 5 shared. Four rounds of betting.' },
  { label: 'Omaha', text: 'Like Hold\'em, but you get 4 private cards and must use exactly 2 of them with exactly 3 shared cards. Hands run bigger, so a straight or a flush is often not enough.' },
  { label: 'Omaha Hi-Lo', text: 'Omaha where the pot is split: half to the best high hand and half to the best low hand (five different cards 8 or lower, aces count low; best is A-2-3-4-5). If nobody has a low, the high hand takes it all. One hand can win both halves.' },
  { label: 'Short Deck', text: 'Hold\'em with the 2s through 5s taken out (36 cards). With fewer small cards, a flush is rarer than a full house, so it beats one, and three of a kind beats a straight. An ace can still make the low straight A-6-7-8-9.' },
  { label: 'Seven Card Stud', text: 'No shared cards. Each player gets 7 cards of their own over five rounds: 2 face down and 1 face up, then three more face up, and the last one face down. Make your best 5 out of 7. Watch what others show to guess their hands. Antes instead of blinds; the lowest card showing opens the betting.' },
  { label: 'Five Card Draw', text: 'The classic home game. Everyone gets 5 private cards, there is a round of betting, then you may throw away up to 3 and draw new ones (stand pat to keep all 5). Then a last round of betting. No cards are ever shown until the end.' },
  { label: 'No limit · Pot limit · Fixed limit', text: 'How much you can bet. No limit: any amount up to all your chips. Pot limit: at most the size of the pot. Fixed limit: bets come in set steps (small bets early, big bets later), with up to 4 bets a round.' },
];

/** The longer story behind each way of changing games, shown from the "What do these mean?" button. */
const MODE_HELP: { label: string; text: string }[] = [
  { label: 'Stay on one game', text: 'You keep playing the same game. It changes only when you pick another one here.' },
  { label: 'Rotate each orbit', text: 'An "orbit" is one full trip of the dealer button around the table, so everyone deals once. After each orbit the table moves on to the next game in the mix, like a mixed-game night at a casino.' },
  { label: "Dealer's choice", text: 'Whoever has the button calls the game for that hand, from the games in the mix. Bots pick games that suit their style. On your deal you choose, so look for "Your deal" before the hand starts.' },
  { label: 'Games in the mix', text: 'For Rotate and Dealer\'s choice: the games the table can switch between. Keep at least two.' },
];

/** Wild-card table talk, in plain words. */
const WILD_LINGO: { term: string; text: string }[] = [
  { term: 'Wild card', text: 'A card that can stand for any card you want, to make your best hand.' },
  { term: 'Deuces wild', text: '"Deuce" is poker talk for a 2. All four 2s are wild.' },
  { term: 'The bug', text: 'A joker added to the deck. It is only half wild: it can be an ace, or fill in a straight or a flush, but not make other pairs.' },
  { term: 'One-eyed jacks', text: 'Two jacks are drawn side-on, so you only see one eye: J♠ and J♥. Those two are wild; the other jacks are normal.' },
  { term: 'Follow the Queen', text: 'A Seven Card Stud game. Queens are wild, and when a queen is dealt face up, the next face-up card\'s rank becomes wild too. If another queen shows, the wild card changes again.' },
  { term: 'Five of a kind', text: 'Only possible with wild cards, like four kings plus a wild. It beats a straight flush.' },
  { term: 'Natural', text: 'A hand made without any wild cards. In a tie, it doesn\'t win extra here: equal hands split the pot.' },
];

/** Bring a just-opened explanation into view (it can open below the fold, above the sticky buttons). */
const showHelp = (el: HTMLDivElement | null) => el?.scrollIntoView({ block: el.offsetHeight > 300 ? 'start' : 'nearest', behavior: 'smooth' });

export function GameSwitchDialog({
  session,
  onPick,
  onChange,
  onClose,
  onRules,
}: {
  session: GameSession;
  onPick: (id: string | null) => void;
  onChange: (p: Partial<GameSettings>) => void;
  onClose: () => void;
  onRules: () => void;
}) {
  const { settings } = session;
  const cur = session.game.config.variantId;
  // Everything here is a draft: nothing changes until "Start with next hand". Cancel or ✕ leaves the table as it was.
  const [mode, setMode] = useState<GameSwitch>(settings.gameSwitch ?? 'fixed');
  const [next, setNext] = useState<string>(session.nextGame ?? cur);
  const [mix, setMix] = useState<string[]>(mixGames(settings));
  const [wild, setWild] = useState<WildId | undefined>(settings.wild);
  const [help, setHelp] = useState<null | 'games' | 'modes' | 'wild'>(null);
  const toggleMix = (id: string) => {
    const set = mix.includes(id) ? mix.filter((x) => x !== id) : [...mix, id];
    // Keep at least two games in the mix.
    if (set.length >= 2) setMix(listVariants().map((v) => v.id).filter((x) => set.includes(x)));
  };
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
  useEscape(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Switch games</h3>
          <button className="btn btn-small" onClick={onClose} aria-label="Close without changes">✕</button>
        </div>
        <p className="muted">
          Playing <strong>{getVariant(cur).name}</strong>.{' '}
          <button className="link-btn" onClick={onRules}>How to play it</button>
        </p>
        <div className="field">
          <span className="field-head">
            Next hand
            <button type="button" className="link-btn" onClick={() => setHelp(help === 'games' ? null : 'games')}>
              {help === 'games' ? 'Less' : 'More about these'}
            </button>
          </span>
          <div className="game-grid">
            {listVariants().map((v) => (
              <button key={v.id} type="button" className={`game-pick ${next === v.id ? 'on' : ''}`} onClick={() => setNext(v.id)}>
                <strong>{v.name}</strong>
                <small className="game-blurb">{GAME_BLURB[v.id] ?? v.summary}</small>
                <small className="muted">{bettingFor(settings, v.id).replace('-', ' ')}</small>
              </button>
            ))}
          </div>
          {help === 'games' && (
            <div className="help-pop" ref={showHelp}>
              {GAME_MORE.map((h) => (
                <p key={h.label}>
                  <strong>{h.label}:</strong> {h.text}
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="field">
          <span className="field-head">
            Game changes
            <button type="button" className="link-btn" onClick={() => setHelp(help === 'modes' ? null : 'modes')}>
              {help === 'modes' ? 'Less' : 'More about these'}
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
              {MODE_HELP.map((h) => (
                <p key={h.label}>
                  <strong>{h.label}:</strong> {h.text}
                </p>
              ))}
            </div>
          )}
        </div>
        {mode !== 'fixed' && (
          <div className="field">
            <span>Games in the mix</span>
            <div className="mix-list">
              {listVariants().map((v) => (
                <label key={v.id} className="field-check">
                  <input type="checkbox" checked={mix.includes(v.id)} onChange={() => toggleMix(v.id)} />
                  <span>{v.name}</span>
                </label>
              ))}
            </div>
          </div>
        )}
        <WildPicker
          value={wild}
          variantId={next}
          onChange={setWild}
          help={
            <button type="button" className="link-btn" onClick={() => setHelp(help === 'wild' ? null : 'wild')}>
              {help === 'wild' ? 'Less' : 'More about these'}
            </button>
          }
        />
        {help === 'wild' && (
          <div className="help-pop" ref={showHelp}>
            {WILD_LINGO.map((h) => (
              <p key={h.term}>
                <strong>{h.term}:</strong> {h.text}
              </p>
            ))}
          </div>
        )}
        <div className="switch-foot">
          <button type="button" className="btn" onClick={onClose}>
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
