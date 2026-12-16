import { parseCard } from '../../engine';
import { CardView } from './CardView';

/** Low-hand rankings for the lowball and split-pot games, best to worst. */
export type Ranking = 'high' | 'eight' | 'a5' | 'd27' | 'badugi';
export const LOW_TABLES: Record<Exclude<Ranking, 'high'>, { tab: string; games: string; intro: string; rows: { name: string; cards: string; what: string }[]; notes: string[] }> = {
  eight: {
    tab: 'Low: 8 or better',
    games: 'Omaha Hi-Lo and Big O (the low half of the pot)',
    intro: 'A low is five DIFFERENT ranks, all 8 or lower. Aces count low. Straights and flushes don\'t spoil a low. Compare from the top card down: the lower top card wins.',
    rows: [
      { name: 'The wheel', cards: '5c 4d 3h 2s Ac', what: '5-4-3-2-A: the best low (and a straight for the high half too).' },
      { name: 'Six low', cards: '6c 4d 3h 2s Ac', what: '6-4-3-2-A.' },
      { name: 'Seven low', cards: '7c 5d 3h 2s Ac', what: '7-5-3-2-A.' },
      { name: 'Eight low', cards: '8c 6d 4h 2s Ac', what: '8-6-4-2-A beats 8-7-3-2-A: same top card, so the next one down decides.' },
      { name: 'Worst low', cards: '8c 7d 6h 5s 4c', what: '8-7-6-5-4: the worst hand that still counts as a low.' },
      { name: 'No low', cards: '9c 5d 4h 3s 2c', what: 'A 9 (or a pair, like A-A-2-3-4) means no low. If nobody has a low, the high hand wins the whole pot.' },
    ],
    notes: ['Equal lows split the low half. Suits never matter.'],
  },
  a5: {
    tab: 'Low: Ace-to-five',
    games: 'Razz',
    intro: 'The lowest five cards win. Aces are low; straights and flushes don\'t count against you; pairs do. There is no "8 or better" rule: every hand has a low.',
    rows: [
      { name: 'The wheel', cards: '5h 4h 3h 2h Ah', what: '5-4-3-2-A, the best hand. All hearts here, and it still counts: flushes don\'t matter.' },
      { name: 'Six low', cards: '6c 4d 3h 2s Ac', what: '6-4-3-2-A.' },
      { name: 'Seven low', cards: '7c 5d 4h 2s Ac', what: '7-5-4-2-A beats 7-6-3-2-A: compare from the top card down.' },
      { name: 'Eight low', cards: '8c 4d 3h 2s Ac', what: 'Any 8-low loses to any 7-low.' },
      { name: 'King low', cards: 'Kc Qd Jh Ts 9c', what: 'The worst hand with no pair.' },
      { name: 'One pair', cards: 'Ac Ad 2h 3s 4c', what: 'Any pair is worse than any hand with no pair. A lower pair beats a higher one.' },
      { name: 'Two pair and worse', cards: '2c 2d 3h 3s 4c', what: 'Two pair is worse than one pair; three of a kind worse still.' },
    ],
    notes: ['Hands with the same five ranks split the pot.'],
  },
  d27: {
    tab: 'Low: 2-7',
    games: '2-7 Triple Draw',
    intro: 'The lowest hand wins, but it is ranked like a high hand turned upside down: aces are always HIGH, and straights and flushes count against you.',
    rows: [
      { name: 'The number one', cards: '7c 5d 4h 3s 2c', what: '7-5-4-3-2 of mixed suits: the best hand.' },
      { name: 'Seven-six', cards: '7c 6d 4h 3s 2c', what: '7-6-4-3-2. Compare from the top card down.' },
      { name: 'Eight low', cards: '8c 5d 4h 3s 2c', what: 'Any 8-low loses to any 7-low.' },
      { name: 'Ace high', cards: 'Ac 5d 4h 3s 2c', what: 'A-5-4-3-2 is NOT a straight here: it is ace high, a weak hand.' },
      { name: 'One pair', cards: '2c 2d 5h 4s 3c', what: 'Any pair is worse than any hand with no pair.' },
      { name: 'Straight', cards: '6c 5d 4h 3s 2c', what: 'A straight is worse than a pair, two pair or trips.' },
      { name: 'Flush', cards: '7h 5h 4h 3h 2h', what: 'A flush is worse than a straight. Full houses and quads are worse still.' },
    ],
    notes: ['A 6-5-4-3-2 would be great in Razz but is a straight here: a bad hand.'],
  },
  badugi: {
    tab: 'Badugi',
    games: 'Badugi',
    intro: 'Your hand is the biggest set of your four cards with no suit and no rank repeated. More cards always win; with the same number of cards, the lower top card wins. Aces are low.',
    rows: [
      { name: 'Perfect badugi', cards: '4s 3h 2d Ac', what: '4-3-2-A of four suits: the best hand.' },
      { name: 'Seven badugi', cards: '7s 5h 3d Ac', what: 'Four suits, four ranks, 7 high.' },
      { name: 'King badugi', cards: 'Ks Qh Jd Tc', what: 'The worst badugi, but it still beats every three-card hand.' },
      { name: 'Three-card hand', cards: '3s 3h 2d Ac', what: 'The two 3s repeat a rank, so one doesn\'t count: a three-card 3-2-A.' },
      { name: 'Two-card hand', cards: 'Ac 2c 3c 4d', what: 'Three clubs: only one counts. Best two-card hand here: 4-A.' },
      { name: 'One-card hand', cards: 'Ac 2c 3c 4c', what: 'All one suit: just the ace counts.' },
    ],
    notes: ['Hands with the same number of cards and the same ranks split the pot.'],
  },
};
export const RANKING_FOR: Record<string, Exclude<Ranking, 'high'>> = { razz: 'a5', 'deuce-seven': 'd27', badugi: 'badugi', 'omaha-hilo': 'eight', 'big-o': 'eight' };


/** One low-hand ranking, best to worst, with example cards. `heading` adds a title (inside a game's own rules). */
export function LowRankingTable({ ranking, heading }: { ranking: Exclude<Ranking, 'high'>; heading?: boolean }) {
  const t = LOW_TABLES[ranking];
  return (
    <div className="low-ranking">
      {heading && <h4>How {ranking === 'eight' ? 'low hands' : 'hands'} rank: {t.tab.replace(/^Low: /, '')}</h4>}
      <p className="muted">
        {!heading && (
          <>
            <strong>Used in:</strong> {t.games}.{' '}
          </>
        )}
        {t.intro} Best to worst:
      </p>
      {t.rows.map((r, i) => (
        <div key={r.name} className="rank-row">
          <div className="rank-num">{i + 1}</div>
          <div className="rank-cards">
            {r.cards.split(' ').map((c) => (
              <CardView key={c} card={parseCard(c)} size="sm" />
            ))}
          </div>
          <div>
            <strong>{r.name}</strong> <span className="muted">{r.what}</span>
          </div>
        </div>
      ))}
      {t.notes.map((n) => (
        <div key={n} className="rules-note">
          {n}
        </div>
      ))}
    </div>
  );
}
