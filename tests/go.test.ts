import { describe, expect, it } from 'vitest';
import { createRng, goModule, type GoAction, type GoState } from '../packages/core/src/index.js';

function createGo(captureGoal: 'standard' | 'atari5' = 'standard', komi = '5.5'): GoState {
  const { rng } = createRng(7);
  return goModule.createInitialState({
    playerCount: 2,
    settings: { captureGoal, komi },
    baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'plain', hasIntersections: true },
    rng,
    actionSeq: 0
  });
}

function play(state: GoState, seat: 0 | 1, action: GoAction, seq: number): GoState {
  const res = goModule.applyAction(state, seat, action, { rng: createRng(seq).rng, actionSeq: seq });
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.error);
  return res.state;
}

describe('Go 9x9 module', () => {
  it('captures surrounded stones and rejects suicide', () => {
    let s = createGo();
    // Surround corner (0,0) with black stones at (0,1) and (1,0)
    s = play(s, 0, { type: 'place', row: 0, col: 1 }, 1);
    s = play(s, 1, { type: 'place', row: 0, col: 0 }, 2);
    // Black captures white stone at (0,0) by playing (1,0)
    s = play(s, 0, { type: 'place', row: 1, col: 0 }, 3);
    expect(s.board[0][0]).toBeNull();
    expect(s.captures[0]).toBe(1);

    // Wait: (0,0) is a single-stone Ko? No, black stone is part of 0-liberty? No, (1,0) has liberties (2,0),(1,1).
    // So white playing (0,0) now is pure SUICIDE and must be rejected!
    const suicide = goModule.applyAction(s, 1, { type: 'place', row: 0, col: 0 }, { rng: createRng(4).rng, actionSeq: 4 });
    expect(suicide.ok).toBe(false);
    if (!suicide.ok) expect(suicide.error).toBe('SUICIDE');
  });

  it('enforces simple Ko rule on immediate single-stone recapture', () => {
    let s = createGo();
    // Build classic Ko shape around (1,1) and (1,2)
    s = play(s, 0, { type: 'place', row: 0, col: 1 }, 1);
    s = play(s, 1, { type: 'place', row: 0, col: 2 }, 2);
    s = play(s, 0, { type: 'place', row: 2, col: 1 }, 3);
    s = play(s, 1, { type: 'place', row: 2, col: 2 }, 4);
    s = play(s, 0, { type: 'place', row: 1, col: 0 }, 5);
    s = play(s, 1, { type: 'place', row: 1, col: 3 }, 6);
    s = play(s, 0, { type: 'place', row: 1, col: 2 }, 7);
    // White captures black at (1,2) by playing (1,1)? No: black is at (1,2), white needs (1,1) to capture!
    s = play(s, 1, { type: 'place', row: 1, col: 1 }, 8);
    expect(s.board[1][2]).toBeNull();
    expect(s.koPoint).toEqual({ row: 1, col: 2 });

    // Immediate recapture at (1,2) must be rejected by KO_RULE
    const koRes = goModule.applyAction(s, 0, { type: 'place', row: 1, col: 2 }, { rng: createRng(9).rng, actionSeq: 9 });
    expect(koRes.ok).toBe(false);
    if (!koRes.ok) expect(koRes.error).toBe('KO_RULE');
  });

  it('scores Chinese area with komi after two consecutive passes', () => {
    let s = createGo('standard', '5.5');
    s = play(s, 0, { type: 'place', row: 4, col: 4 }, 1); // Black occupies whole 9x9 (81) vs White komi 5.5
    s = play(s, 1, { type: 'pass' }, 2);
    s = play(s, 0, { type: 'pass' }, 3);
    expect(s.outcome?.reason).toBe('DOUBLE_PASS');
    expect(s.outcome?.winnerSeat).toBe(0);
    expect(s.outcome?.reasonText.en).toContain('81');
    expect(s.outcome?.reasonText.en).toContain('5.5');
  });

  it('ends immediately in Atari Go mode at 5 captures', () => {
    let s = createGo('atari5');
    const board = Array.from({ length: 9 }, () => Array<0 | 1 | null>(9).fill(null));
    board[0][1] = 0;
    board[0][0] = 1;
    s = { ...s, board, captures: [4, 0], turn: 0 };
    const won = play(s, 0, { type: 'place', row: 1, col: 0 }, 1);
    expect(won.captures[0]).toBe(5);
    expect(won.outcome?.reason).toBe('ATARI_WIN');
    expect(won.outcome?.winnerSeat).toBe(0);
  });

  it('rejects non-integer coordinates and scores atari5 double-pass by captures', () => {
    let s = createGo('atari5');
    const bad = goModule.applyAction(
      s,
      0,
      { type: 'place', row: 1.5, col: 2.5 },
      { rng: createRng(1).rng, actionSeq: 1 }
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toBe('OUT_OF_BOUNDS');

    s = { ...s, captures: [2, 3], turn: 0 };
    s = play(s, 0, { type: 'pass' }, 2);
    s = play(s, 1, { type: 'pass' }, 3);
    expect(s.outcome?.reason).toBe('DOUBLE_PASS');
    expect(s.outcome?.winnerSeat).toBe(1);
    expect(s.outcome?.reasonText.en).toContain('2 : 3');
  });

  it('does not spam persistent atari splash on same-game turns without new threat edge', () => {
    let s = createGo();
    // Create a black corner stone at (0,0) in atari (only liberty (1,0))
    s = play(s, 0, { type: 'place', row: 0, col: 0 }, 1);
    s = play(s, 1, { type: 'place', row: 0, col: 1 }, 2);
    const onSwitch = goModule.getTurnEntryCues!(s, 0, { fromSwitch: true });
    expect(onSwitch.some((c) => c.type === 'atari')).toBe(true);

    // An unrelated move far away must not re-fire atari for the pre-existing corner stone
    const afterRemote = { ...s, lastMove: { type: 'place' as const, row: 7, col: 7 } };
    const noSpam = goModule.getTurnEntryCues!(afterRemote, 0, { fromSwitch: false, prevState: s });
    expect(noSpam.some((c) => c.type === 'atari')).toBe(false);
  });

  it('completes a full 1+1 round after both players move in Go', () => {
    const s0 = createGo();
    const r1 = goModule.applyAction(
      s0,
      0,
      { type: 'place', row: 4, col: 4 },
      { rng: createRng(1).rng, actionSeq: 1 }
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.roundCompleted).toBe(false);
    expect(r1.state.turnsInRound).toBe(1);

    const r2 = goModule.applyAction(
      r1.state,
      1,
      { type: 'place', row: 4, col: 5 },
      { rng: createRng(2).rng, actionSeq: 2 }
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.roundCompleted).toBe(true);
    expect(r2.state.turnsInRound).toBe(0);
  });
});
