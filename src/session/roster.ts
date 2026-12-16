import { NewPlayer } from '../engine';
import { BotMeta, CAST, Difficulty } from '../bots';
import { DifficultySetting } from './settings';

const LEVELS: Difficulty[] = ['easy', 'medium', 'hard'];

/** Seat one of the regulars who isn't already at the table. */
export function makeBot(
  difficulty: DifficultySetting,
  takenNames: string[],
  random: () => number,
  idSuffix: string,
): NewPlayer {
  const free = CAST.filter((c) => !takenNames.includes(c.name));
  const c = free[Math.floor(random() * free.length)] ?? CAST[Math.floor(random() * CAST.length)];
  const level = difficulty === 'mixed' ? LEVELS[Math.floor(random() * 3)] : difficulty;
  const meta: BotMeta = { strategyId: 'heuristic', personalityId: c.personalityId, difficulty: level, castId: c.id };
  const name = free.length ? c.name : `${c.name} ${idSuffix}`;
  return { id: `bot-${c.id}-${idSuffix}`, name, isHuman: false, meta };
}
