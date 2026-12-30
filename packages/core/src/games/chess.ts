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

export type ChessPieceType = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K';
export type ChessVariant = 'standard' | 'chess960' | 'kingOfTheHill';

export interface ChessPiece {
  type: ChessPieceType;
  owner: 0 | 1;
}

export interface ChessMove {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  capture?: boolean;
  enPassant?: boolean;
  castle?: 'K' | 'Q';
  promotionRequired?: boolean;
}

export interface ChessAction {
  type: 'move';
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  promotion?: 'Q' | 'R' | 'B' | 'N';
}

export interface ChessLastMove {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  capture: boolean;
  castle?: 'K' | 'Q';
  promoted?: ChessPieceType;
}

export interface ChessState {
  variant: ChessVariant;
  board: (ChessPiece | null)[][];
  turn: 0 | 1;
  turnsInRound: 0 | 1;
  /** Initial rook columns per seat: [kingSideRookCol | null, queenSideRookCol | null]. */
  castlingRookCols: [[number | null, number | null], [number | null, number | null]];
  enPassantTarget: { row: number; col: number } | null;
  halfmoveClock: number;
  positionCounts: Record<string, number>;
  capturedBy: [ChessPieceType[], ChessPieceType[]];
  inCheckSeat: 0 | 1 | null;
  lastMove: ChessLastMove | null;
  lastTouchedSeq: number;
  outcome: GameOutcome | null;
}

export interface ChessPublicState extends Omit<ChessState, 'positionCounts'> {
  legalMoves: ChessMove[];
}

const SIZE = 8;
const ACCENT = '#df5f43';

const HILL_SQUARES: readonly [number, number][] = [
  [3, 3],
  [3, 4],
  [4, 3],
  [4, 4]
];

const KNIGHT_DIRS: readonly [number, number][] = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1]
];
const KING_DIRS: readonly [number, number][] = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1]
];
const BISHOP_DIRS: readonly [number, number][] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS: readonly [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

const PIECE_NAME_RU: Record<ChessPieceType, string> = {
  P: 'Пешка', N: 'Конь', B: 'Слон', R: 'Ладья', Q: 'Ферзь', K: 'Король'
};
const PIECE_NAME_EN: Record<ChessPieceType, string> = {
  P: 'Pawn', N: 'Knight', B: 'Bishop', R: 'Rook', Q: 'Queen', K: 'King'
};

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

function cloneBoard(board: (ChessPiece | null)[][]): (ChessPiece | null)[][] {
  return board.map((row) => row.map((p) => (p ? { ...p } : null)));
}

function backRowFor960(rng: Rng): ChessPieceType[] {
  const row: (ChessPieceType | null)[] = Array(8).fill(null);
  const lightCols = [1, 3, 5, 7];
  const darkCols = [0, 2, 4, 6];
  row[lightCols[rng.int(lightCols.length)]] = 'B';
  row[darkCols[rng.int(darkCols.length)]] = 'B';

  const empty = () => row.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
  const qOpts = empty();
  row[qOpts[rng.int(qOpts.length)]] = 'Q';

  const n1Opts = empty();
  row[n1Opts[rng.int(n1Opts.length)]] = 'N';
  const n2Opts = empty();
  row[n2Opts[rng.int(n2Opts.length)]] = 'N';

  // Remaining 3 empty files: R, K, R strictly in order
  const rem = empty();
  row[rem[0]] = 'R';
  row[rem[1]] = 'K';
  row[rem[2]] = 'R';
  return row as ChessPieceType[];
}

function findKing(board: (ChessPiece | null)[][], seat: 0 | 1): { row: number; col: number } | null {
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const p = board[r][c];
      if (p && p.owner === seat && p.type === 'K') return { row: r, col: c };
    }
  }
  return null;
}

function isSquareAttacked(
  board: (ChessPiece | null)[][],
  targetRow: number,
  targetCol: number,
  bySeat: 0 | 1
): boolean {
  const pawnFromRow = bySeat === 0 ? targetRow + 1 : targetRow - 1;
  if (inBounds(pawnFromRow, targetCol - 1)) {
    const p = board[pawnFromRow][targetCol - 1];
    if (p && p.owner === bySeat && p.type === 'P') return true;
  }
  if (inBounds(pawnFromRow, targetCol + 1)) {
    const p = board[pawnFromRow][targetCol + 1];
    if (p && p.owner === bySeat && p.type === 'P') return true;
  }

  for (const [dr, dc] of KNIGHT_DIRS) {
    const r = targetRow + dr;
    const c = targetCol + dc;
    if (inBounds(r, c)) {
      const p = board[r][c];
      if (p && p.owner === bySeat && p.type === 'N') return true;
    }
  }

  for (const [dr, dc] of KING_DIRS) {
    const r = targetRow + dr;
    const c = targetCol + dc;
    if (inBounds(r, c)) {
      const p = board[r][c];
      if (p && p.owner === bySeat && p.type === 'K') return true;
    }
  }

  for (const [dr, dc] of BISHOP_DIRS) {
    let r = targetRow + dr;
    let c = targetCol + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.owner === bySeat && (p.type === 'B' || p.type === 'Q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  for (const [dr, dc] of ROOK_DIRS) {
    let r = targetRow + dr;
    let c = targetCol + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.owner === bySeat && (p.type === 'R' || p.type === 'Q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  return false;
}

export function isInCheck(board: (ChessPiece | null)[][], seat: 0 | 1): boolean {
  const king = findKing(board, seat);
  if (!king) return false;
  return isSquareAttacked(board, king.row, king.col, seat === 0 ? 1 : 0);
}

function boardPositionKey(
  board: (ChessPiece | null)[][],
  turn: 0 | 1,
  castling: [[number | null, number | null], [number | null, number | null]],
  ep: { row: number; col: number } | null
): string {
  const rows = board
    .map((r) => r.map((p) => (p ? `${p.owner}${p.type}` : '.')).join(''))
    .join('/');
  const cr = `${castling[0][0] ?? '-'}${castling[0][1] ?? '-'}${castling[1][0] ?? '-'}${castling[1][1] ?? '-'}`;
  const epStr = ep ? `${ep.row},${ep.col}` : '-';
  return `${rows}|${turn}|${cr}|${epStr}`;
}

function isInsufficientMaterial(board: (ChessPiece | null)[][]): boolean {
  const pieces: { type: ChessPieceType; owner: 0 | 1; color: number }[] = [];
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const p = board[r][c];
      if (p && p.type !== 'K') {
        pieces.push({ type: p.type, owner: p.owner, color: (r + c) % 2 });
      }
    }
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].type === 'B' || pieces[0].type === 'N')) return true;
  if (
    pieces.length === 2 &&
    pieces[0].type === 'B' &&
    pieces[1].type === 'B' &&
    pieces[0].owner !== pieces[1].owner &&
    pieces[0].color === pieces[1].color
  ) {
    return true;
  }
  return false;
}

function applyMoveToBoard(
  board: (ChessPiece | null)[][],
  move: ChessMove,
  castlingRookCols: [[number | null, number | null], [number | null, number | null]],
  promotion: 'Q' | 'R' | 'B' | 'N' = 'Q'
): (ChessPiece | null)[][] {
  const next = cloneBoard(board);
  const moving = next[move.fromRow][move.fromCol];
  if (!moving) return next;

  if (move.castle) {
    const homeRow = moving.owner === 0 ? 7 : 0;
    const rookCol =
      move.castle === 'K'
        ? castlingRookCols[moving.owner][0]
        : castlingRookCols[moving.owner][1];
    const destKingCol = move.castle === 'K' ? 6 : 2;
    const destRookCol = move.castle === 'K' ? 5 : 3;

    next[move.fromRow][move.fromCol] = null;
    if (rookCol !== null) next[homeRow][rookCol] = null;
    next[homeRow][destKingCol] = { ...moving };
    next[homeRow][destRookCol] = { type: 'R', owner: moving.owner };
    return next;
  }

  next[move.fromRow][move.fromCol] = null;
  if (move.enPassant) {
    const capRow = moving.owner === 0 ? move.toRow + 1 : move.toRow - 1;
    next[capRow][move.toCol] = null;
  }

  if (moving.type === 'P' && (move.toRow === 0 || move.toRow === 7)) {
    next[move.toRow][move.toCol] = { type: promotion, owner: moving.owner };
  } else {
    next[move.toRow][move.toCol] = moving;
  }
  return next;
}

function canCastleSide(
  board: (ChessPiece | null)[][],
  seat: 0 | 1,
  side: 'K' | 'Q',
  rookCol: number | null
): ChessMove | null {
  if (rookCol === null) return null;
  const homeRow = seat === 0 ? 7 : 0;
  const opp: 0 | 1 = seat === 0 ? 1 : 0;
  const king = findKing(board, seat);
  if (!king || king.row !== homeRow) return null;
  const rook = board[homeRow][rookCol];
  if (!rook || rook.owner !== seat || rook.type !== 'R') return null;

  const destKingCol = side === 'K' ? 6 : 2;
  const destRookCol = side === 'K' ? 5 : 3;

  const minK = Math.min(king.col, destKingCol);
  const maxK = Math.max(king.col, destKingCol);
  const minR = Math.min(rookCol, destRookCol);
  const maxR = Math.max(rookCol, destRookCol);
  const minAll = Math.min(minK, minR);
  const maxAll = Math.max(maxK, maxR);

  for (let c = minAll; c <= maxAll; c += 1) {
    if (c === king.col || c === rookCol) continue;
    if (board[homeRow][c] !== null) return null;
  }

  for (let c = minK; c <= maxK; c += 1) {
    if (isSquareAttacked(board, homeRow, c, opp)) return null;
  }

  return {
    fromRow: homeRow,
    fromCol: king.col,
    toRow: homeRow,
    toCol: destKingCol,
    castle: side
  };
}

export function getChessLegalMoves(state: ChessState): ChessMove[] {
  const { board, turn, enPassantTarget, castlingRookCols } = state;
  const opp: 0 | 1 = turn === 0 ? 1 : 0;
  const candidates: ChessMove[] = [];

  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) {
      const p = board[r][c];
      if (!p || p.owner !== turn) continue;

      if (p.type === 'P') {
        const dir = turn === 0 ? -1 : 1;
        const startRow = turn === 0 ? 6 : 1;
        const promoRow = turn === 0 ? 0 : 7;
        const r1 = r + dir;
        if (inBounds(r1, c) && board[r1][c] === null) {
          candidates.push({
            fromRow: r,
            fromCol: c,
            toRow: r1,
            toCol: c,
            promotionRequired: r1 === promoRow
          });
          const r2 = r + dir * 2;
          if (r === startRow && inBounds(r2, c) && board[r2][c] === null) {
            candidates.push({ fromRow: r, fromCol: c, toRow: r2, toCol: c });
          }
        }
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (!inBounds(r1, nc)) continue;
          const target = board[r1][nc];
          if (target && target.owner === opp) {
            candidates.push({
              fromRow: r,
              fromCol: c,
              toRow: r1,
              toCol: nc,
              capture: true,
              promotionRequired: r1 === promoRow
            });
          } else if (
            enPassantTarget &&
            enPassantTarget.row === r1 &&
            enPassantTarget.col === nc
          ) {
            candidates.push({
              fromRow: r,
              fromCol: c,
              toRow: r1,
              toCol: nc,
              capture: true,
              enPassant: true
            });
          }
        }
      } else if (p.type === 'N') {
        for (const [dr, dc] of KNIGHT_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const t = board[nr][nc];
          if (!t || t.owner === opp) {
            candidates.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, capture: Boolean(t) });
          }
        }
      } else if (p.type === 'B' || p.type === 'R' || p.type === 'Q') {
        const dirs =
          p.type === 'B' ? BISHOP_DIRS : p.type === 'R' ? ROOK_DIRS : [...BISHOP_DIRS, ...ROOK_DIRS];
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            const t = board[nr][nc];
            if (!t) {
              candidates.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc });
            } else {
              if (t.owner === opp) {
                candidates.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, capture: true });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (p.type === 'K') {
        for (const [dr, dc] of KING_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const t = board[nr][nc];
          if (!t || t.owner === opp) {
            candidates.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, capture: Boolean(t) });
          }
        }
      }
    }
  }

  const ks = canCastleSide(board, turn, 'K', castlingRookCols[turn][0]);
  if (ks) candidates.push(ks);
  const qs = canCastleSide(board, turn, 'Q', castlingRookCols[turn][1]);
  if (qs) candidates.push(qs);

  return candidates.filter((mv) => {
    const target = board[mv.toRow][mv.toCol];
    if (target && target.type === 'K') return false;
    const nextBoard = applyMoveToBoard(board, mv, castlingRookCols, 'Q');
    return !isInCheck(nextBoard, turn);
  });
}

function createInitialBoard(
  variant: ChessVariant,
  rng: Rng
): { board: (ChessPiece | null)[][]; castlingRookCols: [[number | null, number | null], [number | null, number | null]] } {
  const back: ChessPieceType[] =
    variant === 'chess960'
      ? backRowFor960(rng)
      : ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

  const board: (ChessPiece | null)[][] = Array.from({ length: SIZE }, () =>
    Array<ChessPiece | null>(SIZE).fill(null)
  );
  for (let c = 0; c < SIZE; c += 1) {
    board[0][c] = { type: back[c], owner: 1 };
    board[1][c] = { type: 'P', owner: 1 };
    board[6][c] = { type: 'P', owner: 0 };
    board[7][c] = { type: back[c], owner: 0 };
  }
  const rookCols = back
    .map((t, i) => (t === 'R' ? i : -1))
    .filter((i) => i >= 0);
  const qsRook = rookCols[0] ?? null;
  const ksRook = rookCols[1] ?? null;

  return {
    board,
    castlingRookCols: [
      [ksRook, qsRook],
      [ksRook, qsRook]
    ]
  };
}

export const chessModule: GameModule<ChessState, ChessPublicState> = {
  id: 'chess',
  name: { ru: 'Шахматы', en: 'Chess' },
  description: {
    ru: 'Классические шахматы, Фишер 960 или Царь горы',
    en: 'Classic chess, Chess960, or King of the Hill'
  },
  rules: [
    {
      ru: 'Стандартные ходы фигур, рокировка, взятие на проходе и превращение пешек. За раунд ходят оба игрока.',
      en: 'Standard piece moves, castling, en passant, and pawn promotion. Both players move each round.'
    },
    {
      ru: 'Пат или троекратное повторение позиции дают ничью.',
      en: 'Stalemate or threefold repetition ends in a draw.'
    }
  ],
  modeRules: {
    variant: {
      standard: [
        {
          ru: 'Классическая расстановка фигур. Победа присуждается за мат.',
          en: 'Standard starting setup. Deliver checkmate to win.'
        }
      ],
      chess960: [
        {
          ru: 'Фишер 960: фигуры задней линии расставлены случайно и зеркально; рокировка выполняется по правилам 960. Победа — мат.',
          en: 'Chess960: back-rank pieces start randomly mirrored with 960 castling rules. Deliver checkmate to win.'
        }
      ],
      kingOfTheHill: [
        {
          ru: 'Царь горы: победа присуждается за мат или за вывод своего короля на одну из 4 центральных клеток.',
          en: 'King of the Hill: win by checkmate or by moving your king onto any of the 4 center squares.'
        }
      ]
    }
  },
  icon: 'chess',
  accentColor: ACCENT,
  minPlayers: 2,
  maxPlayers: 2,
  estimatedRounds: 24,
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
      label: { ru: 'Режим', en: 'Mode' },
      defaultValue: 'standard',
      options: [
        {
          value: 'standard',
          label: { ru: 'Классика', en: 'Classic' },
          description: {
            ru: 'Стандартная расстановка, рокировка и взятие на проходе',
            en: 'Standard setup with castling and en passant'
          }
        },
        {
          value: 'chess960',
          label: { ru: 'Фишер 960', en: 'Chess960' },
          description: {
            ru: 'Фигуры на задней линии перемешаны случайно и зеркально',
            en: 'Back-rank pieces are randomly mirrored'
          }
        },
        {
          value: 'kingOfTheHill',
          label: { ru: 'Царь горы', en: 'King of the Hill' },
          description: {
            ru: 'Победа матом или королём на одной из 4 центральных клеток',
            en: 'Win by checkmate or reaching the 4 center squares'
          }
        }
      ]
    }
  ],
  switchCue: {
    sound: {
      id: 'chess-switch',
      tones: [
        { freq: 392, durationMs: 90, wave: 'sine', gain: 0.08, filterHz: 1500 },
        { freq: 523, delayMs: 75, durationMs: 120, wave: 'triangle', gain: 0.08, filterHz: 1700 }
      ]
    },
    haptic: { pattern: [22], reason: 'switch' }
  },

  createInitialState(ctx: GameCreateContext): ChessState {
    const variant = (ctx.settings.variant as ChessVariant) ?? 'standard';
    const { board, castlingRookCols } = createInitialBoard(variant, ctx.rng);
    const key = boardPositionKey(board, 0, castlingRookCols, null);
    return {
      variant,
      board,
      turn: 0,
      turnsInRound: 0,
      castlingRookCols,
      enPassantTarget: null,
      halfmoveClock: 0,
      positionCounts: { [key]: 1 },
      capturedBy: [[], []],
      inCheckSeat: null,
      lastMove: null,
      lastTouchedSeq: ctx.actionSeq,
      outcome: null
    };
  },

  projectState(state: ChessState): ChessPublicState {
    const { positionCounts: _omit, ...rest } = state;
    return {
      ...rest,
      legalMoves: state.outcome ? [] : getChessLegalMoves(state)
    };
  },

  getExpectedSeat(state: ChessState): number {
    return state.turn;
  },

  applyAction(
    state: ChessState,
    seat: number,
    rawAction: unknown,
    ctx: GameActionContext
  ): GameActionResult<ChessState> {
    if (state.outcome) return { ok: false, error: 'GAME_FINISHED' };
    if (seat !== state.turn) return { ok: false, error: 'NOT_YOUR_TURN' };
    const action = rawAction as ChessAction;
    if (!action || action.type !== 'move') return { ok: false, error: 'INVALID_ACTION' };

    const legal = getChessLegalMoves(state);
    const move = legal.find(
      (m) =>
        m.fromRow === action.fromRow &&
        m.fromCol === action.fromCol &&
        m.toRow === action.toRow &&
        m.toCol === action.toCol
    );
    if (!move) return { ok: false, error: 'ILLEGAL_MOVE' };

    const moving = state.board[move.fromRow][move.fromCol]!;
    const allowedPromo: ('Q' | 'R' | 'B' | 'N')[] = ['Q', 'R', 'B', 'N'];
    const promotion =
      move.promotionRequired && action.promotion && allowedPromo.includes(action.promotion)
        ? action.promotion
        : move.promotionRequired
          ? 'Q'
          : undefined;

    const nextBoard = applyMoveToBoard(state.board, move, state.castlingRookCols, promotion);

    const capturedBy: [ChessPieceType[], ChessPieceType[]] = [
      [...state.capturedBy[0]],
      [...state.capturedBy[1]]
    ];
    let didCapture = false;
    if (move.enPassant) {
      didCapture = true;
      capturedBy[seat as 0 | 1].push('P');
    } else if (!move.castle && state.board[move.toRow][move.toCol]) {
      didCapture = true;
      capturedBy[seat as 0 | 1].push(state.board[move.toRow][move.toCol]!.type);
    }

    const castlingRookCols: [[number | null, number | null], [number | null, number | null]] = [
      [...state.castlingRookCols[0]],
      [...state.castlingRookCols[1]]
    ];
    const homeRow = seat === 0 ? 7 : 0;
    const opp: 0 | 1 = seat === 0 ? 1 : 0;
    const oppHomeRow = opp === 0 ? 7 : 0;

    if (moving.type === 'K') {
      castlingRookCols[seat as 0 | 1] = [null, null];
    } else if (moving.type === 'R' && move.fromRow === homeRow) {
      if (castlingRookCols[seat as 0 | 1][0] === move.fromCol) castlingRookCols[seat as 0 | 1][0] = null;
      if (castlingRookCols[seat as 0 | 1][1] === move.fromCol) castlingRookCols[seat as 0 | 1][1] = null;
    }
    if (!move.castle && move.toRow === oppHomeRow) {
      if (castlingRookCols[opp][0] === move.toCol) castlingRookCols[opp][0] = null;
      if (castlingRookCols[opp][1] === move.toCol) castlingRookCols[opp][1] = null;
    }

    let enPassantTarget: { row: number; col: number } | null = null;
    if (moving.type === 'P' && Math.abs(move.toRow - move.fromRow) === 2) {
      enPassantTarget = { row: (move.fromRow + move.toRow) / 2, col: move.fromCol };
    }

    const halfmoveClock = moving.type === 'P' || didCapture ? 0 : state.halfmoveClock + 1;
    const posKey = boardPositionKey(nextBoard, opp, castlingRookCols, enPassantTarget);
    const positionCounts = {
      ...state.positionCounts,
      [posKey]: (state.positionCounts[posKey] ?? 0) + 1
    };

    const oppInCheck = isInCheck(nextBoard, opp);
    const events: GameEvent[] = [
      {
        gameId: 'chess',
        type: didCapture ? 'capture' : move.castle ? 'castle' : 'move',
        seat,
        row: move.toRow,
        col: move.toCol
      }
    ];
    const cues: ModuleEffectCue[] = [
      {
        gameId: 'chess',
        type: didCapture ? 'capture' : 'move',
        sound: didCapture
          ? {
              id: 'chess-capture',
              tones: [
                { freq: 360, endFreq: 195, durationMs: 95, wave: 'triangle', gain: 0.14, filterHz: 1400 }
              ]
            }
          : {
              id: 'chess-move',
              tones: [
                { freq: 520, endFreq: 420, durationMs: 65, wave: 'sine', gain: 0.09, filterHz: 1500 }
              ]
            }
      }
    ];

    if (move.castle) {
      cues.push({
        gameId: 'chess',
        type: 'castle',
        banner: {
          text: { ru: 'РОКИРОВКА!', en: 'CASTLE!' },
          color: ACCENT,
          style: 'splash',
          tiltDeg: 4,
          durationMs: 880
        },
        sound: {
          id: 'chess-castle',
          tones: [
            { freq: 420, durationMs: 65, wave: 'triangle', gain: 0.12, filterHz: 1800 },
            { freq: 560, delayMs: 60, durationMs: 95, wave: 'sine', gain: 0.13, filterHz: 2000 }
          ]
        },
        haptic: { pattern: [18, 22], reason: 'impact' }
      });
    } else if (promotion) {
      cues.push({
        gameId: 'chess',
        type: 'promotion',
        banner: {
          text: { ru: 'ПРЕВРАЩЕНИЕ!', en: 'PROMOTION!' },
          color: ACCENT,
          style: 'splash',
          tiltDeg: 5,
          durationMs: 920
        },
        sound: {
          id: 'chess-promo',
          tones: [
            { freq: 523, durationMs: 75, wave: 'triangle', gain: 0.13, filterHz: 1900 },
            { freq: 659, delayMs: 60, durationMs: 80, wave: 'triangle', gain: 0.14, filterHz: 2100 },
            { freq: 880, delayMs: 120, durationMs: 160, wave: 'sine', gain: 0.15, filterHz: 2300 }
          ]
        },
        haptic: { pattern: [22, 26, 22], reason: 'impact' }
      });
    }

    const nextState: ChessState = {
      ...state,
      board: nextBoard,
      turn: opp,
      turnsInRound: state.turnsInRound === 1 ? 0 : 1,
      castlingRookCols,
      enPassantTarget,
      halfmoveClock,
      positionCounts,
      capturedBy,
      inCheckSeat: oppInCheck ? opp : null,
      lastMove: {
        fromRow: move.fromRow,
        fromCol: move.fromCol,
        toRow: move.toRow,
        toCol: move.toCol,
        capture: didCapture,
        castle: move.castle,
        promoted: promotion
      },
      lastTouchedSeq: ctx.actionSeq,
      outcome: null
    };

    const onHill =
      state.variant === 'kingOfTheHill' &&
      moving.type === 'K' &&
      HILL_SQUARES.some(([hr, hc]) => hr === move.toRow && hc === move.toCol);

    if (onHill) {
      nextState.outcome = {
        winnerSeat: seat,
        reason: 'KING_OF_THE_HILL',
        reasonText: {
          ru: `И${seat + 1} захватил центр!`,
          en: `P${seat + 1} reached the hill!`
        }
      };
    } else {
      const oppLegal = getChessLegalMoves(nextState);
      if (oppLegal.length === 0) {
        if (oppInCheck) {
          nextState.outcome = {
            winnerSeat: seat,
            reason: 'CHECKMATE',
            reasonText: {
              ru: `Мат! Победил И${seat + 1}`,
              en: `Checkmate! P${seat + 1} wins`
            }
          };
          cues.push({
            gameId: 'chess',
            type: 'checkmate',
            banner: {
              text: { ru: 'МАТ!', en: 'CHECKMATE!' },
              color: ACCENT,
              style: 'splash',
              tiltDeg: -6,
              shake: true,
              durationMs: 1300
            },
            sound: {
              id: 'chess-checkmate',
              tones: [
                { freq: 520, durationMs: 95, wave: 'sawtooth', gain: 0.14, filterHz: 1500 },
                { freq: 390, delayMs: 90, durationMs: 120, wave: 'triangle', gain: 0.16, filterHz: 1300 },
                { freq: 260, delayMs: 190, durationMs: 260, wave: 'triangle', gain: 0.18, filterHz: 1100 }
              ]
            },
            haptic: { pattern: [35, 45, 55], reason: 'impact' }
          });
        } else {
          nextState.outcome = {
            winnerSeat: null,
            reason: 'STALEMATE',
            reasonText: { ru: 'Пат — ничья', en: 'Stalemate — draw' }
          };
        }
      } else if (isInsufficientMaterial(nextBoard)) {
        nextState.outcome = {
          winnerSeat: null,
          reason: 'INSUFFICIENT_MATERIAL',
          reasonText: { ru: 'Недостаточно фигур', en: 'Insufficient material' }
        };
      } else if (halfmoveClock >= 100) {
        nextState.outcome = {
          winnerSeat: null,
          reason: 'FIFTY_MOVE',
          reasonText: { ru: 'Правило 50 ходов', en: '50-move rule' }
        };
      } else if (positionCounts[posKey] >= 3) {
        nextState.outcome = {
          winnerSeat: null,
          reason: 'THREEFOLD',
          reasonText: { ru: 'Троекратное повторение', en: 'Threefold repetition' }
        };
      }
    }

    const roundCompleted = Boolean(nextState.outcome) || state.turnsInRound === 1;
    nextState.turnsInRound = roundCompleted ? 0 : 1;

    return {
      ok: true,
      state: nextState,
      roundCompleted,
      outcome: nextState.outcome ?? undefined,
      events,
      cues
    };
  },

  getBoardItems(publicState: ChessPublicState): BoardCellItem[] {
    const items: BoardCellItem[] = [];
    for (let r = 0; r < SIZE; r += 1) {
      for (let c = 0; c < SIZE; c += 1) {
        const p = publicState.board[r][c];
        if (!p) continue;
        items.push({
          row: r,
          col: c,
          gameId: 'chess',
          accentColor: ACCENT,
          kind: p.type,
          ownerSeat: p.owner,
          lastTouchedSeq: publicState.lastTouchedSeq,
          phantomSlot: 'bottomRight',
          tooltip: {
            ru: `Шахматы: ${PIECE_NAME_RU[p.type]} (И${p.owner + 1})`,
            en: `Chess: ${PIECE_NAME_EN[p.type]} (P${p.owner + 1})`
          }
        });
      }
    }
    return items;
  },

  getSummaryBadge(publicState: ChessPublicState): LocalizedText | null {
    if (publicState.inCheckSeat !== null) {
      return { ru: 'Шах', en: 'Check' };
    }
    return null;
  },

  getTurnEntryCues(state: ChessState, activeSeat: number): ModuleEffectCue[] {
    if (state.outcome || !isInCheck(state.board, activeSeat as 0 | 1)) return [];
    return [
      {
        gameId: 'chess',
        type: 'check',
        banner: {
          text: { ru: 'ШАХ!', en: 'CHECK!' },
          color: ACCENT,
          style: 'splash',
          tiltDeg: -6,
          shake: true,
          durationMs: 950
        },
        sound: {
          id: 'chess-check',
          tones: [
            { freq: 640, endFreq: 520, durationMs: 85, wave: 'sawtooth', gain: 0.13, filterHz: 1650 },
            { freq: 820, delayMs: 65, durationMs: 140, wave: 'triangle', gain: 0.15, filterHz: 2100 }
          ]
        },
        haptic: { pattern: [28, 35, 28], reason: 'threat' },
        targetSeats: [activeSeat]
      }
    ];
  }
};
