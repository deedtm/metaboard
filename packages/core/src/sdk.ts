import { createRng } from './rng.js';
import { GameRegistry } from './registry.js';
import { resolveBaseSurface } from './surface.js';
import type { GameModule, InteractionModule, LocalizedText } from './types.js';

export type GameTier = 'official' | 'community';

export interface GamePackAuthor {
  name: string;
  handle?: string;
  url?: string;
  verified?: boolean;
}

export interface GamePackManifest {
  id: string;
  version: string;
  author: GamePackAuthor;
  license?: string;
  tags: string[];
  tier?: GameTier;
  minCoreVersion?: string;
}

export interface CatalogGameEntry {
  id: string;
  version: string;
  name: LocalizedText;
  description: LocalizedText;
  author: GamePackAuthor;
  tags: string[];
  minPlayers: number;
  maxPlayers: number;
  surfaceKind: 'grid' | 'intersections' | 'overlay' | 'custom';
  accentColor: string;
  iconSvg?: string;
  bundleUrl: string;
  sha256?: string;
  downloads: number;
  tier: GameTier;
  publishedAt: string;
}

export interface CatalogIndex {
  schemaVersion: 1;
  catalogName?: string;
  updatedAt: string;
  totalCount?: number;
  games: CatalogGameEntry[];
}

export interface GameValidationIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
}

export interface GameValidationReport {
  ok: boolean;
  errors: GameValidationIssue[];
  warnings: GameValidationIssue[];
}

const VALID_GAME_ID_RE = /^[a-z0-9][a-z0-9._-]{1,48}$/;

export interface BundleSecurityIssue {
  code: string;
  line: number;
  desc: string;
}

export const BUNDLE_FORBIDDEN_PATTERNS: ReadonlyArray<{
  code: string;
  re: RegExp;
  desc: string;
}> = [
  { code: 'NET_FETCH', re: /\bfetch\s*\(/, desc: 'Network access via fetch()' },
  { code: 'NET_WS', re: /\bWebSocket\b/, desc: 'Network access via WebSocket' },
  { code: 'NET_XHR', re: /\bXMLHttpRequest\b/, desc: 'Network access via XMLHttpRequest' },
  { code: 'CODE_EVAL', re: /\beval\s*\(/, desc: 'Dynamic code execution via eval()' },
  { code: 'CODE_FUNCTION', re: /\bnew\s+Function\b/, desc: 'Dynamic code execution via new Function()' },
  { code: 'DOM_COOKIE', re: /document\.cookie\b/, desc: 'Reading/writing cookies' },
  { code: 'STORAGE_LOCAL', re: /\blocalStorage\b/, desc: 'Accessing localStorage' },
  { code: 'STORAGE_SESSION', re: /\bsessionStorage\b/, desc: 'Accessing sessionStorage' },
  { code: 'NAV_OPEN', re: /window\.open\s*\(/, desc: 'Opening popups/redirects' },
  { code: 'NAV_LOCATION', re: /\b(?:window\.)?location\.(?:href|assign|replace)\b/, desc: 'Mutating page location' },
  { code: 'NODE_FS', re: /['"](?:node:)?fs['"]/, desc: 'Node filesystem access' },
  { code: 'NODE_CP', re: /['"](?:node:)?child_process['"]/, desc: 'Spawning processes' },
  { code: 'PROCESS_ENV', re: /\bprocess\.env\b/, desc: 'Reading environment variables' },
  { code: 'DYNAMIC_IMPORT', re: /\bimport\s*\(/, desc: 'Dynamic import()' }
];

export function scanBundleSecurity(sourceText: string): BundleSecurityIssue[] {
  const issues: BundleSecurityIssue[] = [];
  const lines = sourceText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*\/\//.test(line)) continue;
    for (const rule of BUNDLE_FORBIDDEN_PATTERNS) {
      if (rule.re.test(line)) {
        issues.push({ code: rule.code, line: i + 1, desc: rule.desc });
      }
    }
  }
  return issues;
}

/**
 * Validates that a Chaos InteractionModule satisfies MetaBoard's contract
 * without throwing when probed with an unrelated event.
 */
export function validateInteractionModule(ix: InteractionModule): GameValidationReport {
  const errors: GameValidationIssue[] = [];
  const warnings: GameValidationIssue[] = [];
  const err = (code: string, message: string) => errors.push({ level: 'error', code, message });

  if (!ix || typeof ix !== 'object') {
    err('IX_INVALID', 'Interaction entry must be an object');
    return { ok: false, errors, warnings };
  }
  if (typeof ix.id !== 'string' || !VALID_GAME_ID_RE.test(ix.id)) {
    err('IX_INVALID_ID', `Interaction id "${String(ix.id)}" must match ${VALID_GAME_ID_RE}`);
  }
  if (!isLocalizedPair(ix.name)) {
    err('IX_INVALID_NAME', `Interaction "${String(ix.id)}" needs non-empty name.ru and name.en`);
  }
  if (!isLocalizedPair(ix.description)) {
    err(
      'IX_INVALID_DESCRIPTION',
      `Interaction "${String(ix.id)}" needs non-empty description.ru and description.en`
    );
  }
  if (!Array.isArray(ix.sourceGames) || ix.sourceGames.length === 0 || !ix.sourceGames.every(isNonEmptyString)) {
    err('IX_INVALID_SOURCES', `Interaction "${String(ix.id)}" must declare non-empty sourceGames[]`);
  }
  if (!Array.isArray(ix.targetGames) || ix.targetGames.length === 0 || !ix.targetGames.every(isNonEmptyString)) {
    err('IX_INVALID_TARGETS', `Interaction "${String(ix.id)}" must declare non-empty targetGames[]`);
  }
  if (typeof ix.applyEvent !== 'function') {
    err('IX_MISSING_APPLY', `Interaction "${String(ix.id)}" must implement applyEvent()`);
  }

  if (errors.length === 0) {
    try {
      const probe = ix.applyEvent(
        { gameId: '__mb_probe__', type: '__mb_probe__', seat: 0 },
        {},
        { rng: createRng(42).rng, actionSeq: 1 }
      );
      if (
        !probe ||
        typeof probe !== 'object' ||
        typeof probe.statesByGame !== 'object' ||
        probe.statesByGame === null ||
        !Array.isArray(probe.cues)
      ) {
        err(
          'IX_BAD_RETURN',
          `Interaction "${ix.id}" applyEvent() must return { statesByGame, cues[] }`
        );
      }
    } catch (e) {
      err('IX_PROBE_THREW', `Interaction "${ix.id}" applyEvent() threw on probe event: ${String(e)}`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function isLocalizedPair(v: unknown): v is LocalizedText {
  if (!v || typeof v !== 'object') return false;
  const pair = v as Partial<LocalizedText>;
  return isNonEmptyString(pair.ru) && isNonEmptyString(pair.en);
}

/**
 * Validates that a GameModule (official or community) satisfies MetaBoard's
 * unified runtime contract without throwing on malformed input or actions.
 */
export function validateGameModule(mod: GameModule<any, any>): GameValidationReport {
  const errors: GameValidationIssue[] = [];
  const warnings: GameValidationIssue[] = [];
  const err = (code: string, message: string) => errors.push({ level: 'error', code, message });
  const warn = (code: string, message: string) => warnings.push({ level: 'warning', code, message });

  if (!mod || typeof mod !== 'object') {
    err('INVALID_MODULE', 'Module export must be an object');
    return { ok: false, errors, warnings };
  }

  if (typeof mod.id !== 'string' || !VALID_GAME_ID_RE.test(mod.id)) {
    err('INVALID_ID', `Game id "${String(mod.id)}" must match ${VALID_GAME_ID_RE}`);
  }
  if (!isLocalizedPair(mod.name)) {
    err('INVALID_NAME', 'name.ru and name.en must be non-empty strings');
  }
  if (!isLocalizedPair(mod.description)) {
    err('INVALID_DESCRIPTION', 'description.ru and description.en must be non-empty strings');
  }
  if (!Number.isInteger(mod.minPlayers) || mod.minPlayers < 2 || mod.minPlayers > 6) {
    err('INVALID_MIN_PLAYERS', 'minPlayers must be an integer between 2 and 6');
  }
  if (
    !Number.isInteger(mod.maxPlayers) ||
    mod.maxPlayers < mod.minPlayers ||
    mod.maxPlayers > 6
  ) {
    err('INVALID_MAX_PLAYERS', 'maxPlayers must be an integer between minPlayers and 6');
  }
  if (!Number.isFinite(mod.estimatedRounds) || mod.estimatedRounds < 1) {
    err('INVALID_ESTIMATED_ROUNDS', 'estimatedRounds must be >= 1');
  }
  if (!isNonEmptyString(mod.accentColor)) {
    warn('MISSING_ACCENT_COLOR', 'accentColor is recommended for cohesive UI theming');
  }

  const hasRules =
    (Array.isArray(mod.rules) && mod.rules.length > 0) || typeof mod.getRules === 'function';
  if (!hasRules) {
    warn('MISSING_RULES', 'Provide rules[] or getRules() so players can read how to play');
  }

  const req = mod.surfaceRequirement;
  if (!req || typeof req !== 'object') {
    err('INVALID_SURFACE', 'surfaceRequirement is required');
  } else if (req.kind === 'grid') {
    if (
      req.minRows < 1 ||
      req.minCols < 1 ||
      req.maxRows < req.minRows ||
      req.maxCols < req.minCols ||
      req.preferredRows < req.minRows ||
      req.preferredRows > req.maxRows ||
      req.preferredCols < req.minCols ||
      req.preferredCols > req.maxCols
    ) {
      err('INVALID_GRID_BOUNDS', 'Grid surfaceRequirement bounds are inconsistent');
    }
  } else if (req.kind === 'intersections') {
    if (req.rows < 2 || req.cols < 2) {
      err('INVALID_INTERSECTIONS', 'Intersections surfaceRequirement must be at least 2x2');
    }
  } else if (req.kind !== 'overlay' && req.kind !== 'custom') {
    err('INVALID_SURFACE_KIND', `Unknown surfaceRequirement.kind: "${String((req as { kind?: unknown }).kind)}"`);
  }

  if (!Array.isArray(mod.settingsSchema)) {
    err('INVALID_SETTINGS_SCHEMA', 'settingsSchema must be an array');
  } else {
    const keys = new Set<string>();
    for (const def of mod.settingsSchema) {
      if (!isNonEmptyString(def.key) || keys.has(def.key)) {
        err('INVALID_SETTING_KEY', `Duplicate or empty setting key "${String(def.key)}"`);
      }
      keys.add(def.key);
      if (!isLocalizedPair(def.label)) {
        err('INVALID_SETTING_LABEL', `Setting "${def.key}" needs non-empty label.ru and label.en`);
      }
      if (def.type === 'select' && (!Array.isArray(def.options) || def.options.length === 0)) {
        err('INVALID_SETTING_OPTIONS', `Select setting "${def.key}" must have options[]`);
      }
    }
  }

  for (const fnName of ['createInitialState', 'projectState', 'getExpectedSeat', 'applyAction'] as const) {
    if (typeof mod[fnName] !== 'function') {
      err('MISSING_METHOD', `Missing required method: ${fnName}()`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }

  // Runtime smoke check across minPlayers (and maxPlayers if distinct)
  const tempRegistry = new GameRegistry().register(mod);
  const surfaceRes = resolveBaseSurface([mod.id], tempRegistry);
  if (!surfaceRes.ok) {
    err('SURFACE_UNRESOLVABLE', `Cannot resolve standalone surface: ${surfaceRes.reason.en}`);
    return { ok: false, errors, warnings };
  }

  const resolvedSettings = tempRegistry.resolveSettings(mod.id);
  const playerCounts =
    mod.maxPlayers > mod.minPlayers ? [mod.minPlayers, mod.maxPlayers] : [mod.minPlayers];

  for (const playerCount of playerCounts) {
    let state: unknown;
    try {
      state = mod.createInitialState({
        playerCount,
        settings: resolvedSettings,
        baseSurface: surfaceRes.surface,
        rng: createRng(1337 + playerCount).rng,
        actionSeq: 0
      });
    } catch (e) {
      err('CREATE_STATE_THREW', `createInitialState(${playerCount}P) threw: ${String(e)}`);
      continue;
    }

    try {
      const expected = mod.getExpectedSeat(state);
      if (!Number.isInteger(expected) || expected < 0 || expected >= playerCount) {
        err(
          'INVALID_EXPECTED_SEAT',
          `getExpectedSeat(${playerCount}P) returned ${String(expected)} outside [0, ${playerCount - 1}]`
        );
      }
    } catch (e) {
      err('EXPECTED_SEAT_THREW', `getExpectedSeat(${playerCount}P) threw: ${String(e)}`);
    }

    const viewers: Array<number | 'spectator'> = [
      ...Array.from({ length: playerCount }, (_, i) => i),
      'spectator'
    ];
    for (const viewer of viewers) {
      try {
        const pub = mod.projectState(state, viewer);
        if (pub === undefined) {
          err('PROJECT_UNDEFINED', `projectState(${playerCount}P, ${String(viewer)}) returned undefined`);
        } else if (typeof mod.getBoardItems === 'function') {
          const items = mod.getBoardItems(pub);
          if (!Array.isArray(items)) {
            err('BOARD_ITEMS_NOT_ARRAY', `getBoardItems(${playerCount}P) must return an array`);
          }
        }
      } catch (e) {
        err('PROJECT_THREW', `projectState(${playerCount}P, ${String(viewer)}) threw: ${String(e)}`);
      }
    }

    try {
      const badRes = mod.applyAction(
        state,
        0,
        { type: '__mb_probe_invalid__' },
        { rng: createRng(42).rng, actionSeq: 1 }
      );
      if (!badRes || badRes.ok !== false) {
        err('BAD_ACTION_ACCEPTED', `applyAction(${playerCount}P) must return { ok: false } for unknown action`);
      }
    } catch (e) {
      err('BAD_ACTION_THREW', `applyAction(${playerCount}P) threw on unknown action: ${String(e)}`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}
