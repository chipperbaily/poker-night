import { useState } from 'react';
import { getVariant, groupVariants, listBettingStructures, listVariants, parseCard, PokerVariant, TableConfig, WILD_OPTIONS } from '../../engine';
import { GameGuide } from './GameGuide';
import { CardView } from './CardView';
import { LOW_TABLES, LowRankingTable, Ranking, RANKING_FOR } from './LowRanking';
import { useEscape } from './useEscape';
import { FunFold } from './FunFold';
import { BlackjackRules } from '../screens/BlackjackScreen';

/** Hand rankings with tie-breakers, how each game is played, betting styles and table lingo. */
const RANKINGS: { name: string; cards: string; what: string; ties: string }[] = [
  { name: 'Five of a Kind', cards: 'Ac Ad Ah As 2c', what: 'Only with wild cards: four aces and a wild (here deuces wild) make five aces.', ties: 'Higher rank wins. It beats even a royal flush.' },
  { name: 'Royal Flush', cards: 'As Ks Qs Js Ts', what: 'A-K-Q-J-10, all the same suit.', ties: 'Two royal flushes split the pot.' },
  { name: 'Straight Flush', cards: '9h 8h 7h 6h 5h', what: 'Five in a row, all the same suit.', ties: 'Higher top card wins. A-2-3-4-5 (the "steel wheel") is the lowest.' },
  { name: 'Four of a Kind', cards: 'Qc Qd Qh Qs 7d', what: 'Four cards of the same rank ("quads").', ties: 'Higher quads win; if the quads are shared on the board, the fifth card (kicker) decides.' },
  { name: 'Full House', cards: 'Kh Kd Ks 4c 4s', what: 'Three of a kind plus a pair ("a boat").', ties: 'Higher three-of-a-kind wins (Kings full beats Queens full); then the higher pair.' },
  { name: 'Flush', cards: 'Ad Jd 8d 6d 2d', what: 'Any five of the same suit.', ties: 'Compare the highest card, then the next, and so on down all five. The suit itself never matters.' },
  { name: 'Straight', cards: 'Tc 9d 8s 7h 6c', what: 'Five in a row, mixed suits.', ties: 'Higher top card wins. The Ace can be low only in A-2-3-4-5 (the "wheel"), the lowest straight.' },
  { name: 'Three of a Kind', cards: '7c 7d 7s Kh 2d', what: 'Three of the same rank ("trips", or a "set" with a pocket pair).', ties: 'Higher trips win; then the two kickers, highest first.' },
  { name: 'Two Pair', cards: 'Jh Jc 5d 5s As', what: 'Two different pairs.', ties: 'Higher top pair wins, then the second pair, then the kicker.' },
  { name: 'One Pair', cards: 'Tc Td Ah 8s 3c', what: 'Two of the same rank.', ties: 'Higher pair wins; then the three kickers, highest first. "Kicker" is the side card that breaks the tie.' },
  { name: 'High Card', cards: 'Ac Qd 9h 6s 3c', what: 'None of the above.', ties: 'Compare highest card, then the next, down all five.' },
];

const LINGO: [string, string][] = [
  ['Nuts', 'The best possible hand given the board.'],
  ['Kicker', 'A side card that breaks ties between equal pairs or trips.'],
  ['Set / Trips', 'Three of a kind. A set uses a pocket pair; trips use one hole card plus a pair on the board.'],
  ['Overpair', 'A pocket pair higher than every card on the board.'],
  ['Flush draw', 'Four cards to a flush: 9 cards (outs) complete it.'],
  ['Open-ended straight draw', 'Four in a row with both ends open: 8 outs.'],
  ['Gutshot', 'A straight draw needing one card in the middle: 4 outs.'],
  ['Outs', 'Unseen cards that would improve your hand to a likely winner.'],
  ['Pot odds', 'What you must call compared with the pot. Calling $20 into a $60 pot means you need to win more than 25% of the time.'],
  ['Suck-out', 'Winning with the last card(s) after being behind.'],
  ['Cooler', 'A very strong hand losing to an even stronger one: nobody could fold.'],
  ['Bluff', 'Betting with a weak hand to make better hands fold.'],
  ['Check-raise', 'Checking, then raising after someone bets.'],
  ['Limp', 'Just calling the big blind before the flop instead of raising.'],
  ['Button (D)', 'The dealer position. It acts last after the flop, which is a big advantage.'],
];

export type Tab = 'game' | 'rankings' | 'games' | 'betting' | 'lingo';

export function RulesDialog({ onClose, variantId, config, start = 'rankings', onTour }: { onClose: () => void; variantId?: string; config?: TableConfig; start?: Tab; onTour?: () => void }) {
  const [tab, setTab] = useState<Tab>(start === 'game' && !variantId ? 'rankings' : start);
  // Games tab: one sub-tab per game (opens on the one being played) plus wild cards.
  const [sub, setSub] = useState<string>(variantId ?? listVariants()[0].id);
  const gameTab = (v: PokerVariant) => (
    <button key={v.id} role="tab" aria-selected={sub === v.id} className={`${v.fun ? 'fun' : ''} ${sub === v.id ? 'on' : ''}`} onClick={() => setSub(v.id)}>
      {v.name}
    </button>
  );
  // Hand rankings: high hands, or the low rankings that go with the game being played.
  const [ranking, setRanking] = useState<Ranking>((variantId && RANKING_FOR[variantId]) || 'high');
  useEscape(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>
            Rules & hand rankings <span className="build-label">v {typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}</span>
          </h3>
          {onTour && (
            <button className="btn btn-small btn-tour" onClick={onTour}>
              🧭 Quick tour
            </button>
          )}
          <button className="btn btn-small" onClick={onClose}>✕</button>
        </div>
        <div className="choice">
          {(
            [
              ['rankings', 'Hand rankings'],
              ...(variantId ? ([['game', getVariant(variantId).name]] as const) : []),
              ['games', 'Games'],
              ['betting', 'Betting'],
              ['lingo', 'Lingo'],
            ] as const
          ).map(([t, label]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </div>
        <div className="rules-body">
          {tab === 'game' && variantId && <GameGuide variantId={variantId} config={config} />}
          {tab === 'rankings' && (
            <>
              <div className="choice sub-tabs" role="tablist" aria-label="Rankings">
                {(['high', 'eight', 'a5', 'd27', 'badugi'] as const).map((k) => (
                  <button key={k} role="tab" aria-selected={ranking === k} className={ranking === k ? 'on' : ''} onClick={() => setRanking(k)}>
                    {k === 'high' ? 'High hands' : LOW_TABLES[k].tab}
                  </button>
                ))}
              </div>
              {ranking === 'high' ? (
                <>
              <p className="muted">Best to worst. Every hand is exactly five cards.</p>
              {RANKINGS.map((r, i) => (
                <div key={r.name} className="rank-row">
                  <div className="rank-num">{i + 1}</div>
                  <div className="rank-cards">
                    {r.cards.split(' ').map((c) => (
                      <CardView key={c} card={parseCard(c)} size="sm" />
                    ))}
                  </div>
                  <div>
                    <strong>{r.name}</strong> <span className="muted">{r.what}</span>
                    <div className="rank-ties">Tie: {r.ties}</div>
                  </div>
                </div>
              ))}
              <div className="rules-note">
                <strong>Do suits break ties?</strong> No. In every standard game here, identical hands split the pot; an
                Ace-high flush in hearts ties one in spades. Suits only matter for side rules: in Seven Card Stud the
                lowest face-up card must make the first forced bet (ties there go clubs, diamonds, hearts, spades), and some
                home games use suits to decide who gets the dealer button.
              </div>
              <div className="rules-note">
                <strong>Exceptions:</strong> in Short Deck (no 2s to 5s) a flush beats a full house, and A-6-7-8-9 is the
                lowest straight. In Hi-Lo games and Big O, half the pot goes to the best low hand (five different cards 8 or lower).
                Razz, 2-7 Triple Draw and Badugi are won by the LOWEST hand: see their tabs above.
              </div>
                </>
              ) : (
                <LowRankingTable ranking={ranking} />
              )}
            </>
          )}
          {tab === 'games' && (
            <>
              <div className="choice sub-tabs" role="tablist" aria-label="Games">
                {groupVariants().classic.map(gameTab)}
                <button role="tab" aria-selected={sub === 'wild'} className={sub === 'wild' ? 'on' : ''} onClick={() => setSub('wild')}>
                  Wild cards
                </button>
              </div>
              <FunFold count={groupVariants().fun.length + 1} startOpen={sub === 'blackjack' || (sub !== 'wild' && getVariant(sub).fun)}>
                <div className="choice sub-tabs" role="tablist" aria-label="Fun variations">
                  {groupVariants().fun.map(gameTab)}
                  <button role="tab" aria-selected={sub === 'blackjack'} className={`fun ${sub === 'blackjack' ? 'on' : ''}`} onClick={() => setSub('blackjack')}>
                    Blackjack
                  </button>
                </div>
              </FunFold>
              {sub === 'blackjack' ? (
                <>
                  <h4>
                    <span aria-hidden>🎉 </span>Blackjack <span className="fun-tag">Fun variation</span>
                  </h4>
                  <BlackjackRules />
                </>
              ) : sub === 'wild' ? (
                WILD_OPTIONS.filter((w) => w.id !== 'none').map((w) => (
                  <div key={w.id} className="rules-game">
                    <h4>{w.name}</h4>
                    <ol>
                      {w.rules.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ol>
                  </div>
                ))
              ) : (
                (() => {
                  const v = getVariant(sub);
                  return (
                    <div className={`rules-game ${v.id === variantId ? 'current' : ''}`}>
                      <h4>
                        {v.fun && <span aria-hidden>🎉 </span>}
                        {v.name} {v.fun && <span className="fun-tag">Fun variation</span>} {v.id === variantId && <span className="muted">(this table)</span>}
                      </h4>
                      <p className="muted">{v.summary}</p>
                      <ol>
                        {v.rules.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ol>
                      {RANKING_FOR[v.id] && <LowRankingTable ranking={RANKING_FOR[v.id]} heading />}
                    </div>
                  );
                })()
              )}
            </>
          )}
          {tab === 'betting' && (
            <>
              {listBettingStructures().map((b) => (
                <p key={b.id}>
                  <strong>{b.name}:</strong> {BETTING_TEXT[b.id] ?? ''}
                </p>
              ))}
              <p>
                <strong>Blinds:</strong> the two players left of the dealer button post forced bets (small and big blind) so
                there is always something to win. In tournaments the blinds go up every few hands.
              </p>
              <p>
                <strong>All-in and side pots:</strong> you can never be forced out for lack of chips. If you go all-in for less,
                you can only win as much from each player as you put in; the rest goes to a side pot among the others.
              </p>
              <p>
                <strong>Showing cards:</strong> if everyone else folds, the winner doesn't have to show. You can turn on
                "always show the winner's cards" in ⚙ Settings to learn how the bots play.
              </p>
            </>
          )}
          {tab === 'lingo' && (
            <dl className="lingo-list">
              {LINGO.map(([t, d]) => (
                <div key={t}>
                  <dt>{t}</dt>
                  <dd>{d}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}

const BETTING_TEXT: Record<string, string> = {
  'no-limit': 'bet or raise any amount up to everything you have in front of you. The minimum raise is the size of the last bet or raise.',
  'pot-limit': 'the most you can raise is the size of the pot (counting your call). Standard for Omaha.',
  'fixed-limit': 'bets and raises are fixed sizes: one small bet on the first two rounds, a big bet (double) on the last two, with at most four bets per round.',
};
