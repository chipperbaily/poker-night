/**
 * The regulars: named characters who keep turning up at your tables. Each
 * one always has the same personality, face and backstory, so you can get
 * to know them (and build up a rivalry) across games.
 *
 * Traditional English names, about one in five women. Ids never change: saved
 * rivalries and tell notes are keyed by id, so a renamed regular keeps their history.
 */
export interface Character {
  id: string;
  name: string;
  nickname: string;
  personalityId: string;
  avatar: string;
  bio: string;
}

export const CAST: Character[] = [
  { id: 'ava', name: 'Arthur', nickname: 'The Vault', personalityId: 'rock', avatar: '👨‍💼', bio: 'Retired bank auditor. Folds for hours, then bets the farm.' },
  { id: 'otto', name: 'Walter', nickname: 'Granite', personalityId: 'rock', avatar: '👴', bio: 'Has played the same Tuesday game since 1974. Never bluffed once.' },
  { id: 'victor', name: 'Edward', nickname: 'The Viper', personalityId: 'shark', avatar: '🐍', bio: 'Ex-pro who still plays like rent is due. Strikes when you are weak.' },
  { id: 'kira', name: 'Charles', nickname: 'Ice', personalityId: 'shark', avatar: '🥶', bio: 'Math student with a perfect poker face and no mercy.' },
  { id: 'zane', name: 'Harry', nickname: 'Wildfire', personalityId: 'maniac', avatar: '🤪', bio: 'Raises first, looks at his cards later. Sometimes.' },
  { id: 'tess', name: 'Freddie', nickname: 'Turbo', personalityId: 'maniac', avatar: '🏎️', bio: 'Race-car mechanic. Every pot is a drag race.' },
  { id: 'ben', name: 'Albert', nickname: 'The Phone Line', personalityId: 'station', avatar: '🧔', bio: 'Friendly guy who just has to see what you have. Every time.' },
  { id: 'rosa', name: 'Margaret', nickname: 'Curious Maggie', personalityId: 'station', avatar: '👵', bio: 'Grandmother of nine. Calls bets "to keep things interesting".' },
  { id: 'felix', name: 'Henry', nickname: 'The Professor', personalityId: 'professor', avatar: '🧑‍🏫', bio: 'Teaches probability. Can tell you your odds before you can.' },
  { id: 'isla', name: 'Eleanor', nickname: 'Doc', personalityId: 'professor', avatar: '👩‍🔬', bio: 'Research scientist. Treats every hand as an experiment.' },
  { id: 'nico', name: 'George', nickname: 'Lucky George', personalityId: 'gambler', avatar: '🍀', bio: 'Carries a rabbit\'s foot and chases every draw.' },
  { id: 'maya', name: 'Alice', nickname: 'Dice', personalityId: 'gambler', avatar: '🎰', bio: 'Las Vegas cocktail waitress turned player. Loves long shots.' },
  { id: 'grace', name: 'Jack', nickname: 'Tex', personalityId: 'cowboy', avatar: '🤠', bio: 'Ranch owner from Amarillo. Plays big and talks bigger.' },
  { id: 'hank', name: 'Thomas', nickname: 'Dusty', personalityId: 'cowboy', avatar: '🐴', bio: 'Rodeo clown with nerves of steel. All-in is his favourite word.' },
  { id: 'pablo', name: 'Oliver', nickname: 'The Magician', personalityId: 'trickster', avatar: '🎩', bio: 'Stage magician. Shows you one thing, holds another.' },
  { id: 'wren', name: 'Edith', nickname: 'Riddle', personalityId: 'trickster', avatar: '🦊', bio: 'Crossword champion who loves setting traps.' },
  { id: 'leo', name: 'Alfie', nickname: 'The Kid', personalityId: 'rookie', avatar: '🧒', bio: 'Learned poker last week from videos. Very excited about it.' },
  { id: 'uma', name: 'Billy', nickname: 'Newbie', personalityId: 'rookie', avatar: '🐣', bio: 'Came for the snacks, stayed for the cards.' },
  { id: 'dmitri', name: 'Harold', nickname: 'Grumpy H', personalityId: 'grump', avatar: '😤', bio: 'Complains about every card, folds most of them.' },
  { id: 'olive', name: 'Dorothy', nickname: 'Sourpuss', personalityId: 'grump', avatar: '🙎‍♀️', bio: 'Thinks everyone else gets lucky. Might be right.' },
  { id: 'yuki', name: 'Robert', nickname: 'Still Water', personalityId: 'zen', avatar: '🧘', bio: 'Meditation teacher. Wins and loses with the same smile.' },
  { id: 'carmen', name: 'James', nickname: 'Lotus', personalityId: 'zen', avatar: '🌸', bio: 'Yoga instructor. Patient as a mountain.' },
  { id: 'sam', name: 'Slick Sam', nickname: 'The Talker', personalityId: 'hustler', avatar: '🕶️', bio: 'Will tell you he has nothing. He might even mean it.' },
  { id: 'quinn', name: 'Richard', nickname: 'Smooth', personalityId: 'hustler', avatar: '💼', bio: 'Used-car salesman. Sells bluffs at full price.' },
];

export function getCharacter(id: string | undefined): Character | undefined {
  return id ? CAST.find((c) => c.id === id) : undefined;
}
