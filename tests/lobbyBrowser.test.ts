import { describe, expect, it } from 'vitest';
import {
  createDefaultGameRegistry,
  createDefaultInteractionRegistry
} from '@metaboard/core';
import type { PublicLobbySummary } from '@metaboard/proto';
import {
  countActiveLobbyFilters,
  createDefaultLobbyFilter,
  deriveLobbiesUrl,
  filterPublicLobbies
} from '../apps/web/src/state/lobbyBrowser.js';

const registry = createDefaultGameRegistry();
const ixRegistry = createDefaultInteractionRegistry();
const sampleIx = ixRegistry.list()[0];
const otherIx = ixRegistry.list()[1];

const SAMPLE_LOBBIES: PublicLobbySummary[] = [
  {
    code: 'AAA111',
    hostNickname: 'Alice',
    playerCount: 1,
    maxPlayers: 2,
    pool: ['chess', 'durak'],
    dependentMode: true,
    interactionIds: [sampleIx.id],
    turnTimerSec: 30,
    createdAt: 100
  },
  {
    code: 'BBB222',
    hostNickname: 'Boris',
    playerCount: 2,
    maxPlayers: 2,
    pool: ['chess', 'checkers'],
    dependentMode: false,
    interactionIds: [],
    turnTimerSec: null,
    createdAt: 200
  },
  {
    code: 'CCC333',
    hostNickname: 'Mira',
    playerCount: 2,
    maxPlayers: 6,
    pool: ['durak', 'minesweeper', 'battleship'],
    dependentMode: true,
    interactionIds: [otherIx.id],
    turnTimerSec: 60,
    createdAt: 300
  }
];

describe('deriveLobbiesUrl', () => {
  it('converts wss subpath url to https /lobbies', () => {
    expect(deriveLobbiesUrl('wss://syncchess.duckdns.org:8443/metaboard')).toBe(
      'https://syncchess.duckdns.org:8443/metaboard/lobbies'
    );
  });

  it('converts ws root url and strips trailing slash/query', () => {
    expect(deriveLobbiesUrl('ws://localhost:8080///?x=1#y')).toBe(
      'http://localhost:8080/lobbies'
    );
  });

  it('returns null on invalid url', () => {
    expect(deriveLobbiesUrl('not-a-url')).toBeNull();
  });
});

describe('countActiveLobbyFilters', () => {
  it('counts non-query filters accurately', () => {
    const f = createDefaultLobbyFilter();
    expect(countActiveLobbyFilters(f)).toBe(0);
    expect(
      countActiveLobbyFilters({
        ...f,
        query: 'alice',
        onlyWithSpace: true,
        capacity: '3+',
        gameIds: ['chess', 'durak'],
        chaosMode: 'any_chaos',
        chaosIds: [sampleIx.id]
      })
    ).toBe(6);
  });
});

describe('filterPublicLobbies', () => {
  it('filters by available space', () => {
    const res = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), onlyWithSpace: true },
      registry,
      ixRegistry
    );
    expect(res.map((l) => l.code)).toEqual(['AAA111', 'CCC333']);
  });

  it('filters by capacity (2 vs 3+)', () => {
    const two = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), capacity: '2' },
      registry,
      ixRegistry
    );
    expect(two.map((l) => l.code)).toEqual(['AAA111', 'BBB222']);

    const multi = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), capacity: '3+' },
      registry,
      ixRegistry
    );
    expect(multi.map((l) => l.code)).toEqual(['CCC333']);
  });

  it('filters by multiple required games (AND)', () => {
    const res = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), gameIds: ['chess', 'durak'] },
      registry,
      ixRegistry
    );
    expect(res.map((l) => l.code)).toEqual(['AAA111']);
  });

  it('filters by chaos mode and specific chaos link', () => {
    const none = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), chaosMode: 'none' },
      registry,
      ixRegistry
    );
    expect(none.map((l) => l.code)).toEqual(['BBB222']);

    const anyChaos = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), chaosMode: 'any_chaos' },
      registry,
      ixRegistry
    );
    expect(anyChaos.map((l) => l.code)).toEqual(['AAA111', 'CCC333']);

    const specific = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), chaosIds: [otherIx.id] },
      registry,
      ixRegistry
    );
    expect(specific.map((l) => l.code)).toEqual(['CCC333']);
  });

  it('searches by code, host, RU/EN game names, and RU/EN chaos names', () => {
    const byCode = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), query: 'bbb2' },
      registry,
      ixRegistry
    );
    expect(byCode.map((l) => l.code)).toEqual(['BBB222']);

    const byHost = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), query: 'mira' },
      registry,
      ixRegistry
    );
    expect(byHost.map((l) => l.code)).toEqual(['CCC333']);

    const byRuGame = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), query: 'шахматы' },
      registry,
      ixRegistry
    );
    expect(byRuGame.map((l) => l.code)).toEqual(['AAA111', 'BBB222']);

    const byEnGame = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), query: 'battleship' },
      registry,
      ixRegistry
    );
    expect(byEnGame.map((l) => l.code)).toEqual(['CCC333']);

    const byRuChaos = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), query: sampleIx.name.ru.slice(0, 5) },
      registry,
      ixRegistry
    );
    expect(byRuChaos.map((l) => l.code)).toContain('AAA111');

    const byEnChaos = filterPublicLobbies(
      SAMPLE_LOBBIES,
      { ...createDefaultLobbyFilter(), query: otherIx.name.en.slice(0, 5) },
      registry,
      ixRegistry
    );
    expect(byEnChaos.map((l) => l.code)).toContain('CCC333');
  });

  it('combines all filters together', () => {
    const res = filterPublicLobbies(
      SAMPLE_LOBBIES,
      {
        query: 'дурак',
        onlyWithSpace: true,
        capacity: '2',
        gameIds: ['chess'],
        chaosMode: 'any_chaos',
        chaosIds: [sampleIx.id]
      },
      registry,
      ixRegistry
    );
    expect(res.map((l) => l.code)).toEqual(['AAA111']);
  });
});
