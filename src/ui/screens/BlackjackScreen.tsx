import { useEffect, useMemo, useState } from 'react';
import { BLACKJACK } from '../../online/social';
import { reportResult } from '../social/socialClient';
import {
  basicStrategy,
  BJ_MIN_BET,
  BjAdvice,
  BjOutcome,
  BjState,
  bjDeal,
  bjDouble,
  bjHit,
  bjMoves,
  bjSplit,
  bjStand,
  BLACKJACK_RULES,
  handValue,
  newBlackjack,
  randomSeed,
  roundNet,
} from '../../engine';
import { CardView } from '../components/CardView';
import { ChipStack } from '../components/Chips';
import { useEscape } from '../components/useEscape';
import { money } from '../describe';
import { sounds } from '../sound';

/**
 * Blackjack, just for fun: you against the dealer, with its own play money (separate from your
 * poker bankroll and rating). Rules live in engine/blackjack.ts.
 */
const KEY = 'holdem.blackjack';
const START = 1000;
const CHIPS = [5, 25, 100, 500];

interface Saved {
  bank: number;
  bet: number;
  hint: boolean;
  hands: number;
  won: number;
  lost: number;
  pushed: number;
  blackjacks: number;
  best: number;
}

function load(): Saved {
  const d: Saved = { bank: START, bet: 25, hint: false, hands: 0, won: 0, lost: 0, pushed: 0, blackjacks: 0, best: START };
  try {
    return { ...d, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return d;
  }
}

const OUTCOME: Record<BjOutcome, string> = { blackjack: 'Blackjack!', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust' };
const ADVICE: Record<BjAdvice, string> = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split' };

function total(cards: BjState['dealer']): string {
  const v = handValue(cards);
  if (v.total > 21) return `${v.total}, bust`;
  if (cards.length === 2 && v.total === 21) return 'Blackjack';
  return v.soft && v.total < 21 ? `soft ${v.total}` : String(v.total);
}

export function BlackjackScreen({ onBack }: { onBack: () => void }) {
  const [saved, setSaved] = useState<Saved>(load);
  const [game, setGame] = useState<BjState>(() => newBlackjack(randomSeed(), load().bank));
  const [bet, setBet] = useState(() => Math.min(load().bet, load().bank));
  /** Dealer cards shown so far: during the dealer's turn they are turned over one at a time. */
  const [shown, setShown] = useState(2);
  const [rules, setRules] = useState(false);
  useEscape(rules ? () => setRules(false) : onBack);

  const save = (p: Partial<Saved>) =>
    setSaved((cur) => {
      const n = { ...cur, ...p };
      localStorage.setItem(KEY, JSON.stringify(n));
      return n;
    });

  // The dealer's turn: turn over the hole card, then each card drawn, one at a time.
  const revealing = game.phase === 'done' && shown < game.dealer.length;
  useEffect(() => {
    if (!revealing) return;
    const t = setTimeout(() => {
      setShown((n) => n + 1);
      sounds.card();
    }, 550);
    return () => clearTimeout(t);
  }, [revealing, shown]);
  const settled = game.phase === 'done' && !revealing;

  // When a round is settled: record it, with a sound.
  const [recorded, setRecorded] = useState(true);
  useEffect(() => {
    if (!settled || recorded) return;
    setRecorded(true);
    const net = roundNet(game);
    reportResult(BLACKJACK, net);
    const outs = game.hands.map((h) => h.outcome!);
    setBet((b) => Math.min(b, game.bank));
    if (net > 0) sounds.win();
    else if (net < 0) sounds.lose();
    save({
      bank: game.bank,
      hands: saved.hands + game.hands.length,
      won: saved.won + outs.filter((o) => o === 'win' || o === 'blackjack').length,
      lost: saved.lost + outs.filter((o) => o === 'lose' || o === 'bust').length,
      pushed: saved.pushed + outs.filter((o) => o === 'push').length,
      blackjacks: saved.blackjacks + outs.filter((o) => o === 'blackjack').length,
      best: Math.max(saved.best, game.bank),
    });
  }, [settled, recorded]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = (f: (s: BjState) => BjState) => {
    const n = f(game);
    sounds.card();
    if (n.phase === 'done') {
      setShown(1); // only the up card so far; the rest turn over one by one
      setRecorded(false);
    }
    setGame(n);
  };

  const deal = () => {
    if (bet < BJ_MIN_BET || bet > game.bank) return;
    sounds.chips();
    save({ bet });
    const n = bjDeal(game, bet);
    setShown(n.phase === 'done' ? 1 : 2);
    if (n.phase === 'done') setRecorded(false);
    setGame(n);
  };

  const broke = (game.phase === 'bet' || settled) && game.bank < BJ_MIN_BET;
  const rebuy = () => {
    const g = { ...game, bank: game.bank + START, hands: [], dealer: [], phase: 'bet' as const };
    setGame(g);
    setBet(Math.min(saved.bet, g.bank));
    save({ bank: g.bank });
  };

  const moves = bjMoves(game);
  const advice = useMemo(() => (saved.hint ? basicStrategy(game) : null), [saved.hint, game]);
  const betting = game.phase === 'bet' || settled;
  const net = settled ? roundNet(game) : 0;
  const showBank = revealing ? game.bank - game.hands.reduce((a, h) => a + (h.payout ?? 0), 0) : game.bank;

  // Keys: H hit, S stand, D double, P split, Enter/Space deal.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || rules) return;
      const k = e.key.toLowerCase();
      if (game.phase === 'play') {
        if (k === 'h' && moves.hit) act(bjHit);
        else if (k === 's' && moves.stand) act(bjStand);
        else if (k === 'd' && moves.double) act(bjDouble);
        else if (k === 'p' && moves.split) act(bjSplit);
      } else if (betting && (k === 'enter' || k === ' ')) {
        e.preventDefault();
        deal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="bj">
      <div className="bj-top">
        <button className="btn btn-small" onClick={onBack}>
          ← Back
        </button>
        <h2>
          🎉 Blackjack <span className="fun-tag">Fun variation</span>
        </h2>
        <button className="btn btn-small" onClick={() => setRules(true)}>
          📖 Rules
        </button>
      </div>

      <div className="bj-table">
        <div className="bj-dealer">
          <div className="bj-label">
            Dealer {game.dealer.length > 0 && <span className="bj-total">{game.phase === 'play' ? total(game.dealer.slice(0, 1)) : total(game.dealer.slice(0, shown))}</span>}
          </div>
          <div className="bj-cards">
            {game.dealer.length === 0 && <div className="bj-empty muted">Dealer stands on all 17s · Blackjack pays 3 to 2</div>}
            {game.dealer.map((c, i) => (
              <CardView key={i} card={c} faceDown={game.phase === 'play' ? i === 1 : i >= shown} size="lg" />
            ))}
          </div>
        </div>

        <div className="bj-middle">
          {game.shuffled && game.phase !== 'bet' && <div className="bj-note">New shoe: six decks shuffled</div>}
          {settled && game.hands.length > 0 && (
            <div className={`bj-result ${net > 0 ? 'bj-up' : net < 0 ? 'bj-down' : ''}`}>
              {net > 0 ? `You win ${money(net)}` : net < 0 ? `You lose ${money(-net)}` : 'Push: your bet comes back'}
            </div>
          )}
          {game.phase === 'play' && <div className="bj-note">Your turn{game.hands.length > 1 ? `: hand ${game.active + 1} of ${game.hands.length}` : ''}</div>}
        </div>

        <div className="bj-hands">
          {game.hands.map((h, i) => (
            <div key={i} className={`bj-hand ${game.phase === 'play' && i === game.active ? 'bj-active' : ''} ${settled && h.outcome ? `bj-${h.outcome}` : ''}`}>
              <div className="bj-cards">
                {h.cards.map((c, k) => (
                  <CardView key={k} card={c} size="lg" />
                ))}
              </div>
              <div className="bj-label">
                You <span className="bj-total">{total(h.cards)}</span>
              </div>
              <div className="bj-bet">
                <ChipStack amount={h.bet} max={6} />
                <span>
                  {money(h.bet)}
                  {h.doubled ? ' (doubled)' : ''}
                </span>
              </div>
              {settled && h.outcome && (
                <div className="bj-outcome">
                  {OUTCOME[h.outcome]}
                  {h.payout ? ` +${money(h.payout - h.bet)}` : ''}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="bj-controls">
        <div className="bj-bank">
          Bank <strong>{money(showBank)}</strong>
          <span className="muted"> · best {money(saved.best)} · {saved.hands} {saved.hands === 1 ? 'hand' : 'hands'}, {saved.won} won, {saved.blackjacks} {saved.blackjacks === 1 ? 'blackjack' : 'blackjacks'}</span>
        </div>
        {game.phase === 'play' && (
          <>
            <div className="bj-actions">
              <button className={`btn btn-call ${advice === 'hit' ? 'bj-advised' : ''}`} disabled={!moves.hit} onClick={() => act(bjHit)}>
                Hit
              </button>
              <button className={`btn ${advice === 'stand' ? 'bj-advised' : ''}`} disabled={!moves.stand} onClick={() => act(bjStand)}>
                Stand
              </button>
              <button className={`btn btn-raise ${advice === 'double' ? 'bj-advised' : ''}`} disabled={!moves.double} onClick={() => act(bjDouble)}>
                Double
              </button>
              <button className={`btn ${advice === 'split' ? 'bj-advised' : ''}`} disabled={!moves.split} onClick={() => act(bjSplit)}>
                Split
              </button>
            </div>
            {advice && <div className="bj-hint">💡 The book play: {ADVICE[advice]}</div>}
          </>
        )}
        {betting && !broke && (
          <>
            <div className="bj-chips">
              {CHIPS.map((v) => (
                <button key={v} className="bj-chip-btn" disabled={bet + v > game.bank} onClick={() => setBet(bet + v)} aria-label={`Add ${money(v)}`}>
                  <ChipStack amount={v} max={1} />
                  <span>+{money(v)}</span>
                </button>
              ))}
              <button className="btn btn-small" onClick={() => setBet(0)} disabled={!bet}>
                Clear
              </button>
            </div>
            <div className="bj-actions">
              <button className="btn btn-call" disabled={bet < BJ_MIN_BET || bet > game.bank} onClick={deal}>
                Deal {money(bet)}
              </button>
            </div>
            {bet < BJ_MIN_BET && <div className="muted">Smallest bet is {money(BJ_MIN_BET)}.</div>}
          </>
        )}
        {broke && (
          <div className="bj-actions">
            <span>Out of chips!</span>
            <button className="btn btn-call" onClick={rebuy}>
              Get another {money(START)}
            </button>
          </div>
        )}
        <label className="field-check bj-hint-toggle">
          <input type="checkbox" checked={saved.hint} onChange={(e) => save({ hint: e.target.checked })} />
          <span>Show the book play (basic strategy)</span>
        </label>
        <small className="muted">Play money of its own: it doesn't touch your poker bankroll or rating.</small>
      </div>

      {rules && (
        <div className="modal-bg" onClick={() => setRules(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3>How to play Blackjack</h3>
              <button className="btn btn-small" onClick={() => setRules(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <BlackjackRules />
          </div>
        </div>
      )}
    </div>
  );
}

/** The rules, also shown in Rules > Games under Fun variations. */
export function BlackjackRules() {
  return (
    <div className="rules-game">
      <p className="muted">Not poker: you against the dealer, closest to 21 without going over.</p>
      <ol>
        {BLACKJACK_RULES.map((r, i) => (
          <li key={i}>{r}</li>
        ))}
      </ol>
      <p className="muted">Keys: H hit, S stand, D double, P split, Enter deal.</p>
    </div>
  );
}
