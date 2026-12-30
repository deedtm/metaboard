import {
  createDefaultGameRegistry,
  createDefaultInteractionRegistry,
  type ModuleEffectCue
} from '@metaboard/core';
import {
  LocalSandboxTransport,
  WebSocketTransport,
  type PublicLobbySummary,
  type RoomSnapshot,
  type Transport,
  type TransportStatus
} from '@metaboard/proto';
import {
  diagnoseConnectionFailure,
  type ConnectionHint
} from './state/connectionDiag.js';
import {
  createDefaultLobbyFilter,
  fetchPublicLobbies,
  type LobbyFilterState
} from './state/lobbyBrowser.js';
import {
  getDefaultCatalogUrl,
  getLoadedCommunityHash,
  loadCommunityGameBundle,
  loadSavedGames,
  saveSavedGames,
  syncSavedGamesWithCatalog,
  unloadCommunityGame,
  type SavedCommunityGame
} from './state/catalog.js';
import {
  buildPackShareUrl,
  buildProfileShareUrl,
  compactCatalogRefs,
  parseShareInput,
  type PackSharePayload,
  type ProfileSharePayload,
  type SharePayload
} from './state/profileShare.js';
import {
  applyPhantomOpacity,
  applyTheme,
  clampPhantomOpacity,
  loadLastMatchConfig,
  loadPrefs,
  pickRandomNickname,
  resolveServerWsUrl,
  saveLastMatchConfig,
  savePrefs,
  type UserPrefs
} from './state/prefs.js';
import {
  clearActiveBanners,
  dispatchModuleCues,
  hydrateActiveBanners
} from './feedback/banners.js';
import { playUiTap, unlockAudio } from './feedback/sound.js';
import { getClientGamePlugin, resetAllClientGamePlugins } from './games/index.js';
import { createConnectHintEl, renderHomeView } from './ui/homeView.js';
import { renderLobbiesPanel, type LobbiesPanelEl } from './ui/lobbiesPanel.js';
import { renderCatalogModal, type CatalogTab } from './ui/catalogModal.js';
import {
  renderImportConfirmModal,
  renderPackShareModal,
  renderProfileTransferModal
} from './ui/shareModal.js';
import {
  renderGameSettingsModal,
  renderLobbyView,
  type LobbyPaneIndex,
  type LobbyViewCallbacks,
  type SettingsModalEl
} from './ui/lobbyView.js';
import { renderMatchView } from './ui/matchView.js';
import { renderResultModal } from './ui/resultModal.js';
import { renderRulesHost, type RulesTab } from './ui/rulesPanel.js';
import { updateArcadeBackdrop } from './ui/backdrop.js';
import { createIcon } from './ui/icons.js';
import { UI, formatConnectionHint, localizeError, t } from './i18n.js';
import './styles/main.css';

const SESSION_KEY = 'metaboard_session_v1';
const FINAL_MOVE_PAUSE_MS = 1500;
const GAME_SWITCH_PAUSE_MS = 1000;

const appEl = document.getElementById('app')!;
const registry = createDefaultGameRegistry();
const interactionRegistry = createDefaultInteractionRegistry();

function ensureAmbientBackdrop(): void {
  document.querySelector('.mb-ambient-bg')?.remove();
}

let prefs: UserPrefs = loadPrefs();
applyTheme(prefs.theme);
applyPhantomOpacity(prefs.phantomOpacity);

let transport: Transport | null = null;
let room: RoomSnapshot | null = null;
let transportStatus: TransportStatus = 'disconnected';
let connectionHint: ConnectionHint | null = null;
let connectAttemptSeq = 0;
let publicLobbies: PublicLobbySummary[] = [];
let lobbiesLoading = false;
let lobbiesError = false;
let lobbyFilter: LobbyFilterState = createDefaultLobbyFilter();
let lobbyFiltersOpen = false;
let lobbiesPollTimer: ReturnType<typeof setInterval> | null = null;
let activeLobbiesPanel: LobbiesPanelEl | null = null;
let lobbiesFetchSeq = 0;
let savedGames: SavedCommunityGame[] = loadSavedGames();
let communityLoadErrors: Record<string, string> = {};
const autoLoadingCatalogIds = new Set<string>();
let catalogOpen = false;
let catalogTab: CatalogTab = 'browse';
let transferModalOpen = false;
let packShareIds: string[] | null = null;
let pendingImport: ProfileSharePayload | PackSharePayload | null = null;
let errorText: string | null = null;
let hidePhantoms = false;
let lastCueEpoch = 0;
let clientSettingsOpen = false;
let localConfigDirty = false;
let lobbyActivePane: LobbyPaneIndex = 1;
let activeGameSettingsId: string | null = null;
let activeGameSettingsEl: SettingsModalEl | null = null;
let matchMenuOpen = false;
let wasMatchMenuOpen = false;
let rulesOpen = false;
let wasRulesOpen = false;
let rulesTab: RulesTab = 'games';
let activeRulesHost: HTMLElement | null = null;
let lastRulesActiveGameId: string | null = null;
let resultModalReady = false;
let resultRevealTimer: ReturnType<typeof setTimeout> | null = null;
let switchPreviewRoom: RoomSnapshot | null = null;
let switchPreviewTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSwitchCues: ModuleEffectCue[] = [];
let switchInAnimPending = false;
let errorToastTimer: ReturnType<typeof setTimeout> | null = null;
let prevSubMatches: Record<string, number> = {};

function scheduleErrorDismiss(): void {
  if (errorToastTimer) clearTimeout(errorToastTimer);
  errorToastTimer = setTimeout(() => {
    errorToastTimer = null;
    if (errorText && room?.phase === 'playing') {
      errorText = null;
      render();
    }
  }, 3200);
}

function clearSwitchPreview(): void {
  if (switchPreviewTimer) {
    clearTimeout(switchPreviewTimer);
    switchPreviewTimer = null;
  }
  switchPreviewRoom = null;
  pendingSwitchCues = [];
  switchInAnimPending = false;
}

function handleIncomingRoomState(prevRoom: RoomSnapshot | null, nextRoom: RoomSnapshot): void {
  const prevPhase = prevRoom?.phase;
  const prevGameId = prevRoom?.match?.activeGameId;
  const nextGameId = nextRoom.match?.activeGameId;

  if (nextRoom.phase === 'finished') {
    clearSwitchPreview();
    if (prevPhase !== 'finished') {
      matchMenuOpen = false;
      rulesOpen = false;
      clearResultTimer();
      scheduleResultReveal();
    }
    return;
  }

  if (nextRoom.phase !== 'playing') {
    clearSwitchPreview();
    return;
  }

  if (prevPhase !== 'playing') {
    clearSwitchPreview();
    activeGameSettingsId = null;
    activeGameSettingsEl = null;
    clientSettingsOpen = false;
    matchMenuOpen = false;
    rulesOpen = false;
    clearResultTimer();
    clearActiveBanners();
    resetAllClientGamePlugins();
    prevSubMatches = {};
    lastCueEpoch = 0;
    return;
  }

  // Pre-switch viewing pause: show the previous game's final move for 1s before switching!
  if (prevGameId && nextGameId && prevGameId !== nextGameId && prevRoom?.match && nextRoom.match) {
    const isOnSwitchCue = (c: ModuleEffectCue) =>
      c.timing === 'onSwitch' || c.type === 'gameSwitch' || c.type === 'roundNext';
    if (switchPreviewRoom?.match) {
      // A second switch arrived mid-pause: keep preview metadata fresh and swap pending switch cues to the latest game!
      const previewGameId = switchPreviewRoom.match.activeGameId!;
      const prevPreviewSlot = switchPreviewRoom.match.slots[previewGameId];
      const incomingSlot = nextRoom.match.slots[previewGameId];
      const keepSlot =
        Boolean(prevPreviewSlot && incomingSlot && incomingSlot.subMatchesPlayed > prevPreviewSlot.subMatchesPlayed);
      pendingSwitchCues = nextRoom.match.lastCues.filter(isOnSwitchCue);
      switchPreviewRoom = {
        ...nextRoom,
        match: {
          ...nextRoom.match,
          activeGameId: previewGameId,
          roundNumber: switchPreviewRoom.match.roundNumber,
          slots: keepSlot ? { ...nextRoom.match.slots, [previewGameId]: prevPreviewSlot } : nextRoom.match.slots,
          lastCues: switchPreviewRoom.match.lastCues
        }
      };
      return;
    }
    clearSwitchPreview();
    const actionCues = nextRoom.match.lastCues.filter((c) => !isOnSwitchCue(c));
    pendingSwitchCues = nextRoom.match.lastCues.filter(isOnSwitchCue);

    const prevSlot = prevRoom.match.slots[prevGameId];
    const nextSlot = nextRoom.match.slots[prevGameId];
    const preservePrevSlot =
      Boolean(prevSlot && nextSlot && nextSlot.subMatchesPlayed > prevSlot.subMatchesPlayed);
    const previewSlots = preservePrevSlot
      ? { ...nextRoom.match.slots, [prevGameId]: prevSlot }
      : nextRoom.match.slots;

    switchPreviewRoom = {
      ...nextRoom,
      match: {
        ...nextRoom.match,
        activeGameId: prevGameId,
        roundNumber: prevRoom.match.roundNumber,
        slots: previewSlots,
        lastCues: actionCues
      }
    };
    switchPreviewTimer = setTimeout(() => {
      switchPreviewTimer = null;
      switchPreviewRoom = null;
      const toDispatch = pendingSwitchCues;
      pendingSwitchCues = [];
      switchInAnimPending = true;
      if (room?.match && toDispatch.length > 0) {
        lastCueEpoch = room.match.cueEpoch;
        render();
        const bannerLayer = document.querySelector<HTMLElement>('.mb-banner-layer');
        const splashLayer = document.querySelector<HTMLElement>('.mb-splash-layer');
        const boardStage = document.querySelector<HTMLElement>('.mb-board-stage');
        dispatchModuleCues(toDispatch, {
          viewerSeat: room.yourSeat,
          lang: prefs.lang,
          soundEnabled: prefs.soundEnabled,
          hapticsEnabled: prefs.hapticsEnabled,
          bannerContainer: bannerLayer,
          splashContainer: splashLayer,
          shakeTarget: boardStage,
          players: room.players,
          isSandbox: room.mode === 'sandbox'
        });
      } else {
        render();
      }
    }, GAME_SWITCH_PAUSE_MS);
  } else if (switchPreviewRoom?.match && nextRoom.match) {
    // Non-switch broadcast during pause (spectator join, disconnect, timer update): refresh metadata!
    const previewId = switchPreviewRoom.match.activeGameId!;
    const prevPreviewSlot = switchPreviewRoom.match.slots[previewId];
    const incomingSlot = nextRoom.match.slots[previewId];
    const keepSlot =
      Boolean(prevPreviewSlot && incomingSlot && incomingSlot.subMatchesPlayed > prevPreviewSlot.subMatchesPlayed);
    switchPreviewRoom = {
      ...nextRoom,
      match: {
        ...nextRoom.match,
        activeGameId: previewId,
        roundNumber: switchPreviewRoom.match.roundNumber,
        slots: keepSlot ? { ...nextRoom.match.slots, [previewId]: prevPreviewSlot } : nextRoom.match.slots,
        lastCues: switchPreviewRoom.match.lastCues
      }
    };
  }
}

function syncPluginSubMatchResets(nextRoom: RoomSnapshot | null): void {
  if (!nextRoom?.match || nextRoom.phase !== 'playing') {
    prevSubMatches = {};
    return;
  }
  const nextCounts: Record<string, number> = {};
  for (const [gameId, slot] of Object.entries(nextRoom.match.slots)) {
    const prev = prevSubMatches[gameId];
    if (prev !== undefined && slot.subMatchesPlayed > prev) {
      getClientGamePlugin(gameId)?.resetUiState?.();
    }
    nextCounts[gameId] = slot.subMatchesPlayed;
  }
  prevSubMatches = nextCounts;
}

function clearResultTimer(): void {
  if (resultRevealTimer) {
    clearTimeout(resultRevealTimer);
    resultRevealTimer = null;
  }
  resultModalReady = false;
}

function scheduleResultReveal(): void {
  if (resultModalReady || resultRevealTimer) return;
  resultRevealTimer = setTimeout(() => {
    resultRevealTimer = null;
    resultModalReady = true;
    render();
  }, FINAL_MOVE_PAUSE_MS);
}

function persistSession(r: RoomSnapshot | null): void {
  if (!r || r.mode !== 'online' || !r.sessionToken) {
    sessionStorage.removeItem(SESSION_KEY);
    return;
  }
  sessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ code: r.code, sessionToken: r.sessionToken })
  );
}

function updatePrefs(patch: Partial<UserPrefs>, shouldRerender = true): void {
  const nextPatch =
    patch.phantomOpacity !== undefined
      ? { ...patch, phantomOpacity: clampPhantomOpacity(patch.phantomOpacity) }
      : patch;
  prefs = { ...prefs, ...nextPatch };
  if (patch.serverUrl !== undefined && !room && transport) {
    transport.close();
    transport = null;
    transportStatus = 'disconnected';
    connectionHint = null;
    connectAttemptSeq += 1;
  }
  if (patch.serverUrl !== undefined && !room) {
    publicLobbies = [];
    lobbiesError = false;
    refreshPublicLobbies(true);
  }
  if (nextPatch.theme) {
    applyTheme(nextPatch.theme);
  }
  if (nextPatch.phantomOpacity !== undefined) {
    applyPhantomOpacity(nextPatch.phantomOpacity);
  }
  savePrefs(prefs);
  if (shouldRerender) render();
}

function syncRulesHost(targetRoom: RoomSnapshot): void {
  const prevBody = activeRulesHost?.querySelector<HTMLElement>('.mb-rules-body');
  const prevTab = prevBody?.dataset.rulesTabBody ?? null;
  const savedScroll = prevBody && prevTab === rulesTab ? prevBody.scrollTop : 0;
  const nextActiveGameId =
    targetRoom.phase === 'playing' || targetRoom.phase === 'finished'
      ? (targetRoom.match?.activeGameId ?? null)
      : null;
  const activeGameSwitched = nextActiveGameId !== lastRulesActiveGameId;
  lastRulesActiveGameId = nextActiveGameId;

  let openGameIds: Set<string> | null = null;
  if (rulesOpen && prevBody && prevTab === 'games' && rulesTab === 'games' && !activeGameSwitched) {
    openGameIds = new Set<string>();
    for (const el of prevBody.querySelectorAll<HTMLDetailsElement>('details[data-rules-game-id][open]')) {
      const id = el.dataset.rulesGameId;
      if (id) openGameIds.add(id);
    }
  }

  const animateOpen = rulesOpen && !wasRulesOpen;
  wasRulesOpen = rulesOpen;

  const nextHost = renderRulesHost({
    room: targetRoom,
    registry,
    interactionRegistry,
    prefs,
    open: rulesOpen,
    tab: rulesTab,
    animateOpen,
    focusGameId: activeGameSettingsId,
    openGameIds,
    onOpen(tab) {
      rulesOpen = true;
      if (tab) rulesTab = tab;
      render();
    },
    onClose() {
      rulesOpen = false;
      render();
    },
    onSelectTab(tab) {
      rulesTab = tab;
      render();
    }
  });

  if (activeRulesHost && activeRulesHost.parentNode === appEl) {
    appEl.replaceChild(nextHost, activeRulesHost);
  } else {
    appEl.appendChild(nextHost);
  }
  activeRulesHost = nextHost;

  if (rulesOpen && savedScroll > 0) {
    const nextBody = nextHost.querySelector<HTMLElement>('.mb-rules-body');
    if (nextBody) nextBody.scrollTop = savedScroll;
  }
}

function buildCurrentProfileShareUrl(): string {
  const lastCfg = loadLastMatchConfig();
  return buildProfileShareUrl(location.href, {
    v: 1,
    kind: 'profile',
    nickname: prefs.nickname,
    avatarId: prefs.avatarId,
    theme: prefs.theme,
    lang: prefs.lang,
    boardViewMode: prefs.boardViewMode,
    phantomOpacity: prefs.phantomOpacity,
    soundEnabled: prefs.soundEnabled,
    hapticsEnabled: prefs.hapticsEnabled,
    savedGameIds: savedGames.map((g) => g.id),
    savedGames: compactCatalogRefs(savedGames),
    ...(lastCfg?.pool?.length ? { lastPool: lastCfg.pool } : {})
  });
}

function buildPackUrlForIds(gameIds: readonly string[]): string {
  const refs = compactCatalogRefs(savedGames.filter((g) => gameIds.includes(g.id)));
  return buildPackShareUrl(location.href, {
    v: 1,
    kind: 'pack',
    gameIds: [...gameIds],
    ...(refs.length > 0 ? { communityEntries: refs } : {})
  });
}

async function hydrateSavedCommunityGames(): Promise<void> {
  if (savedGames.length === 0) return;
  const syncRes = await syncSavedGamesWithCatalog(savedGames, getDefaultCatalogUrl());
  if (syncRes.changed) {
    savedGames = syncRes.nextSavedGames;
    saveSavedGames(savedGames);
  }
  const nextErrors: Record<string, string> = {};
  await Promise.all(
    savedGames.map(async (entry) => {
      const loadedHash = getLoadedCommunityHash(entry.id);
      const needsReload =
        !registry.has(entry.id) ||
        (Boolean(entry.sha256) && loadedHash !== entry.sha256!.toLowerCase());
      if (!needsReload) return;
      try {
        await loadCommunityGameBundle(entry, registry, interactionRegistry);
      } catch (err) {
        nextErrors[entry.id] = err instanceof Error ? err.message : String(err);
      }
    })
  );
  communityLoadErrors = nextErrors;
  render();
}

function ensureRoomCatalogBundlesLoaded(snapshot: RoomSnapshot): void {
  const entries = snapshot.catalogEntries;
  if (!entries || entries.length === 0) return;
  for (const entry of entries) {
    if (!entry?.id || autoLoadingCatalogIds.has(entry.id)) continue;
    const loadedHash = getLoadedCommunityHash(entry.id);
    const needsReload =
      !registry.has(entry.id) ||
      (Boolean(entry.sha256) && loadedHash !== entry.sha256!.toLowerCase());
    if (!needsReload) continue;
    autoLoadingCatalogIds.add(entry.id);
    loadCommunityGameBundle(
      { id: entry.id, bundleUrl: entry.bundleUrl, sha256: entry.sha256, source: 'catalog' },
      registry,
      interactionRegistry
    )
      .then(() => {
        delete communityLoadErrors[entry.id];
        render();
      })
      .catch((err) => {
        communityLoadErrors[entry.id] = err instanceof Error ? err.message : String(err);
        render();
      })
      .finally(() => {
        autoLoadingCatalogIds.delete(entry.id);
      });
  }
}

async function applyImportedSharePayload(payload: SharePayload): Promise<void> {
  if (payload.kind === 'profile') {
    updatePrefs(
      {
        nickname: payload.nickname,
        avatarId: payload.avatarId,
        theme: payload.theme,
        lang: payload.lang,
        boardViewMode: payload.boardViewMode,
        phantomOpacity: payload.phantomOpacity,
        soundEnabled: payload.soundEnabled,
        hapticsEnabled: payload.hapticsEnabled
      },
      false
    );
    if (payload.savedGames && payload.savedGames.length > 0) {
      const existing = new Set(savedGames.map((g) => g.id));
      for (const ref of payload.savedGames) {
        if (existing.has(ref.id)) continue;
        const entry: SavedCommunityGame = {
          id: ref.id,
          version: ref.version ?? '0.1.0',
          name: ref.name ?? { ru: ref.id, en: ref.id },
          description: { ru: '', en: '' },
          author: { name: ref.authorName ?? 'Community' },
          tags: [],
          minPlayers: 2,
          maxPlayers: 2,
          surfaceKind: 'grid',
          accentColor: '#6f52d4',
          bundleUrl: ref.bundleUrl,
          ...(ref.sha256 ? { sha256: ref.sha256 } : {}),
          downloads: 0,
          tier: 'community',
          publishedAt: new Date().toISOString(),
          source: 'catalog',
          sandboxOnly: false,
          savedAt: Date.now()
        };
        savedGames = [...savedGames, entry];
        existing.add(entry.id);
      }
      saveSavedGames(savedGames);
      await hydrateSavedCommunityGames();
    }
    if (payload.lastPool && payload.lastPool.length > 0) {
      const prev = loadLastMatchConfig();
      saveLastMatchConfig({
        pool: payload.lastPool,
        gameSettings: prev?.gameSettings ?? {},
        rouletteMode: prev?.rouletteMode ?? 'bag',
        paceSync: prev?.paceSync ?? false,
        earlyMajorityWin: prev?.earlyMajorityWin ?? true,
        turnTimerSec: prev?.turnTimerSec ?? null,
        dependentMode: prev?.dependentMode ?? false,
        interactionIds: prev?.interactionIds ?? []
      });
    }
  } else {
    if (payload.communityEntries && payload.communityEntries.length > 0) {
      const existing = new Set(savedGames.map((g) => g.id));
      for (const ref of payload.communityEntries) {
        if (existing.has(ref.id)) continue;
        const entry: SavedCommunityGame = {
          id: ref.id,
          version: ref.version ?? '0.1.0',
          name: ref.name ?? { ru: ref.id, en: ref.id },
          description: { ru: '', en: '' },
          author: { name: ref.authorName ?? 'Community' },
          tags: [],
          minPlayers: 2,
          maxPlayers: 2,
          surfaceKind: 'grid',
          accentColor: '#6f52d4',
          bundleUrl: ref.bundleUrl,
          ...(ref.sha256 ? { sha256: ref.sha256 } : {}),
          downloads: 0,
          tier: 'community',
          publishedAt: new Date().toISOString(),
          source: 'catalog',
          sandboxOnly: false,
          savedAt: Date.now()
        };
        savedGames = [...savedGames, entry];
        existing.add(entry.id);
      }
      saveSavedGames(savedGames);
      await hydrateSavedCommunityGames();
    }
    const prev = loadLastMatchConfig();
    saveLastMatchConfig({
      pool: payload.gameIds.filter((id) => registry.has(id)),
      gameSettings: prev?.gameSettings ?? {},
      rouletteMode: prev?.rouletteMode ?? 'bag',
      paceSync: prev?.paceSync ?? false,
      earlyMajorityWin: prev?.earlyMajorityWin ?? true,
      turnTimerSec: prev?.turnTimerSec ?? null,
      dependentMode: prev?.dependentMode ?? false,
      interactionIds: prev?.interactionIds ?? []
    });
    if (room && room.phase === 'lobby') {
      transport?.send({
        type: 'update_config',
        config: { pool: payload.gameIds.filter((id) => registry.has(id)) }
      });
    }
  }
  pendingImport = null;
  clearShareQueryParams();
  render();
}

function clearShareQueryParams(): void {
  const url = new URL(location.href);
  let changed = false;
  if (url.searchParams.has('profile')) {
    url.searchParams.delete('profile');
    changed = true;
  }
  if (url.searchParams.has('pack')) {
    url.searchParams.delete('pack');
    changed = true;
  }
  if (changed) history.replaceState(null, '', url.toString());
}

function appendGlobalModals(): void {
  if (pendingImport) {
    appEl.appendChild(
      renderImportConfirmModal(pendingImport, registry, prefs, {
        onApply() {
          if (pendingImport) void applyImportedSharePayload(pendingImport);
        },
        onCancel() {
          pendingImport = null;
          clearShareQueryParams();
          render();
        }
      })
    );
    return;
  }
  if (transferModalOpen) {
    appEl.appendChild(
      renderProfileTransferModal(buildCurrentProfileShareUrl(), prefs, {
        onImport(payload) {
          transferModalOpen = false;
          pendingImport = payload;
          render();
        },
        onClose() {
          transferModalOpen = false;
          render();
        }
      })
    );
    return;
  }
  if (packShareIds && packShareIds.length > 0) {
    appEl.appendChild(
      renderPackShareModal(
        buildPackUrlForIds(packShareIds),
        packShareIds,
        registry,
        prefs,
        () => {
          packShareIds = null;
          render();
        }
      )
    );
    return;
  }
  if (catalogOpen) {
    appEl.appendChild(
      renderCatalogModal(
        savedGames,
        communityLoadErrors,
        registry,
        interactionRegistry,
        prefs,
        catalogTab,
        {
          async onSaveGame(entry) {
            const saved: SavedCommunityGame = {
              ...entry,
              source: 'catalog',
              sandboxOnly: false,
              savedAt: Date.now()
            };
            await loadCommunityGameBundle(saved, registry, interactionRegistry);
            savedGames = [...savedGames.filter((g) => g.id !== saved.id), saved];
            delete communityLoadErrors[saved.id];
            saveSavedGames(savedGames);
          },
          async onCheckUpdates() {
            const syncRes = await syncSavedGamesWithCatalog(savedGames, getDefaultCatalogUrl());
            if (syncRes.changed) {
              savedGames = syncRes.nextSavedGames;
              saveSavedGames(savedGames);
            }
            const toReload = savedGames.filter(
              (entry) =>
                syncRes.updatedIds.includes(entry.id) ||
                Boolean(communityLoadErrors[entry.id]) ||
                !registry.has(entry.id)
            );
            const nextErrors = { ...communityLoadErrors };
            await Promise.all(
              toReload.map(async (entry) => {
                try {
                  await loadCommunityGameBundle(entry, registry, interactionRegistry);
                  delete nextErrors[entry.id];
                } catch (err) {
                  nextErrors[entry.id] = err instanceof Error ? err.message : String(err);
                }
              })
            );
            communityLoadErrors = nextErrors;
            render();
            return { updatedCount: syncRes.updatedIds.length, nextSavedGames: savedGames };
          },
          onRemoveGame(gameId) {
            unloadCommunityGame(gameId, registry, interactionRegistry);
            savedGames = savedGames.filter((g) => g.id !== gameId);
            delete communityLoadErrors[gameId];
            saveSavedGames(savedGames);
          },
          async onLoadDevBundle(bundleUrl) {
            const mod = await loadCommunityGameBundle(
              { id: 'dev-bundle', bundleUrl, source: 'dev' },
              registry,
              interactionRegistry
            );
            const entry: SavedCommunityGame = {
              id: mod.id,
              version: 'dev',
              name: mod.name,
              description: mod.description,
              author: { name: 'Local Dev' },
              tags: ['dev'],
              minPlayers: mod.minPlayers,
              maxPlayers: mod.maxPlayers,
              surfaceKind:
                mod.surfaceRequirement.kind === 'custom'
                  ? 'custom'
                  : mod.surfaceRequirement.kind,
              accentColor: mod.accentColor || '#6f52d4',
              bundleUrl,
              downloads: 0,
              tier: 'community',
              publishedAt: new Date().toISOString(),
              source: 'dev',
              sandboxOnly: true,
              savedAt: Date.now()
            };
            savedGames = [...savedGames.filter((g) => g.id !== entry.id), entry];
            delete communityLoadErrors[entry.id];
            saveSavedGames(savedGames);
            return mod.id;
          },
          onShareSavedPack() {
            catalogOpen = false;
            packShareIds = savedGames.map((g) => g.id);
            render();
          },
          onClose() {
            catalogOpen = false;
            render();
          }
        }
      )
    );
  }
}

function disconnect(): void {
  transport?.close();
  transport = null;
  transportStatus = 'disconnected';
  connectionHint = null;
  connectAttemptSeq += 1;
  room = null;
  errorText = null;
  lastCueEpoch = 0;
  lobbyActivePane = 1;
  activeGameSettingsId = null;
  activeGameSettingsEl = null;
  clientSettingsOpen = false;
  localConfigDirty = false;
  matchMenuOpen = false;
  wasMatchMenuOpen = false;
  rulesOpen = false;
  wasRulesOpen = false;
  rulesTab = 'games';
  activeRulesHost = null;
  clearSwitchPreview();
  clearResultTimer();
  clearActiveBanners();
  resetAllClientGamePlugins();
  prevSubMatches = {};
  persistSession(null);
  const url = new URL(location.href);
  if (url.searchParams.has('room')) {
    url.searchParams.delete('room');
    history.replaceState(null, '', url.toString());
  }
  render();
}

function getHomeStatusText(): string | null {
  if (transport && transportStatus === 'connecting') {
    return t(UI.connecting, prefs.lang);
  }
  if (transport && transportStatus === 'disconnected') {
    return t(UI.disconnected, prefs.lang);
  }
  return null;
}

function stopLobbiesPolling(): void {
  if (lobbiesPollTimer) {
    clearInterval(lobbiesPollTimer);
    lobbiesPollTimer = null;
  }
}

function refreshPublicLobbies(showLoading = false): void {
  if (room) return;
  lobbiesFetchSeq += 1;
  const seq = lobbiesFetchSeq;
  if (showLoading) {
    lobbiesLoading = true;
    lobbiesError = false;
    activeLobbiesPanel?.__updateList?.(publicLobbies, lobbiesLoading, lobbiesError);
  }
  const wsUrl = resolveServerWsUrl(prefs.serverUrl);
  fetchPublicLobbies(wsUrl)
    .then((list) => {
      if (seq !== lobbiesFetchSeq || room) return;
      publicLobbies = list;
      lobbiesLoading = false;
      lobbiesError = false;
      activeLobbiesPanel?.__updateList?.(publicLobbies, lobbiesLoading, lobbiesError);
    })
    .catch(() => {
      if (seq !== lobbiesFetchSeq || room) return;
      lobbiesLoading = false;
      lobbiesError = true;
      activeLobbiesPanel?.__updateList?.(publicLobbies, lobbiesLoading, lobbiesError);
    });
}

function startLobbiesPolling(): void {
  if (lobbiesPollTimer || room) return;
  refreshPublicLobbies(publicLobbies.length === 0);
  lobbiesPollTimer = setInterval(() => {
    if (!room && !document.hidden) {
      refreshPublicLobbies(false);
    }
  }, 5000);
}

function syncHomeConnectionUi(): void {
  if (room || clientSettingsOpen) return;
  const active = document.activeElement;
  const card = appEl.querySelector<HTMLElement>('.mb-home-card');
  if (active instanceof HTMLInputElement && appEl.contains(active) && card) {
    const statusText = getHomeStatusText();
    const existingStatus = card.querySelector<HTMLElement>('.mb-status-note');
    const existingHint = card.querySelector<HTMLElement>('.mb-connect-hint');
    const existingError = card.querySelector<HTMLElement>('.mb-error-note');
    const insertBeforeEl = existingHint ?? existingError ?? null;

    if (statusText) {
      if (existingStatus) {
        existingStatus.textContent = statusText;
      } else {
        const st = document.createElement('div');
        st.className = 'mb-status-note';
        st.textContent = statusText;
        card.insertBefore(st, insertBeforeEl);
      }
    } else if (existingStatus) {
      existingStatus.remove();
    }

    const hintCopy = connectionHint ? formatConnectionHint(connectionHint, prefs.lang) : null;
    if (hintCopy) {
      const nextHintEl = createConnectHintEl(hintCopy);
      if (existingHint) {
        card.replaceChild(nextHintEl, existingHint);
      } else {
        card.insertBefore(nextHintEl, existingError ?? null);
      }
    } else if (existingHint) {
      existingHint.remove();
    }
    return;
  }
  render();
}

function connectOnline(): Transport {
  transport?.close();
  connectAttemptSeq += 1;
  const attemptId = connectAttemptSeq;
  let everConnected = false;
  let diagStarted = false;
  connectionHint = null;
  const hasCustomServer = Boolean(prefs.serverUrl.trim());
  const wsUrl = resolveServerWsUrl(prefs.serverUrl);
  transport = new WebSocketTransport(wsUrl, {
    onStatus(status) {
      if (attemptId !== connectAttemptSeq) return;
      transportStatus = status;
      if (status === 'connected') {
        everConnected = true;
        connectionHint = null;
      } else if (status === 'disconnected' && !everConnected && !room && !diagStarted) {
        diagStarted = true;
        diagnoseConnectionFailure(wsUrl)
          .then((reason) => {
            if (attemptId !== connectAttemptSeq || room || transportStatus === 'connected') return;
            connectionHint = { reason, hasCustomServer };
            syncHomeConnectionUi();
          })
          .catch(() => {});
      }
      if (!room) syncHomeConnectionUi();
    },
    onPacket(packet) {
      if (packet.type === 'room_state') {
        errorText = null;
        connectionHint = null;
        const prevRoom = room;
        room = packet.room;
        persistSession(room);
        if (localConfigDirty && room.phase === 'lobby') {
          const me = room.players.find((p) => p.seat === room!.yourSeat);
          if (me?.isHost) {
            saveLastMatchConfig(room.config);
            localConfigDirty = false;
          }
        }
        handleIncomingRoomState(prevRoom, room);
        syncPluginSubMatchResets(room);
        ensureRoomCatalogBundlesLoaded(room);
        render();
      } else if (packet.type === 'error') {
        errorText = localizeError(packet.code, packet.message, prefs.lang);
        if (room?.phase === 'playing') scheduleErrorDismiss();
        if (packet.code === 'SESSION_EXPIRED' || packet.code === 'ROOM_NOT_FOUND') {
          persistSession(null);
        }
        render();
      }
    }
  });
  return transport;
}

function openSandbox(): void {
  unlockAudio();
  transport?.close();
  transportStatus = 'disconnected';
  connectionHint = null;
  connectAttemptSeq += 1;
  errorText = null;
  lobbyActivePane = 1;
  activeGameSettingsId = null;
  activeGameSettingsEl = null;
  clientSettingsOpen = false;
  localConfigDirty = false;
  matchMenuOpen = false;
  wasMatchMenuOpen = false;
  rulesOpen = false;
  wasRulesOpen = false;
  rulesTab = 'games';
  activeRulesHost = null;
  clearSwitchPreview();
  clearResultTimer();
  clearActiveBanners();
  resetAllClientGamePlugins();
  lastCueEpoch = 0;
  const nicknames: string[] = [];
  const first = prefs.nickname.trim() || pickRandomNickname(prefs.lang);
  nicknames.push(first);
  const used = new Set<string>([first]);
  while (nicknames.length < 6) {
    let candidate = pickRandomNickname(prefs.lang);
    for (let i = 0; i < 12 && used.has(candidate); i += 1) {
      candidate = pickRandomNickname(prefs.lang);
    }
    if (used.has(candidate)) {
      candidate = `${first} ${nicknames.length + 1}`;
    }
    used.add(candidate);
    nicknames.push(candidate);
  }
  transport = new LocalSandboxTransport(
    {
      onStatus(status) {
        transportStatus = status;
      },
      onPacket(packet) {
        if (packet.type === 'room_state') {
          errorText = null;
          const prevRoom = room;
          room = packet.room;
          if (localConfigDirty && room.phase === 'lobby') {
            saveLastMatchConfig(room.config);
            localConfigDirty = false;
          }
          handleIncomingRoomState(prevRoom, room);
          syncPluginSubMatchResets(room);
          render();
        } else if (packet.type === 'error') {
          errorText = localizeError(packet.code, packet.message, prefs.lang);
          if (room?.phase === 'playing') scheduleErrorDismiss();
          render();
        }
      }
    },
    registry,
    interactionRegistry,
    nicknames,
    loadLastMatchConfig()
  );
}

function renderClientSettingsModal(): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'mb-modal-backdrop';
  const close = () => {
    clientSettingsOpen = false;
    render();
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  const modal = document.createElement('div');
  modal.className = 'mb-modal mb-client-settings-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', t(UI.clientSettingsTitle, prefs.lang));

  const head = document.createElement('div');
  head.className = 'mb-modal-head';
  const title = document.createElement('h2');
  title.className = 'mb-modal-title';
  title.textContent = t(UI.clientSettingsTitle, prefs.lang);
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'mb-circle-icon-btn';
  closeBtn.setAttribute('aria-label', t(UI.cancel, prefs.lang));
  closeBtn.appendChild(createIcon('close', 18));
  closeBtn.addEventListener('click', close);
  head.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'mb-client-settings-body';

  // 1. Client-side Phantom opacity slider + live visual preview
  const opacityBlock = document.createElement('div');
  opacityBlock.className = 'mb-setting-block mb-range-block';
  const opacityTop = document.createElement('div');
  opacityTop.className = 'mb-setting-row';
  const opacityLbl = document.createElement('span');
  opacityLbl.className = 'mb-setting-label';
  opacityLbl.textContent = t(UI.phantomOpacityLabel, prefs.lang);
  const opacityVal = document.createElement('span');
  opacityVal.className = 'mb-range-val';
  const startPct = Math.round(clampPhantomOpacity(prefs.phantomOpacity) * 100);
  opacityVal.textContent = `${startPct}%`;
  opacityTop.append(opacityLbl, opacityVal);

  const opacityInput = document.createElement('input');
  opacityInput.type = 'range';
  opacityInput.className = 'mb-range';
  opacityInput.dataset.settingId = 'client:phantomOpacity';
  opacityInput.min = '10';
  opacityInput.max = '75';
  opacityInput.step = '1';
  opacityInput.value = String(startPct);
  opacityInput.setAttribute('aria-label', t(UI.phantomOpacityLabel, prefs.lang));

  const preview = document.createElement('div');
  preview.className = 'mb-phantom-preview';
  preview.setAttribute('aria-hidden', 'true');
  const ghostPiece = document.createElement('span');
  ghostPiece.className = 'mb-phantom-preview-ghost mb-ghost-el';
  const solidPiece = document.createElement('span');
  solidPiece.className = 'mb-phantom-preview-solid';
  preview.append(ghostPiece, solidPiece);

  opacityInput.addEventListener('input', () => {
    const pct = Number(opacityInput.value);
    opacityVal.textContent = `${pct}%`;
    updatePrefs({ phantomOpacity: pct / 100 }, false);
  });
  opacityBlock.append(opacityTop, opacityInput, preview);
  body.appendChild(opacityBlock);

  // 2. Client-side Haptics toggle
  const hapticsRow = document.createElement('label');
  hapticsRow.className = 'mb-setting-row mb-switch-row';
  const hLbl = document.createElement('span');
  hLbl.className = 'mb-setting-label';
  hLbl.textContent = t(UI.haptics, prefs.lang);
  const hInput = document.createElement('input');
  hInput.type = 'checkbox';
  hInput.className = 'mb-switch';
  hInput.dataset.settingId = 'client:hapticsEnabled';
  hInput.checked = prefs.hapticsEnabled;
  hInput.addEventListener('change', () => {
    updatePrefs({ hapticsEnabled: hInput.checked }, false);
  });
  hapticsRow.append(hLbl, hInput);
  body.appendChild(hapticsRow);

  // 3. Server address input (client-local)
  const srvBlock = document.createElement('div');
  srvBlock.className = 'mb-setting-block';
  const srvLbl = document.createElement('label');
  srvLbl.className = 'mb-setting-label';
  srvLbl.textContent = t(UI.serverModalTitle, prefs.lang);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'mb-input';
  input.dataset.settingId = 'client:serverUrl';
  input.placeholder = t(UI.serverPlaceholder, prefs.lang);
  input.setAttribute('aria-label', t(UI.serverAria, prefs.lang));
  input.value = prefs.serverUrl;
  srvLbl.appendChild(input);
  srvBlock.appendChild(srvLbl);
  body.appendChild(srvBlock);

  // 4. Stateless Profile Transfer (QR / Link)
  const transferBtn = document.createElement('button');
  transferBtn.type = 'button';
  transferBtn.className = 'mb-btn mb-btn-tonal mb-btn-full';
  transferBtn.appendChild(createIcon('qr', 18));
  const tLbl = document.createElement('span');
  tLbl.textContent = t(UI.profileTransferBtn, prefs.lang);
  transferBtn.appendChild(tLbl);
  transferBtn.addEventListener('click', () => {
    playUiTap(prefs.soundEnabled);
    clientSettingsOpen = false;
    transferModalOpen = true;
    render();
  });
  body.appendChild(transferBtn);

  const actions = document.createElement('div');
  actions.className = 'mb-modal-actions';

  const commitSave = () => {
    playUiTap(prefs.soundEnabled);
    clientSettingsOpen = false;
    updatePrefs({ serverUrl: input.value.trim() }, true);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commitSave();
  });

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'mb-btn mb-btn-primary mb-btn-full';
  saveBtn.textContent = t(UI.save, prefs.lang);
  saveBtn.addEventListener('click', commitSave);

  actions.appendChild(saveBtn);
  modal.append(head, body, actions);
  backdrop.appendChild(modal);
  return backdrop;
}

function render(): void {
  ensureAmbientBackdrop();
  const activeBgGameId =
    room?.phase === 'playing' || (room?.phase === 'finished' && !resultModalReady)
      ? (switchPreviewRoom?.match?.activeGameId ?? room.match?.activeGameId ?? null)
      : null;
  updateArcadeBackdrop({ activeGameId: activeBgGameId, theme: prefs.theme });

  if (!room) {
    activeRulesHost = null;
    lastRulesActiveGameId = null;
    rulesOpen = false;
    wasMatchMenuOpen = false;
    wasRulesOpen = false;
    appEl.innerHTML = '';
    clearResultTimer();
    clearActiveBanners();
    const statusText = getHomeStatusText();
    const hintCopy = connectionHint ? formatConnectionHint(connectionHint, prefs.lang) : null;

    const lobbiesPanel = renderLobbiesPanel(
      {
        lobbies: publicLobbies,
        loading: lobbiesLoading,
        error: lobbiesError,
        filter: lobbyFilter,
        filtersOpen: lobbyFiltersOpen
      },
      registry,
      interactionRegistry,
      prefs,
      {
        onJoinLobby(code) {
          unlockAudio();
          const nickEl = appEl.querySelector<HTMLInputElement>('.mb-nick-input');
          const nickname =
            nickEl?.value.trim() ||
            prefs.nickname.trim() ||
            (prefs.lang === 'ru' ? 'Игрок' : 'Player');
          updatePrefs({ nickname }, false);
          localConfigDirty = false;
          const tx = connectOnline();
          tx.send({ type: 'join_room', code, nickname });
        },
        onRefresh() {
          refreshPublicLobbies(true);
        },
        onFilterChange(next) {
          lobbyFilter = next;
        },
        onToggleFilters(open) {
          lobbyFiltersOpen = open;
        }
      }
    );
    activeLobbiesPanel = lobbiesPanel;
    startLobbiesPolling();

    appEl.appendChild(
      renderHomeView(
        prefs,
        statusText,
        errorText,
        {
          onCreateRoom(nickname) {
            unlockAudio();
            playUiTap(prefs.soundEnabled);
            updatePrefs({ nickname }, false);
            localConfigDirty = false;
            const savedCfg = loadLastMatchConfig();
            const tx = connectOnline();
            tx.send({
              type: 'create_room',
              nickname,
              ...(savedCfg ? { config: savedCfg } : {})
            });
          },
          onJoinRoom(code, nickname) {
            unlockAudio();
            playUiTap(prefs.soundEnabled);
            updatePrefs({ nickname }, false);
            localConfigDirty = false;
            const tx = connectOnline();
            tx.send({ type: 'join_room', code, nickname });
          },
          onOpenSandbox: openSandbox,
          onOpenCatalog() {
            catalogTab = 'browse';
            catalogOpen = true;
            render();
          },
          onUpdatePrefs: updatePrefs,
          onOpenClientSettings() {
            clientSettingsOpen = true;
            render();
          }
        },
        hintCopy,
        lobbiesPanel,
        savedGames.length
      )
    );

    if (rulesOpen) {
      rulesOpen = false;
      render();
    } else if (clientSettingsOpen) {
      appEl.appendChild(renderClientSettingsModal());
    }
    appendGlobalModals();
    return;
  }

  stopLobbiesPolling();
  activeLobbiesPanel = null;

  if (room.phase === 'lobby' || !room.match) {
    wasMatchMenuOpen = false;
    rulesOpen = false;
    wasRulesOpen = false;
    clearResultTimer();
    clearActiveBanners();

    const prevLobby = appEl.querySelector('.mb-lobby-3col');
    const savedRulesScroll =
      prevLobby?.querySelector<HTMLElement>('.mb-lobby-pane-rules .mb-rules-body')?.scrollTop ?? 0;
    const savedSettingsScroll =
      prevLobby?.querySelector<HTMLElement>('.mb-lobby-pane-settings .mb-settings-body')?.scrollTop ?? 0;

    if (activeGameSettingsId && !room.config.pool.includes(activeGameSettingsId)) {
      activeGameSettingsId = null;
      activeGameSettingsEl = null;
    }

    const lobbyCallbacks: LobbyViewCallbacks = {
      onUpdateConfig(patch) {
        localConfigDirty = true;
        transport?.send({ type: 'update_config', config: patch });
      },
      onSetRoomAccess(patch) {
        transport?.send({ type: 'set_room_access', ...patch });
      },
      onSetSandboxPlayers(count) {
        transport?.send({ type: 'set_sandbox_players', count });
      },
      onToggleReady(ready) {
        transport?.send({ type: 'set_ready', ready });
      },
      onStartMatch() {
        unlockAudio();
        activeGameSettingsId = null;
        activeGameSettingsEl = null;
        clientSettingsOpen = false;
        matchMenuOpen = false;
        rulesOpen = false;
        clearSwitchPreview();
        clearResultTimer();
        clearActiveBanners();
        resetAllClientGamePlugins();
        lastCueEpoch = 0;
        transport?.send({ type: 'start_match' });
      },
      onLeave: disconnect,
      onPaneChange(pane) {
        lobbyActivePane = pane;
      },
      onOpenGameSettings(gameId) {
        activeGameSettingsId = gameId;
        clientSettingsOpen = false;
        render();
      },
      onOpenClientSettings() {
        clientSettingsOpen = true;
        activeGameSettingsId = null;
        activeGameSettingsEl = null;
        render();
      },
      onOpenCatalog() {
        catalogTab = savedGames.length > 0 ? 'saved' : 'browse';
        catalogOpen = true;
        render();
      },
      onSharePack() {
        if (room && room.config.pool.length > 0) {
          packShareIds = [...room.config.pool];
          render();
        }
      }
    };

    const nextLobbyEl = renderLobbyView(
      room,
      registry,
      interactionRegistry,
      prefs,
      errorText,
      lobbyActivePane,
      activeGameSettingsId,
      lobbyCallbacks
    );

    const canKeepGameModal =
      Boolean(
        activeGameSettingsId &&
          activeGameSettingsEl &&
          activeGameSettingsEl.isConnected &&
          activeGameSettingsEl.dataset.gameId === activeGameSettingsId &&
          !clientSettingsOpen
      );

    if (canKeepGameModal && activeGameSettingsEl) {
      const existingLobby = appEl.querySelector('.mb-lobby-3col');
      if (existingLobby) {
        appEl.replaceChild(nextLobbyEl, existingLobby);
      } else {
        appEl.insertBefore(nextLobbyEl, activeGameSettingsEl);
      }
      activeGameSettingsEl.__sync?.(room, prefs);
    } else {
      appEl.innerHTML = '';
      activeRulesHost = null;
      appEl.appendChild(nextLobbyEl);
      if (clientSettingsOpen) {
        activeGameSettingsEl = null;
        appEl.appendChild(renderClientSettingsModal());
      } else if (activeGameSettingsId) {
        const myP = room.players.find((p) => p.seat === room!.yourSeat);
        const canEdit = room.mode === 'sandbox' || Boolean(myP?.isHost);
        const modalEl = renderGameSettingsModal(
          room,
          activeGameSettingsId,
          registry,
          prefs,
          canEdit,
          lobbyCallbacks.onUpdateConfig,
          () => {
            activeGameSettingsId = null;
            activeGameSettingsEl = null;
            render();
          }
        );
        modalEl.dataset.gameId = activeGameSettingsId;
        activeGameSettingsEl = modalEl;
        appEl.appendChild(modalEl);
      } else {
        activeGameSettingsEl = null;
      }
    }

    if (savedRulesScroll > 0) {
      const nb = nextLobbyEl.querySelector<HTMLElement>('.mb-lobby-pane-rules .mb-rules-body');
      if (nb) nb.scrollTop = savedRulesScroll;
    }
    if (savedSettingsScroll > 0) {
      const sb = nextLobbyEl.querySelector<HTMLElement>('.mb-lobby-pane-settings .mb-settings-body');
      if (sb) sb.scrollTop = savedSettingsScroll;
    }
    appendGlobalModals();
    return;
  }

  activeGameSettingsId = null;
  activeGameSettingsEl = null;
  activeRulesHost = null;
  appEl.innerHTML = '';

  if (room.phase === 'finished' && !resultModalReady && !resultRevealTimer) {
    scheduleResultReveal();
  }

  const displayRoom = switchPreviewRoom ?? room;
  const isTransitioning = Boolean(switchPreviewRoom);
  const waitingForResultModal = room.phase === 'finished' && !resultModalReady;
  const animateMenu = matchMenuOpen && !wasMatchMenuOpen;
  wasMatchMenuOpen = matchMenuOpen;
  const doSwitchInAnim = switchInAnimPending;
  switchInAnimPending = false;

  const refs = renderMatchView(
    displayRoom,
    registry,
    prefs,
    hidePhantoms,
    matchMenuOpen,
    animateMenu,
    waitingForResultModal,
    isTransitioning,
    doSwitchInAnim,
    errorText,
    {
      onSendAction(action) {
        unlockAudio();
        transport?.send({ type: 'game_action', action });
      },
      onResignGame(gameId) {
        transport?.send({ type: 'resign_game', gameId });
      },
      onResignMatch() {
        transport?.send({ type: 'resign_match' });
      },
      onSetViewMode(mode) {
        hidePhantoms = false;
        updatePrefs({ boardViewMode: mode }, true);
      },
      onSetPhantomOpacity(opacity) {
        updatePrefs({ phantomOpacity: opacity }, false);
      },
      onToggleTheme() {
        updatePrefs({ theme: prefs.theme === 'dark' ? 'light' : 'dark' }, true);
      },
      onToggleSound() {
        unlockAudio();
        updatePrefs({ soundEnabled: !prefs.soundEnabled }, true);
      },
      onToggleHaptics() {
        updatePrefs({ hapticsEnabled: !prefs.hapticsEnabled }, true);
      },
      onToggleHidePhantoms(hidden) {
        hidePhantoms = hidden;
        render();
      },
      onToggleMenu(open) {
        matchMenuOpen = open;
        render();
      },
      onOpenRules(tab) {
        rulesOpen = true;
        if (tab) rulesTab = tab;
        render();
      },
      onShowResultsNow() {
        clearResultTimer();
        resultModalReady = true;
        render();
      },
      onDismissError() {
        if (errorToastTimer) clearTimeout(errorToastTimer);
        errorToastTimer = null;
        errorText = null;
        render();
      },
      onRerender: render
    }
  );

  appEl.appendChild(refs.root);
  syncRulesHost(displayRoom);

  if (displayRoom.match!.cueEpoch !== lastCueEpoch) {
    lastCueEpoch = displayRoom.match!.cueEpoch;
    dispatchModuleCues(displayRoom.match!.lastCues, {
      viewerSeat: displayRoom.yourSeat,
      lang: prefs.lang,
      soundEnabled: prefs.soundEnabled,
      hapticsEnabled: prefs.hapticsEnabled,
      bannerContainer: resultModalReady ? null : refs.bannerContainer,
      splashContainer: resultModalReady ? null : refs.splashContainer,
      shakeTarget: refs.boardStage,
      players: displayRoom.players,
      isSandbox: displayRoom.mode === 'sandbox'
    });
  } else if (!resultModalReady) {
    hydrateActiveBanners(refs.bannerContainer, refs.splashContainer);
  }

  if (room.phase === 'finished' && resultModalReady) {
    clearActiveBanners();
    appEl.appendChild(
      renderResultModal(room, registry, prefs, {
        onRematch() {
          clearSwitchPreview();
          clearResultTimer();
          resetAllClientGamePlugins();
          clearActiveBanners();
          lastCueEpoch = 0;
          matchMenuOpen = false;
          transport?.send({ type: 'rematch' });
        },
        onBackToLobby() {
          clearSwitchPreview();
          clearResultTimer();
          resetAllClientGamePlugins();
          clearActiveBanners();
          lastCueEpoch = 0;
          matchMenuOpen = false;
          transport?.send({ type: 'back_to_lobby' });
        },
        onLeave: disconnect
      })
    );
  }
}

function bootstrap(): void {
  const params = new URLSearchParams(location.search);
  const urlRoom = params.get('room')?.trim().toUpperCase();

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (pendingImport) {
      pendingImport = null;
      clearShareQueryParams();
      render();
    } else if (transferModalOpen) {
      transferModalOpen = false;
      render();
    } else if (packShareIds) {
      packShareIds = null;
      render();
    } else if (catalogOpen) {
      catalogOpen = false;
      render();
    } else if (rulesOpen) {
      rulesOpen = false;
      render();
    } else if (clientSettingsOpen) {
      clientSettingsOpen = false;
      render();
    } else if (activeGameSettingsId) {
      activeGameSettingsId = null;
      activeGameSettingsEl = null;
      render();
    } else if (matchMenuOpen) {
      matchMenuOpen = false;
      render();
    }
  });

  const shareParam = params.get('profile')
    ? `?profile=${encodeURIComponent(params.get('profile')!)}`
    : params.get('pack')
      ? `?pack=${encodeURIComponent(params.get('pack')!)}`
      : null;
  if (shareParam) {
    const parsed = parseShareInput(shareParam);
    if (parsed) pendingImport = parsed;
  }

  void hydrateSavedCommunityGames();

  try {
    const savedRaw = sessionStorage.getItem(SESSION_KEY);
    if (savedRaw) {
      const saved = JSON.parse(savedRaw) as { code?: string; sessionToken?: string };
      if (saved.code && saved.sessionToken && (!urlRoom || urlRoom === saved.code)) {
        const tx = connectOnline();
        tx.send({ type: 'rejoin_room', code: saved.code, sessionToken: saved.sessionToken });
        return;
      }
    }
  } catch {
    // Ignore session restore errors
  }

  render();

  if (urlRoom) {
    const input = document.querySelector<HTMLInputElement>('.mb-code-input');
    if (input) input.value = urlRoom;
  }

  if (
    'serviceWorker' in navigator &&
    location.protocol.startsWith('http') &&
    (import.meta as { env?: { PROD?: boolean } }).env?.PROD
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
