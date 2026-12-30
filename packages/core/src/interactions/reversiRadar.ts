import type {
  GameActionContext,
  GameEvent,
  InteractionModule,
  ModuleEffectCue
} from '../types.js';
import type { MinesweeperState } from '../games/minesweeper.js';
import type { BattleshipState } from '../games/battleship.js';

function gridSq(row: number, col: number): string {
  return `${String.fromCharCode(65 + col)}${row + 1}`;
}

export const reversiRadarInteraction: InteractionModule = {
  id: 'reversi-radar',
  name: { ru: 'Радар реверси', en: 'Reversi Radar' },
  description: {
    ru: 'Переворот 3+ фишек подсвечивает пустую воду в морском бое или безопасную клетку в сапёре',
    en: 'Flipping 3+ discs reveals safe water in Battleship or a safe cell in Minesweeper'
  },
  sourceGames: ['reversi'],
  targetGames: ['battleship', 'minesweeper'],

  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    ctx: GameActionContext
  ): { statesByGame: Record<string, unknown>; cues: ModuleEffectCue[] } {
    const flipped = Number(event.payload?.flippedCount ?? 0);
    if (event.type !== 'place' || flipped < 3 || typeof event.seat !== 'number') {
      return { statesByGame, cues: [] };
    }

    const row0 = typeof event.row === 'number' ? event.row : 4;
    const col0 = typeof event.col === 'number' ? event.col : 4;

    const bs = statesByGame.battleship as BattleshipState | undefined;
    if (bs && !bs.outcome && bs.phase === 'battle') {
      const bIdx = bs.mode === 'arena' ? 0 : event.seat === 0 ? 1 : 0;
      const sea = bs.boards[bIdx];
      const candidates: [number, number, number][] = [];
      for (let r = 0; r < bs.rows; r += 1) {
        for (let c = 0; c < bs.cols; c += 1) {
          const cell = sea[r][c];
          if (!cell.shot && !cell.hasShip && !cell.radarWater) {
            candidates.push([Math.abs(r - row0) + Math.abs(c - col0), r, c]);
          }
        }
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => a[0] - b[0]);
        const [, rr, rc] = candidates[0];
        const boards = bs.boards.map((b, i) =>
          i === bIdx ? b.map((row) => row.map((cell) => ({ ...cell }))) : b
        );
        boards[bIdx][rr][rc].radarWater = true;
        boards[bIdx][rr][rc].lastTouchedSeq = ctx.actionSeq;
        const sq = gridSq(rr, rc);
        return {
          statesByGame: { ...statesByGame, battleship: { ...bs, boards } },
          cues: [
            buildRadarCue({
              ru: `В морском бое отмечена пустая вода на клетке ${sq}`,
              en: `Marked safe water at ${sq} in Battleship`
            })
          ]
        };
      }
    }

    const mines = statesByGame.minesweeper as MinesweeperState | undefined;
    if (mines && !mines.outcome && mines.minesPlaced) {
      const candidates: [number, number, number][] = [];
      for (let r = 0; r < mines.rows; r += 1) {
        for (let c = 0; c < mines.cols; c += 1) {
          const cell = mines.board[r][c];
          if (!cell.revealed && !cell.mine && cell.adjacent > 0) {
            candidates.push([Math.abs(r - row0) + Math.abs(c - col0), r, c]);
          }
        }
      }
      if (candidates.length >= 2) {
        candidates.sort((a, b) => a[0] - b[0]);
        const [, rr, rc] = candidates[0];
        const board = mines.board.map((row) =>
          row.map((cell) => ({
            ...cell,
            flaggedBySeats: [...cell.flaggedBySeats],
            flagSeqs: { ...cell.flagSeqs }
          }))
        );
        board[rr][rc].revealed = true;
        board[rr][rc].flaggedBySeats = [];
        board[rr][rc].flagSeqs = {};
        board[rr][rc].revealedBy = event.seat;
        board[rr][rc].lastTouchedSeq = ctx.actionSeq;
        const safeRevealed = [...mines.safeRevealed];
        safeRevealed[event.seat] += 1;
        const sq = gridSq(rr, rc);
        return {
          statesByGame: { ...statesByGame, minesweeper: { ...mines, board, safeRevealed } },
          cues: [
            buildRadarCue({
              ru: `В сапёре безопасно открыта клетка ${sq}`,
              en: `Safely revealed cell ${sq} in Minesweeper`
            })
          ]
        };
      }
    }

    return { statesByGame, cues: [] };
  }
};

function buildRadarCue(detail: { ru: string; en: string }): ModuleEffectCue {
  return {
    gameId: 'reversi',
    type: 'ixReversiRadar',
    timing: 'immediate',
    banner: {
      text: { ru: 'РАДАР РЕВЕРСИ!', en: 'REVERSI RADAR!' },
      detailTitle: { ru: 'Хаос · Радар реверси', en: 'Chaos · Reversi Radar' },
      detail,
      detailDurationMs: 4200,
      color: '#269486',
      style: 'splash',
      tiltDeg: 4,
      durationMs: 880
    },
    sound: {
      id: 'ix-reversi-radar',
      tones: [
        { freq: 620, endFreq: 980, durationMs: 110, wave: 'sine', gain: 0.11, filterHz: 2200 }
      ]
    },
    haptic: { pattern: [18, 22], reason: 'impact' }
  };
}
