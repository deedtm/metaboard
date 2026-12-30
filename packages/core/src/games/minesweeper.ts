import type {
  BoardCellItem,
  GameActionContext,
  GameActionResult,
  GameCreateContext,
  GameEvent,
  GameModule,
  GameOutcome,
  LocalizedText,
  ModuleEffectCue
} from '../types.js';
import type { Rng } from '../rng.js';

export type MinesweeperMode = 'classic' | 'lives3' | 'mineHunt';

export interface MineCell {
  mine: boolean;
  revealed: boolean;
  flaggedBySeats: number[];
  flagSeqs: Record<number, number>;
  adjacent: number;
  revealedBy: number | null;
  exploded: boolean;
  lastTouchedSeq: number;
}

export interface PublicMineCell {
  revealed: boolean;
  flaggedBy: number | null;
  adjacent: number;
  revealedBy: number | null;
  exploded: boolean;
  /** Only populated once revealed (if exploded/found) or after game outcome is known. */
  mine?: boolean;
  lastTouchedSeq: number;
}

export type MinesweeperAction =
  | { type: 'reveal'; row: number; col: number }
  | { type: 'flag'; row: number; col: number };

export interface MinesweeperState {
  mode: MinesweeperMode;
  playerCount: number;
  rows: number;
  cols: number;
  mineCount: number;
  board: MineCell[][];
  minesPlaced: boolean;
  turn: number;
  turnsInRound: number;
  lives: number[];
  eliminated: boolean[];
  safeRevealed: number[];
  minesFound: number[];
  lastRevealed: { row: number; col: number; seat: number } | null;
  outcome: GameOutcome | null;
}

export interface MinesweeperPublicState {
  mode: MinesweeperMode;
  playerCount: number;
  rows: number;
  cols: number;
  mineCount: number;
  board: PublicMineCell[][];
  minesPlaced: boolean;
  turn: number;
  turnsInRound: number;
  lives: number[];
  eliminated: boolean[];
  safeRevealed: number[];
  minesFound: number[];
  flagsCount: number;
  safeRemaining: number;
  lastRevealed: { row: number; col: number; seat: number } | null;
  outcome: GameOutcome | null;
}

const DEFAULT_SIZE = 8;
const ACCENT = '#269486';

const NEIGHBORS: readonly [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1]
];

function inBounds(r: number, c: number, rows: number, cols: number): boolean {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < rows && c >= 0 && c < cols;
}

function createEmptyBoard(rows: number, cols: number): MineCell[][] {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, (): MineCell => ({
      mine: false,
      revealed: false,
      flaggedBySeats: [],
      flagSeqs: {},
      adjacent: 0,
      revealedBy: null,
      exploded: false,
      lastTouchedSeq: 0
    }))
  );
}

function cloneBoard(board: MineCell[][]): MineCell[][] {
  return board.map((row) =>
    row.map((c) => ({
      ...c,
      flaggedBySeats: [...c.flaggedBySeats],
      flagSeqs: { ...c.flagSeqs }
    }))
  );
}

function placeMines(
  board: MineCell[][],
  rows: number,
  cols: number,
  mineCount: number,
  safeRow: number,
  safeCol: number,
  rng: Rng
): void {
  const preferred: [number, number][] = [];
  const fallback: [number, number][] = [];

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (r === safeRow && c === safeCol) continue;
      const dist = Math.max(Math.abs(r - safeRow), Math.abs(c - safeCol));
      if (dist <= 1) fallback.push([r, c]);
      else preferred.push([r, c]);
    }
  }

  const shuffledPref = rng.shuffle(preferred);
  const shuffledFall = rng.shuffle(fallback);
  const pool = [...shuffledPref, ...shuffledFall];
  const limit = Math.min(mineCount, pool.length);

  for (let i = 0; i < limit; i += 1) {
    const [r, c] = pool[i];
    board[r][c].mine = true;
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let adj = 0;
      for (const [dr, dc] of NEIGHBORS) {
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc, rows, cols) && board[nr][nc].mine) adj += 1;
      }
      board[r][c].adjacent = adj;
    }
  }
}

export function floodReveal(
  board: MineCell[][],
  rows: number,
  cols: number,
  startRow: number,
  startCol: number,
  seat: 0 | 1,
  actionSeq: number
): number {
  const queue: [number, number][] = [[startRow, startCol]];
  let openedCount = 0;

  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    const cell = board[r][c];
    if (cell.revealed || cell.mine) continue;
    cell.revealed = true;
    cell.flaggedBySeats = [];
    cell.flagSeqs = {};
    cell.revealedBy = seat;
    cell.lastTouchedSeq = actionSeq;
    openedCount += 1;

    if (cell.adjacent === 0) {
      for (const [dr, dc] of NEIGHBORS) {
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc, rows, cols) && !board[nr][nc].revealed && !board[nr][nc].mine) {
          queue.push([nr, nc]);
        }
      }
    }
  }
  return openedCount;
}

function countSafeRemaining(board: MineCell[][]): number {
  let rem = 0;
  for (let r = 0; r < board.length; r += 1) {
    for (let c = 0; c < board[r].length; c += 1) {
      if (!board[r][c].mine && !board[r][c].revealed) rem += 1;
    }
  }
  return rem;
}

function countFlags(board: PublicMineCell[][]): number {
  let count = 0;
  for (let r = 0; r < board.length; r += 1) {
    for (let c = 0; c < board[r].length; c += 1) {
      if (board[r][c].flaggedBy !== null && !board[r][c].revealed) count += 1;
    }
  }
  return count;
}

export const minesweeperModule: GameModule<MinesweeperState, MinesweeperPublicState> = {
  id: 'minesweeper',
  name: { ru: 'Сапёр', en: 'Minesweeper' },
  description: {
    ru: 'Общее минное поле с адаптивным размером и безопасным первым кликом',
    en: 'Shared minefield with adaptive grid size and a safe first click'
  },
  rules: [
    {
      ru: 'Первый клик всегда безопасен. Числа показывают количество мин в соседних клетках.',
      en: 'First click is always safe. Numbers show how many mines touch that cell.'
    },
    {
      ru: 'Флаг (ПКМ или кнопка флага) помечает клетку только для вас и не тратит ваш ход.',
      en: 'Placing a flag (right-click or flag button) marks a cell privately for you without spending your turn.'
    }
  ],
  getRules(settings: Record<string, unknown>): readonly LocalizedText[] {
    const parsed = Number(settings.mineCount);
    const mineCount = parsed === 12 || parsed === 14 ? parsed : 10;
    const mode: MinesweeperMode =
      settings.mode === 'lives3' || settings.mode === 'mineHunt' ? settings.mode : 'classic';
    const out: LocalizedText[] = [...(minesweeperModule.rules ?? [])];
    if (mode === 'lives3') {
      out.push({
        ru: `На поле ${mineCount} мин. У каждого по 3 жизни — потеря всех трёх выбивает игрока; при зачистке поля побеждает лидер по открытым клеткам.`,
        en: `${mineCount} mines on the field. Each player has 3 lives — losing all 3 eliminates you; if the board is cleared, most revealed safe cells wins.`
      });
    } else if (mode === 'mineHunt') {
      out.push({
        ru: `Охота на мины (${mineCount} шт.): подрыв не выбивает, а приносит +1 очко за найденную мину. Побеждает лидер по найденным минам.`,
        en: `Mine Hunt (${mineCount} mines): triggering a mine does not eliminate you and awards +1 point. Most mines found wins.`
      });
    } else {
      out.push({
        ru: `На поле ${mineCount} мин. Подрыв на мине сразу выбивает игрока; если все безопасные клетки открыты, побеждает тот, кто открыл их больше.`,
        en: `${mineCount} mines on the field. Hitting a mine eliminates you immediately; if all safe cells are cleared, most revealed safe cells wins.`
      });
    }
    return out;
  },
  icon: '💣',
  accentColor: ACCENT,
  minPlayers: 2,
  maxPlayers: 6,
  estimatedRounds: 10,
  surfaceRequirement: {
    kind: 'grid',
    minRows: 6,
    maxRows: 12,
    minCols: 6,
    maxCols: 12,
    preferredRows: 8,
    preferredCols: 8,
    gridStyle: 'plain'
  },
  settingsSchema: [
    {
      key: 'mode',
      type: 'select',
      label: { ru: 'Режим', en: 'Mode' },
      defaultValue: 'classic',
      options: [
        {
          value: 'classic',
          label: { ru: 'Классика', en: 'Classic' },
          description: {
            ru: 'Один подрыв на мине — поражение',
            en: 'One mine hit loses immediately'
          }
        },
        {
          value: 'lives3',
          label: { ru: '3 жизни', en: '3 lives' },
          description: {
            ru: 'Три попытки у каждого до нуля жизней',
            en: 'Three lives each; lose all three to lose'
          }
        },
        {
          value: 'mineHunt',
          label: { ru: 'Охота на мины', en: 'Mine hunt' },
          description: {
            ru: 'Найденная мина даёт +1 очко',
            en: 'Revealing a mine scores +1 point'
          }
        }
      ]
    },
    {
      key: 'mineCount',
      type: 'select',
      label: { ru: 'Мины', en: 'Mines' },
      defaultValue: '10',
      options: [
        {
          value: '10',
          label: { ru: '10', en: '10' },
          description: { ru: 'Спокойное поле', en: 'Calm field' }
        },
        {
          value: '12',
          label: { ru: '12', en: '12' },
          description: { ru: 'Средняя плотность', en: 'Balanced density' }
        },
        {
          value: '14',
          label: { ru: '14', en: '14' },
          description: { ru: 'Плотное минное поле', en: 'Dense minefield' }
        }
      ]
    }
  ],
  switchCue: {
    sound: {
      id: 'mines-switch',
      tones: [
        { freq: 440, durationMs: 85, wave: 'sine', gain: 0.08, filterHz: 1500 },
        { freq: 660, delayMs: 70, durationMs: 115, wave: 'sine', gain: 0.07, filterHz: 1600 }
      ]
    },
    haptic: { pattern: [16], reason: 'switch' }
  },

  createInitialState(ctx: GameCreateContext): MinesweeperState {
    const rawMode = ctx.settings.mode;
    const mode: MinesweeperMode =
      rawMode === 'lives3' || rawMode === 'mineHunt' ? rawMode : 'classic';
    const parsedMines = Number(ctx.settings.mineCount);
    const mineCount = parsedMines === 12 || parsedMines === 14 ? parsedMines : 10;
    const startLives = mode === 'lives3' ? 3 : 1;
    const playerCount = Math.max(2, Math.min(6, ctx.playerCount || 2));
    const rows = ctx.baseSurface.kind === 'grid' ? ctx.baseSurface.rows : DEFAULT_SIZE;
    const cols = ctx.baseSurface.kind === 'grid' ? ctx.baseSurface.cols : DEFAULT_SIZE;

    return {
      mode,
      playerCount,
      rows,
      cols,
      mineCount,
      board: createEmptyBoard(rows, cols),
      minesPlaced: false,
      turn: 0,
      turnsInRound: 0,
      lives: Array(playerCount).fill(startLives),
      eliminated: Array(playerCount).fill(false),
      safeRevealed: Array(playerCount).fill(0),
      minesFound: Array(playerCount).fill(0),
      lastRevealed: null,
      outcome: null
    };
  },

  projectState(state: MinesweeperState, viewerSeat: number | 'spectator'): MinesweeperPublicState {
    const gameOver = state.outcome !== null;
    const publicBoard: PublicMineCell[][] = state.board.map((row) =>
      row.map((cell) => {
        const hasMyFlag =
          !cell.revealed &&
          typeof viewerSeat === 'number' &&
          cell.flaggedBySeats.includes(viewerSeat);
        const pub: PublicMineCell = {
          revealed: cell.revealed,
          flaggedBy: hasMyFlag ? viewerSeat : null,
          adjacent: cell.revealed ? cell.adjacent : 0,
          revealedBy: cell.revealedBy,
          exploded: cell.exploded,
          lastTouchedSeq: hasMyFlag
            ? (cell.flagSeqs[viewerSeat as number] ?? cell.lastTouchedSeq)
            : cell.lastTouchedSeq
        };
        // CRITICAL: Never expose unrevealed mine locations while the game is live.
        if (cell.revealed || gameOver) {
          pub.mine = cell.mine;
        }
        return pub;
      })
    );

    const safeRemaining = countSafeRemaining(state.board);

    return {
      mode: state.mode,
      playerCount: state.playerCount,
      rows: state.rows,
      cols: state.cols,
      mineCount: state.mineCount,
      board: publicBoard,
      minesPlaced: state.minesPlaced,
      turn: state.turn,
      turnsInRound: state.turnsInRound,
      lives: [...state.lives],
      eliminated: [...state.eliminated],
      safeRevealed: [...state.safeRevealed],
      minesFound: [...state.minesFound],
      flagsCount: countFlags(publicBoard),
      safeRemaining,
      lastRevealed: state.lastRevealed ? { ...state.lastRevealed } : null,
      outcome: state.outcome
    };
  },

  getExpectedSeat(state: MinesweeperState): number {
    return state.turn;
  },

  applyAction(
    state: MinesweeperState,
    seat: number,
    rawAction: unknown,
    ctx: GameActionContext
  ): GameActionResult<MinesweeperState> {
    if (state.outcome) {
      return { ok: false, error: 'GAME_FINISHED' };
    }
    if (seat !== state.turn) {
      return { ok: false, error: 'NOT_YOUR_TURN' };
    }

    const action = rawAction as Partial<MinesweeperAction>;
    if (
      !action ||
      (action.type !== 'reveal' && action.type !== 'flag') ||
      typeof action.row !== 'number' ||
      typeof action.col !== 'number' ||
      !inBounds(action.row, action.col, state.rows, state.cols)
    ) {
      return { ok: false, error: 'INVALID_ACTION' };
    }

    const board = cloneBoard(state.board);
    const cell = board[action.row][action.col];
    const events: GameEvent[] = [];
    const cues: ModuleEffectCue[] = [];

    // Free action: toggle ONLY this seat's private flag without consuming the turn
    if (action.type === 'flag') {
      if (cell.revealed) {
        return { ok: false, error: 'CELL_ALREADY_OPEN' };
      }
      if (cell.flaggedBySeats.includes(seat)) {
        cell.flaggedBySeats = cell.flaggedBySeats.filter((s) => s !== seat);
        delete cell.flagSeqs[seat];
      } else {
        cell.flaggedBySeats = [...cell.flaggedBySeats, seat];
        cell.flagSeqs[seat] = ctx.actionSeq;
      }
      cues.push({
        gameId: 'minesweeper',
        type: 'flag',
        targetSeats: [seat],
        sound: {
          id: 'mines-flag',
          tones: [{ freq: 540, endFreq: 690, durationMs: 65, wave: 'sine', gain: 0.08, filterHz: 1500 }]
        }
      });
      return {
        ok: true,
        state: { ...state, board },
        roundCompleted: false,
        events: [{ gameId: 'minesweeper', type: 'flag', seat, row: action.row, col: action.col }],
        cues
      };
    }

    // Reveal action
    if (cell.revealed) {
      return { ok: false, error: 'CELL_ALREADY_OPEN' };
    }
    if (cell.flaggedBySeats.includes(seat)) {
      return { ok: false, error: 'CELL_FLAGGED' };
    }

    let minesPlaced = state.minesPlaced;
    if (!minesPlaced) {
      placeMines(board, state.rows, state.cols, state.mineCount, action.row, action.col, ctx.rng);
      minesPlaced = true;
    }

    const lives = [...state.lives];
    const eliminated = [...state.eliminated];
    const safeRevealed = [...state.safeRevealed];
    const minesFound = [...state.minesFound];
    let outcome: GameOutcome | null = null;

    if (cell.mine) {
      cell.revealed = true;
      cell.flaggedBySeats = [];
      cell.flagSeqs = {};
      cell.revealedBy = seat;
      cell.exploded = true;
      cell.lastTouchedSeq = ctx.actionSeq;
      minesFound[seat] += 1;

      events.push({
        gameId: 'minesweeper',
        type: 'mineHit',
        seat,
        row: action.row,
        col: action.col,
        payload: { mode: state.mode }
      });

      if (state.mode === 'mineHunt') {
        cues.push({
          gameId: 'minesweeper',
          type: 'mineFound',
          banner: {
            text: { ru: 'МИНА! +1', en: 'MINE! +1' },
            color: '#269486',
            style: 'splash',
            tiltDeg: 5,
            durationMs: 900
          },
          sound: {
            id: 'mines-found',
            tones: [
              { freq: 523, durationMs: 90, wave: 'triangle', gain: 0.15, filterHz: 1900 },
              { freq: 784, delayMs: 70, durationMs: 160, wave: 'sine', gain: 0.16, filterHz: 2200 }
            ]
          },
          haptic: { pattern: [25, 25, 30], reason: 'impact' }
        });

        const totalFound = minesFound.reduce((a, b) => a + b, 0);
        const remainingMines = state.mineCount - totalFound;
        const topMines = Math.max(...minesFound);
        const leaders = minesFound
          .map((m, idx) => (m === topMines ? idx : -1))
          .filter((idx) => idx >= 0);
        const secondMines =
          leaders.length === 1
            ? Math.max(...minesFound.filter((_, idx) => idx !== leaders[0]))
            : topMines;

        if (leaders.length === 1 && topMines > secondMines + remainingMines) {
          outcome = {
            winnerSeat: leaders[0],
            reason: 'MINES_TARGET',
            reasonText: {
              ru: `Найдено большинство мин (${topMines})`,
              en: `Found majority of mines (${topMines})`
            }
          };
        } else if (remainingMines <= 0) {
          outcome = {
            winnerSeat: leaders.length === 1 ? leaders[0] : null,
            reason: leaders.length === 1 ? 'ALL_MINES_FOUND' : 'MINES_TIE',
            reasonText:
              leaders.length === 1
                ? { ru: 'Больше найденных мин', en: 'More mines found' }
                : { ru: 'Ничья по минам', en: 'Tie on mines' }
          };
        }
      } else {
        lives[seat] = Math.max(0, lives[seat] - 1);
        cues.push({
          gameId: 'minesweeper',
          type: 'explosion',
          banner: {
            text: { ru: 'БУМ!', en: 'BOOM!' },
            color: '#d44646',
            style: 'splash',
            tiltDeg: -6,
            shake: true,
            durationMs: 980
          },
          sound: {
            id: 'mines-boom',
            tones: [
              { freq: 145, endFreq: 48, durationMs: 280, wave: 'triangle', gain: 0.21, filterHz: 340 },
              { freq: 95, durationMs: 240, noise: true, gain: 0.14, filterHz: 280 }
            ]
          },
          haptic: { pattern: [45, 30, 60], reason: 'impact' }
        });

        if (lives[seat] === 0) {
          eliminated[seat] = true;
          const alive = eliminated
            .map((isOut, idx) => (!isOut ? idx : -1))
            .filter((idx) => idx >= 0);
          if (alive.length <= 1) {
            outcome = {
              winnerSeat: alive[0] ?? null,
              reason: 'EXPLODED',
              reasonText: {
                ru:
                  state.playerCount === 2
                    ? state.mode === 'classic'
                      ? 'Соперник подорвался на мине'
                      : 'У соперника закончились жизни'
                    : 'Последний выживший сапёр',
                en:
                  state.playerCount === 2
                    ? state.mode === 'classic'
                      ? 'Opponent hit a mine'
                      : 'Opponent ran out of lives'
                    : 'Last surviving sweeper'
              }
            };
          }
        }
      }
    } else {
      const opened = floodReveal(
        board,
        state.rows,
        state.cols,
        action.row,
        action.col,
        seat as 0 | 1,
        ctx.actionSeq
      );
      safeRevealed[seat] += opened;

      events.push({
        gameId: 'minesweeper',
        type: 'reveal',
        seat,
        row: action.row,
        col: action.col,
        payload: { opened }
      });

      if (opened >= 12) {
        cues.push({
          gameId: 'minesweeper',
          type: 'cascade',
          banner: {
            text: { ru: 'КАСКАД!', en: 'CASCADE!' },
            color: '#269486',
            style: 'splash',
            tiltDeg: 4,
            durationMs: 850
          },
          sound: {
            id: 'mines-cascade',
            tones: [
              { freq: 440, durationMs: 65, wave: 'sine', gain: 0.11, filterHz: 1800 },
              { freq: 587, delayMs: 50, durationMs: 65, wave: 'sine', gain: 0.12, filterHz: 1900 },
              { freq: 784, delayMs: 100, durationMs: 120, wave: 'triangle', gain: 0.13, filterHz: 2100 }
            ]
          }
        });
      } else {
        cues.push({
          gameId: 'minesweeper',
          type: 'reveal',
          sound: {
            id: 'mines-reveal',
            tones: [
              {
                freq: opened > 3 ? 420 : 360,
                endFreq: opened > 3 ? 620 : 440,
                durationMs: opened > 3 ? 135 : 75,
                wave: 'sine',
                gain: 0.09,
                filterHz: 1400
              }
            ]
          }
        });
      }

      if (countSafeRemaining(board) === 0) {
        const aliveSeats = eliminated
          .map((isOut, idx) => (!isOut ? idx : -1))
          .filter((idx) => idx >= 0);
        const metric =
          state.mode === 'mineHunt'
            ? minesFound
            : state.mode === 'lives3'
              ? lives
              : safeRevealed;
        const bestVal = Math.max(...aliveSeats.map((s) => metric[s]));
        const winners = aliveSeats.filter((s) => metric[s] === bestVal);
        if (winners.length === 1) {
          outcome = {
            winnerSeat: winners[0],
            reason: 'BOARD_CLEARED',
            reasonText:
              state.mode === 'mineHunt'
                ? { ru: 'Поле открыто — больше мин', en: 'Field cleared — more mines' }
                : state.mode === 'lives3'
                  ? { ru: 'Поле зачищено — больше жизней', en: 'Field cleared — more lives left' }
                  : { ru: 'Поле зачищено — больше клеток', en: 'Field cleared — more cells opened' }
          };
        } else if (state.mode === 'lives3') {
          const bestSafe = Math.max(...winners.map((s) => safeRevealed[s]));
          const safeWinners = winners.filter((s) => safeRevealed[s] === bestSafe);
          outcome = {
            winnerSeat: safeWinners.length === 1 ? safeWinners[0] : null,
            reason: safeWinners.length === 1 ? 'BOARD_CLEARED' : 'BOARD_CLEARED_TIE',
            reasonText:
              safeWinners.length === 1
                ? { ru: 'Поле зачищено — больше клеток', en: 'Field cleared — more cells opened' }
                : { ru: 'Поле зачищено — ничья', en: 'Field cleared — draw' }
          };
        } else {
          outcome = {
            winnerSeat: null,
            reason: 'BOARD_CLEARED_TIE',
            reasonText:
              state.mode === 'mineHunt'
                ? { ru: 'Поле открыто — ничья', en: 'Field cleared — draw' }
                : { ru: 'Поле зачищено — ничья', en: 'Field cleared — draw' }
          };
        }
      }
    }

    const aliveBefore = state.eliminated.filter((e) => !e).length;
    const aliveAfter = eliminated.filter((e) => !e).length;
    let nextTurn = (state.turn + 1) % state.playerCount;
    for (let i = 0; i < state.playerCount; i += 1) {
      if (!eliminated[nextTurn]) break;
      nextTurn = (nextTurn + 1) % state.playerCount;
    }
    const roundThreshold = Math.max(1, Math.min(aliveBefore, aliveAfter));
    const roundCompleted = outcome ? true : state.turnsInRound + 1 >= roundThreshold;
    const nextTurnsInRound = roundCompleted ? 0 : state.turnsInRound + 1;

    return {
      ok: true,
      state: {
        ...state,
        board,
        minesPlaced,
        turn: nextTurn,
        turnsInRound: nextTurnsInRound,
        lives,
        eliminated,
        safeRevealed,
        minesFound,
        lastRevealed: { row: action.row, col: action.col, seat },
        outcome
      },
      roundCompleted,
      outcome: outcome ?? undefined,
      events,
      cues
    };
  },

  getBoardItems(publicState: MinesweeperPublicState): BoardCellItem[] {
    const items: BoardCellItem[] = [];
    for (let r = 0; r < publicState.rows; r += 1) {
      for (let c = 0; c < publicState.cols; c += 1) {
        const cell = publicState.board[r][c];
        if (!cell.revealed && cell.flaggedBy === null) continue;
        if (cell.flaggedBy !== null && !cell.revealed) {
          items.push({
            row: r,
            col: c,
            gameId: 'minesweeper',
            accentColor: ACCENT,
            kind: 'flag',
            ownerSeat: cell.flaggedBy,
            label: '⚑',
            lastTouchedSeq: cell.lastTouchedSeq,
            phantomSlot: 'topLeft',
            tooltip: {
              ru: `Сапёр: флаг (И${cell.flaggedBy + 1})`,
              en: `Minesweeper: flag (P${cell.flaggedBy + 1})`
            }
          });
        } else if (cell.mine) {
          items.push({
            row: r,
            col: c,
            gameId: 'minesweeper',
            accentColor: ACCENT,
            kind: 'mine',
            ownerSeat: cell.revealedBy ?? undefined,
            label: '✹',
            lastTouchedSeq: cell.lastTouchedSeq,
            phantomSlot: 'topLeft',
            tooltip: { ru: 'Сапёр: мина', en: 'Minesweeper: mine' }
          });
        } else {
          items.push({
            row: r,
            col: c,
            gameId: 'minesweeper',
            accentColor: ACCENT,
            kind: cell.adjacent > 0 ? 'digit' : 'empty',
            ownerSeat: cell.revealedBy ?? undefined,
            label: cell.adjacent > 0 ? String(cell.adjacent) : '',
            lastTouchedSeq: cell.lastTouchedSeq,
            phantomSlot: 'topLeft',
            variant: cell.adjacent > 0 ? `n${cell.adjacent}` : 'n0',
            tooltip: {
              ru: cell.adjacent > 0 ? `Сапёр: ${cell.adjacent}` : 'Сапёр: открыто',
              en: cell.adjacent > 0 ? `Minesweeper: ${cell.adjacent}` : 'Minesweeper: clear'
            }
          });
        }
      }
    }
    return items;
  },

  getSummaryBadge(publicState: MinesweeperPublicState): LocalizedText {
    if (publicState.mode === 'mineHunt') {
      const s = publicState.playerCount === 2
        ? `${publicState.minesFound[0]}:${publicState.minesFound[1]}`
        : `${publicState.minesFound.reduce((a, b) => a + b, 0)}/${publicState.mineCount}`;
      return { ru: s, en: s };
    }
    if (publicState.mode === 'lives3') {
      const s = publicState.playerCount === 2
        ? `${publicState.lives[0]}:${publicState.lives[1]}`
        : `${publicState.eliminated.filter((e) => !e).length}/${publicState.playerCount}`;
      return { ru: s, en: s };
    }
    return {
      ru: `${publicState.mineCount}м`,
      en: `${publicState.mineCount}m`
    };
  },

  getTurnEntryCues(
    state: MinesweeperState,
    activeSeat: number,
    context?: { fromSwitch: boolean; prevState?: MinesweeperState }
  ): ModuleEffectCue[] {
    if (state.outcome) return [];
    const fromSwitch = context?.fromSwitch ?? true;
    const prev = context?.prevState;
    if (
      state.mode === 'lives3' &&
      state.lives[activeSeat] === 1 &&
      (fromSwitch || prev?.lives[activeSeat] !== 1)
    ) {
      return [
        {
          gameId: 'minesweeper',
          type: 'lowLives',
          banner: {
            text: { ru: '1 ЖИЗНЬ!', en: 'LAST LIFE!' },
            color: '#df5f43',
            style: 'splash',
            tiltDeg: -5,
            durationMs: 900
          },
          sound: {
            id: 'mines-low-lives',
            tones: [
              { freq: 300, durationMs: 85, wave: 'sawtooth', gain: 0.11, filterHz: 950 },
              { freq: 240, delayMs: 90, durationMs: 120, wave: 'triangle', gain: 0.13, filterHz: 850 }
            ]
          },
          haptic: { pattern: [25, 35, 25], reason: 'threat' },
          targetSeats: [activeSeat]
        }
      ];
    }
    if (state.mode === 'mineHunt') {
      const hasMatchPoint = (found: number[]): boolean => {
        const remaining = state.mineCount - found.reduce((a, b) => a + b, 0);
        if (remaining <= 0) return false;
        return found.some((cnt, idx) => {
          if (idx === activeSeat) return false;
          const maxExcluding = Math.max(...found.map((v, j) => (j === idx ? -1 : v)));
          return cnt + 1 > maxExcluding + (remaining - 1);
        });
      };
      const curMp = hasMatchPoint(state.minesFound);
      const prevMp = prev ? hasMatchPoint(prev.minesFound) : false;
      if (curMp && (fromSwitch || !prevMp)) {
        return [
          {
            gameId: 'minesweeper',
            type: 'matchPoint',
            banner: {
              text: { ru: 'МАТЧ-ПОЙНТ!', en: 'MATCH POINT!' },
              color: '#df5f43',
              style: 'splash',
              tiltDeg: 5,
              durationMs: 880
            },
            sound: {
              id: 'mines-match-point',
              tones: [
                { freq: 560, durationMs: 70, wave: 'triangle', gain: 0.12, filterHz: 1900 },
                { freq: 760, delayMs: 65, durationMs: 110, wave: 'sine', gain: 0.13, filterHz: 2100 }
              ]
            },
            haptic: { pattern: [20, 25], reason: 'threat' },
            targetSeats: [activeSeat]
          }
        ];
      }
    }
    return [];
  }
};
