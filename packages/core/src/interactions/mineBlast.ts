import type {
  GameActionContext,
  GameEvent,
  InteractionModule,
  ModuleEffectCue
} from '../types.js';
import { getChessLegalMoves, isInCheck, type ChessState } from '../games/chess.js';
import { getCheckersLegalMoves, type CheckersState } from '../games/checkers.js';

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

function capFirst(text: string): string {
  return text.length > 0 ? text[0].toUpperCase() + text.slice(1) : text;
}

function countPieces(board: CheckersState['board'], owner: 0 | 1): number {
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

function findSafeChessBlast(
  chess: ChessState,
  row: number,
  col: number,
  actionSeq: number
): { state: ChessState; pieceType: string; owner: 0 | 1; row: number; col: number } | null {
  const candidates: [number, number, number][] = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= 8 || c < 0 || c >= 8) continue;
      const piece = chess.board[r][c];
      if (!piece || piece.type === 'K') continue;
      candidates.push([Math.abs(dr) + Math.abs(dc), r, c]);
    }
  }
  candidates.sort((a, b) => a[0] - b[0]);
  const opp: 0 | 1 = chess.turn === 0 ? 1 : 0;

  for (const [, tr, tc] of candidates) {
    const removed = chess.board[tr][tc]!;
    const board = chess.board.map((r) => [...r]);
    board[tr][tc] = null;
    // Never leave the non-turn player in check or soft-lock the active player with 0 moves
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
    countPieces(state.board, 0),
    countPieces(state.board, 1)
  ];
  const candidates: [number, number, number][] = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= 8 || c < 0 || c >= 8) continue;
      const piece = state.board[r][c];
      if (!piece) continue;
      if (counts[piece.owner] <= 1) continue;
      if (state.mustContinueFrom?.row === r && state.mustContinueFrom?.col === c) continue;
      candidates.push([Math.abs(dr) + Math.abs(dc), r, c]);
    }
  }
  candidates.sort((a, b) => a[0] - b[0]);

  for (const [, tr, tc] of candidates) {
    const removed = state.board[tr][tc]!;
    const board = state.board.map((r) => [...r]);
    board[tr][tc] = null;
    const nextCheckers: CheckersState = { ...state, board };
    // Never soft-lock the active player with 0 legal moves
    if (getCheckersLegalMoves(nextCheckers).moves.length === 0) continue;
    return { state: nextCheckers, king: removed.king, owner: removed.owner, row: tr, col: tc };
  }
  return null;
}

export const mineBlastInteraction: InteractionModule = {
  id: 'mine-blast',
  name: { ru: 'Минная волна', en: 'Mine Shockwave' },
  description: {
    ru: 'Мина в сапёре сносит ближайшую фигуру (не короля) на шахматной или шашечной доске',
    en: 'Hitting a mine blasts the nearest non-king piece in Chess or Checkers'
  },
  sourceGames: ['minesweeper'],
  targetGames: ['chess', 'checkers'],

  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    ctx: GameActionContext
  ): { statesByGame: Record<string, unknown>; cues: ModuleEffectCue[] } {
    if (event.type !== 'mineHit' || typeof event.row !== 'number' || typeof event.col !== 'number') {
      return { statesByGame, cues: [] };
    }

    let next = statesByGame;
    const ruParts: string[] = [];
    const enParts: string[] = [];

    const chess = statesByGame.chess as ChessState | undefined;
    if (chess && !chess.outcome) {
      const hit = findSafeChessBlast(chess, event.row, event.col, ctx.actionSeq);
      if (hit) {
        next = { ...next, chess: hit.state };
        const sq = chessSq(hit.row, hit.col);
        ruParts.push(
          `в шахматах у И${hit.owner + 1} выбита фигура: ${PIECE_RU[hit.pieceType] ?? 'фигура'} на ${sq}`
        );
        enParts.push(
          `blasted P${hit.owner + 1}'s ${PIECE_EN[hit.pieceType] ?? 'piece'} on ${sq} in Chess`
        );
      }
    }

    const checkers = statesByGame.checkers as CheckersState | undefined;
    if (checkers && !checkers.outcome) {
      const hit = findSafeCheckersBlast(checkers, event.row, event.col);
      if (hit) {
        next = { ...next, checkers: hit.state };
        const sq = chessSq(hit.row, hit.col);
        ruParts.push(
          `в шашках у И${hit.owner + 1} выбита ${hit.king ? 'дамка' : 'шашка'} на ${sq}`
        );
        enParts.push(
          `blasted P${hit.owner + 1}'s ${hit.king ? 'king' : 'checker'} on ${sq} in Checkers`
        );
      }
    }

    if (ruParts.length === 0) {
      return { statesByGame, cues: [] };
    }

    return {
      statesByGame: next,
      cues: [
        {
          gameId: 'minesweeper',
          type: 'ixMineBlast',
          timing: 'immediate',
          banner: {
            text: { ru: 'ВЗРЫВ НА ДОСКЕ!', en: 'BLAST WAVE!' },
            detailTitle: { ru: 'Хаос · Минная волна', en: 'Chaos · Mine Shockwave' },
            detail: {
              ru: capFirst(ruParts.join('; ')),
              en: capFirst(enParts.join('; '))
            },
            detailDurationMs: 4200,
            color: '#d44646',
            style: 'splash',
            tiltDeg: -6,
            shake: true,
            durationMs: 920
          },
          sound: {
            id: 'ix-mine-blast',
            tones: [
              { freq: 130, endFreq: 42, durationMs: 260, wave: 'sawtooth', gain: 0.16, filterHz: 320 },
              { freq: 100, durationMs: 220, noise: true, gain: 0.13, filterHz: 260 }
            ]
          },
          haptic: { pattern: [38, 28, 52], reason: 'impact' }
        }
      ]
    };
  }
};
