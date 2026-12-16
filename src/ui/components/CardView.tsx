import { Card, rankChar } from '../../engine';
import { SuitIcon } from './SuitIcon';

interface Props {
  card?: Card | null;
  faceDown?: boolean;
  size?: 'sm' | 'md' | 'lg';
  highlight?: boolean;
  dim?: boolean;
  /** Stud: your own face-down card (others can't see it). */
  private?: boolean;
  /** Draw: picked to throw away. */
  selected?: boolean;
  /** Showdown: one of the five cards that won, lifted above the rest. */
  raised?: boolean;
  onClick?: () => void;
}

export function CardView({ card, faceDown, size = 'md', highlight, dim, private: priv, selected, raised, onClick }: Props) {
  const cls = ['card', `card-${size}`, highlight ? 'card-hl' : '', dim ? 'card-dim' : '', priv ? 'card-private' : '', selected ? 'card-selected' : '', raised ? 'card-raised' : '', onClick ? 'card-click' : ''].join(' ');
  if (faceDown || !card) return <div className={`${cls} card-back`} aria-label="hidden card" />;
  const red = card.suit === 'h' || card.suit === 'd';
  const rank = rankChar(card.rank).replace('T', '10');
  return (
    <div className={`${cls} ${red ? 'card-red' : 'card-black'} suit-${card.suit}`} aria-label={`${rank}${card.suit}`} onClick={onClick}>
      <span className="card-rank">{rank}</span>
      <span className="card-suit"><SuitIcon suit={card.suit} /></span>
    </div>
  );
}

export function EmptyCardSlot({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return <div className={`card card-${size} card-slot`} />;
}
