import { useEffect, useMemo, useState } from 'react';
import { createSession, DEFAULT_SETTINGS, GameSession, GameSettings, emptyProfile, PlayerProfile, TablePreset } from '../session';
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

/** What the browser's history remembers for each screen. */
interface NavState {
  depth: number;
  name: Screen['name'];
}

type Screen = { name: 'online'; code: string | null } | { name: 'home' } | { name: 'setup' } | { name: 'stats' } | { name: 'practice' } | { name: 'blackjack' } | { name: 'game'; session: GameSession; key: number };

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
  const [screen, setScreen] = useState<Screen>(() => (roomFromUrl() ? { name: 'online', code: roomFromUrl() } : { name: 'home' }));

  // The browser's Back button: the home screen is the bottom of the app's history and every other
  // screen sits one step above it, so Back always returns home (and never leaves for a page that isn't there).
  useEffect(() => {
    const here = new URL(location.href);
    if ((history.state as NavState | null)?.depth === undefined) {
      const room = here.searchParams.get('room');
      here.searchParams.delete('room');
      history.replaceState({ depth: 0, name: 'home' } satisfies NavState, '', here.toString());
      if (room && screen.name === 'online') {
        here.searchParams.set('room', room);
        history.pushState({ depth: 1, name: 'online' } satisfies NavState, '', here.toString());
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
      if (st.name === 'setup' || st.name === 'stats' || st.name === 'practice' || st.name === 'blackjack') return setScreen({ name: st.name } as Screen);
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

  const load = (slot: SlotId) => {
    const session = store.load(slot);
    if (session) go({ name: 'game', session, key: Date.now() });
  };

  if (screen.name === 'online') {
    return (
      <OnlineScreen
        code={screen.code}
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
      onTable={(t: TablePreset) => start({ ...DEFAULT_SETTINGS, ...pick(lastSettings(), ['playerName', 'botDelayMs']), ...t.settings })}
      onLoad={load}
      onDelete={(slot) => {
        store.clear(slot);
        setSavesVersion((v) => v + 1);
      }}
    />
  );
}

function pick<T extends object, K extends keyof T>(o: T, keys: K[]): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
}
