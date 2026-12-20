import { useEffect, useMemo, useRef, useState } from 'react';
import { canStartHand, describeWild, getLegalActions, getPlayerView, getVariant, isDrawGame, isStudGame, listBettingStructures, PlayerAction, wildRuleFor } from '../../engine';
import { applyAnimSpeed } from '../motion';
import { Tour } from '../components/Tour';
import { CoachAdvice, drawsLeft, getCoachAdvice, suggestDraw } from '../../bots';
import { RulesDialog } from '../components/RulesDialog';
import { ShareDialog } from '../components/ShareDialog';
import { GameSwitchDialog } from '../components/GameSwitch';
import { AiCoachDialog } from '../components/AiCoachDialog';
import { AI_COACH_SYSTEM, handPrompt } from '../aiCoach';
import { ReplayDialog } from '../components/ReplayDialog';
import { ReplayBar } from '../components/ReplayBar';
import { getSoundOn, setSoundOn, soundForEvent, sounds } from '../sound';
import { applyBack, applyTheme, BACKS, getBack, getTheme, isUnlocked, LookOption, THEMES } from '../look';
import { DrawBar } from '../components/DrawBar';
import { getBigMode, setBigMode } from '../prefs';
import { applyRealTable, buzz, getCoachOn, getHaptics, getPeekAlways, getRealTable, getStreetBanner, getTourDone, getUndoGrace, setCoachOn, setHaptics, setPeekAlways, setRealTable, setStreetBanner, setTourDone, setUndoGrace } from '../prefs';
import { isRanked, opponentSkill, rankOf, rebuyFeeDollars, TIERS, weekKey as weekOf } from '../../session';
import { loadBankroll, saveBankroll } from '../../storage/ranked';
import { BOT_SPEEDS, BUST_PENALTY, GameSession, HUMAN_SEAT, nextDealerSeat, ReplayStep, replaySteps, PlayerProfile, ratingTitle, sessionNet } from '../../session';
import { blindLevelFor } from '../../session/tournament';
import { CHAT_MODELS, ChatConfig, ChatMode, chatModelFor, ChatService, checkLocalChat, LocalChatStatus, localChatPossible } from '../../chat/chat';
import { applyDeckStyle, DeckStyle, getDeckStyle } from '../prefs';
import { CardView, WildContext } from '../components/CardView';
import { SaveStore, SLOT_IDS, SlotId } from '../../storage/saves';
import { useGame } from '../useGame';
import { money } from '../describe';
import { Table } from '../components/Table';
import { ActionBar, seatActionButtons } from '../components/ActionBar';
import { ResultPanel } from '../components/ResultPanel';
import { HandInsight } from '../components/HandInsight';
import { CoachBox } from '../components/CoachBox';
import { SidePanel } from '../components/SidePanel';
import type { RoomInfo } from '../../online/protocol';
import { EmoteButton, Standings, useEmotes } from '../online/extras';
import { useEscape } from '../components/useEscape';
import { ensureAccount, rankedBoard, reportHandOnce, reportRankedStack, reportRankedHandOnce, reportRankedRebuy, socialAvailable, useSocial } from '../social/socialClient';

interface Props {
  initial: GameSession;
  store: SaveStore;
  chat: ChatService;
  onExit: () => void;
  onNewGame: () => void;
  chatConfig: ChatConfig;
  onChatChange: (c: ChatConfig) => void;
  profile: PlayerProfile;
  onProfile: (p: PlayerProfile) => void;
  /** Playing in an online room: the room server runs the table. */
  online?: OnlineProps;
}

/** What the screen needs to run a game: local play (useGame) or an online room. */
export type GameController = ReturnType<typeof useGame>;

export interface OnlineProps {
  controller: GameController;
  room: RoomInfo;
  status: 'connecting' | 'open' | 'reconnecting' | 'closed';
  /** Round trip to the room server in ms, from the latest heartbeat. */
  rtt: number | null;
  /** When `room` arrived, for counting down its timers. */
  receivedAt: number;
  onLeave: () => void;
  notice: string | null;
  /** The room code, QR code and link. */
  invite: React.ReactNode;
  /** Pause or resume (only while you're the only person in the room). */
  onPause: (on: boolean) => void;
  onEmote: (emote: string) => void;
  /** Owner, between hands: a fresh game now, or back to the lobby. */
  onRematch: (lobby: boolean) => void;
}

/** How long an all-in or big bet can still be undone. */
const GRACE_MS = 2500;

export function GameScreen({ initial, store, chat, onExit, onNewGame, chatConfig, onChatChange, profile, onProfile, online }: Props) {
  // Replaying a finished hand on the table: the steps and where you are.
  const [tableReplay, setTableReplay] = useState<{ number: number; steps: ReplayStep[]; k: number } | null>(null);
  // A screen is either online or local for its whole life, so the hooks called here never change order.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const g = online ? online.controller : useGame(initial, store, chat, profile, onProfile, tableReplay !== null);
  const isHost = !!online && online.room.you === online.room.hostId;
  const { session, legal, humanTurn } = g;
  const emotes = useEmotes(online?.room, online?.receivedAt ?? 0);
  const handInProgressNow = !!session.game.hand && session.game.hand.phase !== 'complete';
  const [dialog, setDialog] = useState<null | 'save' | 'settings' | 'rules' | 'game-rules' | 'games' | 'share' | 'invite'>(null);
  const [toast, setToast] = useState<string | null>(null);
  // Switch games and Save opened from Settings go back to Settings on Escape, ✕ or Cancel.
  const fromSettings = useRef(false);
  const backOut = () => {
    const back = fromSettings.current;
    fromSettings.current = false;
    setDialog(back ? 'settings' : null);
  };
  // Hide the right-hand column (log, history, chat) to give the table more room.
  const [sideHidden, setSideHiddenState] = useState(() => localStorage.getItem('holdem.sideHidden') === '1');
  const setSideHidden = (v: boolean) => {
    localStorage.setItem('holdem.sideHidden', v ? '1' : '0');
    setSideHiddenState(v);
  };
  const [replay, setReplay] = useState<number | null>(null);
  /** The hand the AI coach is reviewing. */
  const [aiHand, setAiHand] = useState<number | null>(null);
  // Moving up (or down) a rank is announced.
  const lastRank = useRef(rankOf(profile.rating).title);
  useEffect(() => {
    const r = rankOf(profile.rating);
    if (r.title === lastRank.current) return;
    const up = TITLE_ORDER.indexOf(r.title) > TITLE_ORDER.indexOf(lastRank.current);
    // Dropping a rank is only announced once you're 10 points under the line, so a point or two
    // either side of it doesn't flash "Down to..." and "Promoted to..." hand after hand.
    if (!up && rankOf(profile.rating + 10).title === lastRank.current) return;
    lastRank.current = r.title;
    // Ranked tables announce ranked tiers instead (below), so the two ladders don't get mixed up.
    if (!online && !isRanked(session.settings)) flash(up ? `${r.icon} Promoted to ${r.title}!` : `${r.icon} Down to ${r.title}. Win it back!`);
  }, [profile.rating]); // eslint-disable-line react-hooks/exhaustive-deps
  // Newly earned achievements pop up for a few seconds.
  useEffect(() => {
    if (!g.newAchievements.length) return;
    const t = setTimeout(g.clearAchievements, 6000);
    return () => clearTimeout(t);
  }, [g.newAchievements]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ranked: fixed rules, Real table mode always on, results count toward the ranked board and your skill rating.
  const ranked = isRanked(session.settings);
  const social = useSocial();
  // Ranked: make sure this device has an account (a ranked room joined from a link may be the
  // first thing you ever do), or your ranked hands wouldn't count; and show your tier.
  useEffect(() => {
    if (!ranked || !socialAvailable()) return;
    void ensureAccount()
      .then(() => rankedBoard())
      .catch(() => {});
  }, [ranked]);
  // Ranked: moving up (or down) a tier is announced at the table.
  const lastTier = useRef<number | null>(null);
  useEffect(() => {
    const t = social.ranked?.tier;
    if (!ranked || t === undefined) return;
    const before = lastTier.current;
    lastTier.current = t;
    if (before === null || before === t) return;
    const tier = TIERS[t];
    flash(t > before ? `${tier.icon} Up to ${tier.name}! Your table gets tougher next game.` : `${tier.icon} Down to ${tier.name}. Win it back!`);
  }, [ranked, social.ranked?.tier]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each finished hand counts toward the weekly friends leaderboard (if you've set up Friends):
  // the ranked board for ranked hands, the casual board for the rest.
  const doneHand = session.game.hand?.phase === 'complete' ? session.game.hand : null;
  useEffect(() => {
    const r = doneHand?.result;
    if (!doneHand || !r || doneHand.startStacks[HUMAN_SEAT] === 0) return;
    const where = online ? `room-${online.room.code}-${online.room.gamesPlayed}` : session.id;
    const net = r.netChange[HUMAN_SEAT];
    if (ranked) {
      const opp = opponentSkill(session);
      reportRankedHandOnce(`${where}#${doneHand.number}`, net / session.game.config.bigBlind, opp.skill, opp.people);
    } else reportHandOnce(`${where}#${doneHand.number}`, session.game.config.variantId, net, session.game.config.bigBlind);
  }, [doneHand?.number, !!doneHand?.result]); // eslint-disable-line react-hooks/exhaustive-deps
  // Solo ranked: your chips carry over to your next ranked game this week. Chips already in the
  // pot aren't counted, so walking away from a hand you're losing doesn't get them back.
  const myStack = session.game.seats[HUMAN_SEAT].stack;
  useEffect(() => {
    if (!ranked || online) return;
    const bank = loadBankroll();
    // A game started last week doesn't carry into this week's fresh bankroll.
    if (bank.week !== weekOf(session.createdAt)) return;
    saveBankroll({ ...bank, stack: myStack });
    // ...and on your account, so it follows you to your other devices.
    reportRankedStack(myStack);
  }, [ranked, myStack]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rebuys this week: the most this device or your account knows of (the fee follows your
  // account, so a fresh bankroll on a second device doesn't get the free rebuy again).
  const weekRebuys = ranked && !online ? Math.max(loadBankroll().rebuys, social.ranked?.week.rebuys ?? 0) : 0;
  const nextRebuyFee = ranked ? rebuyFeeDollars((online ? social.ranked?.week.rebuys ?? 0 : weekRebuys) + 1) : 0;
  const rebuyNow = () => {
    if (ranked) {
      if (!online) {
        const bank = loadBankroll();
        g.rebuy(weekRebuys);
        saveBankroll({ ...bank, rebuys: weekRebuys + 1 });
      } else g.rebuy();
      reportRankedRebuy();
    } else g.rebuy();
  };
  const replayRecord = replay === null ? null : session.history.find((r) => r.number === replay) ?? null;
  const replayed = tableReplay ? session.history.find((r) => r.number === tableReplay.number) ?? null : null;
  /** Replay on the table when the hand can be rebuilt and no hand is being played; otherwise in a window. */
  const openReplay = (n: number) => {
    const rec = session.history.find((r) => r.number === n);
    const cur = session.game.hand;
    const steps = rec && (!cur || cur.phase === 'complete') ? replaySteps(rec) : null;
    if (steps) {
      const first = steps.findIndex((st) => rec!.decisions?.some((d) => d.eventIndex === st.eventIndex));
      setTableReplay({ number: n, steps, k: Math.max(0, first) });
    } else setReplay(n);
  };
  const hand = session.game.hand;
  const me = session.game.seats[HUMAN_SEAT];
  const handOver = !hand || hand.phase === 'complete';
  const net = sessionNet(session);
  const inHand = !!hand && me.holeCards.length > 0 && (me.status === 'active' || me.status === 'allin');
  // Sounds: the newest table event, your turn, and new achievements.
  const eventCount = hand?.events.length ?? 0;
  const lastHeard = useRef({ hand: 0, count: 0 });
  useEffect(() => {
    if (!hand) return;
    const seen = lastHeard.current.hand === hand.number ? lastHeard.current.count : 0;
    lastHeard.current = { hand: hand.number, count: eventCount };
    const fresh = hand.events.slice(seen).map((e) => soundForEvent(e, HUMAN_SEAT)).filter(Boolean);
    // Many events can land at once (e.g. blinds and the deal): play just the last couple.
    fresh.slice(-2).forEach((play, i) => setTimeout(play!, i * 90));
  }, [hand?.number, eventCount]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (humanTurn || g.humanDrawTurn) (online ? sounds.yourTurn : sounds.turn)();
  }, [humanTurn, !!g.humanDrawTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (g.newAchievements.length) sounds.achievement();
  }, [g.newAchievements]);
  // Animations follow the bot speed (Instant = none).
  useEffect(() => applyAnimSpeed(session.settings.botDelayMs), [session.settings.botDelayMs]);
  // Phones: a short buzz on your turn and a happy one when you win a pot.
  useEffect(() => {
    if (humanTurn || g.humanDrawTurn) buzz(online ? [90, 70, 90] : 25);
  }, [humanTurn, !!g.humanDrawTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Online, in another tab or app: the page title says it's your turn.
  const myTurnOnline = !!online && !online.room.paused && !!(humanTurn || g.humanDrawTurn);
  useEffect(() => {
    if (!myTurnOnline) return;
    const before = document.title;
    let on = false;
    const t = setInterval(() => {
      on = !on;
      document.title = on && document.hidden ? '🔔 Your turn!' : before;
    }, 1000);
    return () => {
      clearInterval(t);
      document.title = before;
    };
  }, [myTurnOnline]);
  const iWon = !!hand && hand.phase === 'complete' && hand.events.some((e) => e.kind === 'award' && e.seats.includes(HUMAN_SEAT));
  useEffect(() => {
    if (iWon) buzz([40, 60, 40]);
  }, [hand?.number, iWon]); // eslint-disable-line react-hooks/exhaustive-deps

  // Undo grace: an all-in or a big bet waits a moment before it counts, in case it was a misclick.
  const [pending, setPending] = useState<{ action: PlayerAction; label: string } | null>(null);
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => {
      setPending(null);
      g.humanAct(pending.action);
    }, GRACE_MS);
    return () => clearTimeout(t);
  }, [pending]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPending(null), [hand?.number]);
  const act = (a: PlayerAction) => {
    if (!legal || !getUndoGrace() || ranked) return g.humanAct(a);
    const put = a.type === 'raise' ? a.to - me.betThisStreet : a.type === 'call' ? legal.callAmount : 0;
    const allIn = put >= me.stack && put > 0;
    const big = a.type === 'raise' && put >= me.stack / 2;
    if (!allIn && !big) return g.humanAct(a);
    const label = allIn ? `All-in ${money(me.stack)}` : `${legal.isOpeningBet ? 'Bet' : 'Raise to'} ${money(a.type === 'raise' ? a.to : 0)}`;
    setPending({ action: a, label });
  };
  // Not in online rooms: people are waiting on you there. It opens at your next solo game instead.
  const [tourOpen, setTourOpen] = useState(() => !online && !getTourDone());
  const insightIdle = !hand ? 'Waiting for the deal' : me.status === 'folded' ? 'You folded this hand' : !inHand ? 'Sitting out' : undefined;
  // After everyone folds you can choose to see what the winner had.
  const [peekHand, setPeekHand] = useState<number | null>(null);
  const uncontestedWinner =
    hand?.phase === 'complete' && hand.result && hand.result.hands.length === 0 ? hand.result.pots[0]?.winners[0] ?? null : null;
  // Ranked plays like a real table: nobody sees cards that weren't shown.
  const peekSeat = !ranked && uncontestedWinner !== null && uncontestedWinner !== HUMAN_SEAT && (peekHand === hand?.number || getPeekAlways()) ? uncontestedWinner : null;
  const canDeal = handOver && session.status === 'playing' && canStartHand(session.game);

  // Coach mode: work out advice from the player's own view once it's their turn.
  const [realTablePref, setRealTableState] = useState(getRealTable);
  const realTable = realTablePref || ranked;
  // Hints are hidden with one class on the page; ranked tables set it whatever your preference, and put it back after.
  useEffect(() => {
    document.documentElement.classList.toggle('real-table', realTable);
    return () => void applyRealTable();
  }, [realTable]);
  const toggleReal = (on: boolean) => {
    setRealTable(on);
    setRealTableState(on);
  };
  const [coachOnPref, setCoachOnState] = useState(getCoachOn);
  // Real table mode switches the coach off too.
  const coachOn = coachOnPref && !realTable;
  const toggleCoach = (on: boolean) => {
    setCoachOn(on);
    setCoachOnState(on);
    if (on && realTable) toggleReal(false);
  };
  const [advice, setAdvice] = useState<CoachAdvice | null>(null);
  useEffect(() => {
    setAdvice(null);
    const l = getLegalActions(session.game);
    if (!coachOn || !l || l.seat !== HUMAN_SEAT) return;
    // Let the buttons paint first; the simulation takes a moment.
    const t = setTimeout(() => {
      try {
        setAdvice(getCoachAdvice(getPlayerView(session.game, HUMAN_SEAT), HUMAN_SEAT, l, session.model));
      } catch (err) {
        console.error('Coach failed', err);
      }
    }, 40);
    return () => clearTimeout(t);
  }, [coachOn, session.game, session.model]);
  const wildRule = wildRuleFor(session.game.config, session.game.hand);
  // The coach's pick for a draw, throw-away or pass (from your own view only).
  const drawSuggest = useMemo(
    () => (coachOn && g.humanDrawTurn ? suggestDraw(getPlayerView(session.game, HUMAN_SEAT), HUMAN_SEAT, () => 0.5) : null),
    [coachOn, !!g.humanDrawTurn, session.game], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const curVariant = getVariant(session.game.config.variantId);
  const myDrawsLeft = hand && isDrawGame(curVariant) ? drawsLeft(session.game, curVariant, HUMAN_SEAT) : 0;

  // Deal the first hand straight away for a brand-new game.
  useEffect(() => {
    if (!session.game.hand && session.status === 'playing') g.deal();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Space / Enter deals the next hand.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if ((e.key === ' ' || e.key === 'Enter') && canDeal) {
        e.preventDefault();
        g.deal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canDeal, g]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2000);
  };

  const level =
    session.settings.mode === 'tournament'
      ? blindLevelFor(Math.max(1, session.game.handsPlayed), session.settings.handsPerLevel, session.settings.smallBlind, session.settings.bigBlind)
      : null;

  const insightEl = (
              <HandInsight
              hole={tableReplay ? tableReplay.steps[tableReplay.k].state.seats[HUMAN_SEAT].holeCards : me.holeCards}
              board={tableReplay ? tableReplay.steps[tableReplay.k].state.hand?.board ?? [] : hand?.board ?? []}
              variantId={tableReplay ? tableReplay.steps[tableReplay.k].state.config.variantId : session.game.config.variantId}
              idle={tableReplay ? undefined : insightIdle}
              drawPhase={!tableReplay && myDrawsLeft > 0 && (hand?.phase === 'draw' || hand?.streetIndex === 0)}
              drawsLeft={Math.max(1, myDrawsLeft)}
              opponents={(tableReplay ? tableReplay.steps[tableReplay.k].state : session.game).seats.filter((x, i) => i !== HUMAN_SEAT && (x.status === 'active' || x.status === 'allin')).length || undefined}
            />
  );
  const tableInfo = (
        <>
          {hand ? `Hand #${hand.number}` : 'New table'} ·{' '}
          {isStudGame(curVariant)
            ? `Ante ${money(session.game.config.ante)} · Bring-in ${money(session.game.config.smallBlind)}`
            : `Blinds ${money(session.game.config.smallBlind)}/${money(session.game.config.bigBlind)}`}
          {level && ` · Level ${level.level}`} · {session.game.config.bettingId.replace('-', ' ')}{session.game.config.variantId !== 'holdem' && ` ${getVariant(session.game.config.variantId).name}`}
          {wildRule && <span className="wild-tag"> · {session.game.config.wild === 'follow-queen' ? `Follow the Queen: ${describeWild(wildRule).toLowerCase()}` : describeWild(wildRule)}</span>}
          {session.nextGame && <span className="next-game-tag"> · next: {getVariant(session.nextGame).name}</span>}
        </>
  );
  return (
    <WildContext.Provider value={wildRule}>
    <div className="game">
      {myTurnOnline && <div className="turn-glow" aria-hidden />}
      <header className="topbar">
        {online ? (
          <button className="btn btn-small" onClick={() => setDialog('invite')} title="The room: invite friends, see who's here, or leave">☰<span className="hide-narrow"> Room</span></button>
        ) : (
          <button className="btn btn-small nav-toggle" onClick={onExit} title="Home screen (your game is saved; tap ☰ there to come back)">☰<span className="hide-narrow"> Home</span></button>
        )}
        <div className="topbar-info">{tableInfo}</div>
        <div className="topbar-btns">
          {online ? (
            <ConnPill online={online} onClick={() => setDialog('invite')} />
          ) : null}
          {online && (online.room.canPause || online.room.paused) && (
            <button className={`btn btn-small ${online.room.paused ? 'btn-on' : ''}`} onClick={() => online.onPause(!online.room.paused)} title={online.room.paused ? 'Resume the game' : "Pause the game (you're the only person here)"}>
              {online.room.paused ? '▶' : '⏸'}<span className="hide-narrow">{online.room.paused ? ' Resume' : ' Pause'}</span>
            </button>
          )}
          {online || ranked ? null : (
            <span className="topbar-stat" title="Your casual rating. Wins count more than losses, so steady play climbs; going broke costs a few points. Ranked games have their own tiers.">
              ⭐ {Math.round(profile.rating).toLocaleString()} <span className="muted">{ratingTitle(profile.rating)}</span>
            </span>
          )}
          <span className={`topbar-stat ${net > 0 ? 'pos' : net < 0 ? 'neg' : ''}`} title="Win/loss this game, counting rebuys">
            <span className="hide-narrow">Session </span>{net > 0 ? '+' : net < 0 ? '−' : ''}{money(Math.abs(net))}
          </span>
          {ranked ? (
            <span className="topbar-stat ranked-badge" title="Ranked: classic games, fixed $5/$10 stakes, Real table mode (no coach, hints or undo). Counts toward the ranked board and your skill rating.">
              🏆<span className="hide-phone"> Ranked</span>
              {social.ranked && (
                <span className="ranked-tier-tag">
                  {' '}{TIERS[social.ranked.tier].icon}<span className="hide-narrow"> {social.ranked.skill.toLocaleString()}</span>
                </span>
              )}
            </span>
          ) : (
            <>
              <button className={`btn btn-small real-toggle ${realTable ? 'btn-on' : ''}`} onClick={() => toggleReal(!realTable)} title="Real table mode: no hints, odds, board notes or coach. Just you and the cards.">
                Real<span className="hide-phone"> table</span>
              </button>
              <button className={`btn btn-small coach-toggle ${coachOn ? 'btn-on' : ''}`} onClick={() => toggleCoach(!coachOn)} title="Coach mode: win chance, pot odds and a suggested play">
                🎓{coachOn && <span className="hide-phone"> Coach on</span>}
              </button>
            </>
          )}
          <button className="btn btn-small" onClick={() => setDialog('rules')} title="How to play this game, hand rankings and rules">?</button>
          <button className="btn btn-small" onClick={() => setDialog('settings')}>⚙</button>
          <button className="btn btn-small hide-phone" onClick={() => setSideHidden(!sideHidden)} title={sideHidden ? 'Show the side panel (hand log, history, chat)' : 'Hide the side panel for a bigger table'}>
            {sideHidden ? '⇤' : '⇥'}
          </button>
        </div>
      </header>

      <main className={`game-main ${sideHidden ? 'side-hidden' : ''}`}>
        <div className="table-area">
          <div className="table-info">{tableInfo}</div>
          {tableReplay && <div className="replay-flag">🎬 Replay · hand #{tableReplay.number}</div>}
          <Table
            session={tableReplay ? { ...session, game: tableReplay.steps[tableReplay.k].state, chat: [], tells: [] } : session}
            thinking={tableReplay ? null : g.thinking}
            peekSeat={tableReplay ? null : peekSeat}
            rivals={profile.rivals}
            myRating={ranked ? undefined : profile.rating}
            tellNotes={profile.tellNotes}
            corner={!tableReplay && coachOn && humanTurn && legal ? <CoachBox advice={advice} /> : !tableReplay && g.humanDrawTurn && drawSuggest ? <div id="draw-coach-slot" /> : null}
            cornerLeft={insightEl}
            seatActions={!tableReplay && humanTurn && legal && !pending ? seatActionButtons({ legal, stack: me.stack, onAct: act, coach: advice, coachOn }) : null}
            emotes={tableReplay ? undefined : emotes}
          />
          {online && !tableReplay && online.room.players.length > 1 && <EmoteButton onEmote={online.onEmote} />}
          <div className="dock">
          <div className="controls">
            {tableReplay && replayed ? (
              <ReplayBar
                record={replayed}
                steps={tableReplay.steps}
                k={tableReplay.k}
                setK={(k) => setTableReplay((t) => (t ? { ...t, k } : t))}
                seats={session.game.seats}
                onExit={() => setTableReplay(null)}
              />
            ) : session.status !== 'playing' ? (
              <EndPanel session={session} onRebuy={rebuyNow} rebuyFee={nextRebuyFee} onNewGame={onNewGame} onExit={onExit} online={online} />
            ) : g.humanDrawTurn ? (
              <DrawBar
                key={`${hand!.number}-${hand!.events.length}`}
                cards={me.holeCards}
                turn={g.humanDrawTurn}
                passTo={g.humanDrawTurn.passTo !== undefined ? session.game.seats[g.humanDrawTurn.passTo].name : undefined}
                drawsLeft={myDrawsLeft}
                onDraw={g.humanDraw}
                suggest={drawSuggest}
              />
            ) : humanTurn && legal && pending ? (
              <div className="grace-bar" role="status">
                <div className="grace-text">
                  <strong>{pending.label}</strong> <span className="muted">in a moment…</span>
                </div>
                <button className="btn btn-fold grace-undo" onClick={() => setPending(null)} autoFocus>
                  Undo
                </button>
                <div className="grace-timer" style={{ animationDuration: `${GRACE_MS}ms` }} />
              </div>
            ) : humanTurn && legal ? (
              <>
                {online ? (
                  <div className="turn-wrap">
                    {online.room.paused ? (
                      <div className="your-turn-banner turn-paused">
                        <span>⏸ Paused · your turn</span>
                        <button className="btn btn-small turn-pause" onClick={() => online.onPause(false)}>▶ Resume</button>
                      </div>
                    ) : (
                    <div className="your-turn-banner">
                      <span>🔔 Your turn</span>
                      {online.room.canPause && (
                        <button className="btn btn-small turn-pause" onClick={() => online.onPause(true)} title="You're the only person here, so you can pause the game">
                          ⏸ Pause
                        </button>
                      )}
                    </div>
                    )}
                    <TurnClock online={online} />
                    <ActionBar legal={legal} stack={me.stack} betThisStreet={me.betThisStreet} bigBlind={session.game.config.bigBlind} onAct={act} coach={advice} coachOn={coachOn} seatButtons />
                  </div>
                ) : (
                  <ActionBar legal={legal} stack={me.stack} betThisStreet={me.betThisStreet} bigBlind={session.game.config.bigBlind} onAct={act} coach={advice} coachOn={coachOn} seatButtons />
                )}
                <div className="insight-under-bet">{insightEl}</div>
                {coachOn && <div className="coach-under-bet">{<CoachBox advice={advice} />}</div>}
              </>
            ) : hand?.phase === 'complete' && hand.result ? (
              <ResultPanel
                game={session.game}
                result={hand.result}
                onNext={g.deal}
                canDeal={canDeal}
                autoDeal={session.settings.autoDeal}
                ratingDelta={g.ratingDelta}
                decisions={session.history.find((r) => r.number === hand.number)?.decisions}
                onGames={!online || isHost ? () => { fromSettings.current = false; setDialog('games'); } : undefined}
                yourDeal={(!online || isHost) && (session.settings.gameSwitch ?? 'fixed') === 'dealer' && nextDealerSeat(session.game) === HUMAN_SEAT}
                onAskAi={chat.enabled && !realTable && session.history.some((r) => r.number === hand.number) ? () => setAiHand(hand.number) : undefined}
                onReview={session.history.some((r) => r.number === hand.number) ? () => openReplay(hand.number) : undefined}
                onPeek={!online && !ranked && uncontestedWinner !== null && uncontestedWinner !== HUMAN_SEAT && peekSeat === null ? () => setPeekHand(hand.number) : undefined}
              />
            ) : (
              <div className="waiting">
                {online?.room.paused ? (
                  <>⏸ Paused. <button className="btn btn-small btn-raise" onClick={() => online.onPause(false)}>▶ Resume</button></>
                ) : online && online.status !== 'open' ? (
                  <span className="wait-online wait-lost">⚠ Connection lost. Reconnecting… your seat is safe.</span>
                ) : online && g.thinking !== null ? (
                  <WaitingOn online={online} seat={g.thinking} name={session.game.seats[g.thinking].name} isBot={!session.game.seats[g.thinking].isHuman} drawing={hand?.phase === 'draw' ? drawWord(hand.drawMode) : ''} />
                ) : g.thinking !== null
                  ? <>{`Waiting for ${session.game.seats[g.thinking].name}${hand?.phase === 'draw' ? drawWord(hand.drawMode) : ''}…`}</>
                  : hand?.phase === 'street-end'
                    ? hand.street === 'river' || session.game.seats.filter((p) => p.status === 'active' || p.status === 'allin').length < 2
                      ? 'Betting is over…'
                      : 'Betting round over. Next card coming…'
                    : ''}
                {me.status === 'folded' && ' You folded. Fast-forwarding to the end of the hand.'}
              </div>
            )}
          </div>
          {!(humanTurn && legal && !pending) && <div className="insight-under-bet">{insightEl}</div>}
          </div>
        </div>
        <SidePanel session={session} chatEnabled={online ? true : chat.enabled} onSendChat={g.sendChat} onReplay={openReplay} />
      </main>

      {g.newAchievements.length > 0 && (
        // One line over the top bar, so it never covers cards. Full descriptions are in Stats.
        <div className="ach-toast" onClick={g.clearAchievements} title={g.newAchievements.map((a) => `${a.name}: ${a.description}`).join('\n')}>
          <span className="ach-icon">{g.newAchievements[0].icon}</span>
          <span className="ach-toast-title">
            Achievement: {g.newAchievements[0].name}
            {g.newAchievements.length > 1 && <span className="muted"> +{g.newAchievements.length - 1} more</span>}
          </span>
        </div>
      )}
      {aiHand !== null && (
        <AiCoachDialog
          title={`Coach's review of hand #${aiHand}`}
          onClose={() => setAiHand(null)}
          ask={() => {
            const rec = session.history.find((r) => r.number === aiHand);
            return rec ? chat.ask(AI_COACH_SYSTEM, handPrompt(rec, session.game.seats, session.game)) : Promise.resolve(null);
          }}
        />
      )}
      {replayRecord && <ReplayDialog record={replayRecord} seats={session.game.seats} onClose={() => setReplay(null)} />}
      {(dialog === 'rules' || dialog === 'game-rules') && (
        <RulesDialog onClose={() => setDialog(null)} variantId={session.game.config.variantId} config={session.game.config} start={dialog === 'game-rules' ? 'game' : 'rankings'} onTour={() => { setDialog(null); setTourOpen(true); }} />
      )}
      {dialog === 'share' && <ShareDialog onClose={() => setDialog(null)} />}
      {dialog === 'invite' && online && (
        <Modal title={`Room ${online.room.code}`} onClose={() => setDialog(null)}>
          {online.invite}
          <div className="small muted">
            {online.rtt !== null && <>Connection: {online.rtt} ms{online.rtt > 1500 ? ' (slow: try Wi-Fi)' : ''} · </>}At the table: {online.room.players.map((p) => `${p.name}${p.isHost ? ' 👑 (owner)' : ''}${p.connected ? '' : ' (away)'}`).join(', ')}
          </div>
          <Standings standings={online.room.standings} games={online.room.gamesPlayed} />
          {isHost && (
            <div className="field">
              <span>New game {handInProgressNow ? <span className="muted">(after this hand)</span> : null}</span>
              <div className="settings-row">
                <button className="btn btn-call" disabled={handInProgressNow} onClick={() => { online.onRematch(false); setDialog(null); }}>🔁 Start a fresh game</button>
                <button className="btn" disabled={handInProgressNow} onClick={() => { online.onRematch(true); setDialog(null); }}>Back to the lobby</button>
              </div>
              <small className="muted">Everyone starts again with fresh chips. This game counts toward tonight's standings.</small>
            </div>
          )}
          <div className="setup-btns">
            <button className="btn btn-fold" onClick={online.onLeave}>🚪 Leave room</button>
            <span className="small muted">A bot takes your seat and chips.</span>
          </div>
        </Modal>
      )}
      {online?.notice && <div className="toast">{online.notice}</div>}
      {dialog === 'games' && (
        <GameSwitchDialog session={session} onPick={g.pickNextGame} onChange={g.updateSettings} onClose={() => { fromSettings.current = false; setDialog(null); }} onCancel={backOut} onRules={() => setDialog('game-rules')} />
      )}
      {dialog === 'save' && (
        <Modal title="Save game" onClose={backOut}>
          <p className="muted">Your game also autosaves after every hand. Pick a slot to keep a copy.</p>
          {SLOT_IDS.filter((s) => s !== 'auto').map((slot) => {
            const existing = store.list().find((x) => x.slot === slot);
            return (
              <button
                key={slot}
                className="btn btn-call save-slot"
                onClick={() => {
                  g.saveTo(slot as SlotId);
                  fromSettings.current = false;
                  setDialog(null);
                  flash(`Saved to slot ${slot}`);
                }}
              >
                Slot {slot}
                <span className="btn-sub">
                  {existing ? `Overwrite: ${money(existing.chips)}, ${existing.handsPlayed} hands, ${new Date(existing.savedAt).toLocaleString()}` : 'Empty'}
                </span>
              </button>
            );
          })}
        </Modal>
      )}

      {dialog === 'settings' && (
        <SettingsDialog
          session={session}
          onClose={() => setDialog(null)}
          onChange={g.updateSettings}
          chatConfig={chatConfig}
          onChatChange={onChatChange}
          profile={profile}
          realTable={realTable}
          onRealTable={toggleReal}
          ranked={ranked}
          onGames={() => { fromSettings.current = true; setDialog('games'); }}
          onSave={() => { fromSettings.current = true; setDialog('save'); }}
          online={online ? { isHost, owner: online.room.players.find((p) => p.isHost)?.name ?? 'the room owner' } : undefined}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
      {tourOpen && <Tour ranked={isRanked(session.settings)} online={!!online} onDone={() => { setTourDone(); setTourOpen(false); }} />}
    </div>
    </WildContext.Provider>
  );
}

function EndPanel({ session, onRebuy, rebuyFee, onNewGame, onExit, online }: { session: GameSession; onRebuy: () => void; rebuyFee: number; onNewGame: () => void; onExit: () => void; online?: OnlineProps }) {
  const owner = online?.room.players.find((p) => p.isHost);
  const isOwner = !!online && online.room.you === online.room.hostId;
  const msg =
    session.status === 'won'
      ? online ? `🏆 You won! Everyone else is out after ${session.game.handsPlayed} hands.` : `🏆 You won! You beat every bot in ${session.game.handsPlayed} hands.`
      : session.status === 'lost'
        ? `You're out of the tournament after ${session.game.handsPlayed} hands.`
        : `You're out of chips.`;
  return (
    <div className="end-panel">
      <div className="result-head">{msg}</div>
      {session.game.hand?.result && <div className="result-summary">{session.game.hand.result.summary.join(' · ')}</div>}
      {online?.room.gameOver && !isOwner && <div className="result-why">Waiting for {owner?.name ?? 'the room owner'} (room owner) to start a rematch…</div>}
      {online && online.room.gameOver && <Standings standings={online.room.standings} games={online.room.gamesPlayed} />}
      {session.status === 'busted' && !online && session.settings.play !== 'ranked' && <div className="result-why">Going broke cost you {BUST_PENALTY} extra rating points. Rebuy and get them back!</div>}
      <div className="action-buttons">
        {session.status === 'busted' && (
          <button className="btn btn-raise" onClick={onRebuy} title={session.settings.play === 'ranked' ? 'Ranked: your first rebuy each week is free; after that each costs a little more (10%, 20%... of a buy-in), taken off your week.' : undefined}>
            Rebuy {money(session.settings.startingStack)}
            {rebuyFee > 0 && <span className="btn-sub">+{money(rebuyFee)} rebuy fee</span>}
          </button>
        )}
        {online ? (
          <>
            {online.room.gameOver && isOwner && (
              <>
                <button className="btn btn-raise" onClick={() => online.onRematch(false)}>🔁 Rematch</button>
                <button className="btn" onClick={() => online.onRematch(true)}>Change game</button>
              </>
            )}
            <button className="btn btn-fold" onClick={onExit}>Leave room</button>
          </>
        ) : (
          <>
            <button className="btn btn-call" onClick={onNewGame}>New game</button>
            <button className="btn" onClick={onExit}>Menu</button>
          </>
        )}
      </div>
    </div>
  );
}

const CHAT_MODES: { mode: ChatMode; label: string }[] = [
  { mode: 'off', label: 'Off' },
  // Only offered when it can work: under `npm run dev`, opened on the PC itself.
  ...(localChatPossible() ? [{ mode: 'local' as ChatMode, label: 'Claude Code (this PC)' }] : []),
  { mode: 'api', label: 'API key' },
];

const SAMPLE_CARDS = [
  { rank: 14, suit: 's' },
  { rank: 13, suit: 'h' },
  { rank: 12, suit: 'd' },
  { rank: 11, suit: 'c' },
] as const;

const TITLE_ORDER = ['Fish', 'Rookie', 'Regular', 'Grinder', 'Shark', 'Pro', 'Legend'];

function SettingsDialog({
  online,
  session,
  onClose,
  onChange,
  chatConfig,
  onChatChange,
  profile,
  realTable,
  onRealTable,
  onGames,
  onSave,
  ranked,
}: {
  ranked: boolean;
  onGames: () => void;
  onSave: () => void;
  realTable: boolean;
  onRealTable: (on: boolean) => void;
  /** Online rooms: only the host sets the bot speed, and bot table talk is off. */
  online?: { isHost: boolean; owner: string };
  session: GameSession;
  onClose: () => void;
  onChange: (p: Partial<GameSession['settings']>) => void;
  chatConfig: ChatConfig;
  onChatChange: (c: ChatConfig) => void;
  profile: PlayerProfile;
}) {
  const [soundOn, setSoundOnState] = useState(getSoundOn);
  const [theme, setTheme] = useState(getTheme);
  const [back, setBack] = useState(getBack);
  const [mode, setMode] = useState<ChatMode>(chatConfig.mode);
  const [key, setKey] = useState(chatConfig.apiKey);
  const [local, setLocal] = useState<LocalChatStatus | null>(null);
  const [deck, setDeck] = useState<DeckStyle>(getDeckStyle);
  const [banner, setBannerState] = useState(getStreetBanner);
  const [grace, setGraceState] = useState(getUndoGrace);
  const [haptics, setHapticsState] = useState(getHaptics);
  const [peekAlways, setPeekAlwaysState] = useState(getPeekAlways);
  useEffect(() => {
    if (mode === 'local' && !local) void checkLocalChat().then(setLocal);
  }, [mode, local]);
  const pickMode = (m: ChatMode) => {
    setMode(m);
    if (m !== 'api') onChatChange({ ...chatConfig, mode: m, apiKey: key });
  };
  const [tab, setTab] = useState<'table' | 'display' | 'feel' | 'talk'>(online && !online.isHost ? 'display' : 'table');
  const [big, setBigState] = useState(getBigMode);
  const st = session.settings;
  const host = !online || online.isHost;
  const tournament = st.mode === 'tournament';
  type SettingsTab = 'table' | 'display' | 'feel' | 'talk';
  const tabs: [SettingsTab, string][] = [
    ['table', 'Table'],
    ['display', 'Display'],
    ['feel', 'Sound & feel'],
    ...(online ? [] : ([['talk', 'Table talk']] as [SettingsTab, string][])),
  ];
  return (
    <Modal title="Settings" onClose={onClose} pop>
      <div className="choice settings-tabs" role="tablist">
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'table' && (
        <>
          {online && (
            <div className="owner-note">
              {online.isHost
                ? <>👑 You own this room: you pick the game and the table settings. If you leave (or are away for 30 seconds), the room passes to someone still here.</>
                : <>👑 <strong>{online.owner}</strong> owns this room and picks the game and table settings. If they leave, the room passes to someone still here.</>}
            </div>
          )}
          {host && (
            <div className="field">
              <span>Game</span>
              <div className="settings-row">
                <button type="button" className="btn btn-call" onClick={onGames}>
                  🔀 Switch games…
                </button>
              </div>
            </div>
          )}
          {!online && <small className="muted">Changes here start with the next hand.</small>}
          {ranked && (
            <div className="owner-note">
              🏆 Ranked table: $5/$10 with a $1,000 buy-in, each game's usual betting, your tier's bots and Real table mode. Only the classic games count. For anything else, play Casual.
            </div>
          )}
          {!online && !ranked && (
            <div className="field">
              <span>Bot level</span>
              <div className="choice">
                {(['easy', 'medium', 'hard', 'mixed'] as const).map((d) => (
                  <button key={d} className={st.difficulty === d ? 'on' : ''} onClick={() => onChange({ difficulty: d })}>
                    {d[0].toUpperCase() + d.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!online && !tournament && !ranked && (
            <div className="field">
              <span>Stakes (blinds)</span>
              <div className="choice">
                {STAKE_CHOICES.map(([a, b]) => (
                  <button key={b} className={st.bigBlind === b ? 'on' : ''} onClick={() => onChange({ smallBlind: a, bigBlind: b })}>
                    ${a}/${b}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!online && !ranked && (
            <div className="field">
              <span>Betting in {getVariant(session.game.config.variantId).name}</span>
              <div className="choice">
                {listBettingStructures().map((bs) => (
                  <button
                    key={bs.id}
                    className={session.game.config.bettingId === bs.id && st.bettingId === bs.id ? 'on' : ''}
                    onClick={() => onChange({ bettingId: bs.id, variantId: session.game.config.variantId })}
                  >
                    {bs.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!online && !tournament && !ranked && (
            <div className="field">
              <span>When a bot goes broke</span>
              <div className="choice">
                {(
                  [
                    ['replace', 'New bot sits down'],
                    ['leave', 'Table gets smaller'],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} className={st.bustPolicy === v ? 'on' : ''} onClick={() => onChange({ bustPolicy: v })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!online && tournament && (
            <div className="field">
              <span>Blinds go up every</span>
              <div className="choice">
                {[5, 10, 15, 20].map((n) => (
                  <button key={n} className={st.handsPerLevel === n ? 'on' : ''} onClick={() => onChange({ handsPerLevel: n })}>
                    {n} hands
                  </button>
                ))}
              </div>
            </div>
          )}
          {host && (
            <div className="field">
              <span>Bot speed{online ? ' (for the whole table)' : ''}</span>
              <div className="choice">
                {BOT_SPEEDS.map((b) => (
                  <button key={b.ms} className={st.botDelayMs === b.ms ? 'on' : ''} onClick={() => onChange({ botDelayMs: b.ms })}>
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!online && (
            <label className="field field-check">
              <input type="checkbox" checked={st.autoDeal} onChange={(e) => onChange({ autoDeal: e.target.checked })} />
              <span>Deal the next hand automatically</span>
            </label>
          )}
          {!online && <small className="muted">The number of opponents, starting chips and cash or tournament are set when you start a new game.</small>}
          {!online && (
            <div className="field settings-save">
              <button type="button" className="btn btn-call" onClick={onSave}>
                💾 Save game…
              </button>
            </div>
          )}
        </>
      )}
      {tab === 'display' && (
        <>
          <label className="field field-check">
            <input type="checkbox" checked={big} onChange={(e) => { setBigMode(e.target.checked); setBigState(e.target.checked); }} />
            <span>Bigger text and cards (yours and everyone else's)</span>
          </label>
          <label className="field field-check">
            <input type="checkbox" checked={realTable} disabled={ranked} onChange={(e) => onRealTable(e.target.checked)} />
            <span>
              Real table mode: no hints. Hides the "Your hand" strip, draw suggestions, odds, board notes, coach marks and the coach.{ranked ? ' (Always on at ranked tables.)' : ''}
            </span>
          </label>
          <label className="field field-check">
            <input type="checkbox" checked={banner && !realTable} disabled={realTable} onChange={(e) => { setStreetBanner(e.target.checked); setBannerState(e.target.checked); }} />
            <span>Show the street banner ("THE TURN") in the corner when a new card comes{realTable ? ' (off in real table mode)' : ''}</span>
          </label>
          <label className="field field-check">
            <input type="checkbox" checked={peekAlways && !ranked} disabled={ranked} onChange={(e) => { setPeekAlways(e.target.checked); setPeekAlwaysState(e.target.checked); }} />
            <span>When everyone folds, always show the winner's cards{ranked ? ' (not at ranked tables)' : ''}</span>
          </label>
          <LookPicker label="Table" options={THEMES} value={theme} profile={profile} onPick={(id) => { applyTheme(id); setTheme(id); }} />
          <LookPicker label="Card backs" options={BACKS} value={back} profile={profile} onPick={(id) => { applyBack(id); setBack(id); }} />
          <div className="field">
            <span>Card colors</span>
            <div className="choice">
              {(
                [
                  ['four-color', '4-color'],
                  ['classic', 'Classic red/black'],
                ] as const
              ).map(([d, label]) => (
                <button
                  key={d}
                  className={deck === d ? 'on' : ''}
                  onClick={() => {
                    applyDeckStyle(d);
                    setDeck(d);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="deck-preview">
              {SAMPLE_CARDS.map((c) => (
                <CardView key={c.suit} card={c} size="md" />
              ))}
            </div>
          </div>
        </>
      )}
      {tab === 'feel' && (
        <>
          <label className="field field-check">
            <input
              type="checkbox"
              checked={soundOn}
              onChange={(e) => {
                setSoundOn(e.target.checked);
                setSoundOnState(e.target.checked);
                if (e.target.checked) sounds.chips();
              }}
            />
            <span>🔊 Sound effects</span>
          </label>
          <label className="field field-check">
            <input type="checkbox" checked={haptics} onChange={(e) => { setHaptics(e.target.checked); setHapticsState(e.target.checked); if (e.target.checked) buzz(30); }} />
            <span>Vibrate on your turn and when you win (phones that support it)</span>
          </label>
          <label className="field field-check">
            <input type="checkbox" checked={grace && !ranked} disabled={ranked} onChange={(e) => { setUndoGrace(e.target.checked); setGraceState(e.target.checked); }} />
            <span>Undo grace: all-ins and big bets wait 2½ seconds, with an Undo button, before they count{ranked ? ' (not at ranked tables)' : ''}</span>
          </label>
        </>
      )}
      {tab === 'talk' && !online && (
      <div className="field">
        <span>Bot table talk</span>
        <small className="muted">Optional. Bots' poker decisions never use it; it only writes what they say.</small>
        <div className="choice">
          {CHAT_MODES.map((c) => (
            <button key={c.mode} className={mode === c.mode ? 'on' : ''} onClick={() => pickMode(c.mode)}>
              {c.label}
            </button>
          ))}
        </div>
        {mode !== 'off' && (
          <div className="choice">
            {CHAT_MODELS.map((m) => (
              <button
                key={m.id}
                className={chatModelFor({ ...chatConfig, mode }) === m.id ? 'on' : ''}
                onClick={() => onChatChange({ ...chatConfig, mode, apiKey: mode === 'api' ? key.trim() || chatConfig.apiKey : chatConfig.apiKey, model: m.id })}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
        {mode === 'local' && (
          <small className="muted">
            {!local
              ? 'Checking for Claude Code…'
              : local.available
                ? `✓ Using Claude Code ${local.version ?? ''} on this computer with ${CHAT_MODELS.find((m) => m.id === chatModelFor({ ...chatConfig, mode }))!.name}, through your existing sign-in. No API key needed.`
                : `✗ ${local.error ?? 'Claude Code not found.'} Install Claude Code and sign in, then restart "npm run dev".`}
          </small>
        )}
        {mode === 'api' && (
          <>
            <small className="muted">
              Using {CHAT_MODELS.find((m) => m.id === chatModelFor({ ...chatConfig, mode }))!.name}. Paste a Claude API key from console.anthropic.com. It stays in this browser only; each chat line is a small paid API call. Works anywhere, including the phone app.
            </small>
            <input type="password" value={key} placeholder="sk-ant-…" onChange={(e) => setKey(e.target.value)} />
            <div className="setup-btns">
              <button
                className="btn btn-small"
                disabled={!key.trim()}
                onClick={() => {
                  onChatChange({ ...chatConfig, mode: 'api', apiKey: key.trim() });
                  onClose();
                }}
              >
                Save key
              </button>
            </div>
          </>
        )}
      </div>
      )}
    </Modal>
  );
}

const STAKE_CHOICES = [
  [1, 2],
  [5, 10],
  [10, 20],
  [25, 50],
  [50, 100],
] as const;

function Modal({ title, onClose, children, pop }: { title: string; onClose: () => void; children: React.ReactNode; /** Opens as a panel that grows out of the ⚙ button. */ pop?: boolean }) {
  useEscape(onClose);
  return (
    <div className={`modal-bg ${pop ? 'modal-bg-pop' : ''}`} onClick={onClose}>
      <div className={`modal ${pop ? 'modal-pop' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn btn-small" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Swatches for table themes or card backs; locked ones say how to earn them. */
function LookPicker({ label, options, value, profile, onPick }: { label: string; options: LookOption[]; value: string; profile: PlayerProfile; onPick: (id: string) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="look-row">
        {options.map((o) => {
          const open = isUnlocked(o, profile);
          return (
            <button
              key={o.id}
              className={`look-swatch ${value === o.id ? 'on' : ''}`}
              disabled={!open}
              onClick={() => onPick(o.id)}
              title={open ? o.name : o.minRating ? `${o.name}: reach ⭐${o.minRating.toLocaleString()} (${ratingTitle(o.minRating)}) to unlock` : `${o.name}: earn ${o.needs} achievements to unlock`}
            >
              <span className="look-chip" style={{ background: o.swatch }}>{open ? '' : '🔒'}</span>
              <small>{open ? o.name : o.minRating ? `⭐${o.minRating.toLocaleString()}` : `${o.needs} 🏆`}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Seconds left for whoever is acting, counted down from when the room last spoke. */
function useSecondsLeft(online: OnlineProps): number | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const ms = online.room.turn?.msLeft;
  if (ms === null || ms === undefined) return null;
  return Math.max(0, Math.ceil((ms - (now - online.receivedAt)) / 1000));
}

/** The room pill: a coloured light that says at a glance whether you're connected. */
function ConnPill({ online, onClick }: { online: OnlineProps; onClick: () => void }) {
  const offline = online.status === 'closed' || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const state = offline ? 'lost' : online.status !== 'open' ? 'trying' : online.rtt !== null && online.rtt > 1500 ? 'slow' : 'ok';
  const label = { ok: 'Connected', slow: 'Slow link', trying: 'Reconnecting…', lost: 'Offline' }[state];
  return (
    <button className={`btn btn-small room-chip conn-${state}`} onClick={onClick} title={`${label}${online.rtt !== null ? ` (${online.rtt} ms)` : ''}. Room ${online.room.code}: tap to invite friends`}>
      <span className="conn-dot" />
      {state === 'ok' ? online.room.code : label}
    </button>
  );
}

/** Who the table is waiting on, and how long they have. */
/** What someone is doing in a card-picking phase, for "Waiting for X ...". */
function drawWord(mode: 'draw' | 'discard' | 'pass' | undefined): string {
  return mode === 'pass' ? ' to pick cards to pass' : mode === 'discard' ? ' to throw a card away' : ' to draw';
}

function WaitingOn({ online, seat, name, isBot, drawing }: { online: OnlineProps; seat: number; name: string; isBot: boolean; drawing: string }) {
  const left = useSecondsLeft(online);
  const person = online.room.players.find((p) => p.seat === seat);
  const away = !!person && !person.connected;
  return (
    <span className={`wait-online ${away ? 'wait-away' : ''}`}>
      {isBot ? '🤖' : away ? '💤' : '⏳'} Waiting on <strong>{name}</strong>
      {drawing}
      {isBot ? ' (bot)' : away ? ' (away: auto-check/fold' : ''}
      {left !== null ? (away ? ` in ${left}s)` : ` · ${left}s`) : away ? ')' : ''}
      {!isBot && !away && left === null && ' (no time limit)'}
    </span>
  );
}

/** Your time to act in an online room: a bar that runs down, with the seconds left. */
function TurnClock({ online }: { online: OnlineProps }) {
  const left = useSecondsLeft(online);
  const total = online.room.turnSeconds || 1;
  const hurried = useRef(false);
  useEffect(() => {
    if (left !== null && left <= 5 && left > 0 && !hurried.current) {
      hurried.current = true;
      sounds.hurry();
      buzz([60, 50, 60]);
    }
  }, [left]);
  if (left === null) return null;
  return (
    <div className={`turn-clock ${left <= 5 ? 'turn-clock-low' : ''}`} role="timer" aria-label={`${left} seconds to act`}>
      <div className="turn-clock-bar" style={{ width: `${Math.min(100, (left / total) * 100)}%` }} />
      <span>{left}s</span>
    </div>
  );
}
