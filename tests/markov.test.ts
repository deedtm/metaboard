import { describe, expect, it } from 'vitest';
import { createRng, generateMarkovNickname } from '../packages/core/src/index.js';

describe('Markov nickname generator', () => {
  it('generates single-word Cyrillic nicknames in RU mode', () => {
    const { rng } = createRng(101);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const name = generateMarkovNickname('ru', () => rng.next());
      expect(name).toMatch(/^[А-ЯЁ][а-яё]{3,8}$/);
      expect(name.includes(' ')).toBe(false);
      seen.add(name);
    }
    expect(seen.size).toBeGreaterThan(15);
  });

  it('generates single-word Latin nicknames in EN mode', () => {
    const { rng } = createRng(202);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const name = generateMarkovNickname('en', () => rng.next());
      expect(name).toMatch(/^[A-Z][a-z]{3,8}$/);
      expect(name.includes(' ')).toBe(false);
      seen.add(name);
    }
    expect(seen.size).toBeGreaterThan(15);
  });

  it('keeps fallback script matching UI language under extreme RNG', () => {
    for (const fixed of [0, 0.999999]) {
      expect(generateMarkovNickname('ru', () => fixed)).toMatch(/^[А-ЯЁ][а-яё]{3,8}$/);
      expect(generateMarkovNickname('en', () => fixed)).toMatch(/^[A-Z][a-z]{3,8}$/);
    }
  });
});
