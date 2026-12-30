import { describe, expect, it } from 'vitest';
import {
  checkGamePoolCompatibility,
  createDefaultGameRegistry,
  createMatch,
  resolveBaseSurface,
  type GameModule,
  type MinesweeperState
} from '../packages/core/src/index.js';

function createMockGame(id: string, surfaceRequirement: GameModule['surfaceRequirement']): GameModule {
  return {
    id,
    name: { ru: id, en: id },
    description: { ru: id, en: id },
    icon: '🧪',
    accentColor: '#fff',
    minPlayers: 2,
    maxPlayers: 2,
    estimatedRounds: 5,
    surfaceRequirement,
    settingsSchema: [],
    createInitialState: () => ({}),
    projectState: (s) => s,
    getExpectedSeat: () => 0,
    applyAction: (s) => ({ ok: true, state: s, roundCompleted: true, events: [], cues: [] })
  };
}

describe('Dynamic base surface resolution', () => {
  it('resolves Checkers + Minesweeper + Durak to checkered 8x8 grid', () => {
    const registry = createDefaultGameRegistry();
    const res = resolveBaseSurface(['checkers', 'minesweeper', 'durak'], registry);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.surface).toEqual({
      kind: 'grid',
      rows: 8,
      cols: 8,
      gridStyle: 'checkered',
      hasIntersections: false
    });
  });

  it('resolves Minesweeper alone to plain 8x8 grid', () => {
    const registry = createDefaultGameRegistry();
    const res = resolveBaseSurface(['minesweeper'], registry);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.surface).toEqual({
      kind: 'grid',
      rows: 8,
      cols: 8,
      gridStyle: 'plain',
      hasIntersections: false
    });
  });

  it('resolves Durak alone to cardTable with no grid', () => {
    const registry = createDefaultGameRegistry();
    const res = resolveBaseSurface(['durak'], registry);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.surface).toEqual({ kind: 'cardTable' });
  });

  it('adapts flexible Minesweeper grid to 10x10 when mixed with a fixed 10x10 game', () => {
    const registry = createDefaultGameRegistry().register(
      createMockGame('grid10', {
        kind: 'grid',
        minRows: 10,
        maxRows: 10,
        minCols: 10,
        maxCols: 10,
        preferredRows: 10,
        preferredCols: 10,
        gridStyle: 'plain'
      })
    );

    const match = createMatch(
      {
        pool: ['minesweeper', 'grid10'],
        gameSettings: {},
        rouletteMode: 'bag',
        paceSync: false,
        earlyMajorityWin: true,
        turnTimerSec: null,
        dependentMode: false,
        interactionIds: [],
        seed: 10
      },
      registry
    );

    expect(match.baseSurface).toEqual({
      kind: 'grid',
      rows: 10,
      cols: 10,
      gridStyle: 'plain',
      hasIntersections: false
    });
    const msState = match.slots.minesweeper.state as MinesweeperState;
    expect(msState.rows).toBe(10);
    expect(msState.cols).toBe(10);
    expect(msState.board).toHaveLength(10);
    expect(msState.board[0]).toHaveLength(10);
  });

  it('detects conflicts between fixed 8x8 Checkers and fixed 10x10 game', () => {
    const registry = createDefaultGameRegistry().register(
      createMockGame('grid10', {
        kind: 'grid',
        minRows: 10,
        maxRows: 10,
        minCols: 10,
        maxCols: 10,
        preferredRows: 10,
        preferredCols: 10
      })
    );

    const compat = checkGamePoolCompatibility(['checkers', 'durak'], 'grid10', registry);
    expect(compat.compatible).toBe(false);
    expect(compat.conflictsWith).toEqual(['checkers']);

    expect(() =>
      createMatch(
        {
          pool: ['checkers', 'grid10'],
          gameSettings: {},
          rouletteMode: 'bag',
          paceSync: false,
          earlyMajorityWin: true,
          turnTimerSec: null,
          dependentMode: false,
          interactionIds: []
        },
        registry
      )
    ).toThrow(/Incompatible game pool base surface/);
  });

  it('resolves custom surface with overlay game, and conflicts with grid game', () => {
    const registry = createDefaultGameRegistry().register(
      createMockGame('arena', {
        kind: 'custom',
        customId: 'hex-arena',
        label: { ru: 'Гекс-арена', en: 'Hex Arena' }
      })
    );

    const withOverlay = resolveBaseSurface(['arena', 'durak'], registry);
    expect(withOverlay.ok).toBe(true);
    if (withOverlay.ok) {
      expect(withOverlay.surface.kind).toBe('custom');
    }

    const withGrid = checkGamePoolCompatibility(['checkers'], 'arena', registry);
    expect(withGrid.compatible).toBe(false);
    expect(withGrid.conflictsWith).toEqual(['checkers']);
  });

  it('resolves all 5 Phase 2 games to checkered 8x8 with 9x9 intersections', () => {
    const registry = createDefaultGameRegistry();
    const res = resolveBaseSurface(['checkers', 'chess', 'go', 'minesweeper', 'durak'], registry);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.surface).toEqual({
      kind: 'grid',
      rows: 8,
      cols: 8,
      gridStyle: 'checkered',
      hasIntersections: true
    });
  });

  it('resolves Go 9x9 alone to plain 8x8 grid with 9x9 intersections', () => {
    const registry = createDefaultGameRegistry();
    const res = resolveBaseSurface(['go'], registry);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.surface).toEqual({
      kind: 'grid',
      rows: 8,
      cols: 8,
      gridStyle: 'plain',
      hasIntersections: true
    });
  });
});
