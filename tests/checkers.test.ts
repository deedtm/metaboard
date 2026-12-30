import { describe, expect, it } from 'vitest';
import { checkersModule, createRng, getCheckersLegalMoves } from '../packages/core/src/index.js';

describe('Checkers module', () => {
  it('completes a full 1+1 round after both players move', () => {
    const { rng } = createRng(42);
    const s0 = checkersModule.createInitialState({
      playerCount: 2,
      settings: { variant: 'russian' },
      baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'checkered', hasIntersections: false },
      rng,
      actionSeq: 0
    });

    const m0 = checkersModule.projectState(s0, 0).legalMoves[0];
    const r1 = checkersModule.applyAction(s0, 0, { type: 'move', ...m0 }, { rng, actionSeq: 1 });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.roundCompleted).toBe(false);
    expect(r1.state.turn).toBe(1);

    const m1 = checkersModule.projectState(r1.state, 1).legalMoves[0];
    const r2 = checkersModule.applyAction(r1.state, 1, { type: 'move', ...m1 }, { rng, actionSeq: 2 });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.roundCompleted).toBe(true);
    expect(r2.state.turn).toBe(0);
  });

  it('enforces mandatory capture and multi-jump chains', () => {
    const { rng } = createRng(1);
    const empty = Array.from({ length: 8 }, () => Array(8).fill(null));
    empty[5][2] = { owner: 0, king: false, lastTouchedSeq: 0 };
    empty[4][3] = { owner: 1, king: false, lastTouchedSeq: 0 };
    empty[2][5] = { owner: 1, king: false, lastTouchedSeq: 0 };
    empty[5][0] = { owner: 0, king: false, lastTouchedSeq: 0 };

    const state = {
      variant: 'russian' as const,
      board: empty,
      turn: 0 as const,
      mustContinueFrom: null,
      turnsInRound: 0 as const,
      quietMoves: 0,
      lastMove: null,
      capturedCounts: [0, 0] as [number, number],
      outcome: null
    };

    const legal = getCheckersLegalMoves(state);
    expect(legal.hasMandatoryCapture).toBe(true);
    expect(legal.moves).toHaveLength(1);
    expect(legal.moves[0].toRow).toBe(3);
    expect(legal.moves[0].toCol).toBe(4);

    const r1 = checkersModule.applyAction(
      state,
      0,
      { type: 'move', fromRow: 5, fromCol: 2, toRow: 3, toCol: 4 },
      { rng, actionSeq: 1 }
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.turn).toBe(0);
    expect(r1.state.mustContinueFrom).toEqual({ row: 3, col: 4 });
    expect(r1.roundCompleted).toBe(false);

    const r2 = checkersModule.applyAction(
      r1.state,
      0,
      { type: 'move', fromRow: 3, fromCol: 4, toRow: 1, toCol: 6 },
      { rng, actionSeq: 2 }
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.outcome?.winnerSeat).toBe(0);
    expect(r2.roundCompleted).toBe(true);
  });

  it('supports russian backward captures vs english forward-only captures', () => {
    const empty = Array.from({ length: 8 }, () => Array(8).fill(null));
    empty[3][2] = { owner: 0, king: false, lastTouchedSeq: 0 };
    empty[4][3] = { owner: 1, king: false, lastTouchedSeq: 0 };

    const russian = {
      variant: 'russian' as const,
      board: empty,
      turn: 0 as const,
      mustContinueFrom: null,
      turnsInRound: 0 as const,
      quietMoves: 0,
      lastMove: null,
      capturedCounts: [0, 0] as [number, number],
      outcome: null
    };
    const english = { ...russian, variant: 'english' as const };

    expect(getCheckersLegalMoves(russian).hasMandatoryCapture).toBe(true);
    expect(getCheckersLegalMoves(english).hasMandatoryCapture).toBe(false);
  });

  it('emits mandatoryCapture splash strictly via getTurnEntryCues, not on applyAction', () => {
    const { rng } = createRng(5);
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    // Seat 0 moves (5,2)->(4,3) putting their piece right in front of Seat 1's piece at (3,4)
    board[5][2] = { owner: 0, king: false, lastTouchedSeq: 0 };
    board[3][4] = { owner: 1, king: false, lastTouchedSeq: 0 };
    board[7][0] = { owner: 0, king: false, lastTouchedSeq: 0 };
    board[0][7] = { owner: 1, king: false, lastTouchedSeq: 0 };

    const state = {
      variant: 'russian' as const,
      board,
      turn: 0 as const,
      mustContinueFrom: null,
      turnsInRound: 1 as const,
      quietMoves: 0,
      lastMove: null,
      capturedCounts: [0, 0] as [number, number],
      outcome: null
    };

    const r = checkersModule.applyAction(
      state,
      0,
      { type: 'move', fromRow: 5, fromCol: 2, toRow: 4, toCol: 3 },
      { rng, actionSeq: 1 }
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cues.some((c) => c.type === 'mandatoryCapture')).toBe(false);

    const entry = checkersModule.getTurnEntryCues!(r.state, 1);
    expect(entry).toHaveLength(1);
    expect(entry[0].type).toBe('mandatoryCapture');
    expect(entry[0].banner?.style).toBe('splash');
    expect(entry[0].targetSeats).toEqual([1]);
  });
});
