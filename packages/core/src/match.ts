import { createRng, hashStringToSeed } from './rng.js';
import { resolveBaseSurface } from './surface.js';
import type { GameRegistry, InteractionRegistry } from './registry.js';
import type {
  GameOutcome,
  GameSlotState,
  LocalizedText,
  MatchConfig,
  MatchState,
  ModuleEffectCue,
  ProjectedGameSlot,
  ProjectedMatchState,
  ResolvedBaseSurface,
  RouletteMode
} from './types.js';

function nearestOddClamped(value: number, min: number, max: number): number {
  let n = Math.max(min, Math.min(max, Math.round(value)));
  if (n % 2 === 0) {
    n = n + 1 <= max ? n + 1 : n - 1;
  }
  return Math.max(min, n);
}

function computeSeriesBestOf(
  pool: readonly string[],
  paceSync: boolean,
  registry: GameRegistry
): Record<string, number> {
  const result: Record<string, number> = {};
  if (!paceSync || pool.length <= 1) {
    for (const id of pool) result[id] = 1;
    return result;
  }
  const maxEst = Math.max(...pool.map((id) => registry.require(id).estimatedRounds));
  for (const id of pool) {
    const est = Math.max(1, registry.require(id).estimatedRounds);
    result[id] = nearestOddClamped(maxEst / est, 1, 5);
  }
  return result;
}

function pickNextGame(
  state: MatchState,
  rng: ReturnType<typeof createRng>['rng']
): { gameId: string | null; bag: string[] } {
  const unfinished = state.config.pool.filter((id) => !state.slots[id].finished);
  if (unfinished.length === 0) return { gameId: null, bag: [] };
  if (unfinished.length === 1) return { gameId: unfinished[0], bag: [] };

  const mode: RouletteMode = state.config.rouletteMode;
  if (mode === 'pureRandom') {
    return { gameId: unfinished[rng.int(unfinished.length)], bag: [] };
  }

  if (mode === 'noRepeat') {
    const candidates = unfinished.filter((id) => id !== state.lastGameId);
    const pool = candidates.length > 0 ? candidates : unfinished;
    return { gameId: pool[rng.int(pool.length)], bag: [] };
  }

  // Default: 'bag' (Tetris-style shuffled bag so every game gets fair rotation)
  let bag = state.bag.filter((id) => unfinished.includes(id));
  if (bag.length === 0) {
    bag = rng.shuffle(unfinished);
    // Avoid immediate back-to-back repeat across bag boundary if possible
    if (bag.length > 1 && bag[0] === state.lastGameId) {
      const swapIdx = 1 + rng.int(bag.length - 1);
      const tmp = bag[0];
      bag[0] = bag[swapIdx];
      bag[swapIdx] = tmp;
    }
  }
  const [next, ...rest] = bag;
  return { gameId: next, bag: rest };
}

function buildSwitchCues(
  gameId: string,
  roundNumber: number,
  registry: GameRegistry
): ModuleEffectCue[] {
  const mod = registry.require(gameId);
  const cues: ModuleEffectCue[] = [];
  if (mod.switchCue) {
    cues.push({
      gameId,
      type: 'gameSwitch',
      timing: 'onSwitch',
      banner: {
        text: {
          ru: `Раунд ${roundNumber}: ${mod.name.ru}`,
          en: `Round ${roundNumber}: ${mod.name.en}`
        },
        color: mod.accentColor,
        durationMs: 1100
      },
      sound: mod.switchCue.sound,
      haptic: mod.switchCue.haptic
    });
  }
  return cues;
}

function collectTurnEntryCues(
  slot: GameSlotState | undefined,
  registry: GameRegistry,
  timing: 'immediate' | 'onSwitch',
  prevState?: unknown
): ModuleEffectCue[] {
  if (!slot || slot.finished) return [];
  const mod = registry.get(slot.gameId);
  if (!mod?.getTurnEntryCues) return [];
  const activeSeat = mod.getExpectedSeat(slot.state);
  return mod
    .getTurnEntryCues(slot.state, activeSeat, {
      fromSwitch: timing === 'onSwitch',
      prevState
    })
    .map((cue) => ({ ...cue, timing }));
}

function finalizeMatchIfDone(
  state: MatchState,
  extraCues: ModuleEffectCue[]
): MatchState {
  const unfinishedCount = state.config.pool.filter((id) => !state.slots[id].finished).length;
  const maxScore = Math.max(...state.scores);
  const leaders = state.scores
    .map((s, idx) => (s === maxScore ? idx : -1))
    .filter((idx) => idx >= 0);
  const soleLeader = leaders.length === 1 ? leaders[0] : null;
  const secondScore =
    soleLeader === null
      ? maxScore
      : Math.max(...state.scores.filter((_, idx) => idx !== soleLeader));

  const earlyWin =
    state.config.earlyMajorityWin &&
    unfinishedCount > 0 &&
    soleLeader !== null &&
    maxScore > secondScore + unfinishedCount;

  if (unfinishedCount > 0 && !earlyWin) {
    return { ...state, lastCues: extraCues };
  }

  let winnerSeat: number | null = null;
  let finishReason: LocalizedText;
  if (soleLeader !== null) {
    winnerSeat = soleLeader;
    finishReason = earlyWin
      ? { ru: 'Досрочная победа по большинству игр!', en: 'Early majority victory!' }
      : { ru: 'Победа по счёту игр!', en: 'Victory by games won!' };
  } else {
    finishReason = { ru: 'Ничья по итогам матча!', en: 'Match ended in a draw!' };
  }

  const isStandalone = state.config.pool.length === 1;
  const endCue: ModuleEffectCue = {
    gameId: state.activeGameId ?? 'match',
    type: 'matchEnd',
    ...(isStandalone
      ? {}
      : { banner: { text: finishReason, color: '#facc15', durationMs: 2200 } }),
    sound: {
      id: 'match-end',
      tones: [
        { freq: 523, durationMs: 130, wave: 'sine', gain: 0.1, filterHz: 1900 },
        { freq: 659, delayMs: 110, durationMs: 130, wave: 'sine', gain: 0.1, filterHz: 2000 },
        { freq: 784, delayMs: 220, durationMs: 130, wave: 'sine', gain: 0.1, filterHz: 2100 },
        { freq: 1046, delayMs: 330, durationMs: 300, wave: 'triangle', gain: 0.11, filterHz: 2200 }
      ]
    },
    haptic: { pattern: [30, 40, 60], reason: 'impact' }
  };

  return {
    ...state,
    phase: 'finished',
    winnerSeat,
    finishReason,
    lastCues: [...extraCues, endCue]
  };
}

function applySubMatchOutcome(
  slot: GameSlotState,
  outcome: GameOutcome,
  scores: number[],
  playerCount: number,
  baseSurface: ResolvedBaseSurface,
  nextRng: ReturnType<typeof createRng>['rng'],
  nextActionSeq: number,
  registry: GameRegistry
): {
  slot: GameSlotState;
  scores: number[];
  cues: ModuleEffectCue[];
} {
  const mod = registry.require(slot.gameId);
  const seriesWins = [...slot.seriesWins];
  const subMatchesPlayed = slot.subMatchesPlayed + 1;

  if (outcome.winnerSeat === null) {
    for (let i = 0; i < seriesWins.length; i += 1) {
      seriesWins[i] += 0.5;
    }
  } else if (outcome.winnerSeat >= 0 && outcome.winnerSeat < seriesWins.length) {
    seriesWins[outcome.winnerSeat] += 1;
  }

  const needed = Math.ceil(slot.seriesBestOf / 2);
  const seriesFinished =
    slot.seriesBestOf === 1 ||
    seriesWins.some((w) => w >= needed) ||
    subMatchesPlayed >= slot.seriesBestOf;

  const cues: ModuleEffectCue[] = [];
  const nextScores = [...scores];

  if (seriesFinished) {
    const topSeries = Math.max(...seriesWins);
    const seriesLeaders = seriesWins
      .map((w, idx) => (w === topSeries ? idx : -1))
      .filter((idx) => idx >= 0);
    let seriesWinner: number | null = null;
    if (seriesLeaders.length === 1) {
      seriesWinner = seriesLeaders[0];
      nextScores[seriesWinner] += 1;
    } else {
      for (const idx of seriesLeaders) {
        nextScores[idx] += 0.5;
      }
    }

    const seriesText = seriesWins.join(':');
    const seriesOutcome: GameOutcome = {
      winnerSeat: seriesWinner,
      reason: outcome.reason,
      reasonText:
        slot.seriesBestOf > 1
          ? {
              ru: `Серия ${mod.name.ru} завершена (${seriesText})`,
              en: `${mod.name.en} series finished (${seriesText})`
            }
          : outcome.reasonText
    };

    cues.push({
      gameId: slot.gameId,
      type: 'gameWon',
      banner: {
        text: {
          ru:
            seriesWinner === null
              ? `${mod.name.ru}: НИЧЬЯ`
              : `${mod.name.ru}: победил И${seriesWinner + 1}!`,
          en:
            seriesWinner === null
              ? `${mod.name.en}: DRAW`
              : `${mod.name.en}: P${seriesWinner + 1} WINS!`
        },
        color: mod.accentColor,
        durationMs: 1800
      },
      sound: {
        id: 'game-win',
        tones: [
          { freq: 440, durationMs: 110, wave: 'sine', gain: 0.1, filterHz: 1800 },
          { freq: 554, delayMs: 95, durationMs: 110, wave: 'sine', gain: 0.1, filterHz: 1900 },
          { freq: 659, delayMs: 190, durationMs: 240, wave: 'triangle', gain: 0.11, filterHz: 2000 }
        ]
      },
      haptic: { pattern: [25, 30, 45], reason: 'impact' }
    });

    return {
      slot: {
        ...slot,
        seriesWins,
        subMatchesPlayed,
        finished: true,
        seriesOutcome,
        lastTouchedSeq: nextActionSeq
      },
      scores: nextScores,
      cues
    };
  }

  // Pace Sync: start next sub-match in this game's series!
  const freshState = mod.createInitialState({
    playerCount,
    settings: slot.settings,
    baseSurface,
    rng: nextRng,
    actionSeq: nextActionSeq
  });

  const seriesText = seriesWins.join(':');
  cues.push({
    gameId: slot.gameId,
    type: 'seriesNext',
    banner: {
      text: {
        ru: `${mod.name.ru} • серия ${seriesText} — новая партия!`,
        en: `${mod.name.en} • series ${seriesText} — next match!`
      },
      color: mod.accentColor,
      durationMs: 1600
    },
    sound: {
      id: 'series-next',
      tones: [
        { freq: 392, durationMs: 105, wave: 'sine', gain: 0.09, filterHz: 1600 },
        { freq: 523, delayMs: 85, durationMs: 170, wave: 'triangle', gain: 0.09, filterHz: 1800 }
      ]
    }
  });

  return {
    slot: {
      ...slot,
      seriesWins,
      subMatchesPlayed,
      finished: false,
      seriesOutcome: null,
      state: freshState,
      roundStarterSeat: null,
      starterTurnDone: false,
      lastTouchedSeq: nextActionSeq
    },
    scores: nextScores,
    cues
  };
}

export function createMatch(
  config: MatchConfig,
  registry: GameRegistry,
  playerCount = 2
): MatchState {
  if (config.pool.length === 0) {
    throw new Error('Match pool must contain at least one game');
  }
  const safePlayerCount = Math.max(2, Math.min(6, Math.round(playerCount)));
  const seed = config.seed ?? hashStringToSeed(`${Date.now()}-${Math.random()}`);
  const { rng, getState } = createRng(seed);

  const uniquePool = [...new Set(config.pool)];
  for (const id of uniquePool) {
    const mod = registry.require(id);
    if (safePlayerCount < mod.minPlayers || safePlayerCount > mod.maxPlayers) {
      throw new Error(`Game "${id}" does not support ${safePlayerCount} players`);
    }
  }
  const surfaceRes = resolveBaseSurface(uniquePool, registry);
  if (!surfaceRes.ok) {
    throw new Error(`Incompatible game pool base surface: ${surfaceRes.reason.en}`);
  }
  const baseSurface = surfaceRes.surface;
  const bestOfMap = computeSeriesBestOf(uniquePool, config.paceSync, registry);
  const slots: Record<string, GameSlotState> = {};

  for (const id of uniquePool) {
    const mod = registry.require(id);
    const settings = registry.resolveSettings(id, config.gameSettings[id]);
    const initialState = mod.createInitialState({
      playerCount: safePlayerCount,
      settings,
      baseSurface,
      rng,
      actionSeq: 0
    });
    slots[id] = {
      gameId: id,
      settings,
      seriesBestOf: bestOfMap[id],
      seriesWins: Array(safePlayerCount).fill(0),
      subMatchesPlayed: 0,
      finished: false,
      seriesOutcome: null,
      state: initialState,
      roundsPlayed: 0,
      roundStarterSeat: null,
      starterTurnDone: false,
      lastTouchedSeq: 0
    };
  }

  const normalizedConfig: MatchConfig = {
    ...config,
    pool: uniquePool,
    seed
  };

  const draft: MatchState = {
    phase: 'playing',
    playerCount: safePlayerCount,
    config: normalizedConfig,
    baseSurface,
    rngState: getState(),
    actionSeq: 0,
    roundNumber: 1,
    activeGameId: null,
    lastGameId: null,
    bag: [],
    scores: Array(safePlayerCount).fill(0),
    slots,
    winnerSeat: null,
    finishReason: null,
    lastCues: [],
    cueEpoch: 1
  };

  const picked = pickNextGame(draft, rng);
  const activeGameId = picked.gameId;
  const switchCues = uniquePool.length > 1 && activeGameId ? buildSwitchCues(activeGameId, 1, registry) : [];

  return {
    ...draft,
    activeGameId,
    bag: picked.bag,
    rngState: getState(),
    lastCues: switchCues
  };
}

export type MatchActionResult =
  | { ok: true; state: MatchState }
  | { ok: false; error: string };

export function applyMatchAction(
  state: MatchState,
  seat: number,
  action: unknown,
  registry: GameRegistry,
  interactionRegistry?: InteractionRegistry
): MatchActionResult {
  if (state.phase !== 'playing' || !state.activeGameId) {
    return { ok: false, error: 'MATCH_NOT_ACTIVE' };
  }
  const gameId = state.activeGameId;
  const slot = state.slots[gameId];
  const mod = registry.require(gameId);

  const { rng, getState } = createRng(state.rngState);
  const nextSeq = state.actionSeq + 1;

  const result = mod.applyAction(slot.state, seat, action, { rng, actionSeq: nextSeq });
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  let nextSlots: Record<string, GameSlotState> = {
    ...state.slots,
    [gameId]: {
      ...slot,
      state: result.state,
      lastTouchedSeq: nextSeq
    }
  };
  let nextScores = [...state.scores];
  const collectedCues: ModuleEffectCue[] = [...result.cues];

  // Phase 3: run enabled interaction modules when dependentMode is active
  if (
    state.config.dependentMode &&
    interactionRegistry &&
    state.config.interactionIds.length > 0
  ) {
    let statesByGame: Record<string, unknown> = {};
    for (const id of state.config.pool) {
      if (!nextSlots[id].finished) {
        statesByGame[id] = nextSlots[id].state;
      }
    }
    for (const modId of state.config.interactionIds) {
      const ix = interactionRegistry.get(modId);
      if (!ix) continue;
      for (const ev of result.events) {
        if (!ix.sourceGames.includes(ev.gameId)) continue;
        const hasLiveTarget = ix.targetGames.some(
          (tgt) => tgt !== ev.gameId && tgt in statesByGame
        );
        if (!hasLiveTarget) continue;
        const ixRes = ix.applyEvent(ev, statesByGame, { rng, actionSeq: nextSeq });
        statesByGame = ixRes.statesByGame;
        collectedCues.push(...ixRes.cues);
      }
    }
    for (const id of Object.keys(statesByGame)) {
      if (statesByGame[id] !== nextSlots[id].state) {
        nextSlots = {
          ...nextSlots,
          [id]: { ...nextSlots[id], state: statesByGame[id], lastTouchedSeq: nextSeq }
        };
      }
    }
  }

  // Handle sub-match completion (with optional Pace Sync series)
  if (result.outcome) {
    const applied = applySubMatchOutcome(
      nextSlots[gameId],
      result.outcome,
      nextScores,
      state.playerCount,
      state.baseSurface,
      rng,
      nextSeq,
      registry
    );
    nextSlots[gameId] = applied.slot;
    nextScores = applied.scores;
    collectedCues.push(...applied.cues);
  }

  let nextState: MatchState = {
    ...state,
    actionSeq: nextSeq,
    slots: nextSlots,
    scores: nextScores,
    rngState: getState(),
    cueEpoch: state.cueEpoch + 1
  };

  if (result.roundCompleted) {
    nextSlots = {
      ...nextSlots,
      [gameId]: {
        ...nextSlots[gameId],
        roundsPlayed: nextSlots[gameId].roundsPlayed + 1
      }
    };
    nextState = { ...nextState, slots: nextSlots };

    const checked = finalizeMatchIfDone(
      { ...nextState, lastGameId: gameId },
      collectedCues
    );
    if (checked.phase === 'finished') {
      return { ok: true, state: checked };
    }

    const picked = pickNextGame(checked, rng);
    const nextRound = state.roundNumber + 1;
    const isSwitch = Boolean(picked.gameId && picked.gameId !== gameId);
    const entryTiming: 'immediate' | 'onSwitch' = isSwitch ? 'onSwitch' : 'immediate';
    const entryCues = picked.gameId
      ? collectTurnEntryCues(
          checked.slots[picked.gameId],
          registry,
          entryTiming,
          picked.gameId === gameId ? slot.state : undefined
        )
      : [];
    const switchCues =
      state.config.pool.length <= 1
        ? entryCues
        : isSwitch && picked.gameId
          ? [...buildSwitchCues(picked.gameId, nextRound, registry), ...entryCues]
          : picked.gameId
            ? [
                {
                  gameId: picked.gameId,
                  type: 'roundNext',
                  banner: {
                    text: {
                      ru: `Раунд ${nextRound}: ${registry.require(picked.gameId).name.ru}`,
                      en: `Round ${nextRound}: ${registry.require(picked.gameId).name.en}`
                    },
                    color: registry.require(picked.gameId).accentColor,
                    durationMs: 900
                  }
                },
                ...entryCues
              ]
            : [];

    nextState = {
      ...checked,
      roundNumber: nextRound,
      activeGameId: picked.gameId,
      lastGameId: gameId,
      bag: picked.bag,
      rngState: getState(),
      lastCues: [...collectedCues, ...switchCues]
    };
  } else {
    const entryCues = collectTurnEntryCues(nextState.slots[gameId], registry, 'immediate', slot.state);
    nextState = {
      ...nextState,
      lastCues: [...collectedCues, ...entryCues]
    };
  }

  return { ok: true, state: nextState };
}

export function resignGame(
  state: MatchState,
  seat: number,
  gameId: string,
  registry: GameRegistry
): MatchActionResult {
  if (state.phase !== 'playing') return { ok: false, error: 'MATCH_NOT_ACTIVE' };
  const slot = state.slots[gameId];
  if (!slot || slot.finished) return { ok: false, error: 'GAME_ALREADY_FINISHED' };
  const mod = registry.require(gameId);

  const scores = [...state.scores];
  let winnerSeat: number | null = null;
  if (state.playerCount === 2) {
    winnerSeat = seat === 0 ? 1 : 0;
    scores[winnerSeat] += 1;
  } else {
    const others = scores
      .map((s, idx) => (idx === seat ? -Infinity : s))
      .reduce((m, s) => Math.max(m, s), -Infinity);
    const leaders = scores
      .map((s, idx) => (idx !== seat && s === others ? idx : -1))
      .filter((idx) => idx >= 0);
    if (leaders.length === 1) {
      winnerSeat = leaders[0];
      scores[winnerSeat] += 1;
    }
  }

  const forfeitOutcome: GameOutcome = {
    winnerSeat,
    reason: 'RESIGNED',
    reasonText: {
      ru: `Игрок ${seat + 1} сдался в «${mod.name.ru}»`,
      en: `Player ${seat + 1} resigned in ${mod.name.en}`
    }
  };

  const nextSlots: Record<string, GameSlotState> = {
    ...state.slots,
    [gameId]: {
      ...slot,
      finished: true,
      seriesOutcome: forfeitOutcome,
      lastTouchedSeq: state.actionSeq + 1
    }
  };

  const cue: ModuleEffectCue = {
    gameId,
    type: 'resignGame',
    banner: { text: forfeitOutcome.reasonText, color: mod.accentColor, durationMs: 1600 }
  };

  const { rng, getState } = createRng(state.rngState);
  const base: MatchState = {
    ...state,
    actionSeq: state.actionSeq + 1,
    slots: nextSlots,
    scores,
    cueEpoch: state.cueEpoch + 1
  };

  const checked = finalizeMatchIfDone(base, [cue]);
  if (checked.phase === 'finished') {
    return { ok: true, state: checked };
  }

  if (state.activeGameId === gameId) {
    const picked = pickNextGame({ ...checked, lastGameId: gameId }, rng);
    const nextRound = state.roundNumber + 1;
    const switchCues = picked.gameId
      ? [
          ...buildSwitchCues(picked.gameId, nextRound, registry),
          ...collectTurnEntryCues(checked.slots[picked.gameId], registry, 'onSwitch')
        ]
      : [];
    return {
      ok: true,
      state: {
        ...checked,
        roundNumber: nextRound,
        activeGameId: picked.gameId,
        lastGameId: gameId,
        bag: picked.bag,
        rngState: getState(),
        lastCues: [cue, ...switchCues]
      }
    };
  }

  return { ok: true, state: { ...checked, rngState: getState() } };
}

export function resignMatch(state: MatchState, seat: number): MatchActionResult {
  if (state.phase !== 'playing') return { ok: false, error: 'MATCH_NOT_ACTIVE' };
  let winnerSeat: number | null = null;
  if (state.playerCount === 2) {
    winnerSeat = seat === 0 ? 1 : 0;
  } else {
    const top = state.scores
      .map((s, idx) => (idx === seat ? -Infinity : s))
      .reduce((m, s) => Math.max(m, s), -Infinity);
    const leaders = state.scores
      .map((s, idx) => (idx !== seat && s === top ? idx : -1))
      .filter((idx) => idx >= 0);
    winnerSeat = leaders.length === 1 ? leaders[0] : null;
  }
  const reason: LocalizedText = {
    ru: `Игрок ${seat + 1} сдался`,
    en: `Player ${seat + 1} resigned`
  };
  return {
    ok: true,
    state: {
      ...state,
      phase: 'finished',
      winnerSeat,
      finishReason: reason,
      cueEpoch: state.cueEpoch + 1,
      lastCues: [
        {
          gameId: 'match',
          type: 'resignMatch',
          banner: { text: reason, color: '#ef4444', durationMs: 2000 }
        }
      ]
    }
  };
}

export function projectMatchState(
  state: MatchState,
  viewerSeat: number | 'spectator',
  registry: GameRegistry
): ProjectedMatchState {
  const slots: Record<string, ProjectedGameSlot> = {};
  for (const id of state.config.pool) {
    const slot = state.slots[id];
    const mod = registry.require(id);
    const publicState = mod.projectState(slot.state, viewerSeat);
    slots[id] = {
      gameId: id,
      seriesBestOf: slot.seriesBestOf,
      seriesWins: [...slot.seriesWins],
      subMatchesPlayed: slot.subMatchesPlayed,
      finished: slot.finished,
      seriesOutcome: slot.seriesOutcome,
      expectedSeat: mod.getExpectedSeat(slot.state),
      roundsPlayed: slot.roundsPlayed,
      lastTouchedSeq: slot.lastTouchedSeq,
      publicState,
      boardItems: mod.getBoardItems ? mod.getBoardItems(publicState) : [],
      summaryBadge: mod.getSummaryBadge ? mod.getSummaryBadge(publicState) : null
    };
  }

  return {
    phase: state.phase,
    playerCount: state.playerCount,
    config: state.config,
    baseSurface: state.baseSurface,
    roundNumber: state.roundNumber,
    activeGameId: state.activeGameId,
    lastGameId: state.lastGameId,
    scores: [...state.scores],
    slots,
    winnerSeat: state.winnerSeat,
    finishReason: state.finishReason,
    viewerSeat,
    lastCues: state.lastCues,
    cueEpoch: state.cueEpoch
  };
}
