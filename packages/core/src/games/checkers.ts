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

export type CheckersVariant = 'russian' | 'english';

export interface CheckerPiece {
  owner: 0 | 1;
  king: boolean;
  lastTouchedSeq: number;
}

export interface CheckersMove {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  capturedRow?: number;
  capturedCol?: number;
}

export interface CheckersAction {
  type: 'move';
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
}

export interface CheckersState {
  variant: CheckersVariant;
  board: (CheckerPiece | null)[][];
  turn: 0 | 1;
  /** Locked square during a forced multi-jump chain. */
  mustContinueFrom: { row: number; col: number } | null;
  /** Tracks full turns finished inside the current 1+1 round (0 or 1). */
  turnsInRound: 0 | 1;
  /** Draw counter: half-moves without capture or non-king move. */
  quietMoves: number;
  lastMove: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null;
  capturedCounts: [number, number];
  outcome: GameOutcome | null;
}

export interface CheckersPublicState extends CheckersState {
  legalMoves: CheckersMove[];
  hasMandatoryCapture: boolean;
}

const SIZE = 8;
const ACCENT = '#df5f43';

const DIRS_ALL: readonly [number, number][] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1]
];

function forwardDirs(owner: 0 | 1): readonly [number, number][] {
  return owner === 0
    ? [
        [-1, -1],
        [-1, 1]
      ]
    : [
        [1, -1],
        [1, 1]
      ];
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

function cloneBoard(board: (CheckerPiece | null)[][]): (CheckerPiece | null)[][] {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function getCapturesForPiece(
  board: (CheckerPiece | null)[][],
  r: number,
  c: number,
  variant: CheckersVariant
): CheckersMove[] {
  const piece = board[r][c];
  if (!piece) return [];
  const moves: CheckersMove[] = [];

  if (variant === 'russian') {
    if (!piece.king) {
      for (const [dr, dc] of DIRS_ALL) {
        const mr = r + dr;
        const mc = c + dc;
        const lr = r + dr * 2;
        const lc = c + dc * 2;
        if (!inBounds(lr, lc)) continue;
        const mid = board[mr][mc];
        if (mid && mid.owner !== piece.owner && !board[lr][lc]) {
          moves.push({ fromRow: r, fromCol: c, toRow: lr, toCol: lc, capturedRow: mr, capturedCol: mc });
        }
      }
    } else {
      for (const [dr, dc] of DIRS_ALL) {
        let cr = r + dr;
        let cc = c + dc;
        let enemyPos: { row: number; col: number } | null = null;
        while (inBounds(cr, cc)) {
          const cell = board[cr][cc];
          if (!enemyPos) {
            if (cell) {
              if (cell.owner === piece.owner) break;
              enemyPos = { row: cr, col: cc };
            }
          } else {
            if (cell) break;
            moves.push({
              fromRow: r,
              fromCol: c,
              toRow: cr,
              toCol: cc,
              capturedRow: enemyPos.row,
              capturedCol: enemyPos.col
            });
          }
          cr += dr;
          cc += dc;
        }
      }
    }
  } else {
    const dirs = piece.king ? DIRS_ALL : forwardDirs(piece.owner);
    for (const [dr, dc] of dirs) {
      const mr = r + dr;
      const mc = c + dc;
      const lr = r + dr * 2;
      const lc = c + dc * 2;
      if (!inBounds(lr, lc)) continue;
      const mid = board[mr][mc];
      if (mid && mid.owner !== piece.owner && !board[lr][lc]) {
        moves.push({ fromRow: r, fromCol: c, toRow: lr, toCol: lc, capturedRow: mr, capturedCol: mc });
      }
    }
  }

  return moves;
}

function getSimpleMovesForPiece(
  board: (CheckerPiece | null)[][],
  r: number,
  c: number,
  variant: CheckersVariant
): CheckersMove[] {
  const piece = board[r][c];
  if (!piece) return [];
  const moves: CheckersMove[] = [];

  if (variant === 'russian' && piece.king) {
    for (const [dr, dc] of DIRS_ALL) {
      let cr = r + dr;
      let cc = c + dc;
      while (inBounds(cr, cc) && !board[cr][cc]) {
        moves.push({ fromRow: r, fromCol: c, toRow: cr, toCol: cc });
        cr += dr;
        cc += dc;
      }
    }
    return moves;
  }

  const dirs = piece.king ? DIRS_ALL : forwardDirs(piece.owner);
  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (inBounds(nr, nc) && !board[nr][nc]) {
      moves.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc });
    }
  }
  return moves;
}

export function getCheckersLegalMoves(state: CheckersState): {
  moves: CheckersMove[];
  hasMandatoryCapture: boolean;
} {
  if (state.outcome) return { moves: [], hasMandatoryCapture: false };

  if (state.mustContinueFrom) {
    const { row, col } = state.mustContinueFrom;
    const caps = getCapturesForPiece(state.board, row, col, state.variant);
    return { moves: caps, hasMandatoryCapture: caps.length > 0 };
  }

  const captures: CheckersMove[] = [];
  const simple: CheckersMove[] = [];

  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const piece = state.board[r][c];
      if (!piece || piece.owner !== state.turn) continue;
      captures.push(...getCapturesForPiece(state.board, r, c, state.variant));
      if (captures.length === 0) {
        simple.push(...getSimpleMovesForPiece(state.board, r, c, state.variant));
      }
    }
  }

  if (captures.length > 0) {
    return { moves: captures, hasMandatoryCapture: true };
  }
  return { moves: simple, hasMandatoryCapture: false };
}

function countPieces(board: (CheckerPiece | null)[][]): [number, number] {
  let c0 = 0;
  let c1 = 0;
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const p = board[r][c];
      if (p) {
        if (p.owner === 0) c0 += 1;
        else c1 += 1;
      }
    }
  }
  return [c0, c1];
}

function createInitialBoard(actionSeq: number): (CheckerPiece | null)[][] {
  const board: (CheckerPiece | null)[][] = Array.from({ length: SIZE }, () =>
    Array<CheckerPiece | null>(SIZE).fill(null)
  );
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      if ((r + c) % 2 !== 1) continue;
      if (r < 3) {
        board[r][c] = { owner: 1, king: false, lastTouchedSeq: actionSeq };
      } else if (r > 4) {
        board[r][c] = { owner: 0, king: false, lastTouchedSeq: actionSeq };
      }
    }
  }
  return board;
}

function isPromotionRow(owner: 0 | 1, row: number): boolean {
  return (owner === 0 && row === 0) || (owner === 1 && row === SIZE - 1);
}

export const checkersModule: GameModule<CheckersState, CheckersPublicState> = {
  id: 'checkers',
  name: { ru: 'Шашки', en: 'Checkers' },
  description: {
    ru: 'Классические шашки 8×8 с обязательным взятием и дамками',
    en: 'Classic 8×8 checkers with mandatory captures and kings'
  },
  rules: [
    {
      ru: 'Ходите по диагонали. Взятие обязательно, за один ход можно рубить серией.',
      en: 'Move diagonally. Captures are mandatory, including multi-jump chains.'
    },
    {
      ru: 'Побеждает тот, кто срубит все шашки соперника или заблокирует его ходы.',
      en: 'Win by capturing all opponent pieces or leaving them with no legal moves.'
    }
  ],
  modeRules: {
    variant: {
      russian: [
        {
          ru: 'Русские правила: простые шашки могут бить назад, а дамка ходит и рубит на любую дальность по диагонали.',
          en: 'Russian rules: men can capture backward, and kings fly any distance along diagonals.'
        }
      ],
      english: [
        {
          ru: 'Английские правила: простые шашки бьют только вперёд, а дамка ходит и рубит на 1 клетку в любую диагональ.',
          en: 'English rules: men capture forward only, and kings move and capture 1 square diagonally.'
        }
      ]
    }
  },
  icon: '⛃',
  accentColor: ACCENT,
  minPlayers: 2,
  maxPlayers: 2,
  estimatedRounds: 25,
  flipForSeat1: true,
  surfaceRequirement: {
    kind: 'grid',
    minRows: 8,
    maxRows: 8,
    minCols: 8,
    maxCols: 8,
    preferredRows: 8,
    preferredCols: 8,
    gridStyle: 'checkered'
  },
  settingsSchema: [
    {
      key: 'variant',
      type: 'select',
      label: { ru: 'Правила', en: 'Rules' },
      defaultValue: 'russian',
      options: [
        {
          value: 'russian',
          label: { ru: 'Русские', en: 'Russian' },
          description: {
            ru: 'Дамки летают по всей доске, простые бьют назад',
            en: 'Flying kings; men can capture backward'
          }
        },
        {
          value: 'english',
          label: { ru: 'Английские', en: 'English' },
          description: {
            ru: 'Дамки ходят на 1 клетку, простые бьют вперёд',
            en: '1-step kings; men capture forward only'
          }
        }
      ]
    }
  ],
  switchCue: {
    sound: {
      id: 'checkers-switch',
      tones: [
        { freq: 392, durationMs: 95, wave: 'sine', gain: 0.08, filterHz: 1400 },
        { freq: 523, delayMs: 75, durationMs: 130, wave: 'triangle', gain: 0.07, filterHz: 1600 }
      ]
    },
    haptic: { pattern: [18], reason: 'switch' }
  },

  createInitialState(ctx: GameCreateContext): CheckersState {
    const variant: CheckersVariant = ctx.settings.variant === 'english' ? 'english' : 'russian';
    return {
      variant,
      board: createInitialBoard(ctx.actionSeq),
      turn: 0,
      mustContinueFrom: null,
      turnsInRound: 0,
      quietMoves: 0,
      lastMove: null,
      capturedCounts: [0, 0],
      outcome: null
    };
  },

  projectState(state: CheckersState): CheckersPublicState {
    const { moves, hasMandatoryCapture } = getCheckersLegalMoves(state);
    return {
      ...state,
      legalMoves: moves,
      hasMandatoryCapture
    };
  },

  getExpectedSeat(state: CheckersState): number {
    return state.turn;
  },

  applyAction(
    state: CheckersState,
    seat: number,
    rawAction: unknown,
    ctx: GameActionContext
  ): GameActionResult<CheckersState> {
    if (state.outcome) {
      return { ok: false, error: 'GAME_FINISHED' };
    }
    if (seat !== state.turn) {
      return { ok: false, error: 'NOT_YOUR_TURN' };
    }
    const action = rawAction as Partial<CheckersAction>;
    if (
      !action ||
      action.type !== 'move' ||
      typeof action.fromRow !== 'number' ||
      typeof action.fromCol !== 'number' ||
      typeof action.toRow !== 'number' ||
      typeof action.toCol !== 'number'
    ) {
      return { ok: false, error: 'INVALID_ACTION' };
    }

    const { moves } = getCheckersLegalMoves(state);
    const chosen = moves.find(
      (m) =>
        m.fromRow === action.fromRow &&
        m.fromCol === action.fromCol &&
        m.toRow === action.toRow &&
        m.toCol === action.toCol
    );
    if (!chosen) {
      return { ok: false, error: 'ILLEGAL_MOVE' };
    }

    const board = cloneBoard(state.board);
    const piece = board[chosen.fromRow][chosen.fromCol]!;
    board[chosen.fromRow][chosen.fromCol] = null;

    let promoted = false;
    const becameKing = !piece.king && isPromotionRow(piece.owner, chosen.toRow);
    const movedPiece: CheckerPiece = {
      owner: piece.owner,
      king: piece.king || becameKing,
      lastTouchedSeq: ctx.actionSeq
    };
    if (becameKing) promoted = true;

    board[chosen.toRow][chosen.toCol] = movedPiece;

    const events: GameEvent[] = [];
    const cues: ModuleEffectCue[] = [];
    const capturedCounts: [number, number] = [state.capturedCounts[0], state.capturedCounts[1]];

    const isCapture = chosen.capturedRow !== undefined && chosen.capturedCol !== undefined;
    if (isCapture) {
      board[chosen.capturedRow!][chosen.capturedCol!] = null;
      capturedCounts[seat as 0 | 1] += 1;
      events.push({
        gameId: 'checkers',
        type: 'capture',
        seat,
        row: chosen.capturedRow,
        col: chosen.capturedCol
      });
      cues.push({
        gameId: 'checkers',
        type: 'capture',
        sound: {
          id: 'checkers-capture',
          tones: [
            { freq: 460, endFreq: 240, durationMs: 120, wave: 'sine', gain: 0.12, filterHz: 1300 }
          ]
        }
      });
    } else {
      cues.push({
        gameId: 'checkers',
        type: 'move',
        sound: {
          id: 'checkers-move',
          tones: [{ freq: 310, endFreq: 390, durationMs: 75, wave: 'sine', gain: 0.08, filterHz: 1200 }]
        }
      });
    }

    if (promoted) {
      cues.push({
        gameId: 'checkers',
        type: 'king',
        banner: {
          text: { ru: 'ДАМКА!', en: 'KING!' },
          color: ACCENT,
          style: 'splash',
          tiltDeg: 5,
          durationMs: 880
        },
        sound: {
          id: 'checkers-king',
          tones: [
            { freq: 523, durationMs: 95, wave: 'triangle', gain: 0.14, filterHz: 2000 },
            { freq: 659, delayMs: 65, durationMs: 100, wave: 'triangle', gain: 0.14, filterHz: 2100 },
            { freq: 784, delayMs: 130, durationMs: 180, wave: 'sine', gain: 0.15, filterHz: 2300 }
          ]
        },
        haptic: { pattern: [24, 28, 24], reason: 'impact' }
      });
    }

    events.push({
      gameId: 'checkers',
      type: 'move',
      seat,
      row: chosen.toRow,
      col: chosen.toCol,
      payload: { fromRow: chosen.fromRow, fromCol: chosen.fromCol, promoted, isCapture }
    });

    let mustContinueFrom: { row: number; col: number } | null = null;
    if (isCapture) {
      const canContinueAfterPromo = state.variant === 'russian' || !promoted;
      if (canContinueAfterPromo) {
        const followUps = getCapturesForPiece(board, chosen.toRow, chosen.toCol, state.variant);
        if (followUps.length > 0) {
          mustContinueFrom = { row: chosen.toRow, col: chosen.toCol };
        }
      }
    }

    const quietMoves = isCapture || !piece.king ? 0 : state.quietMoves + 1;

    if (mustContinueFrom) {
      const nextState: CheckersState = {
        ...state,
        board,
        mustContinueFrom,
        quietMoves,
        capturedCounts,
        lastMove: {
          fromRow: chosen.fromRow,
          fromCol: chosen.fromCol,
          toRow: chosen.toRow,
          toCol: chosen.toCol
        }
      };
      cues.push({
        gameId: 'checkers',
        type: 'multiJump',
        banner: {
          text: { ru: 'ЕЩЁ ВЗЯТИЕ!', en: 'JUMP AGAIN!' },
          color: ACCENT,
          style: 'splash',
          tiltDeg: -4,
          durationMs: 840
        },
        sound: {
          id: 'checkers-multi',
          tones: [
            { freq: 440, endFreq: 660, durationMs: 90, wave: 'triangle', gain: 0.13, filterHz: 2000 }
          ]
        },
        haptic: { pattern: [18, 20], reason: 'impact' }
      });
      return {
        ok: true,
        state: nextState,
        roundCompleted: false,
        events,
        cues
      };
    }

    const nextTurn: 0 | 1 = state.turn === 0 ? 1 : 0;
    const roundCompleted = state.turnsInRound === 1;
    const nextTurnsInRound: 0 | 1 = roundCompleted ? 0 : 1;

    const interimState: CheckersState = {
      ...state,
      board,
      turn: nextTurn,
      mustContinueFrom: null,
      turnsInRound: nextTurnsInRound,
      quietMoves,
      capturedCounts,
      lastMove: {
        fromRow: chosen.fromRow,
        fromCol: chosen.fromCol,
        toRow: chosen.toRow,
        toCol: chosen.toCol
      }
    };

    const [p0, p1] = countPieces(board);
    const nextLegal = getCheckersLegalMoves(interimState);
    let outcome: GameOutcome | null = null;

    if (p0 === 0) {
      outcome = {
        winnerSeat: 1,
        reason: 'NO_PIECES',
        reasonText: { ru: 'Все шашки соперника сбиты', en: 'All opponent checkers captured' }
      };
    } else if (p1 === 0) {
      outcome = {
        winnerSeat: 0,
        reason: 'NO_PIECES',
        reasonText: { ru: 'Все шашки соперника сбиты', en: 'All opponent checkers captured' }
      };
    } else if (nextLegal.moves.length === 0) {
      outcome = {
        winnerSeat: seat,
        reason: 'NO_MOVES',
        reasonText: { ru: 'У соперника нет ходов', en: 'Opponent has no legal moves' }
      };
    } else if (quietMoves >= 40) {
      outcome = {
        winnerSeat: null,
        reason: 'QUIET_LIMIT',
        reasonText: { ru: 'Ничья (40 ходов без взятий)', en: 'Draw (40 quiet moves)' }
      };
    }

    const finalState: CheckersState = outcome ? { ...interimState, outcome } : interimState;

    return {
      ok: true,
      state: finalState,
      roundCompleted: outcome ? true : roundCompleted,
      outcome: outcome ?? undefined,
      events,
      cues
    };
  },

  getBoardItems(publicState: CheckersPublicState): BoardCellItem[] {
    const items: BoardCellItem[] = [];
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const piece = publicState.board[r][c];
        if (!piece) continue;
        items.push({
          row: r,
          col: c,
          gameId: 'checkers',
          accentColor: ACCENT,
          kind: piece.king ? 'king' : 'man',
          ownerSeat: piece.owner,
          label: piece.king ? '♛' : '●',
          lastTouchedSeq: piece.lastTouchedSeq,
          phantomSlot: 'center',
          variant: piece.king ? 'king' : 'man',
          tooltip: {
            ru: `Шашки: ${piece.owner === 0 ? 'И1' : 'И2'}${piece.king ? ' (дамка)' : ''}`,
            en: `Checkers: P${piece.owner + 1}${piece.king ? ' (king)' : ''}`
          }
        });
      }
    }
    return items;
  },

  getSummaryBadge(publicState: CheckersPublicState): LocalizedText {
    const [p0, p1] = countPieces(publicState.board);
    return { ru: `${p0}:${p1}`, en: `${p0}:${p1}` };
  },

  getTurnEntryCues(
    state: CheckersState,
    activeSeat: number,
    context?: { fromSwitch: boolean; prevState?: CheckersState }
  ): ModuleEffectCue[] {
    if (state.outcome || state.mustContinueFrom) return [];
    if (context && !context.fromSwitch && context.prevState?.turn === state.turn) return [];
    const legal = getCheckersLegalMoves(state);
    if (!legal.hasMandatoryCapture) return [];
    return [
      {
        gameId: 'checkers',
        type: 'mandatoryCapture',
        banner: {
          text: { ru: 'ОБЯЗАТЕЛЬНОЕ ВЗЯТИЕ!', en: 'MUST CAPTURE!' },
          color: '#df5f43',
          style: 'splash',
          tiltDeg: -5,
          durationMs: 920
        },
        sound: {
          id: 'checkers-must-capture',
          tones: [
            { freq: 520, endFreq: 390, durationMs: 80, wave: 'sawtooth', gain: 0.12, filterHz: 1500 },
            { freq: 640, delayMs: 65, durationMs: 120, wave: 'triangle', gain: 0.14, filterHz: 1900 }
          ]
        },
        haptic: { pattern: [22, 30, 22], reason: 'threat' },
        targetSeats: [activeSeat]
      }
    ];
  }
};
