import { describe, expect, it } from 'vitest';
import {
  createDefaultGameRegistry,
  validateGameModule,
  type GameModule
} from '@metaboard/core';

describe('validateGameModule', () => {
  it('passes for ALL 7 official built-in games', () => {
    const registry = createDefaultGameRegistry();
    const games = registry.list();
    expect(games.length).toBeGreaterThanOrEqual(7);

    for (const mod of games) {
      const report = validateGameModule(mod);
      expect(report.errors, `${mod.id} errors`).toEqual([]);
      expect(report.ok, `${mod.id} should be valid`).toBe(true);
    }
  });

  it('rejects invalid id, missing localized names, bad player bounds', () => {
    const bad = {
      id: 'BAD ID!',
      name: { ru: '', en: '' },
      description: { ru: 'ok', en: '' },
      icon: 'x',
      accentColor: '#000',
      minPlayers: 1,
      maxPlayers: 9,
      estimatedRounds: 0,
      surfaceRequirement: {
        kind: 'grid',
        minRows: 8,
        maxRows: 4,
        minCols: 8,
        maxCols: 8,
        preferredRows: 8,
        preferredCols: 8
      },
      settingsSchema: [],
      createInitialState: () => ({}),
      projectState: () => ({}),
      getExpectedSeat: () => 0,
      applyAction: () => ({ ok: false, error: 'NO' })
    } as unknown as GameModule;

    const report = validateGameModule(bad);
    expect(report.ok).toBe(false);
    const codes = report.errors.map((e) => e.code);
    expect(codes).toContain('INVALID_ID');
    expect(codes).toContain('INVALID_NAME');
    expect(codes).toContain('INVALID_DESCRIPTION');
    expect(codes).toContain('INVALID_MIN_PLAYERS');
    expect(codes).toContain('INVALID_MAX_PLAYERS');
    expect(codes).toContain('INVALID_ESTIMATED_ROUNDS');
    expect(codes).toContain('INVALID_GRID_BOUNDS');
  });

  it('rejects a module whose applyAction accepts an invalid probe or throws', () => {
    const throwing: GameModule = {
      id: 'bad-action',
      name: { ru: 'Тест', en: 'Test' },
      description: { ru: 'Оп', en: 'Desc' },
      rules: [{ ru: 'П', en: 'R' }],
      icon: 'x',
      accentColor: '#123456',
      minPlayers: 2,
      maxPlayers: 2,
      estimatedRounds: 4,
      surfaceRequirement: {
        kind: 'grid',
        minRows: 4,
        maxRows: 8,
        minCols: 4,
        maxCols: 8,
        preferredRows: 8,
        preferredCols: 8
      },
      settingsSchema: [],
      createInitialState: () => ({}),
      projectState: () => ({}),
      getExpectedSeat: () => 0,
      applyAction: () => {
        throw new Error('boom');
      }
    };

    const report = validateGameModule(throwing);
    expect(report.ok).toBe(false);
    expect(report.errors.map((e) => e.code)).toContain('BAD_ACTION_THREW');
  });
});
