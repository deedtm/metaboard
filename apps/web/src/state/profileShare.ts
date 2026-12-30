import type { CatalogGameEntry, Lang, LocalizedText } from '@metaboard/core';
import { renderSVG } from 'uqr';
import type { BoardViewMode, ThemeMode } from './prefs.js';

export interface ProfileSharePayload {
  v: 1;
  kind: 'profile';
  nickname: string;
  avatarId: number;
  theme: ThemeMode;
  lang: Lang;
  boardViewMode: BoardViewMode;
  phantomOpacity: number;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  savedGameIds: string[];
  savedGames?: Array<{
    id: string;
    bundleUrl: string;
    sha256?: string;
    name?: LocalizedText;
    authorName?: string;
    version?: string;
  }>;
  lastPool?: string[];
}

export interface PackSharePayload {
  v: 1;
  kind: 'pack';
  title?: string;
  gameIds: string[];
  communityEntries?: Array<{
    id: string;
    bundleUrl: string;
    sha256?: string;
    name?: LocalizedText;
    authorName?: string;
    version?: string;
  }>;
}

export type SharePayload = ProfileSharePayload | PackSharePayload;

const MAX_ENCODED_LEN = 8192;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(token: string): Uint8Array {
  const norm = token.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '='.repeat((4 - (norm.length % 4)) % 4);
  if (typeof atob === 'function') {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export function encodeSharePayload(payload: SharePayload): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return toBase64Url(bytes);
}

function sanitizeCommunityRefs(
  raw: unknown
): Array<{
  id: string;
  bundleUrl: string;
  sha256?: string;
  name?: LocalizedText;
  authorName?: string;
  version?: string;
}> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{
    id: string;
    bundleUrl: string;
    sha256?: string;
    name?: LocalizedText;
    authorName?: string;
    version?: string;
  }> = [];
  for (const item of raw.slice(0, 24)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'string' || typeof obj.bundleUrl !== 'string') continue;
    try {
      const u = new URL(obj.bundleUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
    } catch {
      continue;
    }
    const clean: {
      id: string;
      bundleUrl: string;
      sha256?: string;
      name?: LocalizedText;
      authorName?: string;
      version?: string;
    } = {
      id: obj.id.slice(0, 64),
      bundleUrl: obj.bundleUrl
    };
    if (typeof obj.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(obj.sha256)) {
      clean.sha256 = obj.sha256.toLowerCase();
    }
    if (
      obj.name &&
      typeof obj.name === 'object' &&
      typeof (obj.name as LocalizedText).ru === 'string' &&
      typeof (obj.name as LocalizedText).en === 'string'
    ) {
      clean.name = {
        ru: (obj.name as LocalizedText).ru.slice(0, 60),
        en: (obj.name as LocalizedText).en.slice(0, 60)
      };
    }
    if (typeof obj.authorName === 'string') clean.authorName = obj.authorName.slice(0, 40);
    if (typeof obj.version === 'string') clean.version = obj.version.slice(0, 20);
    out.push(clean);
  }
  return out;
}

export function decodeSharePayload(encoded: string): SharePayload | null {
  const token = encoded.trim();
  if (!token || token.length > MAX_ENCODED_LEN) return null;
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(token)) return null;
  try {
    const json = new TextDecoder().decode(fromBase64Url(token));
    const parsed = JSON.parse(json) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) return null;

    if (parsed.kind === 'profile') {
      const nickname = typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 20) : '';
      const avatarId =
        typeof parsed.avatarId === 'number' && Number.isInteger(parsed.avatarId)
          ? Math.abs(parsed.avatarId) % 6
          : 0;
      const theme: ThemeMode = parsed.theme === 'dark' ? 'dark' : 'light';
      const lang: Lang = parsed.lang === 'en' ? 'en' : 'ru';
      const boardViewMode: BoardViewMode = parsed.boardViewMode === 'recency' ? 'recency' : 'phantom';
      const rawOpacity = Number(parsed.phantomOpacity);
      const phantomOpacity = Number.isFinite(rawOpacity)
        ? Math.round(Math.min(0.75, Math.max(0.1, rawOpacity)) * 100) / 100
        : 0.28;
      const savedGameIds = Array.isArray(parsed.savedGameIds)
        ? [...new Set(parsed.savedGameIds.filter((x): x is string => typeof x === 'string').slice(0, 40))]
        : [];
      const savedGames = sanitizeCommunityRefs(parsed.savedGames);
      const lastPool = Array.isArray(parsed.lastPool)
        ? [...new Set(parsed.lastPool.filter((x): x is string => typeof x === 'string').slice(0, 20))]
        : undefined;
      return {
        v: 1,
        kind: 'profile',
        nickname,
        avatarId,
        theme,
        lang,
        boardViewMode,
        phantomOpacity,
        soundEnabled: parsed.soundEnabled !== undefined ? Boolean(parsed.soundEnabled) : true,
        hapticsEnabled: parsed.hapticsEnabled !== undefined ? Boolean(parsed.hapticsEnabled) : true,
        savedGameIds,
        ...(savedGames.length > 0 ? { savedGames } : {}),
        ...(lastPool && lastPool.length > 0 ? { lastPool } : {})
      };
    }

    if (parsed.kind === 'pack') {
      if (!Array.isArray(parsed.gameIds)) return null;
      const gameIds = [
        ...new Set(parsed.gameIds.filter((x): x is string => typeof x === 'string').slice(0, 30))
      ];
      if (gameIds.length === 0) return null;
      const communityEntries = sanitizeCommunityRefs(parsed.communityEntries);
      return {
        v: 1,
        kind: 'pack',
        ...(typeof parsed.title === 'string' && parsed.title.trim()
          ? { title: parsed.title.trim().slice(0, 60) }
          : {}),
        gameIds,
        ...(communityEntries.length > 0 ? { communityEntries } : {})
      };
    }

    return null;
  } catch {
    return null;
  }
}

export function buildProfileShareUrl(baseHref: string, payload: ProfileSharePayload): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = '';
  url.searchParams.set('profile', encodeSharePayload(payload));
  return url.toString();
}

export function buildPackShareUrl(baseHref: string, payload: PackSharePayload): string {
  const url = new URL(baseHref);
  url.search = '';
  url.hash = '';
  url.searchParams.set('pack', encodeSharePayload(payload));
  return url.toString();
}

export function parseShareInput(raw: string): SharePayload | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const p = url.searchParams.get('profile');
    if (p) return decodeSharePayload(p);
    const k = url.searchParams.get('pack');
    if (k) return decodeSharePayload(k);
  } catch {
    // Not a full URL — check query string or raw token
  }

  if (trimmed.includes('profile=') || trimmed.includes('pack=')) {
    const qs = trimmed.startsWith('?') ? trimmed.slice(1) : trimmed;
    const params = new URLSearchParams(qs);
    const p = params.get('profile');
    if (p) return decodeSharePayload(p);
    const k = params.get('pack');
    if (k) return decodeSharePayload(k);
  }

  return decodeSharePayload(trimmed);
}

export function compactCatalogRefs(
  entries: readonly CatalogGameEntry[]
): NonNullable<ProfileSharePayload['savedGames']> {
  return entries.slice(0, 24).map((e) => ({
    id: e.id,
    bundleUrl: e.bundleUrl,
    ...(e.sha256 ? { sha256: e.sha256 } : {}),
    name: e.name,
    authorName: e.author.name,
    version: e.version
  }));
}

export function renderQrSvg(text: string): string {
  return renderSVG(text, {
    ecc: 'M',
    border: 2,
    whiteColor: 'transparent',
    blackColor: 'currentColor'
  });
}
