import { useMemo, useState } from 'react';
import { createSession, DEFAULT_SETTINGS, GameSession, GameSettings, emptyProfile, PlayerProfile, TablePreset } from '../session';
import { loadProfile, saveProfile } from '../storage/profile';
import { LocalSaveStore, SlotId } from '../storage/saves';
import { ChatConfig, createChat, getChatConfig, saveChatConfig } from '../chat/chat';
import { HomeScreen } from './screens/HomeScreen';
import { NewGameScreen } from './screens/NewGameScreen';
import { GameScreen } from './screens/GameScreen';
import { StatsScreen } from './screens/StatsScreen';
import { PracticeScreen } from './screens/PracticeScreen';
import { OnlineScreen } from './online/OnlineScreen';
import { roomFromUrl } from './online/connection';

type Screen = { name: 'online'; code: string | null } | { name: 'home' } | { name: 'setup' } | { name: 'stats' } | { name: 'practice' } | { name: 'game'; session: GameSession; key: number };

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
    setScreen({ name: 'game', session, key: Date.now() });
  };

  const load = (slot: SlotId) => {
    const session = store.load(slot);
    if (session) setScreen({ name: 'game', session, key: Date.now() });
  };

  if (screen.name === 'online') {
    return (
      <OnlineScreen
        code={screen.code}
        initialSettings={lastSettings()}
        onExit={() => setScreen({ name: 'home' })}
        store={store}
        chat={chat}
        chatConfig={chatConfig}
        onChatChange={changeChat}
        profile={profile}
        onProfile={updateProfile}
      />
    );
  }
  if (screen.name === 'practice') return <PracticeScreen onBack={() => setScreen({ name: 'home' })} />;
  if (screen.name === 'stats')
    return (
      <StatsScreen
        profile={profile}
        chat={chat}
        onBack={() => setScreen({ name: 'home' })}
        onReset={() => {
          updateProfile(emptyProfile());
          localStorage.removeItem('holdem.practice');
          localStorage.removeItem('holdem.daily');
        }}
      />
    );
  if (screen.name === 'setup') {
    return <NewGameScreen initial={lastSettings()} onStart={start} onBack={() => setScreen({ name: 'home' })} />;
  }
  if (screen.name === 'game') {
    return (
      <GameScreen
        key={screen.key}
        initial={screen.session}
        store={store}
        chat={chat}
        onExit={() => setScreen({ name: 'home' })}
        onNewGame={() => setScreen({ name: 'setup' })}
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
      onNewGame={() => setScreen({ name: 'setup' })}
      onStats={() => setScreen({ name: 'stats' })}
      onPractice={() => setScreen({ name: 'practice' })}
      onOnline={() => setScreen({ name: 'online', code: null })}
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
