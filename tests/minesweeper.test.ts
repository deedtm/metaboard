import { describe, expect, it } from 'vitest';
import { createRng, minesweeperModule } from '../packages/core/src/index.js';

describe('Minesweeper module', () => {
  it('guarantees safe first click and hides unrevealed mine positions in projection', () => {
    const { rng } = createRng(99);
    const s0 = minesweeperModule.createInitialState({
      playerCount: 2,
      settings: { mode: 'classic', mineCount: '12' },
      baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'plain', hasIntersections: false },
      rng,
      actionSeq: 0
    });

    const r1 = minesweeperModule.applyAction(
      s0,
      0,
      { type: 'reveal', row: 3, col: 3 },
      { rng, actionSeq: 1 }
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.board[3][3].mine).toBe(false);
    expect(r1.state.board[3][3].revealed).toBe(true);
    expect(r1.roundCompleted).toBe(false);
    expect(r1.state.turn).toBe(1);

    // Check secret projection: no unrevealed cell exposes `mine`
    const pub = minesweeperModule.projectState(r1.state, 1);
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        if (!pub.board[r][c].revealed) {
          expect(pub.board[r][c].mine).toBeUndefined();
        }
      }
    }
  });

  it('allows flagging without consuming the turn', () => {
    const { rng } = createRng(7);
    const s0 = minesweeperModule.createInitialState({
      playerCount: 2,
      settings: { mode: 'classic', mineCount: '10' },
      baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'plain', hasIntersections: false },
      rng,
      actionSeq: 0
    });

    const rFlag = minesweeperModule.applyAction(
      s0,
      0,
      { type: 'flag', row: 0, col: 0 },
      { rng, actionSeq: 1 }
    );
    expect(rFlag.ok).toBe(true);
    if (!rFlag.ok) return;
    expect(rFlag.state.turn).toBe(0);
    expect(rFlag.roundCompleted).toBe(false);
    expect(rFlag.state.board[0][0].flaggedBySeats).toEqual([0]);
    expect(rFlag.cues[0]?.targetSeats).toEqual([0]);
  });

  it('keeps flags strictly private per player and lets opponent reveal cells flagged by seat 0', () => {
    const { rng } = createRng(21);
    const s0 = minesweeperModule.createInitialState({
      playerCount: 2,
      settings: { mode: 'classic', mineCount: '10' },
      baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'plain', hasIntersections: false },
      rng,
      actionSeq: 0
    });

    const rFlag0 = minesweeperModule.applyAction(
      s0,
      0,
      { type: 'flag', row: 2, col: 3 },
      { rng, actionSeq: 1 }
    );
    expect(rFlag0.ok).toBe(true);
    if (!rFlag0.ok) return;

    // Seat 0 sees their flag; Seat 1 & spectator see zero flags and unchanged lastTouchedSeq
    const pub0 = minesweeperModule.projectState(rFlag0.state, 0);
    const pub1 = minesweeperModule.projectState(rFlag0.state, 1);
    const pubSpec = minesweeperModule.projectState(rFlag0.state, 'spectator');
    expect(pub0.board[2][3].flaggedBy).toBe(0);
    expect(pub0.flagsCount).toBe(1);
    expect(pub1.board[2][3].flaggedBy).toBeNull();
    expect(pub1.flagsCount).toBe(0);
    expect(pub1.board[2][3].lastTouchedSeq).toBe(0);
    expect(pubSpec.board[2][3].flaggedBy).toBeNull();
    expect(pubSpec.flagsCount).toBe(0);

    // Seat 0 cannot reveal their own flagged cell
    const blocked = minesweeperModule.applyAction(
      rFlag0.state,
      0,
      { type: 'reveal', row: 2, col: 3 },
      { rng, actionSeq: 2 }
    );
    expect(blocked).toEqual({ ok: false, error: 'CELL_FLAGGED' });

    // Pass turn to Seat 1 via safe first click elsewhere
    const rPass = minesweeperModule.applyAction(
      rFlag0.state,
      0,
      { type: 'reveal', row: 7, col: 7 },
      { rng, actionSeq: 3 }
    );
    expect(rPass.ok).toBe(true);
    if (!rPass.ok) return;

    // Seat 1 can independently flag the same cell without overwriting Seat 0's flag
    if (!rPass.state.board[2][3].revealed) {
      const rFlag1 = minesweeperModule.applyAction(
        rPass.state,
        1,
        { type: 'flag', row: 2, col: 3 },
        { rng, actionSeq: 4 }
      );
      expect(rFlag1.ok).toBe(true);
      if (!rFlag1.ok) return;
      expect(rFlag1.state.board[2][3].flaggedBySeats).toEqual([0, 1]);
      expect(minesweeperModule.projectState(rFlag1.state, 0).board[2][3].flaggedBy).toBe(0);
      expect(minesweeperModule.projectState(rFlag1.state, 1).board[2][3].flaggedBy).toBe(1);

      // Untoggling Seat 1's flag leaves Seat 0's flag intact, and Seat 1 can reveal the cell!
      const rUnflag1 = minesweeperModule.applyAction(
        rFlag1.state,
        1,
        { type: 'flag', row: 2, col: 3 },
        { rng, actionSeq: 5 }
      );
      expect(rUnflag1.ok).toBe(true);
      if (!rUnflag1.ok) return;
      expect(rUnflag1.state.board[2][3].flaggedBySeats).toEqual([0]);

      const rReveal1 = minesweeperModule.applyAction(
        rUnflag1.state,
        1,
        { type: 'reveal', row: 2, col: 3 },
        { rng, actionSeq: 6 }
      );
      expect(rReveal1.ok).toBe(true);
      if (!rReveal1.ok) return;
      expect(rReveal1.state.board[2][3].revealed).toBe(true);
      expect(rReveal1.state.board[2][3].flaggedBySeats).toEqual([]);
    }
  });

  it('awards mineHunt points instead of losing a life on mine hit', () => {
    const { rng } = createRng(15);
    const s0 = minesweeperModule.createInitialState({
      playerCount: 2,
      settings: { mode: 'mineHunt', mineCount: '10' },
      baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'plain', hasIntersections: false },
      rng,
      actionSeq: 0
    });

    const r1 = minesweeperModule.applyAction(
      s0,
      0,
      { type: 'reveal', row: 0, col: 0 },
      { rng, actionSeq: 1 }
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    // Locate an unrevealed mine
    let minePos: { row: number; col: number } | null = null;
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        if (r1.state.board[r][c].mine && !r1.state.board[r][c].revealed) {
          minePos = { row: r, col: c };
          break;
        }
      }
      if (minePos) break;
    }
    expect(minePos).not.toBeNull();

    const r2 = minesweeperModule.applyAction(
      r1.state,
      1,
      { type: 'reveal', row: minePos!.row, col: minePos!.col },
      { rng, actionSeq: 2 }
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.minesFound[1]).toBe(1);
    expect(r2.outcome).toBeUndefined();
    expect(r2.roundCompleted).toBe(true);
  });
});
