import { describe, expect, it } from 'vitest';
import {
  createDefaultGameRegistry,
  scanBundleSecurity,
  validateGameModule,
  validateInteractionModule,
  type GameModule,
  type InteractionModule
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

describe('validateInteractionModule & scanBundleSecurity', () => {
  it('validates a well-formed Chaos interaction and rejects broken ones', () => {
    const valid: InteractionModule = {
      id: 'sample-spark',
      name: { ru: 'Искра', en: 'Spark' },
      description: { ru: 'Описание', en: 'Desc' },
      sourceGames: ['a'],
      targetGames: ['b'],
      applyEvent: (_ev, statesByGame) => ({ statesByGame, cues: [] })
    };
    expect(validateInteractionModule(valid).ok).toBe(true);

    const broken = {
      id: 'INVALID ID',
      name: { ru: '', en: '' },
      description: { ru: '', en: '' },
      sourceGames: [],
      targetGames: ['b'],
      applyEvent: () => {
        throw new Error('boom');
      }
    } as unknown as InteractionModule;
    const badReport = validateInteractionModule(broken);
    expect(badReport.ok).toBe(false);
    expect(badReport.errors.map((e) => e.code)).toContain('IX_INVALID_ID');
    expect(badReport.errors.map((e) => e.code)).toContain('IX_INVALID_SOURCES');
  });

  it('flags forbidden APIs while ignoring pure comment lines', () => {
    const clean = `// fetch("https://example.com")\nexport const x = 1;`;
    expect(scanBundleSecurity(clean)).toEqual([]);

    const unsafe = `const data = localStorage.getItem('x');\nfetch('https://evil.example');`;
    const codes = scanBundleSecurity(unsafe).map((i) => i.code);
    expect(codes).toContain('STORAGE_LOCAL');
    expect(codes).toContain('NET_FETCH');
  });
});
