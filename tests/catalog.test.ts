import { describe, expect, it } from 'vitest';
import type { CatalogGameEntry } from '@metaboard/core';
import {
  createDefaultCatalogQuery,
  filterAndPaginateCatalog
} from '../apps/web/src/state/catalog.js';

function makeSyntheticGames(count: number): CatalogGameEntry[] {
  const surfaces: CatalogGameEntry['surfaceKind'][] = ['grid', 'intersections', 'overlay'];
  return Array.from({ length: count }, (_, i) => ({
    id: `game-${i}`,
    version: '1.0.0',
    name: { ru: `Игра ${i}`, en: `Game ${i}` },
    description: { ru: i === 7 ? 'Космическая дуэль' : 'Описание', en: i === 7 ? 'Space duel' : 'Desc' },
    author: { name: i % 3 === 0 ? 'Alice' : 'Bob' },
    tags: i % 2 === 0 ? ['strategy'] : ['party'],
    minPlayers: 2,
    maxPlayers: i % 4 === 0 ? 6 : 2,
    surfaceKind: surfaces[i % surfaces.length],
    accentColor: '#3b97d3',
    bundleUrl: `https://example.com/game-${i}.mjs`,
    // Long-tail distribution: half have 0 downloads, a few are mega-popular
    downloads: i < count / 2 ? 0 : Math.pow(i, 2),
    tier: i === 0 ? 'official' : 'community',
    publishedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString()
  }));
}

describe('filterAndPaginateCatalog', () => {
  const games = makeSyntheticGames(500);

  it('sorts by popularity (descending downloads) and paginates large catalogs', () => {
    const p1 = filterAndPaginateCatalog(games, {
      ...createDefaultCatalogQuery(),
      sort: 'popular',
      page: 1,
      pageSize: 12
    });
    expect(p1.total).toBe(500);
    expect(p1.items).toHaveLength(12);
    expect(p1.hasMore).toBe(true);
    expect(p1.items[0].id).toBe('game-499');
    expect(p1.items[0].downloads).toBeGreaterThan(p1.items[11].downloads);

    const p2 = filterAndPaginateCatalog(games, {
      ...createDefaultCatalogQuery(),
      sort: 'popular',
      page: 2,
      pageSize: 12
    });
    expect(p2.items).toHaveLength(24);
  });

  it('filters by query (RU/EN/author), players, surface, and tag', () => {
    const byRu = filterAndPaginateCatalog(games, {
      ...createDefaultCatalogQuery(),
      query: 'космическая'
    });
    expect(byRu.items.map((g) => g.id)).toEqual(['game-7']);

    const byEn = filterAndPaginateCatalog(games, {
      ...createDefaultCatalogQuery(),
      query: 'space duel'
    });
    expect(byEn.items.map((g) => g.id)).toEqual(['game-7']);

    const multiGrid = filterAndPaginateCatalog(games, {
      ...createDefaultCatalogQuery(),
      players: '3+',
      surface: 'grid',
      tag: 'strategy',
      pageSize: 60
    });
    expect(multiGrid.total).toBeGreaterThan(0);
    for (const g of multiGrid.items) {
      expect(g.maxPlayers).toBeGreaterThanOrEqual(3);
      expect(g.surfaceKind).toBe('grid');
      expect(g.tags).toContain('strategy');
    }
  });

  it('sorts by newest when requested', () => {
    const res = filterAndPaginateCatalog(games, {
      ...createDefaultCatalogQuery(),
      sort: 'newest',
      pageSize: 5
    });
    expect(res.items[0].id).toBe('game-499');
    expect(Date.parse(res.items[0].publishedAt)).toBeGreaterThan(
      Date.parse(res.items[1].publishedAt)
    );
  });
});
