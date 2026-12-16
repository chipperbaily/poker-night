import { createContext, useContext } from 'react';
import { Card, isWild, rankChar, WildRule } from '../../engine';

/** The wild cards in play, so every card on screen can show whether it's wild. */
export const WildContext = createContext<WildRule | null>(null);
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
  const wildRule = useContext(WildContext);
  if (faceDown || !card) return <div className={`${cls} card-back`} aria-label="hidden card" />;
  const wild = isWild(card, wildRule);
  if (card.joker)
    return (
      <div className={`${cls} card-joker ${wild ? 'card-wild' : ''}`} aria-label="joker" onClick={onClick}>
        <span className="card-rank">🃏</span>
        <span className="card-joker-word">JOKER</span>
      </div>
    );
  const red = card.suit === 'h' || card.suit === 'd';
  const rank = rankChar(card.rank).replace('T', '10');
  return (
    <div className={`${cls} ${red ? 'card-red' : 'card-black'} suit-${card.suit} ${wild ? 'card-wild' : ''}`} aria-label={`${rank}${card.suit}${wild ? ' (wild)' : ''}`} onClick={onClick}>
      <span className="card-rank">{rank}</span>
      <span className="card-suit"><SuitIcon suit={card.suit} /></span>
      {wild && <span className="card-wild-tag">WILD</span>}
    </div>
  );
}

export function EmptyCardSlot({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return <div className={`card card-${size} card-slot`} />;
}
