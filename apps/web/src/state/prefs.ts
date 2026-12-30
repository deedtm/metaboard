import { generateMarkovNickname, type Lang, type MatchConfig } from '@metaboard/core';

export type BoardViewMode = 'recency' | 'phantom';
export type ThemeMode = 'light' | 'dark';

export interface UserPrefs {
  nickname: string;
  avatarId: number;
  serverUrl: string;
  boardViewMode: BoardViewMode;
  phantomOpacity: number;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  lang: Lang;
  theme: ThemeMode;
}

const DEFAULT_PHANTOM_OPACITY = 0.28;

export function clampPhantomOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PHANTOM_OPACITY;
  return Math.round(Math.min(0.75, Math.max(0.1, value)) * 100) / 100;
}

const STORAGE_KEY = 'metaboard_prefs_v1';
const LAST_MATCH_CONFIG_KEY = 'metaboard_last_match_config_v1';

function detectSystemTheme(): ThemeMode {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function loadPrefs(): UserPrefs {
  const sysTheme = detectSystemTheme();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        nickname: '',
        avatarId: 0,
        serverUrl: '',
        boardViewMode: 'phantom',
        phantomOpacity: DEFAULT_PHANTOM_OPACITY,
        soundEnabled: true,
        hapticsEnabled: true,
        lang: 'ru',
        theme: sysTheme
      };
    }
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    return {
      nickname: typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 20) : '',
      avatarId:
        typeof parsed.avatarId === 'number' && Number.isInteger(parsed.avatarId)
          ? Math.abs(parsed.avatarId) % 6
          : 0,
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl.trim() : '',
      boardViewMode: parsed.boardViewMode === 'recency' ? 'recency' : 'phantom',
      phantomOpacity:
        typeof parsed.phantomOpacity === 'number'
          ? clampPhantomOpacity(parsed.phantomOpacity)
          : DEFAULT_PHANTOM_OPACITY,
      soundEnabled: parsed.soundEnabled !== undefined ? Boolean(parsed.soundEnabled) : true,
      hapticsEnabled: parsed.hapticsEnabled !== undefined ? Boolean(parsed.hapticsEnabled) : true,
      lang: parsed.lang === 'en' ? 'en' : 'ru',
      theme: parsed.theme === 'dark' || parsed.theme === 'light' ? parsed.theme : sysTheme
    };
  } catch {
    return {
      nickname: '',
      avatarId: 0,
      serverUrl: '',
      boardViewMode: 'phantom',
      phantomOpacity: DEFAULT_PHANTOM_OPACITY,
      soundEnabled: true,
      hapticsEnabled: true,
      lang: 'ru',
      theme: sysTheme
    };
  }
}

export function savePrefs(prefs: UserPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function loadLastMatchConfig(): Partial<MatchConfig> | null {
  try {
    const raw = localStorage.getItem(LAST_MATCH_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

    const out: Partial<MatchConfig> = {};
    if (Array.isArray(parsed.pool)) {
      out.pool = parsed.pool.filter((id): id is string => typeof id === 'string');
    }
    if (parsed.gameSettings && typeof parsed.gameSettings === 'object' && !Array.isArray(parsed.gameSettings)) {
      const gs: Record<string, Record<string, unknown>> = {};
      for (const [k, v] of Object.entries(parsed.gameSettings as Record<string, unknown>)) {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          gs[k] = { ...(v as Record<string, unknown>) };
        }
      }
      out.gameSettings = gs;
    }
    if (
      parsed.rouletteMode === 'bag' ||
      parsed.rouletteMode === 'noRepeat' ||
      parsed.rouletteMode === 'pureRandom'
    ) {
      out.rouletteMode = parsed.rouletteMode;
    }
    if (typeof parsed.paceSync === 'boolean') out.paceSync = parsed.paceSync;
    if (typeof parsed.earlyMajorityWin === 'boolean') out.earlyMajorityWin = parsed.earlyMajorityWin;
    if (parsed.turnTimerSec === null) {
      out.turnTimerSec = null;
    } else if (typeof parsed.turnTimerSec === 'number' && Number.isFinite(parsed.turnTimerSec)) {
      out.turnTimerSec = Math.min(300, Math.max(10, Math.round(parsed.turnTimerSec)));
    }
    if (typeof parsed.dependentMode === 'boolean') out.dependentMode = parsed.dependentMode;
    if (Array.isArray(parsed.interactionIds)) {
      out.interactionIds = parsed.interactionIds.filter((id): id is string => typeof id === 'string');
    }
    return out;
  } catch {
    return null;
  }
}

export function saveLastMatchConfig(config: MatchConfig): void {
  try {
    localStorage.setItem(LAST_MATCH_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = theme === 'dark' ? '#151828' : '#f4f0e8';
  }
}

export function applyPhantomOpacity(opacity: number): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--phantom-opacity', String(clampPhantomOpacity(opacity)));
}

export function pickRandomNickname(lang: Lang): string {
  return generateMarkovNickname(lang);
}

export function getSeatAvatar(
  seat: number,
  yourSeat: number | 'spectator',
  myAvatarId: number,
  isSandbox: boolean
): number {
  if (isSandbox) {
    return (myAvatarId + seat) % 6;
  }
  if (typeof yourSeat === 'number' && seat === yourSeat) {
    return myAvatarId;
  }
  return (myAvatarId + 1 + seat) % 6;
}

export function resolveServerWsUrl(customUrl: string): string {
  const cleaned = customUrl.trim();
  if (cleaned) {
    if (cleaned.startsWith('ws://') || cleaned.startsWith('wss://')) return cleaned;
    if (cleaned.startsWith('http://')) return 'ws://' + cleaned.slice(7);
    if (cleaned.startsWith('https://')) return 'wss://' + cleaned.slice(8);
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + cleaned;
  }

  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_DEFAULT_SERVER_URL;
  if (envUrl && envUrl.trim()) {
    return envUrl.trim();
  }

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}
