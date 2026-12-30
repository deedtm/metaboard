import { describe, expect, it } from 'vitest';
import {
  createDefaultGameRegistry,
  resolveGameRules
} from '../packages/core/src/index.js';

function joinRules(
  gameId: string,
  settings: Record<string, unknown>,
  playerCount?: number
): { ru: string; en: string; count: number } {
  const reg = createDefaultGameRegistry();
  const mod = reg.require(gameId);
  const resolved = resolveGameRules(mod, settings, reg, playerCount);
  return {
    ru: resolved.map((r) => r.ru).join(' | '),
    en: resolved.map((r) => r.en).join(' | '),
    count: resolved.length
  };
}

describe('resolveGameRules (mode-specific rules isolation)', () => {
  it('returns >= 3 non-empty localized bullets for every option across all games', () => {
    const reg = createDefaultGameRegistry();
    for (const mod of reg.list()) {
      const base = resolveGameRules(mod, {}, reg, 2);
      expect(base.length).toBeGreaterThanOrEqual(3);
      for (const def of mod.settingsSchema) {
        if (def.type === 'select' && def.options) {
          for (const opt of def.options) {
            const rules = resolveGameRules(mod, { [def.key]: opt.value }, reg, 2);
            expect(rules.length).toBeGreaterThanOrEqual(3);
            for (const b of rules) {
              expect(b.ru.trim().length).toBeGreaterThan(10);
              expect(b.en.trim().length).toBeGreaterThan(10);
            }
          }
        }
      }
    }
  });

  it('chess isolates standard, chess960, and kingOfTheHill', () => {
    const std = joinRules('chess', { variant: 'standard' });
    expect(std.ru).not.toMatch(/Фишер|960|Царь горы/);
    expect(std.en).not.toMatch(/Chess960|King of the Hill/i);

    const f960 = joinRules('chess', { variant: 'chess960' });
    expect(f960.ru).toContain('960');
    expect(f960.ru).not.toContain('Царь горы');
    expect(f960.en).toContain('Chess960');
    expect(f960.en).not.toMatch(/King of the Hill/i);

    const koth = joinRules('chess', { variant: 'kingOfTheHill' });
    expect(koth.ru).toContain('Царь горы');
    expect(koth.ru).not.toMatch(/Фишер|960/);
    expect(koth.en).toContain('King of the Hill');
    expect(koth.en).not.toContain('Chess960');
  });

  it('checkers isolates russian and english rules', () => {
    const ru = joinRules('checkers', { variant: 'russian' });
    expect(ru.ru).toContain('Русские');
    expect(ru.ru).not.toContain('Английские');
    expect(ru.en).toContain('Russian');
    expect(ru.en).not.toContain('English');

    const en = joinRules('checkers', { variant: 'english' });
    expect(en.ru).toContain('Английские');
    expect(en.ru).not.toContain('Русские');
    expect(en.en).toContain('English');
    expect(en.en).not.toContain('Russian');
  });

  it('go isolates territory+komi and atari5', () => {
    const std = joinRules('go', { captureGoal: 'standard', komi: '6.5' });
    expect(std.ru).toContain('6.5');
    expect(std.ru).not.toContain('Атари');
    expect(std.en).toContain('6.5');
    expect(std.en).not.toContain('Atari');

    const atari = joinRules('go', { captureGoal: 'atari5', komi: '6.5' });
    expect(atari.ru).toContain('Атари');
    expect(atari.ru).not.toContain('коми');
    expect(atari.en).toContain('Atari');
    expect(atari.en).not.toContain('komi');
  });

  it('minesweeper isolates classic, lives3, mineHunt and mineCount', () => {
    const classic = joinRules('minesweeper', { mode: 'classic', mineCount: '14' });
    expect(classic.ru).toContain('14');
    expect(classic.ru).not.toMatch(/3 жизни|Охота/);
    expect(classic.en).toContain('14');
    expect(classic.en).not.toMatch(/3 lives|Mine Hunt/i);

    const lives3 = joinRules('minesweeper', { mode: 'lives3', mineCount: '10' });
    expect(lives3.ru).toContain('3 жизни');
    expect(lives3.ru).not.toContain('Охота');
    expect(lives3.en).toContain('3 lives');
    expect(lives3.en).not.toMatch(/Mine Hunt/i);

    const hunt = joinRules('minesweeper', { mode: 'mineHunt', mineCount: '12' });
    expect(hunt.ru).toContain('Охота на мины');
    expect(hunt.ru).toContain('12');
    expect(hunt.ru).not.toContain('3 жизни');
    expect(hunt.en).toContain('Mine Hunt');
    expect(hunt.en).not.toContain('3 lives');
  });

  it('durak isolates podkidnoy and perevodnoy with deckSize and maxThrowIns', () => {
    const pod = joinRules('durak', { variant: 'podkidnoy', deckSize: '36', maxThrowIns: '6' });
    expect(pod.ru).toContain('Подкидной');
    expect(pod.ru).toContain('36');
    expect(pod.ru).toContain('6');
    expect(pod.ru).not.toContain('Переводной');
    expect(pod.en).toContain('Throw-in');
    expect(pod.en).not.toContain('Transfer');

    const per = joinRules('durak', { variant: 'perevodnoy', deckSize: '52', maxThrowIns: '4' });
    expect(per.ru).toContain('Переводной');
    expect(per.ru).toContain('52');
    expect(per.ru).toContain('4');
    expect(per.en).toContain('Transfer');
    expect(per.en).toContain('52');
    expect(per.en).toContain('4');
  });

  it('reversi isolates classic, corners2, and anti', () => {
    const cls = joinRules('reversi', { variant: 'classic' });
    expect(cls.ru).not.toMatch(/Анти|Углы ×2/);
    expect(cls.en).not.toMatch(/Anti-Reversi|Corners ×2/i);

    const c2 = joinRules('reversi', { variant: 'corners2' });
    expect(c2.ru).toContain('Углы ×2');
    expect(c2.ru).not.toContain('Анти');
    expect(c2.en).toContain('Corners ×2');
    expect(c2.en).not.toContain('Anti-Reversi');

    const anti = joinRules('reversi', { variant: 'anti' });
    expect(anti.ru).toContain('Анти-реверси');
    expect(anti.ru).not.toContain('Углы ×2');
    expect(anti.en).toContain('Anti-Reversi');
    expect(anti.en).not.toContain('Corners ×2');
  });

  it('battleship isolates duel/auto/manual/bonusShot and forces hunt at 3+ players', () => {
    const duelAuto = joinRules(
      'battleship',
      { mode: 'duel', placement: 'auto', bonusShot: false },
      2
    );
    expect(duelAuto.ru).toContain('Дуэль');
    expect(duelAuto.ru).not.toMatch(/Охота|Ручная расстановка|Доп\. выстрел/);
    expect(duelAuto.en).toContain('Duel');
    expect(duelAuto.en).not.toMatch(/Hunt|Manual placement|Bonus shot/i);

    const duelManual = joinRules(
      'battleship',
      { mode: 'duel', placement: 'manual', bonusShot: true },
      2
    );
    expect(duelManual.ru).toContain('Дуэль');
    expect(duelManual.ru).toContain('Ручная расстановка');
    expect(duelManual.ru).toContain('Доп. выстрел');
    expect(duelManual.ru).not.toContain('Охота');
    expect(duelManual.en).toContain('Manual placement');
    expect(duelManual.en).toContain('Bonus shot');

    const fourP = joinRules(
      'battleship',
      { mode: 'duel', placement: 'manual', bonusShot: false },
      4
    );
    expect(fourP.ru).toContain('Охота');
    expect(fourP.ru).not.toMatch(/Дуэль|Ручная расстановка/);
    expect(fourP.en).toContain('Hunt');
    expect(fourP.en).not.toMatch(/Duel|Manual placement/i);
  });
});
