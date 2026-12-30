import { describe, expect, it } from 'vitest';
import {
  chessModule,
  createRng,
  getChessLegalMoves,
  type ChessAction,
  type ChessState
} from '../packages/core/src/index.js';

function createChess(variant: 'standard' | 'chess960' | 'kingOfTheHill' = 'standard', seed = 42): ChessState {
  const { rng } = createRng(seed);
  return chessModule.createInitialState({
    playerCount: 2,
    settings: { variant },
    baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'checkered', hasIntersections: false },
    rng,
    actionSeq: 0
  });
}

function play(state: ChessState, seat: 0 | 1, action: ChessAction, seq: number): ChessState {
  const res = chessModule.applyAction(state, seat, action, { rng: createRng(seq).rng, actionSeq: seq });
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.error);
  return res.state;
}

describe('Chess module', () => {
  it('reaches checkmate with Scholar’s mate', () => {
    let s = createChess();
    s = play(s, 0, { type: 'move', fromRow: 6, fromCol: 4, toRow: 4, toCol: 4 }, 1); // e4
    s = play(s, 1, { type: 'move', fromRow: 1, fromCol: 4, toRow: 3, toCol: 4 }, 2); // e5
    s = play(s, 0, { type: 'move', fromRow: 7, fromCol: 5, toRow: 4, toCol: 2 }, 3); // Bc4
    s = play(s, 1, { type: 'move', fromRow: 0, fromCol: 1, toRow: 2, toCol: 2 }, 4); // Nc6
    s = play(s, 0, { type: 'move', fromRow: 7, fromCol: 3, toRow: 3, toCol: 7 }, 5); // Qh5
    s = play(s, 1, { type: 'move', fromRow: 0, fromCol: 6, toRow: 2, toCol: 5 }, 6); // Nf6
    s = play(s, 0, { type: 'move', fromRow: 3, fromCol: 7, toRow: 1, toCol: 5 }, 7); // Qxf7#

    expect(s.outcome?.reason).toBe('CHECKMATE');
    expect(s.outcome?.winnerSeat).toBe(0);
    expect(s.inCheckSeat).toBe(1);
  });

  it('supports kingside castling and moves both king and rook', () => {
    let s = createChess();
    s = play(s, 0, { type: 'move', fromRow: 6, fromCol: 4, toRow: 4, toCol: 4 }, 1); // e4
    s = play(s, 1, { type: 'move', fromRow: 1, fromCol: 4, toRow: 3, toCol: 4 }, 2); // e5
    s = play(s, 0, { type: 'move', fromRow: 7, fromCol: 6, toRow: 5, toCol: 5 }, 3); // Nf3
    s = play(s, 1, { type: 'move', fromRow: 0, fromCol: 1, toRow: 2, toCol: 2 }, 4); // Nc6
    s = play(s, 0, { type: 'move', fromRow: 7, fromCol: 5, toRow: 4, toCol: 2 }, 5); // Bc4
    s = play(s, 1, { type: 'move', fromRow: 0, fromCol: 6, toRow: 2, toCol: 5 }, 6); // Nf6

    const castleMove = getChessLegalMoves(s).find((m) => m.castle === 'K');
    expect(castleMove).toBeDefined();
    s = play(s, 0, { type: 'move', fromRow: 7, fromCol: 4, toRow: 7, toCol: 6 }, 7);
    expect(s.board[7][6]?.type).toBe('K');
    expect(s.board[7][5]?.type).toBe('R');
    expect(s.board[7][4]).toBeNull();
    expect(s.board[7][7]).toBeNull();
  });

  it('supports en passant capture and pawn promotion', () => {
    let s = createChess();
    s = play(s, 0, { type: 'move', fromRow: 6, fromCol: 4, toRow: 4, toCol: 4 }, 1); // e4
    s = play(s, 1, { type: 'move', fromRow: 1, fromCol: 0, toRow: 2, toCol: 0 }, 2); // a6
    s = play(s, 0, { type: 'move', fromRow: 4, fromCol: 4, toRow: 3, toCol: 4 }, 3); // e5
    s = play(s, 1, { type: 'move', fromRow: 1, fromCol: 3, toRow: 3, toCol: 3 }, 4); // d5

    const ep = getChessLegalMoves(s).find((m) => m.enPassant);
    expect(ep).toBeDefined();
    s = play(s, 0, { type: 'move', fromRow: ep!.fromRow, fromCol: ep!.fromCol, toRow: ep!.toRow, toCol: ep!.toCol }, 5);
    expect(s.board[3][3]).toBeNull();
    expect(s.board[2][3]?.type).toBe('P');

    const emptyBoard = Array.from({ length: 8 }, () => Array(8).fill(null));
    emptyBoard[0][4] = { type: 'K', owner: 1 };
    emptyBoard[7][4] = { type: 'K', owner: 0 };
    emptyBoard[1][0] = { type: 'P', owner: 0 };
    const promoState: ChessState = {
      ...s,
      board: emptyBoard,
      turn: 0,
      enPassantTarget: null,
      castlingRookCols: [[null, null], [null, null]],
      inCheckSeat: null,
      outcome: null
    };
    const promoted = play(promoState, 0, { type: 'move', fromRow: 1, fromCol: 0, toRow: 0, toCol: 0, promotion: 'N' }, 6);
    expect(promoted.board[0][0]?.type).toBe('N');
  });

  it('wins immediately in King of the Hill on reaching center squares', () => {
    const s = createChess('kingOfTheHill');
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    board[0][7] = { type: 'K', owner: 1 };
    board[5][3] = { type: 'K', owner: 0 };
    const koth: ChessState = {
      ...s,
      board,
      turn: 0,
      castlingRookCols: [[null, null], [null, null]],
      inCheckSeat: null,
      outcome: null
    };
    const won = play(koth, 0, { type: 'move', fromRow: 5, fromCol: 3, toRow: 4, toCol: 3 }, 1);
    expect(won.outcome?.reason).toBe('KING_OF_THE_HILL');
    expect(won.outcome?.winnerSeat).toBe(0);
  });

  it('generates valid mirrored Chess960 starting rows with opposite-color bishops and R-K-R', () => {
    const s = createChess('chess960', 999);
    const white = s.board[7].map((p) => p!.type);
    const black = s.board[0].map((p) => p!.type);
    expect(white).toEqual(black);
    const bCols = white.map((t, i) => (t === 'B' ? i : -1)).filter((i) => i >= 0);
    expect(bCols[0] % 2).not.toBe(bCols[1] % 2);
    const rCols = white.map((t, i) => (t === 'R' ? i : -1)).filter((i) => i >= 0);
    const kCol = white.indexOf('K');
    expect(rCols[0]).toBeLessThan(kCol);
    expect(kCol).toBeLessThan(rCols[1]);
  });

  it('completes a full 1+1 round after both players move in Chess', () => {
    const s0 = createChess();
    const r1 = chessModule.applyAction(
      s0,
      0,
      { type: 'move', fromRow: 6, fromCol: 4, toRow: 4, toCol: 4 },
      { rng: createRng(1).rng, actionSeq: 1 }
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.roundCompleted).toBe(false);
    expect(r1.state.turnsInRound).toBe(1);

    const r2 = chessModule.applyAction(
      r1.state,
      1,
      { type: 'move', fromRow: 1, fromCol: 4, toRow: 3, toCol: 4 },
      { rng: createRng(2).rng, actionSeq: 2 }
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.roundCompleted).toBe(true);
    expect(r2.state.turnsInRound).toBe(0);
  });

  it('emits CHECK splash via getTurnEntryCues instead of closing applyAction', () => {
    let s = createChess();
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    board[0][4] = { type: 'K', owner: 1 };
    board[7][0] = { type: 'K', owner: 0 };
    board[4][4] = { type: 'R', owner: 0 };
    const setup: ChessState = {
      ...s,
      board,
      turn: 0,
      castlingRookCols: [[null, null], [null, null]],
      enPassantTarget: null,
      inCheckSeat: null,
      outcome: null
    };
    const r = chessModule.applyAction(
      setup,
      0,
      { type: 'move', fromRow: 4, fromCol: 4, toRow: 2, toCol: 4 },
      { rng: createRng(1).rng, actionSeq: 1 }
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.inCheckSeat).toBe(1);
    expect(r.cues.some((c) => c.type === 'check')).toBe(false);

    const entry = chessModule.getTurnEntryCues!(r.state, 1);
    expect(entry).toHaveLength(1);
    expect(entry[0].type).toBe('check');
    expect(entry[0].banner?.style).toBe('splash');
    expect(entry[0].banner?.text.ru).toBe('ШАХ!');
  });
});
