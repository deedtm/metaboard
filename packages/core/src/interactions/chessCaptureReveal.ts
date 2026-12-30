import type {
  GameActionContext,
  GameEvent,
  InteractionModule,
  ModuleEffectCue
} from '../types.js';
import { floodReveal, type MinesweeperState } from '../games/minesweeper.js';

function gridSq(row: number, col: number): string {
  return `${String.fromCharCode(65 + col)}${row + 1}`;
}

export const chessCaptureRevealInteraction: InteractionModule = {
  id: 'chess-recon',
  name: { ru: 'Разведка боем', en: 'Combat Recon' },
  description: {
    ru: 'Взятие фигуры в шахматах помечает мину или открывает безопасные клетки в сапёре',
    en: 'Capturing in Chess flags a mine or safely reveals up to 2 cells in Minesweeper'
  },
  sourceGames: ['chess'],
  targetGames: ['minesweeper'],

  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    ctx: GameActionContext
  ): { statesByGame: Record<string, unknown>; cues: ModuleEffectCue[] } {
    if (
      event.type !== 'capture' ||
      typeof event.row !== 'number' ||
      typeof event.col !== 'number' ||
      typeof event.seat !== 'number'
    ) {
      return { statesByGame, cues: [] };
    }

    const mines = statesByGame.minesweeper as MinesweeperState | undefined;
    if (!mines || mines.outcome || !mines.minesPlaced) {
      return { statesByGame, cues: [] };
    }

    const seat = event.seat as 0 | 1;
    const board = mines.board.map((r) =>
      r.map((c) => ({ ...c, flaggedBySeats: [...c.flaggedBySeats], flagSeqs: { ...c.flagSeqs } }))
    );
    let didAction = false;

    const r0 = Math.min(mines.rows - 1, Math.max(0, event.row));
    const c0 = Math.min(mines.cols - 1, Math.max(0, event.col));
    const center = board[r0][c0];

    if (center && !center.revealed && center.mine && !center.flaggedBySeats.includes(seat)) {
      center.flaggedBySeats = [...center.flaggedBySeats, seat];
      center.flagSeqs[seat] = ctx.actionSeq;
      didAction = true;
    } else {
      const safeCandidates: [number, number, number][] = [];
      for (let r = 0; r < mines.rows; r += 1) {
        for (let c = 0; c < mines.cols; c += 1) {
          const cell = board[r][c];
          if (!cell.revealed && !cell.mine) {
            const dist = Math.abs(r - r0) + Math.abs(c - c0);
            safeCandidates.push([dist, r, c]);
          }
        }
      }
      // Keep at least 1 unrevealed safe cell so recon never ends Minesweeper silently
      if (safeCandidates.length >= 2) {
        safeCandidates.sort((a, b) => a[0] - b[0]);
        let remainingBudget = safeCandidates.length - 1;
        let revealedNow = 0;
        const safeRevealed: [number, number] = [mines.safeRevealed[0], mines.safeRevealed[1]];

        for (const [, cr, cc] of safeCandidates) {
          if (revealedNow >= 2 || remainingBudget <= 0) break;
          if (board[cr][cc].revealed) continue;
          // Reveal a single numbered cell cleanly, or flood-reveal only if safe count permits
          const cell = board[cr][cc];
          if (cell.adjacent > 0) {
            cell.revealed = true;
            cell.flaggedBySeats = [];
            cell.flagSeqs = {};
            cell.revealedBy = seat;
            cell.lastTouchedSeq = ctx.actionSeq;
            safeRevealed[seat] += 1;
            revealedNow += 1;
            remainingBudget -= 1;
            didAction = true;
          } else if (safeCandidates.length >= 4) {
            const tempBoard = board.map((row) =>
              row.map((c) => ({
                ...c,
                flaggedBySeats: [...c.flaggedBySeats],
                flagSeqs: { ...c.flagSeqs }
              }))
            );
            const opened = floodReveal(tempBoard, mines.rows, mines.cols, cr, cc, seat, ctx.actionSeq);
            let leftAfter = 0;
            for (const row of tempBoard) {
              for (const c of row) {
                if (!c.mine && !c.revealed) leftAfter += 1;
              }
            }
            if (leftAfter >= 1 && opened > 0) {
              for (let rr = 0; rr < mines.rows; rr += 1) {
                for (let cc2 = 0; cc2 < mines.cols; cc2 += 1) {
                  board[rr][cc2] = tempBoard[rr][cc2];
                }
              }
              safeRevealed[seat] += opened;
              revealedNow += opened;
              remainingBudget = leftAfter - 1;
              didAction = true;
              break;
            }
          }
        }

        if (didAction) {
          return {
            statesByGame: {
              ...statesByGame,
              minesweeper: {
                ...mines,
                board,
                safeRevealed
              }
            },
            cues: [
              buildReconCue({
                ru: `В сапёре безопасно открыто клеток: ${revealedNow}`,
                en: `Safely revealed ${revealedNow} ${revealedNow === 1 ? 'cell' : 'cells'} in Minesweeper`
              })
            ]
          };
        }
      }
    }

    if (!didAction) {
      return { statesByGame, cues: [] };
    }

    const sq = gridSq(r0, c0);
    return {
      statesByGame: {
        ...statesByGame,
        minesweeper: {
          ...mines,
          board
        }
      },
      cues: [
        buildReconCue(
          {
            ru: `В сапёре отмечена мина на клетке ${sq}`,
            en: `Flagged a hidden mine at ${sq} in Minesweeper`
          },
          [seat]
        )
      ]
    };
  }
};

function buildReconCue(
  detail: { ru: string; en: string },
  targetSeats?: number[]
): ModuleEffectCue {
  return {
    gameId: 'chess',
    type: 'ixChessRecon',
    timing: 'immediate',
    ...(targetSeats ? { targetSeats } : {}),
    banner: {
      text: { ru: 'РАЗВЕДКА САПЁРА!', en: 'MINE RECON!' },
      detailTitle: { ru: 'Хаос · Разведка боем', en: 'Chaos · Combat Recon' },
      detail,
      detailDurationMs: 4200,
      color: '#269486',
      style: 'splash',
      tiltDeg: 4,
      durationMs: 880
    },
    sound: {
      id: 'ix-chess-recon',
      tones: [
        { freq: 660, durationMs: 65, wave: 'sine', gain: 0.12, filterHz: 2100 },
        { freq: 990, delayMs: 55, durationMs: 110, wave: 'sine', gain: 0.12, filterHz: 2300 }
      ]
    },
    haptic: { pattern: [18, 22], reason: 'impact' }
  };
}
