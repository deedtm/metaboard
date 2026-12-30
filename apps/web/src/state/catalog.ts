import {
  validateGameModule,
  validateInteractionModule,
  type CatalogGameEntry,
  type CatalogIndex,
  type GameModule,
  type GamePackAuthor,
  type GameRegistry,
  type InteractionModule,
  type InteractionRegistry
} from '@metaboard/core';
import {
  OFFICIAL_GAME_IDS,
  registerClientGamePlugin,
  unregisterClientGamePlugin,
  type ClientGamePlugin
} from '../games/index.js';

export interface SavedCommunityGame extends CatalogGameEntry {
  source: 'catalog' | 'dev';
  sandboxOnly: boolean;
  savedAt: number;
}

export interface CommunityGameBundle {
  module: GameModule<any, any>;
  ui: ClientGamePlugin;
  styles?: string;
  interactions?: InteractionModule[];
}

export interface CatalogQueryState {
  query: string;
  sort: 'popular' | 'newest';
  players: 'any' | '2' | '3+';
  surface: 'any' | 'grid' | 'intersections' | 'overlay';
  author: string;
  tag: string;
  page: number;
  pageSize: number;
}

export interface CatalogPageResult {
  items: CatalogGameEntry[];
  total: number;
  hasMore: boolean;
  availableAuthors?: GamePackAuthor[];
}

export const DEFAULT_OFFICIAL_CATALOG_URL =
  'https://deedtm.github.io/metaboard-catalog/index.json';

const SAVED_GAMES_KEY = 'metaboard_saved_games_v1';
const CATALOG_URL_KEY = 'metaboard_catalog_url_v1';

const CATALOG_CACHE_TTL_MS = 60_000;
const staticCatalogCache = new Map<string, { games: CatalogGameEntry[]; fetchedAt: number }>();
const registeredCommunityInteractions = new Map<string, string[]>();
const loadedCommunityHashes = new Map<string, string>();

export function getLoadedCommunityHash(gameId: string): string | undefined {
  return loadedCommunityHashes.get(gameId);
}

export function isCatalogEntryOutdated(
  saved: Pick<SavedCommunityGame, 'version' | 'sha256' | 'bundleUrl' | 'iconSvg' | 'accentColor' | 'name' | 'description'>,
  latest: CatalogGameEntry
): boolean {
  if (saved.version !== latest.version) return true;
  if ((saved.sha256 || '').toLowerCase() !== (latest.sha256 || '').toLowerCase()) return true;
  if (saved.bundleUrl !== latest.bundleUrl) return true;
  if ((saved.iconSvg || '') !== (latest.iconSvg || '')) return true;
  if (saved.accentColor !== latest.accentColor) return true;
  if (saved.name.ru !== latest.name.ru || saved.name.en !== latest.name.en) return true;
  if (saved.description.ru !== latest.description.ru || saved.description.en !== latest.description.en) {
    return true;
  }
  return false;
}

export function createDefaultCatalogQuery(): CatalogQueryState {
  return {
    query: '',
    sort: 'popular',
    players: 'any',
    surface: 'any',
    author: '',
    tag: '',
    page: 1,
    pageSize: 12
  };
}

export function getDefaultCatalogUrl(): string {
  try {
    const custom = localStorage.getItem(CATALOG_URL_KEY)?.trim();
    if (custom) return custom;
  } catch {
    // Ignore storage errors
  }
  const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_CATALOG_URL;
  if (envUrl && envUrl.trim()) return envUrl.trim();
  return DEFAULT_OFFICIAL_CATALOG_URL;
}

export function saveCustomCatalogUrl(url: string): void {
  try {
    const cleaned = url.trim();
    if (cleaned) localStorage.setItem(CATALOG_URL_KEY, cleaned);
    else localStorage.removeItem(CATALOG_URL_KEY);
    staticCatalogCache.clear();
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedGames(): SavedCommunityGame[] {
  try {
    const raw = localStorage.getItem(SAVED_GAMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (g): g is SavedCommunityGame =>
          Boolean(g) &&
          typeof g === 'object' &&
          typeof g.id === 'string' &&
          !OFFICIAL_GAME_IDS.has(g.id) &&
          typeof g.bundleUrl === 'string'
      )
      .map((g) => ({
        ...g,
        // Approved catalog games work everywhere (online + sandbox); only unreviewed dev URLs are sandbox-only.
        sandboxOnly: g.source === 'dev'
      }));
  } catch {
    return [];
  }
}

export function saveSavedGames(list: readonly SavedCommunityGame[]): void {
  try {
    localStorage.setItem(SAVED_GAMES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export function collectCatalogAuthors(games: readonly CatalogGameEntry[]): GamePackAuthor[] {
  const byKey = new Map<string, GamePackAuthor>();
  for (const g of games) {
    const key = (g.author.handle || g.author.name).trim().toLowerCase();
    if (!key) continue;
    const prev = byKey.get(key);
    if (!prev || (!prev.verified && g.author.verified)) {
      byKey.set(key, g.author);
    }
  }
  return [...byKey.values()].sort((a, b) => {
    if (Boolean(a.verified) !== Boolean(b.verified)) {
      return a.verified ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

export function filterAndPaginateCatalog(
  games: readonly CatalogGameEntry[],
  query: CatalogQueryState
): CatalogPageResult {
  const q = query.query.trim().toLowerCase();
  const tagFilter = query.tag.trim().toLowerCase();
  const authorFilter = query.author.trim().toLowerCase();
  const availableAuthors = collectCatalogAuthors(games);

  const filtered = games.filter((g) => {
    if (query.players === '2' && g.maxPlayers !== 2) return false;
    if (query.players === '3+' && g.maxPlayers < 3) return false;
    if (query.surface !== 'any' && g.surfaceKind !== query.surface) return false;
    if (tagFilter && !g.tags.some((t) => t.toLowerCase() === tagFilter)) return false;
    if (authorFilter) {
      const aHandle = (g.author.handle || '').toLowerCase();
      const aName = g.author.name.toLowerCase();
      if (aHandle !== authorFilter && aName !== authorFilter) return false;
    }
    if (q) {
      const hay = [
        g.id,
        g.name.ru,
        g.name.en,
        g.description.ru,
        g.description.en,
        g.author.name,
        g.author.handle ?? '',
        ...g.tags
      ];
      if (!hay.some((s) => s.toLowerCase().includes(q))) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (query.sort === 'newest') {
      return Date.parse(b.publishedAt || '0') - Date.parse(a.publishedAt || '0');
    }
    if (b.downloads !== a.downloads) return b.downloads - a.downloads;
    return Date.parse(b.publishedAt || '0') - Date.parse(a.publishedAt || '0');
  });

  const pageSize = Math.max(1, Math.min(60, query.pageSize));
  const limit = Math.max(1, query.page) * pageSize;
  const items = sorted.slice(0, limit);
  return {
    items,
    total: sorted.length,
    hasMore: items.length < sorted.length,
    availableAuthors
  };
}

export async function fetchCatalogPage(
  catalogUrl: string,
  query: CatalogQueryState,
  deps: { fetchImpl?: typeof fetch; timeoutMs?: number; forceRefresh?: boolean } = {}
): Promise<CatalogPageResult> {
  const cleaned = catalogUrl.trim();
  if (!cleaned) {
    return { items: [], total: 0, hasMore: false };
  }
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = deps.timeoutMs ?? 6000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const isStaticJson = /\.json(\?.*)?$/i.test(cleaned);
    if (isStaticJson) {
      const entry = staticCatalogCache.get(cleaned);
      const isFresh =
        !deps.forceRefresh &&
        entry !== undefined &&
        Date.now() - entry.fetchedAt < CATALOG_CACHE_TTL_MS;
      let games = isFresh ? entry.games : undefined;
      if (!games) {
        const res = await fetchImpl(cleaned, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Partial<CatalogIndex>;
        if (!data || !Array.isArray(data.games)) {
          throw new Error('Invalid catalog index format');
        }
        games = data.games;
        staticCatalogCache.set(cleaned, { games, fetchedAt: Date.now() });
      }
      return filterAndPaginateCatalog(games, query);
    }

    // Scalable API endpoint mode for huge catalogs (1M+ games)
    const apiUrl = new URL(cleaned);
    if (query.query.trim()) apiUrl.searchParams.set('q', query.query.trim());
    apiUrl.searchParams.set('sort', query.sort);
    if (query.players !== 'any') apiUrl.searchParams.set('players', query.players);
    if (query.surface !== 'any') apiUrl.searchParams.set('surface', query.surface);
    if (query.author.trim()) apiUrl.searchParams.set('author', query.author.trim());
    if (query.tag.trim()) apiUrl.searchParams.set('tag', query.tag.trim());
    apiUrl.searchParams.set('page', '1');
    apiUrl.searchParams.set('limit', String(Math.max(1, query.page) * query.pageSize));

    const res = await fetchImpl(apiUrl.toString(), {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Partial<CatalogIndex>;
    const items = Array.isArray(data.games) ? data.games : [];
    const total = typeof data.totalCount === 'number' ? data.totalCount : items.length;
    return {
      items,
      total,
      hasMore: items.length < total,
      availableAuthors: collectCatalogAuthors(items)
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function clearStaticCatalogCache(): void {
  staticCatalogCache.clear();
}

export async function syncSavedGamesWithCatalog(
  savedGames: readonly SavedCommunityGame[],
  catalogUrl: string,
  deps: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<{ nextSavedGames: SavedCommunityGame[]; updatedIds: string[]; changed: boolean }> {
  const hasCatalogEntries = savedGames.some((g) => g.source === 'catalog');
  const cleaned = catalogUrl.trim();
  if (!hasCatalogEntries || !cleaned) {
    return { nextSavedGames: [...savedGames], updatedIds: [], changed: false };
  }

  let latestList: CatalogGameEntry[] = [];
  try {
    const isStaticJson = /\.json(\?.*)?$/i.test(cleaned);
    const page = await fetchCatalogPage(
      cleaned,
      {
        ...createDefaultCatalogQuery(),
        page: 1,
        pageSize: isStaticJson ? 60 : 60
      },
      { ...deps, forceRefresh: true }
    );
    if (isStaticJson) {
      latestList = staticCatalogCache.get(cleaned)?.games ?? page.items;
    } else {
      latestList = page.items;
    }
  } catch {
    return { nextSavedGames: [...savedGames], updatedIds: [], changed: false };
  }

  const byId = new Map<string, CatalogGameEntry>();
  for (const item of latestList) {
    if (item && typeof item.id === 'string') byId.set(item.id, item);
  }

  const updatedIds: string[] = [];
  let changed = false;
  const nextSavedGames = savedGames.map((saved) => {
    if (saved.source !== 'catalog') return saved;
    const latest = byId.get(saved.id);
    if (!latest || !isCatalogEntryOutdated(saved, latest)) return saved;
    changed = true;
    updatedIds.push(saved.id);
    return {
      ...latest,
      source: 'catalog' as const,
      sandboxOnly: false,
      savedAt: saved.savedAt
    };
  });

  return { nextSavedGames, updatedIds, changed };
}

export async function loadCommunityGameBundle(
  entry: Pick<SavedCommunityGame, 'id' | 'bundleUrl' | 'sha256' | 'source'>,
  registry: GameRegistry,
  interactionRegistry: InteractionRegistry
): Promise<GameModule<any, any>> {
  const url = entry.bundleUrl.trim();
  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Bundle URL must use http:// or https://');
  }

  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch game bundle (HTTP ${res.status})`);
  }
  const sourceText = await res.text();

  let verifiedHash = entry.sha256?.toLowerCase();
  if (entry.source === 'catalog' && entry.sha256) {
    const actualHash = await computeSha256Hex(sourceText);
    if (actualHash.toLowerCase() !== entry.sha256.toLowerCase()) {
      throw new Error('INTEGRITY_MISMATCH');
    }
    verifiedHash = actualHash.toLowerCase();
  }

  const blob = new Blob([sourceText], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  let loaded: { default?: CommunityGameBundle; gameBundle?: CommunityGameBundle };
  try {
    loaded = (await import(/* @vite-ignore */ blobUrl)) as {
      default?: CommunityGameBundle;
      gameBundle?: CommunityGameBundle;
    };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }

  const bundle = loaded.default ?? loaded.gameBundle;
  if (!bundle || !bundle.module || !bundle.ui) {
    throw new Error('Bundle must export default { module, ui }');
  }
  if (OFFICIAL_GAME_IDS.has(bundle.module.id)) {
    throw new Error(`Cannot override official game "${bundle.module.id}"`);
  }
  if (bundle.ui.id !== bundle.module.id) {
    throw new Error('bundle.ui.id must match bundle.module.id');
  }

  const report = validateGameModule(bundle.module);
  if (!report.ok) {
    throw new Error(
      `Invalid game module: ${report.errors.map((e) => e.message).join('; ')}`
    );
  }

  registry.register(bundle.module);
  registerClientGamePlugin(bundle.ui, bundle.styles);

  const prevIxIds = registeredCommunityInteractions.get(bundle.module.id);
  if (prevIxIds) {
    for (const id of prevIxIds) interactionRegistry.unregister(id);
    registeredCommunityInteractions.delete(bundle.module.id);
  }

  if (Array.isArray(bundle.interactions) && bundle.interactions.length > 0) {
    const ids: string[] = [];
    for (const ix of bundle.interactions) {
      const ixReport = validateInteractionModule(ix);
      if (!ixReport.ok) {
        console.warn(
          `[catalog] Skipping invalid interaction in "${bundle.module.id}": ${ixReport.errors.map((e) => e.message).join('; ')}`
        );
        continue;
      }
      if (!interactionRegistry.has(ix.id)) {
        interactionRegistry.register(ix);
        ids.push(ix.id);
      }
    }
    registeredCommunityInteractions.set(bundle.module.id, ids);
  }

  if (verifiedHash) {
    loadedCommunityHashes.set(bundle.module.id, verifiedHash);
  } else {
    loadedCommunityHashes.delete(bundle.module.id);
  }

  return bundle.module;
}

export function unloadCommunityGame(
  gameId: string,
  registry: GameRegistry,
  interactionRegistry: InteractionRegistry
): void {
  if (OFFICIAL_GAME_IDS.has(gameId)) return;
  registry.unregister(gameId);
  unregisterClientGamePlugin(gameId);
  loadedCommunityHashes.delete(gameId);
  const ixIds = registeredCommunityInteractions.get(gameId);
  if (ixIds) {
    for (const id of ixIds) interactionRegistry.unregister(id);
    registeredCommunityInteractions.delete(gameId);
  }
}
