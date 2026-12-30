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

export type ReversiVariant = 'classic' | 'corners2' | 'anti';

export interface ReversiAction {
  type: 'place';
  row: number;
  col: number;
}

export interface ReversiMove {
  row: number;
  col: number;
  flips: [number, number][];
}

export interface ReversiState {
  variant: ReversiVariant;
  board: (0 | 1 | null)[][];
  cellSeq: number[][];
  counts: [number, number];
  turn: 0 | 1;
  turnsInRound: 0 | 1;
  lastMove: { row: number; col: number; seat: 0 | 1; flippedCount: number } | null;
  lastTouchedSeq: number;
  outcome: GameOutcome | null;
}

export interface ReversiPublicState {
  variant: ReversiVariant;
  board: (0 | 1 | null)[][];
  cellSeq: number[][];
  counts: [number, number];
  turn: 0 | 1;
  turnsInRound: 0 | 1;
  legalMoves: [number, number][];
  lastMove: { row: number; col: number; seat: 0 | 1; flippedCount: number } | null;
  lastTouchedSeq: number;
  outcome: GameOutcome | null;
}

const SIZE = 8;
const ACCENT = '#6f52d4';
const DIRS: readonly [number, number][] = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1]
];

function inBounds(r: number, c: number): boolean {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

export function countReversiDiscs(board: (0 | 1 | null)[][]): [number, number] {
  let c0 = 0;
  let c1 = 0;
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if (board[r][c] === 0) c0 += 1;
      else if (board[r][c] === 1) c1 += 1;
    }
  }
  return [c0, c1];
}

function collectFlips(
  board: (0 | 1 | null)[][],
  row: number,
  col: number,
  seat: 0 | 1
): [number, number][] {
  if (!inBounds(row, col) || board[row][col] !== null) return [];
  const opp: 0 | 1 = seat === 0 ? 1 : 0;
  const allFlips: [number, number][] = [];

  for (const [dr, dc] of DIRS) {
    const line: [number, number][] = [];
    let r = row + dr;
    let c = col + dc;
    while (inBounds(r, c) && board[r][c] === opp) {
      line.push([r, c]);
      r += dr;
      c += dc;
    }
    if (line.length > 0 && inBounds(r, c) && board[r][c] === seat) {
      for (const p of line) allFlips.push(p);
    }
  }
  return allFlips;
}

export function getReversiLegalMoves(
  board: (0 | 1 | null)[][],
  seat: 0 | 1
): ReversiMove[] {
  const moves: ReversiMove[] = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const flips = collectFlips(board, r, c, seat);
      if (flips.length > 0) {
        moves.push({ row: r, col: c, flips });
      }
    }
  }
  return moves;
}

function computeOutcome(board: (0 | 1 | null)[][], variant: ReversiVariant): GameOutcome {
  const [c0, c1] = countReversiDiscs(board);
  if (variant === 'anti') {
    if (c0 === c1) {
      return {
        winnerSeat: null,
        reason: 'DISC_TIE',
        reasonText: { ru: `Ничья (${c0}:${c1})`, en: `Draw (${c0}:${c1})` }
      };
    }
    const winner: 0 | 1 = c0 < c1 ? 0 : 1;
    return {
      winnerSeat: winner,
      reason: 'ANTI_WIN',
      reasonText: {
        ru: `Меньше фишек (${c0}:${c1})`,
        en: `Fewer discs (${c0}:${c1})`
      }
    };
  }

  let s0 = c0;
  let s1 = c1;
  if (variant === 'corners2') {
    const corners: [number, number][] = [
      [0, 0],
      [0, 7],
      [7, 0],
      [7, 7]
    ];
    for (const [r, c] of corners) {
      if (board[r][c] === 0) s0 += 1;
      else if (board[r][c] === 1) s1 += 1;
    }
  }

  if (s0 === s1) {
    return {
      winnerSeat: null,
      reason: 'DISC_TIE',
      reasonText: { ru: `Ничья (${s0}:${s1})`, en: `Draw (${s0}:${s1})` }
    };
  }
  const winner: 0 | 1 = s0 > s1 ? 0 : 1;
  return {
    winnerSeat: winner,
    reason: 'DISC_MAJORITY',
    reasonText: {
      ru: variant === 'corners2' ? `С углами (${s0}:${s1})` : `Больше фишек (${s0}:${s1})`,
      en: variant === 'corners2' ? `With corners (${s0}:${s1})` : `More discs (${s0}:${s1})`
    }
  };
}

export const reversiModule: GameModule<ReversiState, ReversiPublicState> = {
  id: 'reversi',
  name: { ru: 'Реверси', en: 'Reversi' },
  description: {
    ru: 'Зажимайте фишки соперника по линиям и переворачивайте их в свой цвет',
    en: 'Trap opponent discs along lines to flip them to your color'
  },
  rules: [
    {
      ru: 'Ставьте фишку так, чтобы зажать одну или несколько фишек соперника по прямой или диагонали — они перевернутся в ваш цвет.',
      en: 'Place a disc to bracket opponent discs horizontally, vertically, or diagonally and flip them to your color.'
    },
    {
      ru: 'Если доступных ходов нет, ход автоматически пропускается и остаётся у соперника.',
      en: 'If you have no legal moves, your turn is automatically skipped.'
    }
  ],
  modeRules: {
    variant: {
      classic: [
        {
          ru: 'Когда ходов не остаётся ни у кого, побеждает игрок с большим числом фишек на доске.',
          en: 'When neither player can move, the player with the most discs wins.'
        }
      ],
      corners2: [
        {
          ru: 'Углы ×2: в конце партии каждый занятый угол приносит дополнительное бонусное очко; побеждает игрок с большим счётом.',
          en: 'Corners ×2: each occupied corner counts for an extra bonus point at the end; highest score wins.'
        }
      ],
      anti: [
        {
          ru: 'Анти-реверси: когда ходов не остаётся ни у кого, побеждает игрок с меньшим числом фишек.',
          en: 'Anti-Reversi: when neither player can move, the player with the fewest discs wins.'
        }
      ]
    }
  },
  icon: 'reversi',
  accentColor: ACCENT,
  minPlayers: 2,
  maxPlayers: 2,
  estimatedRounds: 24,
  surfaceRequirement: {
    kind: 'grid',
    minRows: SIZE,
    maxRows: SIZE,
    minCols: SIZE,
    maxCols: SIZE,
    preferredRows: SIZE,
    preferredCols: SIZE,
    gridStyle: 'plain'
  },
  settingsSchema: [
    {
      key: 'variant',
      type: 'select',
      label: { ru: 'Режим', en: 'Mode' },
      defaultValue: 'classic',
      options: [
        {
          value: 'classic',
          label: { ru: 'Классика', en: 'Classic' },
          description: {
            ru: 'Побеждает игрок с большим числом фишек',
            en: 'Most discs at the end wins'
          }
        },
        {
          value: 'corners2',
          label: { ru: 'Углы ×2', en: 'Corners ×2' },
          description: {
            ru: 'Каждый занятый угол даёт бонусное очко',
            en: 'Each corner disc counts for an extra point'
          }
        },
        {
          value: 'anti',
          label: { ru: 'Анти-реверси', en: 'Anti-Reversi' },
          description: {
            ru: 'Побеждает игрок с меньшим числом фишек',
            en: 'Fewest discs at the end wins'
          }
        }
      ]
    }
  ],
  switchCue: {
    sound: {
      id: 'reversi-switch',
      tones: [
        { freq: 440, endFreq: 560, durationMs: 95, wave: 'triangle', gain: 0.08, filterHz: 1500 },
        { freq: 620, delayMs: 80, durationMs: 110, wave: 'sine', gain: 0.06, filterHz: 1700 }
      ]
    },
    haptic: { pattern: [18], reason: 'switch' }
  },

  createInitialState(ctx: GameCreateContext): ReversiState {
    const rawVariant = String(ctx.settings.variant ?? 'classic');
    const variant: ReversiVariant =
      rawVariant === 'corners2' || rawVariant === 'anti' ? rawVariant : 'classic';
    const board: (0 | 1 | null)[][] = Array.from({ length: SIZE }, () =>
      Array<0 | 1 | null>(SIZE).fill(null)
    );
    const cellSeq: number[][] = Array.from({ length: SIZE }, () => Array<number>(SIZE).fill(0));
    // Standard Othello opening
    board[3][3] = 1;
    board[3][4] = 0;
    board[4][3] = 0;
    board[4][4] = 1;
    cellSeq[3][3] = ctx.actionSeq;
    cellSeq[3][4] = ctx.actionSeq;
    cellSeq[4][3] = ctx.actionSeq;
    cellSeq[4][4] = ctx.actionSeq;

    return {
      variant,
      board,
      cellSeq,
      counts: [2, 2],
      turn: 0,
      turnsInRound: 0,
      lastMove: null,
      lastTouchedSeq: ctx.actionSeq,
      outcome: null
    };
  },

  projectState(state: ReversiState, viewerSeat: number | 'spectator'): ReversiPublicState {
    const legal =
      !state.outcome && (viewerSeat === 'spectator' || viewerSeat === state.turn)
        ? getReversiLegalMoves(state.board, state.turn).map((m): [number, number] => [m.row, m.col])
        : [];
    return {
      variant: state.variant,
      board: state.board.map((row) => [...row]),
      cellSeq: state.cellSeq.map((row) => [...row]),
      counts: [state.counts[0], state.counts[1]],
      turn: state.turn,
      turnsInRound: state.turnsInRound,
      legalMoves: legal,
      lastMove: state.lastMove ? { ...state.lastMove } : null,
      lastTouchedSeq: state.lastTouchedSeq,
      outcome: state.outcome
    };
  },

  getExpectedSeat(state: ReversiState): number {
    return state.turn;
  },

  applyAction(
    state: ReversiState,
    seat: number,
    rawAction: unknown,
    ctx: GameActionContext
  ): GameActionResult<ReversiState> {
    if (state.outcome) return { ok: false, error: 'GAME_FINISHED' };
    if (seat !== state.turn) return { ok: false, error: 'NOT_YOUR_TURN' };

    const action = rawAction as Partial<ReversiAction>;
    if (
      !action ||
      action.type !== 'place' ||
      typeof action.row !== 'number' ||
      typeof action.col !== 'number' ||
      !inBounds(action.row, action.col)
    ) {
      return { ok: false, error: 'INVALID_ACTION' };
    }

    const flips = collectFlips(state.board, action.row, action.col, seat as 0 | 1);
    if (flips.length === 0) {
      return { ok: false, error: 'ILLEGAL_MOVE' };
    }

    const board = state.board.map((r) => [...r]);
    const cellSeq = state.cellSeq.map((r) => [...r]);
    const p = seat as 0 | 1;
    board[action.row][action.col] = p;
    cellSeq[action.row][action.col] = ctx.actionSeq;
    for (const [fr, fc] of flips) {
      board[fr][fc] = p;
      cellSeq[fr][fc] = ctx.actionSeq;
    }

    const counts = countReversiDiscs(board);
    const opp: 0 | 1 = p === 0 ? 1 : 0;
    const oppMoves = getReversiLegalMoves(board, opp);
    const selfMoves = getReversiLegalMoves(board, p);

    const events: GameEvent[] = [
      {
        gameId: 'reversi',
        type: 'place',
        seat: p,
        row: action.row,
        col: action.col,
        payload: { flippedCount: flips.length }
      }
    ];
    const cues: ModuleEffectCue[] = [];

    if (flips.length >= 3) {
      cues.push({
        gameId: 'reversi',
        type: 'bigFlip',
        banner: {
          text: { ru: `ПЕРЕВОРОТ ×${flips.length}!`, en: `FLIP ×${flips.length}!` },
          color: ACCENT,
          style: 'splash',
          tiltDeg: -5,
          shake: flips.length >= 5,
          durationMs: 860
        },
        sound: {
          id: 'rev-big-flip',
          tones: [
            { freq: 380, endFreq: 720, durationMs: 130, wave: 'triangle', gain: 0.13, filterHz: 1800 },
            { freq: 560, delayMs: 60, endFreq: 880, durationMs: 120, wave: 'sine', gain: 0.09, filterHz: 2100 }
          ]
        },
        haptic: { pattern: [22, 18], reason: 'impact' }
      });
    } else {
      cues.push({
        gameId: 'reversi',
        type: 'flip',
        sound: {
          id: 'rev-flip',
          tones: [
            { freq: 360, endFreq: 520, durationMs: 90, wave: 'sine', gain: 0.09, filterHz: 1600 }
          ]
        }
      });
    }

    let nextTurn: 0 | 1 = opp;
    let outcome: GameOutcome | null = null;
    let roundCompleted = state.turnsInRound === 1;
    let nextTurnsInRound: 0 | 1 = roundCompleted ? 0 : 1;

    if (oppMoves.length === 0 && selfMoves.length === 0) {
      outcome = computeOutcome(board, state.variant);
      roundCompleted = true;
      nextTurnsInRound = 0;
    } else if (oppMoves.length === 0) {
      nextTurn = p;
      events.push({ gameId: 'reversi', type: 'pass', seat: opp });
      cues.push({
        gameId: 'reversi',
        type: 'autoSkip',
        banner: {
          text: { ru: 'ХОД ПРОПУЩЕН!', en: 'TURN SKIPPED!' },
          color: '#d99326',
          style: 'splash',
          tiltDeg: 4,
          durationMs: 840
        },
        sound: {
          id: 'rev-skip',
          tones: [
            { freq: 420, endFreq: 310, durationMs: 130, wave: 'triangle', gain: 0.09, filterHz: 1100 }
          ]
        },
        haptic: { pattern: [20, 20], reason: 'threat' }
      });
    }

    return {
      ok: true,
      state: {
        ...state,
        board,
        cellSeq,
        counts,
        turn: nextTurn,
        turnsInRound: nextTurnsInRound,
        lastMove: { row: action.row, col: action.col, seat: p, flippedCount: flips.length },
        lastTouchedSeq: ctx.actionSeq,
        outcome
      },
      roundCompleted,
      outcome: outcome ?? undefined,
      events,
      cues
    };
  },

  getBoardItems(publicState: ReversiPublicState): BoardCellItem[] {
    const items: BoardCellItem[] = [];
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const owner = publicState.board[r][c];
        if (owner === null) continue;
        items.push({
          row: r,
          col: c,
          gameId: 'reversi',
          accentColor: ACCENT,
          kind: 'disc',
          ownerSeat: owner,
          lastTouchedSeq: publicState.cellSeq[r][c] || publicState.lastTouchedSeq,
          phantomSlot: 'bottomRight',
          tooltip: {
            ru: owner === 0 ? 'Реверси: И1' : 'Реверси: И2',
            en: owner === 0 ? 'Reversi: P1' : 'Reversi: P2'
          }
        });
      }
    }
    return items;
  },

  getSummaryBadge(publicState: ReversiPublicState): LocalizedText {
    return {
      ru: `${publicState.counts[0]}:${publicState.counts[1]}`,
      en: `${publicState.counts[0]}:${publicState.counts[1]}`
    };
  },

  getTurnEntryCues(
    state: ReversiState,
    activeSeat: number,
    context?: { fromSwitch: boolean; prevState?: ReversiState }
  ): ModuleEffectCue[] {
    if (state.outcome || activeSeat !== state.turn) return [];
    const fromSwitch = context?.fromSwitch ?? true;
    const moves = getReversiLegalMoves(state.board, state.turn);
    const prevMoves = context?.prevState
      ? getReversiLegalMoves(context.prevState.board, context.prevState.turn).length
      : moves.length;
    if (moves.length === 1 && (fromSwitch || prevMoves !== 1)) {
      return [
        {
          gameId: 'reversi',
          type: 'forcedMove',
          banner: {
            text: { ru: 'ЕДИНСТВЕННЫЙ ХОД!', en: 'ONLY MOVE!' },
            color: ACCENT,
            style: 'splash',
            tiltDeg: -4,
            durationMs: 820
          },
          sound: {
            id: 'rev-only-move',
            tones: [
              { freq: 520, durationMs: 90, wave: 'triangle', gain: 0.09, filterHz: 1400 },
              { freq: 660, delayMs: 80, durationMs: 110, wave: 'sine', gain: 0.08, filterHz: 1700 }
            ]
          },
          haptic: { pattern: [20], reason: 'threat' },
          targetSeats: [activeSeat]
        }
      ];
    }
    return [];
  }
};
