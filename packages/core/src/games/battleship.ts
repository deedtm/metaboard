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

export type BattleshipMode = 'duel' | 'arena';
export type BattleshipPlacement = 'auto' | 'manual';
export type BattleshipPhase = 'setup' | 'battle';

export interface Ship {
  id: number;
  cells: [number, number][];
  hits: number;
}

export interface SeaCell {
  hasShip: boolean;
  shipId: number | null;
  shot: boolean;
  shotBy: number | null;
  radarWater: boolean;
  lastTouchedSeq: number;
}

export interface PublicSeaCell {
  shot: boolean;
  shotBy: number | null;
  hit?: boolean;
  sunk?: boolean;
  radarWater: boolean;
  lastTouchedSeq: number;
}

export interface PublicOwnCell {
  hasShip: boolean;
  shipId: number | null;
  shot: boolean;
  hit: boolean;
  sunk: boolean;
}

export interface PublicOwnShip {
  id: number;
  cells: [number, number][];
  hits: number;
  horiz: boolean;
}

export type BattleshipAction =
  | { type: 'fire'; row: number; col: number }
  | { type: 'randomize' }
  | { type: 'moveShip'; shipId: number; row: number; col: number; grabOffset?: number }
  | { type: 'rotate'; shipId: number; pivotRow?: number; pivotCol?: number }
  | { type: 'confirmSetup' };

export interface BattleshipState {
  mode: BattleshipMode;
  placement: BattleshipPlacement;
  phase: BattleshipPhase;
  setupDone: boolean[];
  bonusShot: boolean;
  playerCount: number;
  rows: number;
  cols: number;
  /** In 'duel' (2P): two boards indexed by owner seat; in 'arena' (2–6P): single shared board at index 0. */
  boards: SeaCell[][][];
  ships: Ship[][];
  scores: number[];
  turn: number;
  turnsInRound: number;
  lastShot: { row: number; col: number; seat: number; result: 'miss' | 'hit' | 'sink' } | null;
  outcome: GameOutcome | null;
}

export interface BattleshipPublicState {
  mode: BattleshipMode;
  placement: BattleshipPlacement;
  phase: BattleshipPhase;
  setupDone: boolean[];
  bonusShot: boolean;
  playerCount: number;
  rows: number;
  cols: number;
  /** Public view of the sea the viewer shoots at (or shared arena). Unhit ships are NEVER exposed! */
  targetBoard: PublicSeaCell[][];
  /** Viewer's own fleet board — strictly populated in Duel mode for seated players only! */
  ownBoard: PublicOwnCell[][] | null;
  ownShips: PublicOwnShip[] | null;
  shipsAlive: number[];
  scores: number[];
  turn: number;
  turnsInRound: number;
  lastShot: { row: number; col: number; seat: number; result: 'miss' | 'hit' | 'sink' } | null;
  outcome: GameOutcome | null;
}

const ACCENT = '#269486';
const DEFAULT_SIZE = 8;

function inBounds(r: number, c: number, rows: number, cols: number): boolean {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < rows && c >= 0 && c < cols;
}

function createEmptySea(rows: number, cols: number): SeaCell[][] {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({
      hasShip: false,
      shipId: null,
      shot: false,
      shotBy: null,
      radarWater: false,
      lastTouchedSeq: 0
    }))
  );
}

function fleetForSize(rows: number, cols: number): number[] {
  const area = rows * cols;
  if (area <= 36) return [3, 2, 1, 1];
  if (area <= 64) return [3, 2, 2, 1, 1, 1];
  return [4, 3, 2, 2, 1, 1, 1];
}

function canPlaceShip(
  board: SeaCell[][],
  rows: number,
  cols: number,
  r0: number,
  c0: number,
  dr: number,
  dc: number,
  len: number
): boolean {
  for (let i = 0; i < len; i += 1) {
    const r = r0 + dr * i;
    const c = c0 + dc * i;
    if (!inBounds(r, c, rows, cols)) return false;
    for (let nr = r - 1; nr <= r + 1; nr += 1) {
      for (let nc = c - 1; nc <= c + 1; nc += 1) {
        if (inBounds(nr, nc, rows, cols) && board[nr][nc].hasShip) {
          return false;
        }
      }
    }
  }
  return true;
}

function placeFleet(
  rows: number,
  cols: number,
  rng: Rng,
  overrideLengths?: number[]
): { board: SeaCell[][]; ships: Ship[] } {
  const lengths = overrideLengths ?? fleetForSize(rows, cols);
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const board = createEmptySea(rows, cols);
    const ships: Ship[] = [];
    let ok = true;

    for (let sIdx = 0; sIdx < lengths.length; sIdx += 1) {
      const len = lengths[sIdx];
      let placed = false;
      for (let tries = 0; tries < 90; tries += 1) {
        const horiz = rng.int(2) === 0;
        const dr = horiz ? 0 : 1;
        const dc = horiz ? 1 : 0;
        const r0 = rng.int(rows);
        const c0 = rng.int(cols);
        if (!canPlaceShip(board, rows, cols, r0, c0, dr, dc, len)) continue;

        const cells: [number, number][] = [];
        for (let i = 0; i < len; i += 1) {
          const r = r0 + dr * i;
          const c = c0 + dc * i;
          board[r][c].hasShip = true;
          board[r][c].shipId = sIdx;
          cells.push([r, c]);
        }
        ships.push({ id: sIdx, cells, hits: 0 });
        placed = true;
        break;
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) return { board, ships };
  }

  // Fallback compact non-overlapping placement guarantees no crash
  const board = createEmptySea(rows, cols);
  const ships: Ship[] = [];
  let id = 0;
  for (let r = 0; r < rows && id < 4; r += 2) {
    board[r][0].hasShip = true;
    board[r][0].shipId = id;
    ships.push({ id, cells: [[r, 0]], hits: 0 });
    id += 1;
  }
  return { board, ships };
}

function effectiveMode(mode: BattleshipMode, playerCount: number): BattleshipMode {
  return playerCount > 2 ? 'arena' : mode;
}

function targetBoardIndex(state: BattleshipState, shooterSeat: number): number {
  return state.mode === 'arena' ? 0 : shooterSeat === 0 ? 1 : 0;
}

function cloneSea(board: SeaCell[][]): SeaCell[][] {
  return board.map((row) => row.map((c) => ({ ...c })));
}

function projectSea(board: SeaCell[][], ships: Ship[], revealAll: boolean): PublicSeaCell[][] {
  const sunkIds = new Set(ships.filter((s) => s.hits >= s.cells.length).map((s) => s.id));
  return board.map((row) =>
    row.map((cell) => {
      const pub: PublicSeaCell = {
        shot: cell.shot,
        shotBy: cell.shotBy,
        radarWater: cell.radarWater,
        lastTouchedSeq: cell.lastTouchedSeq
      };
      // CRITICAL: Never expose unhit ship cells while the game is active!
      if (cell.shot) {
        pub.hit = cell.hasShip;
        pub.sunk = cell.shipId !== null && sunkIds.has(cell.shipId);
      } else if (revealAll && cell.hasShip) {
        pub.hit = true;
        pub.sunk = cell.shipId !== null && sunkIds.has(cell.shipId);
      }
      return pub;
    })
  );
}

function isShipHoriz(ship: Ship): boolean {
  if (ship.cells.length <= 1) return true;
  return ship.cells[0][0] === ship.cells[1][0];
}

function canPlaceShipCells(
  board: SeaCell[][],
  rows: number,
  cols: number,
  cells: [number, number][],
  ignoreShipId: number
): boolean {
  for (const [r, c] of cells) {
    if (!inBounds(r, c, rows, cols)) return false;
    for (let nr = r - 1; nr <= r + 1; nr += 1) {
      for (let nc = c - 1; nc <= c + 1; nc += 1) {
        if (inBounds(nr, nc, rows, cols)) {
          const nb = board[nr][nc];
          if (nb.hasShip && nb.shipId !== ignoreShipId) {
            return false;
          }
        }
      }
    }
  }
  return true;
}

function rebuildSeaFromShips(rows: number, cols: number, ships: Ship[]): SeaCell[][] {
  const board = createEmptySea(rows, cols);
  for (const ship of ships) {
    for (const [r, c] of ship.cells) {
      board[r][c].hasShip = true;
      board[r][c].shipId = ship.id;
    }
  }
  return board;
}

function projectOwnSea(board: SeaCell[][], ships: Ship[]): PublicOwnCell[][] {
  const sunkIds = new Set(ships.filter((s) => s.hits >= s.cells.length).map((s) => s.id));
  return board.map((row) =>
    row.map((cell) => ({
      hasShip: cell.hasShip,
      shipId: cell.shipId,
      shot: cell.shot,
      hit: cell.shot && cell.hasShip,
      sunk: cell.shipId !== null && sunkIds.has(cell.shipId)
    }))
  );
}

function projectOwnShips(ships: Ship[]): PublicOwnShip[] {
  return ships.map((s) => ({
    id: s.id,
    cells: s.cells.map(([r, c]) => [r, c] as [number, number]),
    hits: s.hits,
    horiz: isShipHoriz(s)
  }));
}

export const battleshipModule: GameModule<BattleshipState, BattleshipPublicState> = {
  id: 'battleship',
  name: { ru: 'Морской бой', en: 'Battleship' },
  description: {
    ru: 'Залпы по скрытым кораблям: дуэль 1 на 1 или общая охота на 2–6 игроков',
    en: 'Salvos against hidden ships: 1v1 duel or shared 2–6P hunt'
  },
  rules: [
    {
      ru: 'Стреляйте по скрытым клеткам моря. Корабли не соприкасаются даже углами; при потоплении вода вокруг отмечается автоматически.',
      en: 'Fire at hidden sea cells. Ships never touch even diagonally; sinking a ship auto-marks surrounding water.'
    },
    {
      ru: 'За раунд каждый активный игрок делает свой выстрел по очереди.',
      en: 'Each active player takes their turn firing once per round.'
    }
  ],
  getRules(settings: Record<string, unknown>, playerCount = 2): readonly LocalizedText[] {
    const count = Math.max(2, Math.min(6, playerCount ?? 2));
    const rawMode: BattleshipMode = settings.mode === 'arena' ? 'arena' : 'duel';
    const mode = effectiveMode(rawMode, count);
    const placement: BattleshipPlacement =
      mode === 'duel' && settings.placement === 'manual' ? 'manual' : 'auto';
    const bonusShot = Boolean(settings.bonusShot);
    const out: LocalizedText[] = [...(battleshipModule.rules ?? [])];

    if (mode === 'duel') {
      out.push({
        ru: 'Дуэль: у каждого игрока свой флот (виден сбоку на ПК или во вкладке «Мой флот» на телефоне). Побеждает тот, кто первым потопит все корабли соперника.',
        en: 'Duel: each player has a hidden fleet (shown in the side minimap on desktop or My Fleet tab on mobile). First to sink the opponent fleet wins.'
      });
      if (placement === 'manual') {
        out.push({
          ru: 'Ручная расстановка: перед боем переставьте свой флот перетаскиванием или кликом, клик по кораблю поворачивает его.',
          en: 'Manual placement: before battle, drag or click to position your fleet; click a ship to rotate it.'
        });
      } else {
        out.push({
          ru: 'Флоты расставляются случайно перед началом боя.',
          en: 'Both fleets are placed randomly before battle starts.'
        });
      }
    } else {
      out.push({
        ru: 'Охота: общий флот для всех игроков. Попадание даёт +1 очко, потопление ещё +2. Побеждает лидер по очкам, когда все корабли потоплены.',
        en: 'Hunt: one shared fleet for all players. Each hit scores +1 and sinking a ship adds +2. Highest score wins once all ships are sunk.'
      });
    }

    if (bonusShot) {
      out.push({
        ru: 'Доп. выстрел включён: попадание сразу даёт ещё один выстрел.',
        en: 'Bonus shot is ON: landing a hit immediately grants another shot.'
      });
    }
    return out;
  },
  getActiveModeLabel(settings: Record<string, unknown>, playerCount = 2): LocalizedText {
    const count = Math.max(2, Math.min(6, playerCount ?? 2));
    const rawMode: BattleshipMode = settings.mode === 'arena' ? 'arena' : 'duel';
    const mode = effectiveMode(rawMode, count);
    if (mode === 'arena') return { ru: 'Охота', en: 'Hunt' };
    if (settings.placement === 'manual') return { ru: 'Дуэль · Вручную', en: 'Duel · Manual' };
    return { ru: 'Дуэль', en: 'Duel' };
  },
  icon: 'battleship',
  accentColor: ACCENT,
  minPlayers: 2,
  maxPlayers: 6,
  estimatedRounds: 16,
  surfaceRequirement: {
    kind: 'grid',
    minRows: 6,
    maxRows: 10,
    minCols: 6,
    maxCols: 10,
    preferredRows: DEFAULT_SIZE,
    preferredCols: DEFAULT_SIZE,
    gridStyle: 'plain'
  },
  settingsSchema: [
    {
      key: 'mode',
      type: 'select',
      label: { ru: 'Режим', en: 'Mode' },
      defaultValue: 'duel',
      options: [
        {
          value: 'duel',
          label: { ru: 'Дуэль', en: 'Duel' },
          description: {
            ru: 'У каждого свой флот (при 3+ игроках — «Охота»)',
            en: 'Separate hidden fleets (switches to Hunt on 3+P)'
          }
        },
        {
          value: 'arena',
          label: { ru: 'Охота', en: 'Hunt' },
          description: {
            ru: 'Общий флот для 2–6 игроков: +1 попадание, +2 потопление',
            en: 'Shared fleet for 2–6P: +1 hit, +2 sink bonus'
          }
        }
      ]
    },
    {
      key: 'placement',
      type: 'select',
      label: { ru: 'Расстановка', en: 'Placement' },
      defaultValue: 'auto',
      options: [
        {
          value: 'auto',
          label: { ru: 'Авто', en: 'Auto' },
          description: {
            ru: 'Флот расставляется случайно сразу',
            en: 'Fleets are placed randomly right away'
          }
        },
        {
          value: 'manual',
          label: { ru: 'Вручную', en: 'Manual' },
          description: {
            ru: 'Переставьте свой флот в первый ход Дуэли',
            en: 'Arrange your fleet on your first Duel turn'
          }
        }
      ]
    },
    {
      key: 'bonusShot',
      type: 'toggle',
      label: { ru: 'Доп. выстрел', en: 'Bonus shot' },
      description: {
        ru: 'Попадание даёт ещё один выстрел сразу',
        en: 'Landing a hit grants an immediate extra shot'
      },
      defaultValue: false
    }
  ],
  switchCue: {
    sound: {
      id: 'battleship-switch',
      tones: [
        { freq: 620, endFreq: 860, durationMs: 110, wave: 'sine', gain: 0.08, filterHz: 1800 },
        { freq: 520, delayMs: 90, durationMs: 110, wave: 'sine', gain: 0.06, filterHz: 1600 }
      ]
    },
    haptic: { pattern: [18], reason: 'switch' }
  },

  createInitialState(ctx: GameCreateContext): BattleshipState {
    const playerCount = Math.max(2, Math.min(6, ctx.playerCount || 2));
    const rawMode: BattleshipMode = ctx.settings.mode === 'arena' ? 'arena' : 'duel';
    const mode = effectiveMode(rawMode, playerCount);
    const placement: BattleshipPlacement =
      mode === 'duel' && ctx.settings.placement === 'manual' ? 'manual' : 'auto';
    const phase: BattleshipPhase = mode === 'duel' && placement === 'manual' ? 'setup' : 'battle';
    const bonusShot = Boolean(ctx.settings.bonusShot);
    const rows = ctx.baseSurface.kind === 'grid' ? ctx.baseSurface.rows : DEFAULT_SIZE;
    const cols = ctx.baseSurface.kind === 'grid' ? ctx.baseSurface.cols : DEFAULT_SIZE;

    if (mode === 'arena') {
      const fleetLen = playerCount >= 4 ? [3, 3, 2, 2, 2, 1, 1] : undefined;
      const placed = placeFleet(rows, cols, ctx.rng, fleetLen);
      return {
        mode,
        placement: 'auto',
        phase: 'battle',
        setupDone: Array(playerCount).fill(true),
        bonusShot,
        playerCount,
        rows,
        cols,
        boards: [placed.board],
        ships: [placed.ships],
        scores: Array(playerCount).fill(0),
        turn: 0,
        turnsInRound: 0,
        lastShot: null,
        outcome: null
      };
    }

    const p0 = placeFleet(rows, cols, ctx.rng);
    const p1 = placeFleet(rows, cols, ctx.rng);
    return {
      mode,
      placement,
      phase,
      setupDone: phase === 'setup' ? [false, false] : [true, true],
      bonusShot,
      playerCount,
      rows,
      cols,
      boards: [p0.board, p1.board],
      ships: [p0.ships, p1.ships],
      scores: [0, 0],
      turn: 0,
      turnsInRound: 0,
      lastShot: null,
      outcome: null
    };
  },

  projectState(state: BattleshipState, viewerSeat: number | 'spectator'): BattleshipPublicState {
    const revealAll = state.outcome !== null;
    const activeSeat = typeof viewerSeat === 'number' ? viewerSeat : state.turn;
    const bIdx = targetBoardIndex(state, activeSeat);
    const shipsAlive = state.ships.map(
      (fleet) => fleet.filter((s) => s.hits < s.cells.length).length
    );
    const showOwn = state.mode === 'duel' && typeof viewerSeat === 'number';
    return {
      mode: state.mode,
      placement: state.placement,
      phase: state.phase,
      setupDone: [...state.setupDone],
      bonusShot: state.bonusShot,
      playerCount: state.playerCount,
      rows: state.rows,
      cols: state.cols,
      targetBoard: projectSea(state.boards[bIdx], state.ships[bIdx], revealAll),
      ownBoard: showOwn ? projectOwnSea(state.boards[viewerSeat], state.ships[viewerSeat]) : null,
      ownShips: showOwn ? projectOwnShips(state.ships[viewerSeat]) : null,
      shipsAlive,
      scores: [...state.scores],
      turn: state.turn,
      turnsInRound: state.turnsInRound,
      lastShot:
        state.lastShot && (state.mode === 'arena' || state.lastShot.seat === activeSeat)
          ? { ...state.lastShot }
          : null,
      outcome: state.outcome
    };
  },

  getExpectedSeat(state: BattleshipState): number {
    return state.turn;
  },

  applyAction(
    state: BattleshipState,
    seat: number,
    rawAction: unknown,
    ctx: GameActionContext
  ): GameActionResult<BattleshipState> {
    if (state.outcome) return { ok: false, error: 'GAME_FINISHED' };
    if (seat !== state.turn) return { ok: false, error: 'NOT_YOUR_TURN' };

    const action = rawAction as Partial<BattleshipAction>;
    if (!action || typeof action.type !== 'string') {
      return { ok: false, error: 'INVALID_ACTION' };
    }

    // ---- Setup phase (Duel manual placement) ----
    if (action.type === 'randomize') {
      if (state.phase !== 'setup') return { ok: false, error: 'NOT_IN_SETUP' };
      const placed = placeFleet(state.rows, state.cols, ctx.rng);
      const boards = state.boards.map((b, i) => (i === seat ? placed.board : cloneSea(b)));
      const ships = state.ships.map((fl, i) =>
        i === seat ? placed.ships : fl.map((s) => ({ ...s, cells: [...s.cells] }))
      );
      return {
        ok: true,
        state: { ...state, boards, ships },
        roundCompleted: false,
        events: [{ gameId: 'battleship', type: 'randomize', seat }],
        cues: [
          {
            gameId: 'battleship',
            type: 'shuffle',
            sound: {
              id: 'bs-shuffle',
              tones: [
                { freq: 440, endFreq: 660, durationMs: 90, wave: 'triangle', gain: 0.08, filterHz: 1600 }
              ]
            }
          }
        ]
      };
    }

    if (action.type === 'moveShip') {
      if (state.phase !== 'setup') return { ok: false, error: 'NOT_IN_SETUP' };
      const shipId = action.shipId;
      const targetRow = action.row;
      const targetCol = action.col;
      if (
        typeof shipId !== 'number' ||
        !Number.isInteger(shipId) ||
        typeof targetRow !== 'number' ||
        typeof targetCol !== 'number' ||
        !inBounds(targetRow, targetCol, state.rows, state.cols)
      ) {
        return { ok: false, error: 'INVALID_ACTION' };
      }
      const myFleet = state.ships[seat];
      const ship = myFleet.find((s) => s.id === shipId);
      if (!ship) return { ok: false, error: 'INVALID_SHIP' };

      const horiz = isShipHoriz(ship);
      const dr = horiz ? 0 : 1;
      const dc = horiz ? 1 : 0;
      const grabOffset =
        typeof action.grabOffset === 'number' &&
        Number.isInteger(action.grabOffset) &&
        action.grabOffset >= 0 &&
        action.grabOffset < ship.cells.length
          ? action.grabOffset
          : 0;
      const r0 = targetRow - dr * grabOffset;
      const c0 = targetCol - dc * grabOffset;
      const newCells: [number, number][] = Array.from({ length: ship.cells.length }, (_, i) => [
        r0 + dr * i,
        c0 + dc * i
      ]);
      if (!canPlaceShipCells(state.boards[seat], state.rows, state.cols, newCells, shipId)) {
        return { ok: false, error: 'CANNOT_PLACE' };
      }

      const nextFleet = myFleet.map((s) =>
        s.id === shipId ? { ...s, cells: newCells } : { ...s, cells: [...s.cells] }
      );
      const nextBoard = rebuildSeaFromShips(state.rows, state.cols, nextFleet);
      const boards = state.boards.map((b, i) => (i === seat ? nextBoard : cloneSea(b)));
      const ships = state.ships.map((fl, i) =>
        i === seat ? nextFleet : fl.map((s) => ({ ...s, cells: [...s.cells] }))
      );
      return {
        ok: true,
        state: { ...state, boards, ships },
        roundCompleted: false,
        events: [],
        cues: [
          {
            gameId: 'battleship',
            type: 'placeShip',
            sound: {
              id: 'bs-place',
              tones: [
                { freq: 380, endFreq: 520, durationMs: 70, wave: 'sine', gain: 0.08, filterHz: 1400 }
              ]
            }
          }
        ]
      };
    }

    if (action.type === 'rotate') {
      if (state.phase !== 'setup') return { ok: false, error: 'NOT_IN_SETUP' };
      const shipId = action.shipId;
      if (typeof shipId !== 'number' || !Number.isInteger(shipId)) {
        return { ok: false, error: 'INVALID_ACTION' };
      }
      const myFleet = state.ships[seat];
      const ship = myFleet.find((s) => s.id === shipId);
      if (!ship) return { ok: false, error: 'INVALID_SHIP' };
      if (ship.cells.length <= 1) {
        return { ok: true, state, roundCompleted: false, events: [], cues: [] };
      }

      let pivotIdx = 0;
      if (
        typeof action.pivotRow === 'number' &&
        typeof action.pivotCol === 'number' &&
        Number.isInteger(action.pivotRow) &&
        Number.isInteger(action.pivotCol)
      ) {
        const found = ship.cells.findIndex(
          ([r, c]) => r === action.pivotRow && c === action.pivotCol
        );
        if (found >= 0) pivotIdx = found;
      }
      const [ar, ac] = ship.cells[pivotIdx];
      const nextHoriz = !isShipHoriz(ship);
      const dr = nextHoriz ? 0 : 1;
      const dc = nextHoriz ? 1 : 0;
      const shiftCandidates = [0, -1, 1, -2, 2, -3, 3];
      let chosen: [number, number][] | null = null;
      for (const shift of shiftCandidates) {
        const cand: [number, number][] = Array.from({ length: ship.cells.length }, (_, i) => [
          ar + dr * (i - pivotIdx + shift),
          ac + dc * (i - pivotIdx + shift)
        ]);
        if (canPlaceShipCells(state.boards[seat], state.rows, state.cols, cand, shipId)) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) return { ok: false, error: 'CANNOT_ROTATE' };

      const nextFleet = myFleet.map((s) =>
        s.id === shipId ? { ...s, cells: chosen! } : { ...s, cells: [...s.cells] }
      );
      const nextBoard = rebuildSeaFromShips(state.rows, state.cols, nextFleet);
      const boards = state.boards.map((b, i) => (i === seat ? nextBoard : cloneSea(b)));
      const ships = state.ships.map((fl, i) =>
        i === seat ? nextFleet : fl.map((s) => ({ ...s, cells: [...s.cells] }))
      );
      return {
        ok: true,
        state: { ...state, boards, ships },
        roundCompleted: false,
        events: [],
        cues: [
          {
            gameId: 'battleship',
            type: 'rotateShip',
            sound: {
              id: 'bs-rotate',
              tones: [
                { freq: 480, endFreq: 600, durationMs: 70, wave: 'triangle', gain: 0.08, filterHz: 1500 }
              ]
            }
          }
        ]
      };
    }

    if (action.type === 'confirmSetup') {
      if (state.phase !== 'setup') return { ok: false, error: 'NOT_IN_SETUP' };
      const setupDone = [...state.setupDone];
      setupDone[seat] = true;
      const allReady = setupDone.every(Boolean);
      if (allReady) {
        return {
          ok: true,
          state: {
            ...state,
            setupDone,
            phase: 'battle',
            turn: 0,
            turnsInRound: 0
          },
          roundCompleted: true,
          events: [{ gameId: 'battleship', type: 'battleStart', seat }],
          cues: [
            {
              gameId: 'battleship',
              type: 'battleStart',
              banner: {
                text: { ru: 'В БОЙ!', en: 'BATTLE!' },
                color: ACCENT,
                style: 'splash',
                tiltDeg: -5,
                durationMs: 860
              },
              sound: {
                id: 'bs-start',
                tones: [
                  { freq: 420, endFreq: 680, durationMs: 120, wave: 'triangle', gain: 0.12, filterHz: 1800 },
                  { freq: 640, delayMs: 90, durationMs: 150, wave: 'sine', gain: 0.11, filterHz: 2100 }
                ]
              },
              haptic: { pattern: [24, 20], reason: 'impact' }
            }
          ]
        };
      }
      return {
        ok: true,
        state: {
          ...state,
          setupDone,
          turn: (seat + 1) % 2,
          turnsInRound: 1
        },
        roundCompleted: false,
        events: [{ gameId: 'battleship', type: 'setupReady', seat }],
        cues: []
      };
    }

    if (state.phase !== 'battle') {
      return { ok: false, error: 'SETUP_NOT_DONE' };
    }

    if (
      action.type !== 'fire' ||
      typeof action.row !== 'number' ||
      typeof action.col !== 'number' ||
      !inBounds(action.row, action.col, state.rows, state.cols)
    ) {
      return { ok: false, error: 'INVALID_ACTION' };
    }

    const bIdx = targetBoardIndex(state, seat);
    const boards = state.boards.map(cloneSea);
    const ships = state.ships.map((fleet) => fleet.map((s) => ({ ...s, cells: [...s.cells] })));
    const scores = [...state.scores];
    const cell = boards[bIdx][action.row][action.col];

    if (cell.shot) return { ok: false, error: 'ALREADY_SHOT' };
    if (cell.radarWater) return { ok: false, error: 'ALREADY_SCANNED' };

    cell.shot = true;
    cell.shotBy = seat;
    cell.lastTouchedSeq = ctx.actionSeq;

    const events: GameEvent[] = [];
    const cues: ModuleEffectCue[] = [];
    let resultKind: 'miss' | 'hit' | 'sink' = 'miss';
    let outcome: GameOutcome | null = null;

    if (cell.hasShip && cell.shipId !== null) {
      const ship = ships[bIdx][cell.shipId];
      ship.hits += 1;
      scores[seat] += 1;

      if (ship.hits >= ship.cells.length) {
        resultKind = 'sink';
        if (state.mode === 'arena') scores[seat] += 2;
        // Mark surrounding water cells as radarWater for snappy readability
        for (const [sr, sc] of ship.cells) {
          for (let nr = sr - 1; nr <= sr + 1; nr += 1) {
            for (let nc = sc - 1; nc <= sc + 1; nc += 1) {
              if (inBounds(nr, nc, state.rows, state.cols)) {
                const nb = boards[bIdx][nr][nc];
                if (!nb.shot && !nb.hasShip) {
                  nb.radarWater = true;
                }
              }
            }
          }
        }
        events.push({
          gameId: 'battleship',
          type: 'sink',
          seat,
          row: action.row,
          col: action.col,
          payload: { length: ship.cells.length }
        });
        cues.push({
          gameId: 'battleship',
          type: 'sink',
          banner: {
            text: { ru: 'ПОТОПЛЕН!', en: 'SUNK!' },
            color: '#d44646',
            style: 'splash',
            tiltDeg: -6,
            shake: true,
            durationMs: 960
          },
          sound: {
            id: 'bs-sink',
            tones: [
              { freq: 180, endFreq: 54, durationMs: 260, wave: 'sawtooth', gain: 0.16, filterHz: 420 },
              { freq: 110, durationMs: 200, noise: true, gain: 0.13, filterHz: 320 }
            ]
          },
          haptic: { pattern: [38, 28, 48], reason: 'impact' }
        });
      } else {
        resultKind = 'hit';
        events.push({
          gameId: 'battleship',
          type: 'hit',
          seat,
          row: action.row,
          col: action.col
        });
        cues.push({
          gameId: 'battleship',
          type: 'hit',
          banner: {
            text: { ru: 'ПОПАДАНИЕ!', en: 'HIT!' },
            color: '#df5f43',
            style: 'splash',
            tiltDeg: 5,
            shake: true,
            durationMs: 820
          },
          sound: {
            id: 'bs-hit',
            tones: [
              { freq: 240, endFreq: 90, durationMs: 180, wave: 'triangle', gain: 0.15, filterHz: 680 }
            ]
          },
          haptic: { pattern: [24, 24], reason: 'impact' }
        });
      }

      const aliveLeft = ships[bIdx].filter((s) => s.hits < s.cells.length).length;
      if (aliveLeft === 0) {
        if (state.mode === 'duel') {
          outcome = {
            winnerSeat: seat,
            reason: 'FLEET_SUNK',
            reasonText: { ru: 'Весь флот соперника потоплен', en: 'Enemy fleet sunk' }
          };
        } else {
          const top = Math.max(...scores);
          const leaders = scores.map((v, idx) => (v === top ? idx : -1)).filter((i) => i >= 0);
          outcome = {
            winnerSeat: leaders.length === 1 ? leaders[0] : null,
            reason: leaders.length === 1 ? 'FLEET_CLEARED' : 'SCORE_TIE',
            reasonText:
              leaders.length === 1
                ? { ru: `Весь флот найден (${top})`, en: `Fleet cleared (${top})` }
                : { ru: `Ничья по очкам (${top})`, en: `Score tie (${top})` }
          };
        }
      }
    } else {
      events.push({ gameId: 'battleship', type: 'miss', seat, row: action.row, col: action.col });
      cues.push({
        gameId: 'battleship',
        type: 'miss',
        sound: {
          id: 'bs-miss',
          tones: [
            { freq: 320, endFreq: 190, durationMs: 110, wave: 'sine', gain: 0.08, filterHz: 950 }
          ]
        }
      });
    }

    const keepTurn = Boolean(!outcome && state.bonusShot && resultKind !== 'miss');
    const nextTurn = keepTurn ? state.turn : (state.turn + 1) % state.playerCount;
    const roundCompleted = outcome
      ? true
      : keepTurn
        ? false
        : state.turnsInRound + 1 >= state.playerCount;
    const nextTurnsInRound = roundCompleted ? 0 : keepTurn ? state.turnsInRound : state.turnsInRound + 1;

    return {
      ok: true,
      state: {
        ...state,
        boards,
        ships,
        scores,
        turn: nextTurn,
        turnsInRound: nextTurnsInRound,
        lastShot: { row: action.row, col: action.col, seat, result: resultKind },
        outcome
      },
      roundCompleted,
      outcome: outcome ?? undefined,
      events,
      cues
    };
  },

  getBoardItems(publicState: BattleshipPublicState): BoardCellItem[] {
    if (publicState.phase === 'setup') return [];
    const items: BoardCellItem[] = [];
    for (let r = 0; r < publicState.rows; r += 1) {
      for (let c = 0; c < publicState.cols; c += 1) {
        const cell = publicState.targetBoard[r][c];
        if (!cell.shot && !cell.radarWater) continue;
        const kind = cell.sunk ? 'sunk' : cell.hit ? 'hit' : cell.radarWater ? 'radar' : 'miss';
        items.push({
          row: r,
          col: c,
          gameId: 'battleship',
          accentColor: ACCENT,
          kind,
          ownerSeat: cell.shotBy ?? undefined,
          lastTouchedSeq: cell.lastTouchedSeq,
          phantomSlot: 'topLeft',
          tooltip: {
            ru:
              kind === 'sunk'
                ? 'Морской бой: потоплен'
                : kind === 'hit'
                  ? 'Морской бой: попадание'
                  : 'Морской бой: промах',
            en:
              kind === 'sunk'
                ? 'Battleship: sunk'
                : kind === 'hit'
                  ? 'Battleship: hit'
                  : 'Battleship: miss'
          }
        });
      }
    }
    return items;
  },

  getSummaryBadge(publicState: BattleshipPublicState): LocalizedText {
    if (publicState.mode === 'arena') {
      return { ru: `${publicState.shipsAlive[0]} кор.`, en: `${publicState.shipsAlive[0]} left` };
    }
    return {
      ru: `${publicState.shipsAlive[0]}:${publicState.shipsAlive[1]}`,
      en: `${publicState.shipsAlive[0]}:${publicState.shipsAlive[1]}`
    };
  },

  getTurnEntryCues(
    state: BattleshipState,
    activeSeat: number,
    context?: { fromSwitch: boolean; prevState?: BattleshipState }
  ): ModuleEffectCue[] {
    if (state.outcome || state.mode !== 'duel' || state.phase !== 'battle') return [];
    const fromSwitch = context?.fromSwitch ?? true;
    const prev = context?.prevState;
    const myFleetAlive = state.ships[activeSeat]?.filter((s) => s.hits < s.cells.length).length ?? 0;
    const prevAlive = prev?.ships[activeSeat]?.filter((s) => s.hits < s.cells.length).length ?? myFleetAlive;
    if (myFleetAlive === 1 && (fromSwitch || prevAlive > 1)) {
      return [
        {
          gameId: 'battleship',
          type: 'lastShip',
          banner: {
            text: { ru: 'ПОСЛЕДНИЙ КОРАБЛЬ!', en: 'LAST SHIP!' },
            color: '#df5f43',
            style: 'splash',
            tiltDeg: -5,
            durationMs: 920
          },
          sound: {
            id: 'bs-last-ship',
            tones: [
              { freq: 360, durationMs: 120, wave: 'sawtooth', gain: 0.1, filterHz: 900 },
              { freq: 260, delayMs: 95, durationMs: 160, wave: 'triangle', gain: 0.12, filterHz: 800 }
            ]
          },
          haptic: { pattern: [26, 26, 26], reason: 'threat' },
          targetSeats: [activeSeat]
        }
      ];
    }
    return [];
  }
};
