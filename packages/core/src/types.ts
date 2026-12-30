import type { Rng } from './rng.js';

export type Lang = 'ru' | 'en';

export interface LocalizedText {
  ru: string;
  en: string;
}

export type SurfaceRequirement =
  | {
      kind: 'grid';
      minRows: number;
      maxRows: number;
      minCols: number;
      maxCols: number;
      preferredRows: number;
      preferredCols: number;
      gridStyle?: 'checkered' | 'plain';
    }
  | {
      kind: 'intersections';
      rows: number;
      cols: number;
    }
  | {
      kind: 'overlay';
      overlayType: 'cardTable' | 'custom';
    }
  | {
      kind: 'custom';
      customId: string;
      label: LocalizedText;
    };

export type ResolvedBaseSurface =
  | {
      kind: 'grid';
      rows: number;
      cols: number;
      gridStyle: 'checkered' | 'plain';
      hasIntersections: boolean;
    }
  | {
      kind: 'cardTable';
    }
  | {
      kind: 'custom';
      customId: string;
      label: LocalizedText;
    };

export type RouletteMode = 'bag' | 'noRepeat' | 'pureRandom';

export type GameSettingType = 'select' | 'toggle' | 'number';

export interface GameSettingOption {
  value: string;
  label: LocalizedText;
  description?: LocalizedText;
}

export interface GameSettingDef {
  key: string;
  type: GameSettingType;
  label: LocalizedText;
  description?: LocalizedText;
  defaultValue: string | boolean | number;
  options?: GameSettingOption[];
  min?: number;
  max?: number;
  step?: number;
}

export interface SoundTone {
  freq: number;
  endFreq?: number;
  durationMs: number;
  delayMs?: number;
  wave?: 'sine' | 'triangle' | 'square' | 'sawtooth';
  gain?: number;
  noise?: boolean;
  /** Optional low-pass filter cutoff in Hz for warm, soft party-game tones. */
  filterHz?: number;
}

export interface SoundRecipe {
  id: string;
  tones: SoundTone[];
}

export interface HapticCue {
  /** Short vibration pattern in ms. Reserved for game switch and threat/impact cues. */
  pattern: number[];
  /** 'switch' fires on game transition; 'threat' fires on checks/warnings; 'impact' fires on explosions/major moments. */
  reason: 'switch' | 'threat' | 'impact';
}

export interface ModuleEffectCue {
  gameId: string;
  type: string;
  timing?: 'immediate' | 'onSwitch';
  banner?: {
    text: LocalizedText;
    /** Optional badge title for the companion detail toast (e.g., Chaos link name). */
    detailTitle?: LocalizedText;
    /** Optional specific explanation shown in a readable floating card (survives game switches). */
    detail?: LocalizedText;
    detailDurationMs?: number;
    color?: string;
    shake?: boolean;
    durationMs?: number;
    style?: 'pill' | 'splash';
    tiltDeg?: number;
  };
  sound?: SoundRecipe;
  haptic?: HapticCue;
  targetSeats?: number[];
}

export interface GameEvent {
  gameId: string;
  type: string;
  seat?: number;
  row?: number;
  col?: number;
  payload?: Record<string, unknown>;
}

export interface GameOutcome {
  /** Winning seat index, or null for draw. */
  winnerSeat: number | null;
  reason: string;
  reasonText: LocalizedText;
}

export interface BoardCellItem {
  row: number;
  col: number;
  gameId: string;
  accentColor: string;
  kind: string;
  ownerSeat?: number;
  label?: string;
  lastTouchedSeq: number;
  /** Preferred mini-slot inside a cell during Phantom Overview mode. */
  phantomSlot: 'center' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
  /** Optional hint text shown when stacked in Recency Overlay mode. */
  tooltip?: LocalizedText;
  /** Visual variant token understood by the module's own renderer. */
  variant?: string;
}

export interface GameCreateContext {
  playerCount: number;
  settings: Record<string, unknown>;
  baseSurface: ResolvedBaseSurface;
  rng: Rng;
  actionSeq: number;
}

export interface GameActionContext {
  rng: Rng;
  actionSeq: number;
}

export interface GameActionOk<TState> {
  ok: true;
  state: TState;
  roundCompleted: boolean;
  outcome?: GameOutcome;
  events: GameEvent[];
  cues: ModuleEffectCue[];
}

export interface GameActionErr {
  ok: false;
  error: string;
}

export type GameActionResult<TState> = GameActionOk<TState> | GameActionErr;

export interface GameModule<TState = unknown, TPublicState = unknown> {
  readonly id: string;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  /** General rules always applicable regardless of chosen mode/settings. */
  readonly rules?: readonly LocalizedText[];
  /** Optional mode/setting-specific rules keyed by settingKey -> String(settingValue) -> bullets. */
  readonly modeRules?: Readonly<Record<string, Readonly<Record<string, readonly LocalizedText[]>>>>;
  /** Optional custom rule resolver when rules depend on playerCount or combinations of settings. */
  getRules?(settings: Record<string, unknown>, playerCount?: number): readonly LocalizedText[];
  /** Optional active mode subtitle override (e.g., Battleship effective mode at 3+ players). */
  getActiveModeLabel?(settings: Record<string, unknown>, playerCount?: number): LocalizedText | null;
  readonly icon: string;
  readonly accentColor: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly estimatedRounds: number;
  /** If true, seat 1 starts at the top (row 0), so the unified board rotates 180° for seat 1. */
  readonly flipForSeat1?: boolean;
  readonly surfaceRequirement: SurfaceRequirement;
  readonly settingsSchema: readonly GameSettingDef[];
  /** Default sound & haptic cues emitted when the roulette switches into this game. */
  readonly switchCue?: {
    sound?: SoundRecipe;
    haptic?: HapticCue;
  };

  createInitialState(ctx: GameCreateContext): TState;
  projectState(state: TState, viewerSeat: number | 'spectator'): TPublicState;
  getExpectedSeat(state: TState): number;
  applyAction(
    state: TState,
    seat: number,
    action: unknown,
    ctx: GameActionContext
  ): GameActionResult<TState>;
  getBoardItems?(publicState: TPublicState): BoardCellItem[];
  /** Optional helper to summarize key status for the top scoreboard pill (e.g. "3♥", "10 мин"). */
  getSummaryBadge?(publicState: TPublicState): LocalizedText | null;
  /** Optional turn-entry cues emitted strictly when it becomes this game's turn (e.g. Check, Must Capture, Atari). */
  getTurnEntryCues?(
    state: TState,
    activeSeat: number,
    context?: { fromSwitch: boolean; prevState?: TState }
  ): ModuleEffectCue[];
}

/**
 * Phase 3 hook: second-level modularity for cross-game interaction modules.
 * Kept in core contract from day one so Dependent ("Chaos") mode plugs in without refactoring.
 */
export interface InteractionModule {
  readonly id: string;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly sourceGames: readonly string[];
  readonly targetGames: readonly string[];
  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    ctx: GameActionContext
  ): {
    statesByGame: Record<string, unknown>;
    cues: ModuleEffectCue[];
  };
}

export interface MatchConfig {
  pool: string[];
  /** Per-game internal mode settings keyed by gameId -> settingKey -> value. */
  gameSettings: Record<string, Record<string, unknown>>;
  rouletteMode: RouletteMode;
  /** Optional: scale fast games into Best-of-K series matching the longest game in pool. */
  paceSync: boolean;
  /** End match early when one player strictly exceeds opponent's max possible score. */
  earlyMajorityWin: boolean;
  /** Optional per-action timer in seconds; null disables timers. */
  turnTimerSec: number | null;
  /** Phase 3 toggle: independent vs dependent crossover mode. */
  dependentMode: boolean;
  /** Phase 3: selected interaction module IDs when dependentMode is true. */
  interactionIds: string[];
  seed?: number;
}

export interface GameSlotState<TState = unknown> {
  gameId: string;
  settings: Record<string, unknown>;
  /** Total sub-matches in the series (1 when paceSync is off). */
  seriesBestOf: number;
  /** Sub-match points earned per seat within this game's series. */
  seriesWins: number[];
  /** How many sub-matches have completed so far. */
  subMatchesPlayed: number;
  /** True once this game/series is completely finished and removed from roulette. */
  finished: boolean;
  /** Final series outcome once finished. */
  seriesOutcome: GameOutcome | null;
  /** Live internal state of the current sub-match. */
  state: TState;
  /** Count of full 1+1 rounds completed in this game. */
  roundsPlayed: number;
  /** Seat that started the current 1+1 round (for clean 1+1 tracking). */
  roundStarterSeat: number | null;
  /** True once the round starter has completed their full turn inside the active 1+1 round. */
  starterTurnDone: boolean;
  /** Last action sequence number inside this game. */
  lastTouchedSeq: number;
}

export interface MatchState {
  phase: 'playing' | 'finished';
  playerCount: number;
  config: MatchConfig;
  baseSurface: ResolvedBaseSurface;
  rngState: number;
  actionSeq: number;
  roundNumber: number;
  activeGameId: string | null;
  lastGameId: string | null;
  bag: string[];
  /** Overall match score (+1 per game/series win, +0.5 per draw). */
  scores: number[];
  /** Per-game slot states. */
  slots: Record<string, GameSlotState>;
  /** Winner seat index (0/1) or null for overall draw. */
  winnerSeat: number | null;
  finishReason: LocalizedText | null;
  /** Latest cues produced by the most recent transition/action (delivered to clients for SFX/haptics/banners). */
  lastCues: ModuleEffectCue[];
  /** Monotonically increasing counter for client cue deduplication. */
  cueEpoch: number;
}

export interface ProjectedGameSlot {
  gameId: string;
  seriesBestOf: number;
  seriesWins: number[];
  subMatchesPlayed: number;
  finished: boolean;
  seriesOutcome: GameOutcome | null;
  expectedSeat: number;
  roundsPlayed: number;
  lastTouchedSeq: number;
  publicState: unknown;
  boardItems: BoardCellItem[];
  summaryBadge: LocalizedText | null;
}

export interface ProjectedMatchState {
  phase: 'playing' | 'finished';
  playerCount: number;
  config: MatchConfig;
  baseSurface: ResolvedBaseSurface;
  roundNumber: number;
  activeGameId: string | null;
  lastGameId: string | null;
  scores: number[];
  slots: Record<string, ProjectedGameSlot>;
  winnerSeat: number | null;
  finishReason: LocalizedText | null;
  viewerSeat: number | 'spectator';
  lastCues: ModuleEffectCue[];
  cueEpoch: number;
}
