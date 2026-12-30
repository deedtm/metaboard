import type {
  GameActionContext,
  GameEvent,
  InteractionModule,
  ModuleEffectCue
} from '../types.js';
import { getChessLegalMoves, isInCheck, type ChessState } from '../games/chess.js';
import { getCheckersLegalMoves, type CheckersState } from '../games/checkers.js';
import type { MinesweeperState } from '../games/minesweeper.js';

function chessSq(row: number, col: number): string {
  return `${String.fromCharCode(97 + col)}${8 - row}`;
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
  removedCol: number
): ChessState['enPassantTarget'] {
  const ep = chess.enPassantTarget;
  if (!ep) return null;
  if (ep.col === removedCol && ((ep.row === 2 && removedRow === 3) || (ep.row === 5 && removedRow === 4))) {
    return null;
  }
  return ep;
}

export const durakTributeInteraction: InteractionModule = {
  id: 'durak-tribute',
  name: { ru: 'Штраф за взятие', en: 'Take Penalty' },
  description: {
    ru: 'Взяв карты в дураке, игрок теряет пешку, шашку или 1 жизнь в сапёре',
    en: 'Taking cards in Durak costs a Chess pawn, Checker, or Minesweeper life'
  },
  sourceGames: ['durak'],
  targetGames: ['chess', 'checkers', 'minesweeper'],

  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    ctx: GameActionContext
  ): { statesByGame: Record<string, unknown>; cues: ModuleEffectCue[] } {
    if (event.type !== 'take' || typeof event.seat !== 'number') {
      return { statesByGame, cues: [] };
    }
    const seat = event.seat as 0 | 1;

    const chess = statesByGame.chess as ChessState | undefined;
    if (chess && !chess.outcome) {
      const pawns: [number, number][] = [];
      for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          const p = chess.board[r][c];
          if (p && p.owner === seat && p.type === 'P') pawns.push([r, c]);
        }
      }
      const shuffled = ctx.rng.shuffle(pawns);
      const opp: 0 | 1 = chess.turn === 0 ? 1 : 0;
      for (const [pr, pc] of shuffled) {
        const board = chess.board.map((r) => [...r]);
        board[pr][pc] = null;
        if (isInCheck(board, opp)) continue;
        const enPassantTarget = clearStaleEnPassant(chess, pr, pc);
        const inCheckSeat: 0 | 1 | null = isInCheck(board, chess.turn) ? chess.turn : null;
        const nextChess: ChessState = {
          ...chess,
          board,
          enPassantTarget,
          inCheckSeat,
          lastTouchedSeq: ctx.actionSeq
        };
        if (getChessLegalMoves(nextChess).length === 0) continue;
        const sq = chessSq(pr, pc);
        return {
          statesByGame: { ...statesByGame, chess: nextChess },
          cues: [
            buildPenaltyCue({
              ru: `И${seat + 1} теряет пешку на ${sq} в шахматах`,
              en: `P${seat + 1} loses a Chess pawn on ${sq}`
            })
          ]
        };
      }
    }

    const checkers = statesByGame.checkers as CheckersState | undefined;
    if (checkers && !checkers.outcome && countPieces(checkers.board, seat) > 1) {
      const men: [number, number][] = [];
      for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          const p = checkers.board[r][c];
          if (!p || p.owner !== seat || p.king) continue;
          if (checkers.mustContinueFrom?.row === r && checkers.mustContinueFrom?.col === c) continue;
          men.push([r, c]);
        }
      }
      const shuffledMen = ctx.rng.shuffle(men);
      for (const [mr, mc] of shuffledMen) {
        const board = checkers.board.map((r) => [...r]);
        board[mr][mc] = null;
        const nextCheckers: CheckersState = { ...checkers, board };
        if (getCheckersLegalMoves(nextCheckers).moves.length === 0) continue;
        const sq = chessSq(mr, mc);
        return {
          statesByGame: { ...statesByGame, checkers: nextCheckers },
          cues: [
            buildPenaltyCue({
              ru: `И${seat + 1} теряет шашку на ${sq} в шашках`,
              en: `P${seat + 1} loses a checker on ${sq}`
            })
          ]
        };
      }
    }

    const mines = statesByGame.minesweeper as MinesweeperState | undefined;
    if (mines && !mines.outcome && mines.mode === 'lives3' && mines.lives[seat] > 1) {
      const lives: [number, number] = [mines.lives[0], mines.lives[1]];
      lives[seat] -= 1;
      return {
        statesByGame: {
          ...statesByGame,
          minesweeper: { ...mines, lives }
        },
        cues: [
          buildPenaltyCue({
            ru: `И${seat + 1} теряет 1 жизнь в сапёре (осталось ${lives[seat]})`,
            en: `P${seat + 1} loses 1 life in Minesweeper (${lives[seat]} left)`
          })
        ]
      };
    }

    return { statesByGame, cues: [] };
  }
};

function buildPenaltyCue(detail: { ru: string; en: string }): ModuleEffectCue {
  return {
    gameId: 'durak',
    type: 'ixDurakTribute',
    timing: 'immediate',
    banner: {
      text: { ru: 'ШТРАФ ЗА ВЗЯТИЕ!', en: 'TAKE PENALTY!' },
      detailTitle: { ru: 'Хаос · Штраф за взятие', en: 'Chaos · Take Penalty' },
      detail,
      detailDurationMs: 4200,
      color: '#d44646',
      style: 'splash',
      tiltDeg: -5,
      durationMs: 900
    },
    sound: {
      id: 'ix-durak-tribute',
      tones: [
        { freq: 340, endFreq: 210, durationMs: 120, wave: 'sawtooth', gain: 0.12, filterHz: 1100 },
        { freq: 240, delayMs: 90, endFreq: 165, durationMs: 150, wave: 'triangle', gain: 0.13, filterHz: 900 }
      ]
    },
    haptic: { pattern: [24, 28, 24], reason: 'threat' }
  };
}
