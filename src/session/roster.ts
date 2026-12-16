import { NewPlayer } from '../engine';
import { BotMeta, Difficulty, PERSONALITIES } from '../bots';
import { DifficultySetting } from './settings';

const NAMES = [
  'Ava', 'Ben', 'Carmen', 'Dmitri', 'Elena', 'Felix', 'Grace', 'Hiro', 'Isla', 'Jonah', 'Kira', 'Leo',
  'Maya', 'Nico', 'Olive', 'Pablo', 'Quinn', 'Rosa', 'Sam', 'Tess', 'Uma', 'Victor', 'Wren', 'Yuki', 'Zane',
];
const LEVELS: Difficulty[] = ['easy', 'medium', 'hard'];

/** Create a bot whose name isn't already at the table. */
export function makeBot(
  difficulty: DifficultySetting,
  takenNames: string[],
  random: () => number,
  idSuffix: string,
): NewPlayer {
  const free = NAMES.filter((n) => !takenNames.includes(n));
  const name = free[Math.floor(random() * free.length)] ?? `Bot ${idSuffix}`;
  const personality = PERSONALITIES[Math.floor(random() * PERSONALITIES.length)];
  const level = difficulty === 'mixed' ? LEVELS[Math.floor(random() * 3)] : difficulty;
  const meta: BotMeta = { strategyId: 'heuristic', personalityId: personality.id, difficulty: level };
  return { id: `bot-${name.toLowerCase()}-${idSuffix}`, name, isHuman: false, meta };
}
