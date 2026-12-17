/**
 * Connects a GameSession to React: runs bot turns on a timer, applies the
 * human's actions, autosaves, and triggers table talk. All game rules live
 * in the engine/session layers; this file only handles timing and effects.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getDrawTurn, getLegalActions, getVariant, PlayerAction } from '../engine';
import { BotMeta, getBotAction, getBotDraw, getCharacter, getPersonality, tendencies } from '../bots';
import { HandCategory } from '../engine';
import { Achievement, act, addChat, rivalryLabel, advanceHand, drawCards, GameSession, handInProgress, HUMAN_SEAT, nextHand, PlayerProfile, queueNextGame, rebuyHuman, recordHand, recordTournament, isRanked, rankedPatch } from '../session';
import { ChatService, sayTrue } from '../chat/chat';
import { handFacts, lineProblem } from '../chat/handFacts';
import { SaveStore, SlotId } from '../storage/saves';

export function useGame(
  initial: GameSession,
  store: SaveStore,
  chat: ChatService,
  profile: PlayerProfile,
  onProfile: (p: PlayerProfile) => void,
  /** While true (e.g. replaying a hand on the table) the next hand isn't dealt automatically. */
  paused = false,
) {
  const [ratingDelta, setRatingDelta] = useState<number | null>(null);
  /** Achievements earned by the hand that just ended (shown as a toast). */
  const [newAchievements, setNewAchievements] = useState<Achievement[]>([]);
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const [session, setSession] = useState(initial);
  const [thinking, setThinking] = useState<number | null>(null);
  const latest = useRef(session);
  latest.current = session;

  const legal = getLegalActions(session.game);
  const humanTurn = legal?.seat === HUMAN_SEAT;
  const drawTurn = getDrawTurn(session.game);
  const humanDrawTurn = drawTurn?.seat === HUMAN_SEAT ? drawTurn : null;
  const human = session.game.seats[HUMAN_SEAT];
  const humanInHand = human.status === 'active' || human.status === 'allin';

  // ---- Bot draws (Five Card Draw)
  useEffect(() => {
    if (!drawTurn || drawTurn.seat === HUMAN_SEAT) return;
    const snapshot = session;
    const seat = drawTurn.seat;
    setThinking(seat);
    const delay = humanInHand ? Math.max(400, session.settings.botDelayMs) : 250;
    const t = setTimeout(() => {
      const discard = getBotDraw(snapshot.game);
      setSession((cur) => (cur === snapshot ? drawCards(cur, seat, discard) : cur));
    }, delay);
    return () => clearTimeout(t);
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Bot turns
  useEffect(() => {
    if (!legal || legal.seat === HUMAN_SEAT) {
      if (!drawTurn || drawTurn.seat === HUMAN_SEAT) setThinking(null);
      return;
    }
    const snapshot = session;
    const seat = legal.seat;
    setThinking(seat);
    // Speed up once the human is out of the hand.
    const delay = humanInHand ? session.settings.botDelayMs : Math.min(250, session.settings.botDelayMs);
    let cancelled = false;
    const timer = setTimeout(async () => {
      const action = await getBotAction(snapshot.game, snapshot.model);
      if (cancelled) return;
      setSession((cur) => (cur === snapshot ? act(cur, seat, action) : cur));
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Pause at the end of each betting round so the last action can be seen,
  // then gather the chips and deal the next card (one card at a time when all-in).
  useEffect(() => {
    const h = session.game.hand;
    if (h?.phase !== 'street-end') return;
    const allInRunout = session.game.seats.filter((p) => p.status === 'active').length < 2 && session.game.seats.filter((p) => p.status === 'active' || p.status === 'allin').length > 1;
    const base = Math.min(1800, Math.max(900, session.settings.botDelayMs * 1.6));
    const pause = allInRunout ? Math.max(base, 1300) : humanInHand ? base : 600;
    const snapshot = session;
    const t = setTimeout(() => setSession((cur) => (cur === snapshot ? advanceHand(cur) : cur)), pause);
    return () => clearTimeout(t);
  }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- End of hand: autosave, table talk, auto-deal
  const lastHandSeen = useRef(session.game.handsPlayed);
  useEffect(() => {
    if (session.game.handsPlayed === lastHandSeen.current) return;
    lastHandSeen.current = session.game.handsPlayed;
    store.save('auto', session);
    // Update your lasting rating and record.
    let { profile: p, delta, unlocked } = recordHand(profileRef.current, session);
    if (session.settings.mode === 'tournament' && (session.status === 'won' || session.status === 'lost')) {
      const t = recordTournament(p, session);
      p = t.profile;
      delta += t.delta;
      unlocked = [...unlocked, ...t.unlocked];
    }
    onProfile(p);
    setRatingDelta(delta);
    if (unlocked.length) setNewAchievements(unlocked);
    // Replies can be slow: drop one that arrives after the next hand has started, so talk never refers to an old hand.
    const handNo = session.game.hand?.number;
    void maybeTalkAfterHand(session, chat, (seat, name, text) =>
      setSession((cur) => (cur.game.hand?.number === handNo ? addChat(cur, seat, name, text) : cur)),
      p,
    );
  }, [session, store, chat]);

  useEffect(() => {
    if (paused || !session.settings.autoDeal || handInProgress(session) || session.status !== 'playing' || !session.game.hand) return;
    const t = setTimeout(() => setSession((cur) => nextHand(cur)), 3500);
    return () => clearTimeout(t);
  }, [session, paused]);

  // Save before the tab closes, so mid-hand progress isn't lost.
  useEffect(() => {
    const onHide = () => store.save('auto', latest.current);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [store]);

  const humanDraw = useCallback((discard: number[]) => {
    setSession((cur) => {
      const t = getDrawTurn(cur.game);
      if (!t || t.seat !== HUMAN_SEAT) return cur;
      try {
        return drawCards(cur, HUMAN_SEAT, discard);
      } catch (e) {
        console.error(e);
        return cur;
      }
    });
  }, []);

  const humanAct = useCallback((action: PlayerAction) => {
    setSession((cur) => {
      const l = getLegalActions(cur.game);
      if (!l || l.seat !== HUMAN_SEAT) return cur;
      try {
        return act(cur, HUMAN_SEAT, action);
      } catch (e) {
        console.error(e);
        return cur;
      }
    });
  }, []);

  const deal = useCallback(() => {
    setRatingDelta(null);
    setSession((cur) => nextHand(cur));
  }, []);
  /** `weekRebuys`: ranked rebuys already made this week (sets the rebuy fee). */
  const rebuy = useCallback((weekRebuys?: number) => setSession((cur) => rebuyHuman(cur, weekRebuys)), []);
  const pickNextGame = useCallback((variantId: string | null) => setSession((cur) => queueNextGame(cur, variantId)), []);
  const saveTo = useCallback((slot: SlotId) => store.save(slot, latest.current), [store]);
  const updateSettings = useCallback(
    // Ranked tables keep their fixed rules whatever is asked for.
    (patch: Partial<GameSession['settings']>) => setSession((cur) => ({ ...cur, settings: isRanked(cur.settings) ? rankedPatch(cur.settings, patch) : { ...cur.settings, ...patch } })),
    [],
  );

  const sendChat = useCallback(
    async (text: string) => {
      const cur = addChat(latest.current, HUMAN_SEAT, latest.current.game.seats[HUMAN_SEAT].name, text);
      setSession((s) => addChat(s, HUMAN_SEAT, s.game.seats[HUMAN_SEAT].name, text));
      if (!chat.enabled) return;
      // A bot who is still at the table answers; prefer one named in the message.
      const bots = cur.game.seats.map((p, i) => ({ p, i })).filter(({ p, i }) => i !== HUMAN_SEAT && p.stack + p.totalBet > 0);
      if (!bots.length) return;
      const named = bots.find(({ p }) => text.toLowerCase().includes(p.name.toLowerCase()));
      const pick = named ?? bots[Math.floor(Math.random() * bots.length)];
      const pers = getPersonality((pick.p.meta as BotMeta).personalityId);
      const facts = cur.game.hand?.result ? handFacts(cur.game, pick.i) : null;
      const line = await sayTrue(chat, {
        speaker: pick.p.name,
        personality: `${pers.name}: ${pers.style}`,
        voice: pers.voice,
        tableReads: tableReads(cur, pick.i, profileRef.current),
        game: gameTerms(cur.game.config.variantId),
        situation: publicSituation(cur),
        facts: facts?.text,
        recent: cur.chat.slice(-6).map((c) => `${c.speaker}: ${c.text}`),
        humanSaid: text,
      }, (l) => (facts ? lineProblem(l, facts) : null));
      if (line) setSession((s) => addChat(s, pick.i, pick.p.name, line));
    },
    [chat],
  );

  return { session, legal, humanTurn, humanDrawTurn, humanDraw, thinking, humanAct, deal, rebuy, pickNextGame, saveTo, sendChat, updateSettings, ratingDelta, newAchievements, clearAchievements: () => setNewAchievements([]) };
}

/**
 * What the table has noticed about each other player's style, from public
 * play only (the same stats the bots learn from).
 */
function tableReads(s: GameSession, speaker: number, profile?: PlayerProfile): string[] {
  const out: string[] = [];
  // Your own history with the human, if you're one of the regulars.
  const meta = s.game.seats[speaker]?.meta as BotMeta | undefined;
  const c = getCharacter(meta?.castId);
  const rec = c && profile?.rivals[c.id];
  if (c) out.push(`You are ${c.name} "${c.nickname}": ${c.bio}`);
  if (rec && rec.hands >= 10) {
    const lost = rec.showdowns - rec.beatThem;
    out.push(`Your history with the human: ${rec.hands} hands together; they beat you ${rec.beatThem} of ${rec.showdowns} showdowns and are ${rec.net >= 0 ? 'up' : 'down'} $${Math.abs(Math.round(rec.net))} against you${rivalryLabel(rec) ? ` (${rivalryLabel(rec)!.label === 'Nemesis' ? 'you own them' : lost < rec.beatThem ? 'a grudge: you want revenge' : 'a real rivalry'})` : ''}`);
  }
  s.game.seats.forEach((p, i) => {
    if (i === speaker || p.stack + p.totalBet <= 0) return;
    const stats = s.model.players[p.id];
    if (!stats || stats.hands < 6) return;
    const t = tendencies(s.model, p.id);
    const bits = [
      t.looseness > 0.45 ? 'plays lots of hands' : t.looseness < 0.2 ? 'very tight, rarely plays' : '',
      t.aggression > 0.6 ? 'bets and raises a lot' : t.aggression < 0.3 ? 'mostly just calls' : '',
      t.foldToBet > 0.6 ? 'folds to pressure' : t.foldToBet < 0.25 ? 'hard to push off a hand' : '',
      stats.riverBluffsShown > 0 ? `caught bluffing ${stats.riverBluffsShown}x` : '',
    ].filter(Boolean);
    if (bits.length) out.push(`${p.name}${i === HUMAN_SEAT ? ' (the human)' : ''}: ${bits.join(', ')}`);
  });
  return out.slice(0, 5);
}

/** The game being played, in the words the table should use. */
export function gameTerms(variantId: string): string {
  const v = getVariant(variantId);
  if (v.talk) return v.talk;
  const name = v.name;
  switch (variantId) {
    case 'draw':
      return `${name}. Five private cards each, one draw to swap cards. Betting rounds: before the draw and after the draw. There are no shared cards and no flop, turn or river.`;
    case 'stud':
      return `${name}. No shared cards; each player gets seven cards, four of them face up. Betting rounds: third, fourth, fifth, sixth and seventh street (seventh street is also called the river). There is no flop or turn.`;
    case 'omaha':
    case 'omaha-hilo':
      return `${name}. Four private cards each, five shared cards. Betting rounds: preflop, flop, turn and river.${variantId === 'omaha-hilo' ? ' The pot can be split between the best high and best low hand.' : ''}`;
    default:
      return `${name}. Two private cards each, five shared cards. Betting rounds: preflop, flop, turn and river.`;
  }
}

/** Notes a bluff that was shown down this hand: a bet or raise after the flop with nothing. */
function bluffNote(s: GameSession): string {
  const h = s.game.hand;
  const r = h?.result;
  if (!h || !r) return '';
  const notes: string[] = [];
  for (const shown of r.hands) {
    const aggressive = h.events.some(
      (e) => e.kind === 'action' && e.seat === shown.seat && e.street !== getVariant(s.game.config.variantId).streets[0].name && (e.action === 'bet' || e.action === 'raise'),
    );
    if (aggressive && !getVariant(s.game.config.variantId).lowball && shown.hand.category <= HandCategory.HighCard) notes.push(`${s.game.seats[shown.seat].name} was bluffing with nothing`);
  }
  return notes.length ? `. ${notes.join('; ')}` : '';
}

/** Public description of the table, safe to share with the chat service. */
function publicSituation(s: GameSession): string {
  const last = s.history[s.history.length - 1];
  const stacks = s.game.seats
    .filter((p) => p.stack + p.totalBet > 0)
    .map((p) => `${p.name} $${p.stack + p.totalBet}`)
    .join(', ');
  return `${last ? `Last hand: ${last.summary.join('; ')}. ` : ''}Chip counts: ${stacks}.`;
}

async function maybeTalkAfterHand(
  s: GameSession,
  chat: ChatService,
  post: (seat: number, name: string, text: string) => void,
  profile?: PlayerProfile,
) {
  if (!chat.enabled || Math.random() > 0.45) return;
  const r = s.game.hand?.result;
  if (!r) return;
  // The biggest winner or loser among the bots speaks.
  const bots = r.netChange.map((n, i) => ({ n, i })).filter(({ i }) => i !== HUMAN_SEAT && s.game.seats[i].meta);
  if (!bots.length) return;
  bots.sort((a, b) => Math.abs(b.n) - Math.abs(a.n));
  const { i, n } = bots[0];
  if (n === 0) return;
  const seat = s.game.seats[i];
  const pers = getPersonality((seat.meta as BotMeta).personalityId);
  const facts = handFacts(s.game, i);
  if (!facts) return;
  const line = await sayTrue(chat, {
    speaker: seat.name,
    personality: `${pers.name}: ${pers.style}`,
    voice: pers.voice,
    tableReads: tableReads(s, i, profile),
    game: gameTerms(s.game.config.variantId),
    situation: `Hand #${s.game.hand!.number} just ended${bluffNote(s)}.`,
    facts: facts.text,
    // Earlier lines are about earlier hands: leave them out so nothing gets mixed up.
    recent: [],
  }, (l) => lineProblem(l, facts));
  if (line) post(i, seat.name, line);
}
