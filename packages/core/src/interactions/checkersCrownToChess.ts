import type {
  GameActionContext,
  GameEvent,
  InteractionModule,
  ModuleEffectCue
} from '../types.js';
import { getChessLegalMoves, isInCheck, type ChessState } from '../games/chess.js';

function chessSq(row: number, col: number): string {
  return `${String.fromCharCode(97 + col)}${8 - row}`;
}

export const checkersCrownToChessInteraction: InteractionModule = {
  id: 'crown-to-knight',
  name: { ru: 'Дамка в коня', en: "King's Blessing" },
  description: {
    ru: 'Дамка в шашках превращает самую далёкую вашу пешку в шахматах в коня',
    en: 'Promoting in Checkers upgrades your furthest Chess pawn into a Knight'
  },
  sourceGames: ['checkers'],
  targetGames: ['chess'],

  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    ctx: GameActionContext
  ): { statesByGame: Record<string, unknown>; cues: ModuleEffectCue[] } {
    if (
      event.type !== 'move' ||
      event.payload?.promoted !== true ||
      typeof event.seat !== 'number'
    ) {
      return { statesByGame, cues: [] };
    }

    const chess = statesByGame.chess as ChessState | undefined;
    if (!chess || chess.outcome) {
      return { statesByGame, cues: [] };
    }

    const seat = event.seat as 0 | 1;
    const pawns: { row: number; col: number; score: number }[] = [];
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const piece = chess.board[r][c];
        if (!piece || piece.owner !== seat || piece.type !== 'P') continue;
        // Seat 0 advances toward row 0; seat 1 advances toward row 7
        const progress = seat === 0 ? 7 - r : r;
        pawns.push({ row: r, col: c, score: progress });
      }
    }
    pawns.sort((a, b) => b.score - a.score);

    const opp: 0 | 1 = chess.turn === 0 ? 1 : 0;
    let nextChess: ChessState | null = null;
    let promotedSq: { row: number; col: number } | null = null;
    for (const candidate of pawns) {
      const board = chess.board.map((r) => [...r]);
      board[candidate.row][candidate.col] = { type: 'N', owner: seat };
      // Never leave the non-turn player in check or soft-lock the active player with 0 moves
      if (isInCheck(board, opp)) continue;
      const inCheckSeat: 0 | 1 | null = isInCheck(board, chess.turn) ? chess.turn : null;
      const draft: ChessState = {
        ...chess,
        board,
        inCheckSeat,
        lastTouchedSeq: ctx.actionSeq
      };
      if (getChessLegalMoves(draft).length === 0) continue;
      nextChess = draft;
      promotedSq = { row: candidate.row, col: candidate.col };
      break;
    }

    if (!nextChess || !promotedSq) {
      return { statesByGame, cues: [] };
    }

    const sq = chessSq(promotedSq.row, promotedSq.col);
    return {
      statesByGame: {
        ...statesByGame,
        chess: nextChess
      },
      cues: [
        {
          gameId: 'checkers',
          type: 'ixCrownToKnight',
          timing: 'immediate',
          banner: {
            text: { ru: 'ПЕШКА В КОНЯ!', en: 'PAWN TO KNIGHT!' },
            detailTitle: { ru: 'Хаос · Дамка в коня', en: "Chaos · King's Blessing" },
            detail: {
              ru: `В шахматах пешка И${seat + 1} на ${sq} превратилась в коня`,
              en: `P${seat + 1}'s Chess pawn on ${sq} upgraded into a knight`
            },
            detailDurationMs: 4200,
            color: '#269486',
            style: 'splash',
            tiltDeg: 5,
            durationMs: 920
          },
          sound: {
            id: 'ix-crown-knight',
            tones: [
              { freq: 523, durationMs: 80, wave: 'triangle', gain: 0.14, filterHz: 2000 },
              { freq: 659, delayMs: 65, durationMs: 85, wave: 'triangle', gain: 0.14, filterHz: 2100 },
              { freq: 880, delayMs: 130, durationMs: 165, wave: 'sine', gain: 0.15, filterHz: 2300 }
            ]
          },
          haptic: { pattern: [20, 26, 20], reason: 'impact' }
        }
      ]
    };
  }
};
