import type { GameRegistry, InteractionRegistry } from '@metaboard/core';
import type { PublicLobbySummary } from '@metaboard/proto';

export type LobbyCapacityFilter = 'any' | '2' | '3+';
export type LobbyChaosFilter = 'any' | 'none' | 'any_chaos';

export interface LobbyFilterState {
  query: string;
  onlyWithSpace: boolean;
  capacity: LobbyCapacityFilter;
  gameIds: string[];
  chaosMode: LobbyChaosFilter;
  chaosIds: string[];
}

export function createDefaultLobbyFilter(): LobbyFilterState {
  return {
    query: '',
    onlyWithSpace: false,
    capacity: 'any',
    gameIds: [],
    chaosMode: 'any',
    chaosIds: []
  };
}

export function countActiveLobbyFilters(filter: LobbyFilterState): number {
  return (
    (filter.onlyWithSpace ? 1 : 0) +
    (filter.capacity !== 'any' ? 1 : 0) +
    filter.gameIds.length +
    (filter.chaosMode !== 'any' ? 1 : 0) +
    filter.chaosIds.length
  );
}

export function deriveLobbiesUrl(wsUrl: string): string | null {
  try {
    const parsed = new URL(wsUrl);
    if (parsed.protocol === 'wss:') {
      parsed.protocol = 'https:';
    } else if (parsed.protocol === 'ws:') {
      parsed.protocol = 'http:';
    } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const basePath = parsed.pathname.replace(/\/+$/, '');
    parsed.pathname = `${basePath}/lobbies`;
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function filterPublicLobbies(
  lobbies: readonly PublicLobbySummary[],
  filter: LobbyFilterState,
  registry: GameRegistry,
  interactionRegistry: InteractionRegistry
): PublicLobbySummary[] {
  const q = filter.query.trim().toLowerCase();

  return lobbies.filter((lobby) => {
    if (filter.onlyWithSpace && lobby.playerCount >= lobby.maxPlayers) {
      return false;
    }
    if (filter.capacity === '2' && lobby.maxPlayers !== 2) {
      return false;
    }
    if (filter.capacity === '3+' && lobby.maxPlayers < 3) {
      return false;
    }
    if (filter.gameIds.length > 0 && !filter.gameIds.every((id) => lobby.pool.includes(id))) {
      return false;
    }

    const activeChaosIds = lobby.dependentMode ? lobby.interactionIds : [];
    if (filter.chaosMode === 'none' && activeChaosIds.length > 0) {
      return false;
    }
    if (filter.chaosMode === 'any_chaos' && activeChaosIds.length === 0) {
      return false;
    }
    if (
      filter.chaosIds.length > 0 &&
      !filter.chaosIds.every((id) => activeChaosIds.includes(id))
    ) {
      return false;
    }

    if (q) {
      const hay: string[] = [lobby.code, lobby.hostNickname];
      for (const gameId of lobby.pool) {
        hay.push(gameId);
        const mod = registry.get(gameId);
        if (mod) {
          hay.push(mod.name.ru, mod.name.en);
        }
      }
      for (const ixId of activeChaosIds) {
        hay.push(ixId);
        const ix = interactionRegistry.get(ixId);
        if (ix) {
          hay.push(ix.name.ru, ix.name.en);
        }
      }
      const matched = hay.some((token) => token.toLowerCase().includes(q));
      if (!matched) return false;
    }

    return true;
  });
}

export async function fetchPublicLobbies(
  wsUrl: string,
  deps: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<PublicLobbySummary[]> {
  const url = deriveLobbiesUrl(wsUrl);
  if (!url) {
    throw new Error('Invalid server URL');
  }
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = deps.timeoutMs ?? 4500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as { lobbies?: unknown };
    if (!data || !Array.isArray(data.lobbies)) {
      return [];
    }
    return data.lobbies.filter(
      (item): item is PublicLobbySummary =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as PublicLobbySummary).code === 'string' &&
        typeof (item as PublicLobbySummary).playerCount === 'number' &&
        typeof (item as PublicLobbySummary).maxPlayers === 'number' &&
        Array.isArray((item as PublicLobbySummary).pool) &&
        Array.isArray((item as PublicLobbySummary).interactionIds)
    );
  } finally {
    clearTimeout(timer);
  }
}
