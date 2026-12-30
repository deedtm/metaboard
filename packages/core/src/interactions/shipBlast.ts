import type {
  GameActionContext,
  GameEvent,
  InteractionModule,
  ModuleEffectCue
} from '../types.js';
import { getChessLegalMoves, isInCheck, type ChessState } from '../games/chess.js';
import { getCheckersLegalMoves, type CheckersState } from '../games/checkers.js';
import {
  countReversiDiscs,
  getReversiLegalMoves,
  type ReversiState
} from '../games/reversi.js';

const PIECE_RU: Record<string, string> = {
  P: 'пешка',
  N: 'конь',
  B: 'слон',
  R: 'ладья',
  Q: 'ферзь'
};
const PIECE_EN: Record<string, string> = {
  P: 'pawn',
  N: 'knight',
  B: 'bishop',
  R: 'rook',
  Q: 'queen'
};

function chessSq(row: number, col: number): string {
  return `${String.fromCharCode(97 + col)}${8 - row}`;
}

function gridSq(row: number, col: number): string {
  return `${String.fromCharCode(65 + col)}${row + 1}`;
}

function countCheckerPieces(board: CheckersState['board'], owner: 0 | 1): number {
  let n = 0;
  for (const row of board) {
    for (const p of row) {
      if (p?.owner === owner) n += 1;
    }
  }
  return n;
}

function clearStaleEnPassant(
  chess: ChessState,
  removedRow: number,
  removedCol: number,
  removedType: string
): ChessState['enPassantTarget'] {
  const ep = chess.enPassantTarget;
  if (!ep || removedType !== 'P') return ep;
  if (ep.col === removedCol && ((ep.row === 2 && removedRow === 3) || (ep.row === 5 && removedRow === 4))) {
    return null;
  }
  return ep;
}

function findSafeReversiFlip(
  reversi: ReversiState,
  shooterSeat: number,
  row: number,
  col: number,
  actionSeq: number
): { state: ReversiState; row: number; col: number } | null {
  const targetColor: 0 | 1 = shooterSeat === 0 ? 1 : 0;
  const newColor: 0 | 1 = targetColor === 0 ? 1 : 0;
  const candidates: [number, number, number][] = [];

  for (let r = 0; r < reversi.board.length; r += 1) {
    for (let c = 0; c < reversi.board[r].length; c += 1) {
      if (reversi.board[r][c] === targetColor) {
        candidates.push([Math.abs(r - row) + Math.abs(c - col), r, c]);
      }
    }
  }
  candidates.sort((a, b) => a[0] - b[0]);

  for (const [, tr, tc] of candidates) {
    const board = reversi.board.map((r) => [...r]);
    board[tr][tc] = newColor;
    // Never soft-lock the active player with 0 legal moves
    if (getReversiLegalMoves(board, reversi.turn).length === 0) continue;
    const cellSeq = reversi.cellSeq.map((r) => [...r]);
    cellSeq[tr][tc] = actionSeq;
    return {
      state: {
        ...reversi,
        board,
        cellSeq,
        counts: countReversiDiscs(board),
        lastTouchedSeq: actionSeq
      },
      row: tr,
      col: tc
    };
  }
  return null;
}

function findSafeChessBlast(
  chess: ChessState,
  row: number,
  col: number,
  actionSeq: number
): { state: ChessState; pieceType: string; owner: 0 | 1; row: number; col: number } | null {
  const candidates: [number, number, number][] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = chess.board[r][c];
      if (!piece || piece.type === 'K') continue;
      candidates.push([Math.abs(r - row) + Math.abs(c - col), r, c]);
    }
  }
  candidates.sort((a, b) => a[0] - b[0]);
  const opp: 0 | 1 = chess.turn === 0 ? 1 : 0;

  for (const [, tr, tc] of candidates) {
    const removed = chess.board[tr][tc]!;
    const board = chess.board.map((r) => [...r]);
    board[tr][tc] = null;
    if (isInCheck(board, opp)) continue;
    const enPassantTarget = clearStaleEnPassant(chess, tr, tc, removed.type);
    const inCheckSeat: 0 | 1 | null = isInCheck(board, chess.turn) ? chess.turn : null;
    const nextChess: ChessState = {
      ...chess,
      board,
      enPassantTarget,
      inCheckSeat,
      lastTouchedSeq: actionSeq
    };
    if (getChessLegalMoves(nextChess).length === 0) continue;
    return { state: nextChess, pieceType: removed.type, owner: removed.owner, row: tr, col: tc };
  }
  return null;
}

function findSafeCheckersBlast(
  state: CheckersState,
  row: number,
  col: number
): { state: CheckersState; king: boolean; owner: 0 | 1; row: number; col: number } | null {
  const counts: [number, number] = [
    countCheckerPieces(state.board, 0),
    countCheckerPieces(state.board, 1)
  ];
  const candidates: [number, number, number][] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = state.board[r][c];
      if (!piece) continue;
      if (counts[piece.owner] <= 1) continue;
      if (state.mustContinueFrom?.row === r && state.mustContinueFrom?.col === c) continue;
      candidates.push([Math.abs(r - row) + Math.abs(c - col), r, c]);
    }
  }
  candidates.sort((a, b) => a[0] - b[0]);

  for (const [, tr, tc] of candidates) {
    const removed = state.board[tr][tc]!;
    const board = state.board.map((r) => [...r]);
    board[tr][tc] = null;
    const nextCheckers: CheckersState = { ...state, board };
    if (getCheckersLegalMoves(nextCheckers).moves.length === 0) continue;
    return { state: nextCheckers, king: removed.king, owner: removed.owner, row: tr, col: tc };
  }
  return null;
}

export const shipBlastInteraction: InteractionModule = {
  id: 'ship-blast',
  name: { ru: 'Торпедный залп', en: 'Torpedo Salvo' },
  description: {
    ru: 'Потопление корабля переворачивает ближайшую фишку в реверси или сносит фигуру (не короля) на доске',
    en: 'Sinking a ship flips the nearest enemy disc in Reversi or blasts a non-king piece on the board'
  },
  sourceGames: ['battleship'],
  targetGames: ['reversi', 'chess', 'checkers'],

  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    ctx: GameActionContext
  ): { statesByGame: Record<string, unknown>; cues: ModuleEffectCue[] } {
    if (
      event.type !== 'sink' ||
      typeof event.seat !== 'number' ||
      typeof event.row !== 'number' ||
      typeof event.col !== 'number'
    ) {
      return { statesByGame, cues: [] };
    }

    let next = statesByGame;
    let detail: { ru: string; en: string } | null = null;

    const reversi = statesByGame.reversi as ReversiState | undefined;
    if (reversi && !reversi.outcome) {
      const hit = findSafeReversiFlip(reversi, event.seat, event.row, event.col, ctx.actionSeq);
      if (hit) {
        next = { ...next, reversi: hit.state };
        const sq = gridSq(hit.row, hit.col);
        detail = {
          ru: `В реверси фишка на ${sq} перевёрнута в цвет И${event.seat + 1}`,
          en: `Flipped Reversi disc at ${sq} to P${event.seat + 1}'s color`
        };
      }
    }

    const chess = statesByGame.chess as ChessState | undefined;
    if (!detail && chess && !chess.outcome) {
      const hit = findSafeChessBlast(chess, event.row, event.col, ctx.actionSeq);
      if (hit) {
        next = { ...next, chess: hit.state };
        const sq = chessSq(hit.row, hit.col);
        detail = {
          ru: `В шахматах у И${hit.owner + 1} выбита фигура: ${PIECE_RU[hit.pieceType] ?? 'фигура'} на ${sq}`,
          en: `Blasted P${hit.owner + 1}'s ${PIECE_EN[hit.pieceType] ?? 'piece'} on ${sq} in Chess`
        };
      }
    }

    const checkers = statesByGame.checkers as CheckersState | undefined;
    if (!detail && checkers && !checkers.outcome) {
      const hit = findSafeCheckersBlast(checkers, event.row, event.col);
      if (hit) {
        next = { ...next, checkers: hit.state };
        const sq = chessSq(hit.row, hit.col);
        detail = {
          ru: `В шашках у И${hit.owner + 1} выбита ${hit.king ? 'дамка' : 'шашка'} на ${sq}`,
          en: `Blasted P${hit.owner + 1}'s ${hit.king ? 'king' : 'checker'} on ${sq} in Checkers`
        };
      }
    }

    if (!detail) {
      return { statesByGame, cues: [] };
    }

    return {
      statesByGame: next,
      cues: [
        {
          gameId: 'battleship',
          type: 'ixShipBlast',
          timing: 'immediate',
          banner: {
            text: { ru: 'ТОРПЕДНЫЙ ЗАЛП!', en: 'TORPEDO SALVO!' },
            detailTitle: { ru: 'Хаос · Торпедный залп', en: 'Chaos · Torpedo Salvo' },
            detail,
            detailDurationMs: 4200,
            color: '#269486',
            style: 'splash',
            tiltDeg: -5,
            shake: true,
            durationMs: 920
          },
          sound: {
            id: 'ix-ship-blast',
            tones: [
              { freq: 150, endFreq: 46, durationMs: 250, wave: 'sawtooth', gain: 0.14, filterHz: 340 },
              { freq: 105, durationMs: 200, noise: true, gain: 0.11, filterHz: 290 }
            ]
          },
          haptic: { pattern: [32, 26, 44], reason: 'impact' }
        }
      ]
    };
  }
};
