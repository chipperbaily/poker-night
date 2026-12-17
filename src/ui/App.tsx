import { useEffect, useMemo, useRef, useState } from 'react';
import { createRankedSession, createSession, DEFAULT_SETTINGS, GameSession, GameSettings, emptyProfile, isRanked, PlayerProfile, rebuyHuman, TablePreset, TIERS, weekKey } from '../session';
import { loadBankroll, saveBankroll } from '../storage/ranked';
import { RankedScreen } from './social/RankedScreen';
import { loadProfile, saveProfile } from '../storage/profile';
import { LocalSaveStore, SlotId } from '../storage/saves';
import { ChatConfig, createChat, getChatConfig, saveChatConfig } from '../chat/chat';
import { HomeScreen } from './screens/HomeScreen';
import { NewGameScreen } from './screens/NewGameScreen';
import { GameScreen } from './screens/GameScreen';
import { StatsScreen } from './screens/StatsScreen';
import { PracticeScreen } from './screens/PracticeScreen';
import { BlackjackScreen } from './screens/BlackjackScreen';
import { OnlineScreen } from './online/OnlineScreen';
import { roomFromUrl } from './online/connection';
import { FriendsScreen } from './social/FriendsScreen';
import { InviteToast } from './social/InviteToast';
import { accountBankroll, friendFromUrl, reportRankedRebuy, startSocialPolling, useSocial } from './social/socialClient';

/** What the browser's history remembers for each screen. */
interface NavState {
  depth: number;
  name: Screen['name'];
}

type Screen = { name: 'online'; code: string | null; /** Straight to the seat (from a friend's Join or an invite). */ join?: boolean } | { name: 'friends'; addCode?: string | null } | { name: 'ranked' } | { name: 'home' } | { name: 'setup' } | { name: 'stats' } | { name: 'practice' } | { name: 'blackjack' } | { name: 'game'; session: GameSession; key: number };

const LAST_SETTINGS = 'holdem.lastSettings';

function lastSettings(): Partial<GameSettings> {
  try {
    return JSON.parse(localStorage.getItem(LAST_SETTINGS) ?? '{}');
  } catch {
    return {};
  }
}

export function App() {
  const store = useMemo(() => new LocalSaveStore(), []);
  const [chatConfig, setChatConfig] = useState<ChatConfig>(getChatConfig);
  const chat = useMemo(() => createChat(chatConfig), [chatConfig]);
  const changeChat = (c: ChatConfig) => {
    saveChatConfig(c);
    setChatConfig(c);
  };
  // A shared room link (?room=12345) opens straight into that room.
  // A friend's link (?friend=12345) opens Friends and adds them.
  const [screen, setScreen] = useState<Screen>(() => (roomFromUrl() ? { name: 'online', code: roomFromUrl() } : friendFromUrl() ? { name: 'friends', addCode: friendFromUrl() } : { name: 'home' }));
  const social = useSocial();
  useEffect(() => startSocialPolling(), []);

  // The browser's Back button: the home screen is the bottom of the app's history and every other
  // screen sits one step above it, so Back always returns home (and never leaves for a page that isn't there).
  useEffect(() => {
    const here = new URL(location.href);
    if ((history.state as NavState | null)?.depth === undefined) {
      const room = here.searchParams.get('room');
      here.searchParams.delete('room');
      here.searchParams.delete('friend');
      history.replaceState({ depth: 0, name: 'home' } satisfies NavState, '', here.toString());
      if (room && screen.name === 'online') {
        here.searchParams.set('room', room);
        history.pushState({ depth: 1, name: 'online' } satisfies NavState, '', here.toString());
      } else if (screen.name === 'friends') {
        history.pushState({ depth: 1, name: 'friends' } satisfies NavState, '', here.toString());
      }
    }
    const onPop = (e: PopStateEvent) => {
      const st = e.state as NavState | null;
      if (!st || st.depth === 0) return setScreen({ name: 'home' });
      // Forward again: reopen what can be reopened.
      if (st.name === 'game') {
        const session = store.load('auto');
        return setScreen(session ? { name: 'game', session, key: Date.now() } : { name: 'home' });
      }
      if (st.name === 'online') return setScreen({ name: 'online', code: roomFromUrl() });
      if (st.name === 'setup' || st.name === 'ranked' || st.name === 'friends' || st.name === 'stats' || st.name === 'practice' || st.name === 'blackjack') return setScreen({ name: st.name } as Screen);
      setScreen({ name: 'home' });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Change screens, keeping the browser's history in step (see above). */
  const go = (next: Screen) => {
    const depth = (history.state as NavState | null)?.depth ?? 0;
    if (next.name === 'home') {
      if (depth > 0) history.back();
      else setScreen(next);
      return;
    }
    const url = new URL(location.href);
    if (next.name !== 'online') url.searchParams.delete('room');
    else if (next.code) url.searchParams.set('room', next.code);
    const st: NavState = { depth: 1, name: next.name };
    if (depth === 0) history.pushState(st, '', url.toString());
    else history.replaceState(st, '', url.toString());
    setScreen(next);
  };
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const updateProfile = (p: PlayerProfile) => {
    saveProfile(p);
    setProfile(p);
  };
  const [savesVersion, setSavesVersion] = useState(0);
  const saves = useMemo(() => store.list(), [store, savesVersion, screen]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (settings: GameSettings) => {
    localStorage.setItem(LAST_SETTINGS, JSON.stringify(settings));
    // The bots start out knowing how you've played in earlier games.
    const session = createSession(settings, undefined, profile.style);
    store.save('auto', session);
    go({ name: 'game', session, key: Date.now() });
  };

  /** A ranked game at your tier, with this week's bankroll (rebuying first if it's empty). */
  const startRanked = (variantId: string) => {
    // Your account's bankroll (it follows you between devices), or this device's if offline.
    const bank = { ...loadBankroll(), ...accountBankroll(loadBankroll()) };
    const last = lastSettings();
    let session = createRankedSession({ playerName: last.playerName, botDelayMs: last.botDelayMs, variantId }, social.ranked?.tier ?? 0, bank.stack);
    if (bank.stack <= 0) {
      // The fee follows your account's rebuys this week, so a second device doesn't start over.
      const rebuys = bank.rebuys;
      session = rebuyHuman(session, rebuys);
      saveBankroll({ ...bank, stack: session.game.seats[0].stack, rebuys: rebuys + 1 });
      reportRankedRebuy();
    }
    store.save('auto', session);
    go({ name: 'game', session, key: Date.now() });
  };

  const load = (slot: SlotId) => {
    const session = store.load(slot);
    if (!session) return;
    // Ranked chips live in this week's bankroll, not in saves: a saved copy, or a ranked game from an
    // earlier week, sits you down at a fresh ranked table with the bankroll you have now.
    if (isRanked(session.settings) && (slot !== 'auto' || weekKey(session.createdAt) !== weekKey(Date.now()))) return startRanked(session.game.config.variantId);
    // A ranked game left on this device while you played on another: your bankroll has moved on,
    // so sit down at a fresh ranked table with it instead of the old chips.
    if (isRanked(session.settings) && social.ranked && Math.round(session.game.seats[0].stack) !== Math.round(social.ranked.week.stack)) return startRanked(session.game.config.variantId);
    go({ name: 'game', session, key: Date.now() });
  };

  const joinRoom = (code: string) => go({ name: 'online', code, join: true });
  // Tapping a phone notification while the game is already open (public/sw.js): go to that room.
  const onNotice = useRef<(room: string) => void>(() => {});
  onNotice.current = (room) => {
    if (screen.name === 'online' && screen.code === room) return;
    joinRoom(room);
  };
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      const m = e.data as { t?: string; room?: unknown } | null;
      if (m?.t === 'open-room' && typeof m.room === 'string' && /^\d{5}$/.test(m.room)) onNotice.current(m.room);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);
  // A friend's invite pops up on every screen except the room it's for.
  const toast = <InviteToast currentRoom={social.room} onJoin={joinRoom} />;
  return (
    <>
      {renderScreen()}
      {toast}
    </>
  );

  function renderScreen() {
    if (screen.name === 'ranked') return <RankedScreen onBack={() => go({ name: 'home' })} onPlay={startRanked} />;
    if (screen.name === 'friends') return <FriendsScreen onBack={() => go({ name: 'home' })} onJoinRoom={joinRoom} addCode={screen.addCode} />;
    if (screen.name === 'online') {
      return (
        <OnlineScreen
          key={screen.code ?? 'menu'}
          code={screen.code}
          join={screen.join}
          initialSettings={lastSettings()}
          onExit={() => go({ name: 'home' })}
          store={store}
          chat={chat}
          chatConfig={chatConfig}
          onChatChange={changeChat}
          profile={profile}
          onProfile={updateProfile}
        />
      );
    }
    if (screen.name === 'blackjack') return <BlackjackScreen onBack={() => go({ name: 'home' })} />;
    if (screen.name === 'practice') return <PracticeScreen onBack={() => go({ name: 'home' })} />;
    if (screen.name === 'stats')
      return (
        <StatsScreen
          profile={profile}
          chat={chat}
          onBack={() => go({ name: 'home' })}
          onReset={() => {
            updateProfile(emptyProfile());
            localStorage.removeItem('holdem.practice');
            localStorage.removeItem('holdem.daily');
          }}
        />
      );
    if (screen.name === 'setup') {
      return <NewGameScreen initial={lastSettings()} onStart={start} onBack={() => go({ name: 'home' })} onBlackjack={() => go({ name: 'blackjack' })} />;
    }
    if (screen.name === 'game') {
      return (
        <GameScreen
          key={screen.key}
          initial={screen.session}
          store={store}
          chat={chat}
          onExit={() => go({ name: 'home' })}
          onNewGame={() => go({ name: 'setup' })}
          chatConfig={chatConfig}
          onChatChange={changeChat}
          profile={profile}
          onProfile={updateProfile}
        />
      );
    }
    return (
      <HomeScreen
        store={store}
        saves={saves}
        profile={profile}
        onQuickStart={() => start({ ...DEFAULT_SETTINGS, ...pick(lastSettings(), ['playerName', 'botDelayMs']) })}
        onNewGame={() => go({ name: 'setup' })}
        onStats={() => go({ name: 'stats' })}
        onPractice={() => go({ name: 'practice' })}
        onOnline={() => go({ name: 'online', code: null })}
        onFriends={() => go({ name: 'friends' })}
        onRanked={() => go({ name: 'ranked' })}
        ranked={social.ranked ? { icon: TIERS[social.ranked.tier].icon, name: TIERS[social.ranked.tier].name } : null}
        friendsOnline={social.friends.filter((f) => f.online).length}
        onTable={(t: TablePreset) => start({ ...DEFAULT_SETTINGS, ...pick(lastSettings(), ['playerName', 'botDelayMs']), ...t.settings })}
        onLoad={load}
        onDelete={(slot) => {
          store.clear(slot);
          setSavesVersion((v) => v + 1);
        }}
      />
    );
  }
}

function pick<T extends object, K extends keyof T>(o: T, keys: K[]): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
}
