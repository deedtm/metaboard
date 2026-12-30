import { describe, expect, it } from 'vitest';
import {
  createRng,
  getReversiLegalMoves,
  reversiModule,
  type ReversiState
} from '../packages/core/src/index.js';

function createReversi(variant: 'classic' | 'corners2' | 'anti' = 'classic'): ReversiState {
  const { rng } = createRng(101);
  return reversiModule.createInitialState({
    playerCount: 2,
    settings: { variant },
    baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'plain', hasIntersections: false },
    rng,
    actionSeq: 1
  });
}

describe('reversiModule', () => {
  it('initializes standard 2v2 center discs and 4 opening moves for seat 0', () => {
    const s = createReversi();
    expect(s.counts).toEqual([2, 2]);
    expect(s.board[3][3]).toBe(1);
    expect(s.board[3][4]).toBe(0);
    expect(s.board[4][3]).toBe(0);
    expect(s.board[4][4]).toBe(1);
    expect(getReversiLegalMoves(s.board, 0)).toHaveLength(4);
    expect(reversiModule.rules?.length).toBeGreaterThanOrEqual(2);
    expect(reversiModule.minPlayers).toBe(2);
    expect(reversiModule.maxPlayers).toBe(2);
  });

  it('enforces equal 1+1 rounds and flips discs cleanly', () => {
    const { rng } = createRng(102);
    const s0 = createReversi();
    const r1 = reversiModule.applyAction(s0, 0, { type: 'place', row: 2, col: 3 }, { rng, actionSeq: 2 });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.roundCompleted).toBe(false);
    expect(r1.state.turn).toBe(1);
    expect(r1.state.counts).toEqual([4, 1]);
    expect(r1.events[0]).toMatchObject({ type: 'place', seat: 0, payload: { flippedCount: 1 } });

    const moves1 = getReversiLegalMoves(r1.state.board, 1);
    const r2 = reversiModule.applyAction(
      r1.state,
      1,
      { type: 'place', row: moves1[0].row, col: moves1[0].col },
      { rng, actionSeq: 3 }
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.roundCompleted).toBe(true);
    expect(r2.state.turn).toBe(0);
  });

  it('auto-skips a player with no legal moves and finishes anti-reversi for fewest discs', () => {
    const { rng } = createRng(103);
    const base = createReversi('anti');
    const board = Array.from({ length: 8 }, () => Array<0 | 1 | null>(8).fill(null));
    board[0][0] = 0;
    board[0][1] = 1;
    board[7][7] = 0;
    const rigged: ReversiState = { ...base, board, counts: [2, 1], turn: 0 };

    const res = reversiModule.applyAction(rigged, 0, { type: 'place', row: 0, col: 2 }, { rng, actionSeq: 5 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.outcome?.winnerSeat).toBe(1);
    expect(res.roundCompleted).toBe(true);

    const skipBoard = Array.from({ length: 8 }, () => Array<0 | 1 | null>(8).fill(null));
    skipBoard[0][0] = 0;
    skipBoard[0][1] = 1;
    skipBoard[2][0] = 0;
    skipBoard[2][1] = 1;
    const skipState = {
      ...base,
      variant: 'classic' as const,
      board: skipBoard,
      counts: [2, 2] as [number, number],
      turn: 0 as const
    };
    const skipRes = reversiModule.applyAction(
      skipState,
      0,
      { type: 'place', row: 0, col: 2 },
      { rng, actionSeq: 6 }
    );
    expect(skipRes.ok).toBe(true);
    if (!skipRes.ok) return;
    expect(skipRes.state.outcome).toBeNull();
    expect(getReversiLegalMoves(skipRes.state.board, 1)).toHaveLength(0);
    expect(skipRes.state.turn).toBe(0);
    expect(skipRes.events.some((e) => e.type === 'pass')).toBe(true);
    expect(skipRes.cues.some((c) => c.type === 'autoSkip' && c.banner?.style === 'splash')).toBe(true);
  });

  it('emits bigFlip cue when flipping 3+ discs and projects legalMoves only to active seat', () => {
    const { rng } = createRng(104);
    const base = createReversi();
    const board = Array.from({ length: 8 }, () => Array<0 | 1 | null>(8).fill(null));
    board[4][0] = 0;
    board[4][1] = 1;
    board[4][2] = 1;
    board[4][3] = 1;
    const rigged: ReversiState = { ...base, board, counts: [1, 3], turn: 0 };

    const p0 = reversiModule.projectState(rigged, 0);
    const p1 = reversiModule.projectState(rigged, 1);
    expect(p0.legalMoves).toContainEqual([4, 4]);
    expect(p1.legalMoves).toEqual([]);

    const res = reversiModule.applyAction(rigged, 0, { type: 'place', row: 4, col: 4 }, { rng, actionSeq: 9 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.events[0].payload?.flippedCount).toBe(3);
    expect(res.cues.some((c) => c.type === 'bigFlip' && c.banner?.style === 'splash')).toBe(true);
  });

  it('rejects fractional coords, scores corners2 bonus, and emits onlyMove cue', () => {
    const { rng } = createRng(105);
    const s = createReversi('corners2');
    const bad = reversiModule.applyAction(s, 0, { type: 'place', row: 2.5, col: 3 }, { rng, actionSeq: 2 });
    expect(bad.ok).toBe(false);

    // corners2 bonus: seat 0 takes corner (0,0) flipping (0,1), ends with 2 discs (incl corner -> 3 pts) vs seat 1's 1 disc
    const cb = Array.from({ length: 8 }, () => Array<0 | 1 | null>(8).fill(null));
    cb[0][1] = 1;
    cb[0][2] = 0;
    const cornerState: ReversiState = { ...s, board: cb, counts: [1, 1], turn: 0 };
    const rCorner = reversiModule.applyAction(cornerState, 0, { type: 'place', row: 0, col: 0 }, { rng, actionSeq: 3 });
    expect(rCorner.ok).toBe(true);
    if (!rCorner.ok) return;
    expect(rCorner.state.outcome?.winnerSeat).toBe(0);
    expect(rCorner.state.outcome?.reasonText.ru).toContain('С углами');

    // onlyMove turn-entry cue when seat 0 has exactly 1 legal move
    const omBoard = Array.from({ length: 8 }, () => Array<0 | 1 | null>(8).fill(null));
    omBoard[0][0] = 0;
    omBoard[0][1] = 1;
    const onlyState: ReversiState = { ...s, variant: 'classic', board: omBoard, counts: [1, 1], turn: 0 };
    const cues = reversiModule.getTurnEntryCues?.(onlyState, 0, { fromSwitch: true }) ?? [];
    expect(cues.some((c) => c.type === 'forcedMove' && c.banner?.style === 'splash')).toBe(true);
  });
});
