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

export type GoCaptureGoal = 'standard' | 'atari5';

export type GoAction =
  | { type: 'place'; row: number; col: number }
  | { type: 'pass' };

export interface GoState {
  size: number;
  board: (0 | 1 | null)[][];
  turn: 0 | 1;
  turnsInRound: 0 | 1;
  captures: [number, number];
  consecutivePasses: number;
  koPoint: { row: number; col: number } | null;
  lastMove: { type: 'place'; row: number; col: number } | { type: 'pass' } | null;
  lastCaptured: { row: number; col: number }[];
  captureGoal: GoCaptureGoal;
  komi: number;
  lastTouchedSeq: number;
  outcome: GameOutcome | null;
}

export interface GoPublicState extends GoState {}

const GO_SIZE = 9;
const ACCENT = '#269486';
const ORTH_DIRS: readonly [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

function inBounds(r: number, c: number, size: number): boolean {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < size && c >= 0 && c < size;
}

function cloneBoard(board: (0 | 1 | null)[][]): (0 | 1 | null)[][] {
  return board.map((r) => [...r]);
}

function getGroupAndLiberties(
  board: (0 | 1 | null)[][],
  startRow: number,
  startCol: number
): { stones: { row: number; col: number }[]; liberties: Set<string> } {
  const size = board.length;
  const color = board[startRow][startCol];
  if (color === null) return { stones: [], liberties: new Set() };

  const visited = new Set<string>([`${startRow},${startCol}`]);
  const queue: { row: number; col: number }[] = [{ row: startRow, col: startCol }];
  const stones: { row: number; col: number }[] = [];
  const liberties = new Set<string>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    stones.push(cur);
    for (const [dr, dc] of ORTH_DIRS) {
      const nr = cur.row + dr;
      const nc = cur.col + dc;
      if (!inBounds(nr, nc, size)) continue;
      const key = `${nr},${nc}`;
      const cell = board[nr][nc];
      if (cell === null) {
        liberties.add(key);
      } else if (cell === color && !visited.has(key)) {
        visited.add(key);
        queue.push({ row: nr, col: nc });
      }
    }
  }
  return { stones, liberties };
}

function computeChineseScore(
  board: (0 | 1 | null)[][],
  komi: number
): { p0: number; p1: number } {
  const size = board.length;
  let p0 = 0;
  let p1 = komi;
  const visited = new Set<string>();

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const cell = board[r][c];
      if (cell === 0) {
        p0 += 1;
        continue;
      }
      if (cell === 1) {
        p1 += 1;
        continue;
      }
      const startKey = `${r},${c}`;
      if (visited.has(startKey)) continue;

      const region: { row: number; col: number }[] = [];
      const borders = new Set<0 | 1>();
      const queue: { row: number; col: number }[] = [{ row: r, col: c }];
      visited.add(startKey);

      while (queue.length > 0) {
        const cur = queue.shift()!;
        region.push(cur);
        for (const [dr, dc] of ORTH_DIRS) {
          const nr = cur.row + dr;
          const nc = cur.col + dc;
          if (!inBounds(nr, nc, size)) continue;
          const v = board[nr][nc];
          if (v === null) {
            const k = `${nr},${nc}`;
            if (!visited.has(k)) {
              visited.add(k);
              queue.push({ row: nr, col: nc });
            }
          } else {
            borders.add(v);
          }
        }
      }

      if (borders.size === 1) {
        if (borders.has(0)) p0 += region.length;
        else p1 += region.length;
      }
    }
  }

  return { p0, p1 };
}

export const goModule: GameModule<GoState, GoPublicState> = {
  id: 'go',
  name: { ru: 'Го 9×9', en: 'Go 9×9' },
  description: {
    ru: 'Захват камней и территории на пересечениях 9×9',
    en: 'Stone capture and territory on 9×9 intersections'
  },
  rules: [
    {
      ru: 'Ставьте камни на пересечения. Группа без свободных соседей (дыханий) снимается с доски.',
      en: 'Place stones on intersections. Any group left with zero liberties is captured.'
    },
    {
      ru: 'Самоубийство и мгновенный повтор позиции (ко) запрещены. За раунд ходят оба игрока.',
      en: 'Suicide moves and immediate ko repetitions are illegal. Both players move each round.'
    }
  ],
  getRules(settings: Record<string, unknown>): readonly LocalizedText[] {
    const out: LocalizedText[] = [...(goModule.rules ?? [])];
    if (settings.captureGoal === 'atari5') {
      out.push({
        ru: 'Атари-Го: побеждает тот, кто первым захватит 5 камней соперника (при двух пасах подряд — у кого больше захватов).',
        en: 'Atari Go: first player to capture 5 opponent stones wins (or most captures after two consecutive passes).'
      });
    } else {
      const komi = String(settings.komi ?? '5.5');
      out.push({
        ru: `После двух пасов подряд считаются камни и окружённая территория; второй игрок получает коми +${komi}.`,
        en: `After two consecutive passes, stones and surrounded territory are scored; the second player gets +${komi} komi.`
      });
    }
    return out;
  },
  icon: 'go',
  accentColor: ACCENT,
  minPlayers: 2,
  maxPlayers: 2,
  estimatedRounds: 20,
  surfaceRequirement: {
    kind: 'intersections',
    rows: GO_SIZE,
    cols: GO_SIZE
  },
  settingsSchema: [
    {
      key: 'captureGoal',
      type: 'select',
      label: { ru: 'Режим', en: 'Mode' },
      defaultValue: 'standard',
      options: [
        {
          value: 'standard',
          label: { ru: 'Классика', en: 'Territory' },
          description: {
            ru: 'Подсчёт камней и территории после двух пасов подряд',
            en: 'Score stones and territory after two consecutive passes'
          }
        },
        {
          value: 'atari5',
          label: { ru: 'Атари-Го', en: 'Atari Go' },
          description: {
            ru: 'Побеждает тот, кто первым захватит 5 камней соперника',
            en: 'First player to capture 5 opponent stones wins'
          }
        }
      ]
    },
    {
      key: 'komi',
      type: 'select',
      label: { ru: 'Коми', en: 'Komi' },
      defaultValue: '5.5',
      options: [
        {
          value: '5.5',
          label: { ru: '5.5', en: '5.5' },
          description: {
            ru: 'Стандартная компенсация белым за второй ход на 9×9',
            en: 'Standard bonus for second player on 9×9'
          }
        },
        {
          value: '6.5',
          label: { ru: '6.5', en: '6.5' },
          description: {
            ru: 'Усиленная компенсация белым',
            en: 'Slightly larger bonus for second player'
          }
        },
        {
          value: '0.5',
          label: { ru: '0.5', en: '0.5' },
          description: {
            ru: 'Только против ничьей, почти без форы',
            en: 'Tie-breaker only, virtually no bonus'
          }
        }
      ]
    }
  ],
  switchCue: {
    sound: {
      id: 'go-switch',
      tones: [
        { freq: 440, endFreq: 380, durationMs: 70, wave: 'sine', gain: 0.08, filterHz: 1500 },
        { freq: 587, delayMs: 65, durationMs: 110, wave: 'sine', gain: 0.07, filterHz: 1700 }
      ]
    },
    haptic: { pattern: [20], reason: 'switch' }
  },

  createInitialState(ctx: GameCreateContext): GoState {
    const captureGoal = (ctx.settings.captureGoal as GoCaptureGoal) ?? 'standard';
    const komiRaw = Number(ctx.settings.komi ?? 5.5);
    const komi = Number.isFinite(komiRaw) ? komiRaw : 5.5;
    return {
      size: GO_SIZE,
      board: Array.from({ length: GO_SIZE }, () =>
        Array<0 | 1 | null>(GO_SIZE).fill(null)
      ),
      turn: 0,
      turnsInRound: 0,
      captures: [0, 0],
      consecutivePasses: 0,
      koPoint: null,
      lastMove: null,
      lastCaptured: [],
      captureGoal,
      komi,
      lastTouchedSeq: ctx.actionSeq,
      outcome: null
    };
  },

  projectState(state: GoState): GoPublicState {
    return {
      ...state,
      board: cloneBoard(state.board),
      captures: [state.captures[0], state.captures[1]],
      lastCaptured: [...state.lastCaptured]
    };
  },

  getExpectedSeat(state: GoState): number {
    return state.turn;
  },

  applyAction(
    state: GoState,
    seat: number,
    rawAction: unknown,
    ctx: GameActionContext
  ): GameActionResult<GoState> {
    if (state.outcome) return { ok: false, error: 'GAME_FINISHED' };
    if (seat !== state.turn) return { ok: false, error: 'NOT_YOUR_TURN' };
    const action = rawAction as GoAction;
    if (!action) return { ok: false, error: 'INVALID_ACTION' };

    const opp: 0 | 1 = seat === 0 ? 1 : 0;

    if (action.type === 'pass') {
      const nextPasses = state.consecutivePasses + 1;
      const cues: ModuleEffectCue[] = [
        {
          gameId: 'go',
          type: 'pass',
          sound: {
            id: 'go-pass',
            tones: [{ freq: 330, endFreq: 260, durationMs: 90, wave: 'sine', gain: 0.07, filterHz: 1100 }]
          }
        }
      ];
      let outcome: GameOutcome | undefined;
      if (nextPasses >= 2) {
        if (state.captureGoal === 'atari5') {
          const c0 = state.captures[0];
          const c1 = state.captures[1];
          const winnerSeat: number | null = c0 > c1 ? 0 : c1 > c0 ? 1 : null;
          outcome = {
            winnerSeat,
            reason: 'DOUBLE_PASS',
            reasonText: {
              ru: `Захваты ${c0} : ${c1}`,
              en: `Captures ${c0} : ${c1}`
            }
          };
        } else {
          const { p0, p1 } = computeChineseScore(state.board, state.komi);
          const winnerSeat: number | null = p0 > p1 ? 0 : p1 > p0 ? 1 : null;
          outcome = {
            winnerSeat,
            reason: 'DOUBLE_PASS',
            reasonText: {
              ru: `И1 ${p0} : ${p1} И2`,
              en: `P1 ${p0} : ${p1} P2`
            }
          };
        }
      }
      const roundCompleted = Boolean(outcome) || state.turnsInRound === 1;
      const nextTurnsInRound: 0 | 1 = roundCompleted ? 0 : 1;
      return {
        ok: true,
        state: {
          ...state,
          turn: opp,
          turnsInRound: nextTurnsInRound,
          consecutivePasses: nextPasses,
          koPoint: null,
          lastMove: { type: 'pass' },
          lastCaptured: [],
          lastTouchedSeq: ctx.actionSeq,
          outcome: outcome ?? null
        },
        roundCompleted,
        outcome,
        events: [{ gameId: 'go', type: 'pass', seat }],
        cues
      };
    }

    if (action.type !== 'place') return { ok: false, error: 'INVALID_ACTION' };
    const { row, col } = action;
    if (!inBounds(row, col, state.size)) return { ok: false, error: 'OUT_OF_BOUNDS' };
    if (state.board[row][col] !== null) return { ok: false, error: 'OCCUPIED' };
    if (state.koPoint && state.koPoint.row === row && state.koPoint.col === col) {
      return { ok: false, error: 'KO_RULE' };
    }

    const nextBoard = cloneBoard(state.board);
    nextBoard[row][col] = seat as 0 | 1;

    // 1. Capture adjacent opponent groups with 0 liberties
    const captured: { row: number; col: number }[] = [];
    const seenOpp = new Set<string>();
    for (const [dr, dc] of ORTH_DIRS) {
      const nr = row + dr;
      const nc = col + dc;
      if (!inBounds(nr, nc, state.size) || nextBoard[nr][nc] !== opp) continue;
      const key = `${nr},${nc}`;
      if (seenOpp.has(key)) continue;
      const group = getGroupAndLiberties(nextBoard, nr, nc);
      for (const s of group.stones) seenOpp.add(`${s.row},${s.col}`);
      if (group.liberties.size === 0) {
        for (const s of group.stones) {
          nextBoard[s.row][s.col] = null;
          captured.push(s);
        }
      }
    }

    // 2. Reject suicide if own group still has 0 liberties
    const ownGroup = getGroupAndLiberties(nextBoard, row, col);
    if (ownGroup.liberties.size === 0) {
      return { ok: false, error: 'SUICIDE' };
    }

    // 3. Simple Ko detection
    let koPoint: { row: number; col: number } | null = null;
    if (captured.length === 1 && ownGroup.stones.length === 1 && ownGroup.liberties.size === 1) {
      koPoint = { row: captured[0].row, col: captured[0].col };
    }

    const captures: [number, number] = [state.captures[0], state.captures[1]];
    captures[seat as 0 | 1] += captured.length;

    const events: GameEvent[] = [
      { gameId: 'go', type: captured.length > 0 ? 'capture' : 'place', seat, row, col }
    ];
    const cues: ModuleEffectCue[] = [
      {
        gameId: 'go',
        type: 'place',
        sound: {
          id: 'go-stone',
          tones: [{ freq: 720, endFreq: 260, durationMs: 42, wave: 'sine', gain: 0.09, filterHz: 1800 }]
        }
      }
    ];

    if (captured.length > 0) {
      cues.push({
        gameId: 'go',
        type: 'capture',
        banner: {
          text: {
            ru: `ЗАХВАТ +${captured.length}!`,
            en: `CAPTURE +${captured.length}!`
          },
          color: ACCENT,
          style: 'splash',
          tiltDeg: 4,
          durationMs: 880
        },
        sound: {
          id: 'go-capture',
          tones: [
            { freq: 480, durationMs: 70, wave: 'triangle', gain: 0.14, filterHz: 1900 },
            { freq: 680, delayMs: 55, durationMs: 110, wave: 'sine', gain: 0.15, filterHz: 2200 }
          ]
        },
        haptic: { pattern: [24, 24], reason: 'impact' }
      });
    }

    let outcome: GameOutcome | undefined;
    if (state.captureGoal === 'atari5' && captures[seat as 0 | 1] >= 5) {
      outcome = {
        winnerSeat: seat,
        reason: 'ATARI_WIN',
        reasonText: {
          ru: `И${seat + 1} захватил ${captures[seat as 0 | 1]} камней!`,
          en: `P${seat + 1} captured ${captures[seat as 0 | 1]} stones!`
        }
      };
    }

    const roundCompleted = Boolean(outcome) || state.turnsInRound === 1;
    const nextTurnsInRound: 0 | 1 = roundCompleted ? 0 : 1;

    return {
      ok: true,
      state: {
        ...state,
        board: nextBoard,
        turn: opp,
        turnsInRound: nextTurnsInRound,
        captures,
        consecutivePasses: 0,
        koPoint,
        lastMove: { type: 'place', row, col },
        lastCaptured: captured,
        lastTouchedSeq: ctx.actionSeq,
        outcome: outcome ?? null
      },
      roundCompleted,
      outcome,
      events,
      cues
    };
  },

  getBoardItems(publicState: GoPublicState): BoardCellItem[] {
    const items: BoardCellItem[] = [];
    for (let r = 0; r < publicState.size; r += 1) {
      for (let c = 0; c < publicState.size; c += 1) {
        const owner = publicState.board[r][c];
        if (owner === null) continue;
        items.push({
          row: r,
          col: c,
          gameId: 'go',
          accentColor: ACCENT,
          kind: 'stone',
          ownerSeat: owner,
          lastTouchedSeq: publicState.lastTouchedSeq,
          phantomSlot: 'center',
          tooltip: {
            ru: `Го: ${owner === 0 ? 'чёрный' : 'белый'} камень`,
            en: `Go: ${owner === 0 ? 'black' : 'white'} stone`
          }
        });
      }
    }
    return items;
  },

  getSummaryBadge(publicState: GoPublicState): LocalizedText | null {
    if (publicState.captureGoal === 'atari5') {
      return {
        ru: `${publicState.captures[0]}:${publicState.captures[1]}/5`,
        en: `${publicState.captures[0]}:${publicState.captures[1]}/5`
      };
    }
    return {
      ru: `${publicState.captures[0]}:${publicState.captures[1]}`,
      en: `${publicState.captures[0]}:${publicState.captures[1]}`
    };
  },

  getTurnEntryCues(
    state: GoState,
    activeSeat: number,
    context?: { fromSwitch: boolean; prevState?: GoState }
  ): ModuleEffectCue[] {
    if (state.outcome) return [];
    const fromSwitch = context?.fromSwitch ?? true;
    const prev = context?.prevState;

    const checked = new Set<string>();
    const justPlaced = state.lastMove?.type === 'place' ? state.lastMove : null;
    for (let r = 0; r < state.size; r += 1) {
      for (let c = 0; c < state.size; c += 1) {
        if (state.board[r][c] !== activeSeat) continue;
        const key = `${r},${c}`;
        if (checked.has(key)) continue;
        const g = getGroupAndLiberties(state.board, r, c);
        for (const s of g.stones) checked.add(`${s.row},${s.col}`);
        if (g.liberties.size === 1) {
          if (!fromSwitch) {
            if (!justPlaced) continue;
            const adjacentToMove = g.stones.some(
              (s) => Math.abs(s.row - justPlaced.row) + Math.abs(s.col - justPlaced.col) === 1
            );
            if (!adjacentToMove) continue;
          }
          return [
            {
              gameId: 'go',
              type: 'atari',
              banner: {
                text: { ru: 'АТАРИ!', en: 'ATARI!' },
                color: ACCENT,
                style: 'splash',
                tiltDeg: -5,
                durationMs: 900
              },
              sound: {
                id: 'go-atari',
                tones: [
                  { freq: 580, endFreq: 420, durationMs: 85, wave: 'triangle', gain: 0.14, filterHz: 1800 },
                  { freq: 720, delayMs: 80, durationMs: 110, wave: 'sine', gain: 0.14, filterHz: 2100 }
                ]
              },
              haptic: { pattern: [18, 28, 18], reason: 'threat' },
              targetSeats: [activeSeat]
            }
          ];
        }
      }
    }
    if (
      state.koPoint &&
      (fromSwitch ||
        !prev?.koPoint ||
        prev.koPoint.row !== state.koPoint.row ||
        prev.koPoint.col !== state.koPoint.col)
    ) {
      return [
        {
          gameId: 'go',
          type: 'ko',
          banner: {
            text: { ru: 'КО!', en: 'KO!' },
            color: ACCENT,
            style: 'splash',
            tiltDeg: 4,
            durationMs: 820
          },
          sound: {
            id: 'go-ko',
            tones: [{ freq: 760, endFreq: 320, durationMs: 55, wave: 'triangle', gain: 0.13, filterHz: 2000 }]
          },
          targetSeats: [activeSeat]
        }
      ];
    }
    if (state.consecutivePasses === 1 && (fromSwitch || prev?.consecutivePasses !== 1)) {
      return [
        {
          gameId: 'go',
          type: 'passPending',
          banner: {
            text: { ru: 'ПАС! ФИНАЛ?', en: 'PASS! FINAL?' },
            color: ACCENT,
            style: 'splash',
            tiltDeg: -3,
            durationMs: 850
          },
          sound: {
            id: 'go-pass-pending',
            tones: [{ freq: 440, endFreq: 560, durationMs: 95, wave: 'sine', gain: 0.1, filterHz: 1800 }]
          },
          targetSeats: [activeSeat]
        }
      ];
    }
    return [];
  }
};
