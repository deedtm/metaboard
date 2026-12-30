import {
  applyMatchAction,
  createDefaultGameRegistry,
  createDefaultInteractionRegistry,
  createMatch,
  isGameCompatibleWithPlayers,
  projectMatchState,
  resignGame,
  resignMatch,
  resolveBaseSurface,
  type GameRegistry,
  type InteractionRegistry,
  type MatchConfig,
  type MatchState
} from '@metaboard/core';
import type { ClientPacket, RoomSnapshot, ServerPacket } from './packets.js';

export type TransportStatus = 'disconnected' | 'connecting' | 'connected';

export interface TransportListener {
  onPacket(packet: ServerPacket): void;
  onStatus?(status: TransportStatus): void;
}

export interface Transport {
  readonly mode: 'online' | 'sandbox';
  send(packet: ClientPacket): void;
  close(): void;
  /** Sandbox helper to override which seat is viewed/revealed on the shared screen. */
  setSandboxViewerSeat?(seat: number | null): void;
}

export function createDefaultMatchConfig(registry: GameRegistry): MatchConfig {
  const gameSettings: Record<string, Record<string, unknown>> = {};
  for (const mod of registry.list()) {
    gameSettings[mod.id] = registry.resolveSettings(mod.id);
  }
  return {
    pool: [],
    gameSettings,
    rouletteMode: 'bag',
    paceSync: false,
    earlyMajorityWin: true,
    turnTimerSec: null,
    dependentMode: false,
    interactionIds: []
  };
}

/**
 * Pure local single-screen transport for offline Sandbox mode.
 * Mirrors the exact same RoomSnapshot / ServerPacket contract as online WebSocket mode.
 */
export class LocalSandboxTransport implements Transport {
  readonly mode = 'sandbox' as const;
  private readonly registry: GameRegistry;
  private readonly interactionRegistry: InteractionRegistry;
  private config: MatchConfig;
  private phase: 'lobby' | 'playing' | 'finished' = 'lobby';
  private match: MatchState | null = null;
  private viewerSeatOverride: number | null = null;
  private playerCount = 2;
  private readonly nicknames: string[];
  private readonly listener: TransportListener;

  constructor(
    listener: TransportListener,
    registry?: GameRegistry,
    interactionRegistry?: InteractionRegistry,
    nicknames?: string[],
    initialConfig?: Partial<MatchConfig> | null
  ) {
    this.listener = listener;
    this.registry = registry ?? createDefaultGameRegistry();
    this.interactionRegistry = interactionRegistry ?? createDefaultInteractionRegistry();
    this.nicknames = nicknames && nicknames.length >= 2
      ? [...nicknames]
      : ['Игрок 1', 'Игрок 2', 'Игрок 3', 'Игрок 4', 'Игрок 5', 'Игрок 6'];
    this.config = createDefaultMatchConfig(this.registry);
    if (initialConfig) {
      this.sanitizeAndApplyConfig(initialConfig, false);
    }

    queueMicrotask(() => {
      this.listener.onStatus?.('connected');
      this.emitState();
    });
  }

  private sanitizeAndApplyConfig(patch: Partial<MatchConfig>, emitErrors: boolean): boolean {
    const rawPool = patch.pool;
    const nextPool = (rawPool ?? this.config.pool).filter((id) => {
      const mod = this.registry.get(id);
      return mod ? isGameCompatibleWithPlayers(mod, this.playerCount) : false;
    });
    if (nextPool.length === 0 && rawPool && rawPool.length > 0) {
      if (emitErrors) {
        this.listener.onPacket({
          type: 'error',
          code: 'POOL_INCOMPATIBLE',
          message: `Нет совместимых игр для ${this.playerCount} игроков`
        });
      }
      return false;
    }
    if (nextPool.length > 0) {
      const surfCheck = resolveBaseSurface(nextPool, this.registry);
      if (!surfCheck.ok) {
        if (emitErrors) {
          this.listener.onPacket({
            type: 'error',
            code: 'SURFACE_CONFLICT',
            message: surfCheck.reason.ru
          });
        }
        return false;
      }
    }
    const rawDependentMode =
      patch.dependentMode !== undefined
        ? Boolean(patch.dependentMode)
        : this.config.dependentMode;
    const nextDependentMode = nextPool.length === 0 ? false : rawDependentMode;
    const prevCompatibleIds =
      this.config.pool.length >= 2
        ? new Set(this.interactionRegistry.listCompatible(this.config.pool).map((m) => m.id))
        : new Set<string>();
    const compatibleIds =
      nextPool.length >= 2
        ? new Set(this.interactionRegistry.listCompatible(nextPool).map((m) => m.id))
        : new Set<string>();
    let nextInteractionIds: string[];
    if (Array.isArray(patch.interactionIds)) {
      nextInteractionIds = [
        ...new Set(patch.interactionIds.filter((id) => compatibleIds.has(id)))
      ];
    } else {
      nextInteractionIds = this.config.interactionIds.filter((id) => compatibleIds.has(id));
      if (nextDependentMode) {
        const seen = new Set(nextInteractionIds);
        for (const id of compatibleIds) {
          if (!prevCompatibleIds.has(id) && !seen.has(id)) {
            nextInteractionIds.push(id);
            seen.add(id);
          }
        }
      }
    }
    if (
      nextDependentMode &&
      !this.config.dependentMode &&
      nextInteractionIds.length === 0 &&
      patch.interactionIds === undefined
    ) {
      nextInteractionIds = [...compatibleIds];
    }
    const mergedSettings: Record<string, Record<string, unknown>> = {
      ...this.config.gameSettings
    };
    if (patch.gameSettings && typeof patch.gameSettings === 'object') {
      for (const [gameId, settings] of Object.entries(patch.gameSettings)) {
        if (!this.registry.get(gameId) || typeof settings !== 'object' || !settings) continue;
        mergedSettings[gameId] = this.registry.resolveSettings(gameId, {
          ...(mergedSettings[gameId] ?? {}),
          ...settings
        });
      }
    }
    const rouletteMode =
      patch.rouletteMode === 'bag' ||
      patch.rouletteMode === 'noRepeat' ||
      patch.rouletteMode === 'pureRandom'
        ? patch.rouletteMode
        : this.config.rouletteMode;
    let turnTimerSec = this.config.turnTimerSec;
    if (patch.turnTimerSec !== undefined) {
      if (patch.turnTimerSec === null || patch.turnTimerSec === 0) {
        turnTimerSec = null;
      } else {
        const n = Number(patch.turnTimerSec);
        turnTimerSec = Number.isFinite(n) ? Math.min(300, Math.max(10, Math.round(n))) : null;
      }
    }
    this.config = {
      ...this.config,
      pool: nextPool,
      gameSettings: mergedSettings,
      rouletteMode,
      paceSync: patch.paceSync !== undefined ? Boolean(patch.paceSync) : this.config.paceSync,
      earlyMajorityWin:
        patch.earlyMajorityWin !== undefined
          ? Boolean(patch.earlyMajorityWin)
          : this.config.earlyMajorityWin,
      turnTimerSec,
      dependentMode: nextDependentMode,
      interactionIds: nextInteractionIds
    };
    return true;
  }

  setSandboxViewerSeat(seat: number | null): void {
    this.viewerSeatOverride = seat;
    this.emitState();
  }

  private getActiveViewerSeat(): number {
    if (this.viewerSeatOverride !== null) return this.viewerSeatOverride;
    if (!this.match || !this.match.activeGameId) return 0;
    const mod = this.registry.require(this.match.activeGameId);
    const slot = this.match.slots[this.match.activeGameId];
    return mod.getExpectedSeat(slot.state);
  }

  private emitState(): void {
    const viewerSeat = this.getActiveViewerSeat();
    const players = Array.from({ length: this.playerCount }, (_, seat) => ({
      seat,
      nickname: this.nicknames[seat] ?? `Игрок ${seat + 1}`,
      ready: true,
      connected: true,
      isHost: seat === 0
    }));
    const room: RoomSnapshot = {
      code: 'LOCAL',
      mode: 'sandbox',
      phase: this.phase,
      isPublic: false,
      maxPlayers: this.playerCount,
      maxPlayersLimit: null,
      players,
      spectatorCount: 0,
      config: this.config,
      yourSeat: viewerSeat,
      turnDeadlineAt: null,
      match: this.match ? projectMatchState(this.match, viewerSeat, this.registry) : null
    };
    this.listener.onPacket({ type: 'room_state', room });
  }

  send(packet: ClientPacket): void {
    switch (packet.type) {
      case 'set_sandbox_players': {
        if (this.phase !== 'lobby') return;
        const nextCount = Math.max(2, Math.min(6, Math.round(Number(packet.count) || 2)));
        this.playerCount = nextCount;
        const filteredPool = this.config.pool.filter((id) => {
          const mod = this.registry.get(id);
          return mod ? isGameCompatibleWithPlayers(mod, nextCount) : false;
        });
        let nextPool = filteredPool;
        if (nextPool.length > 0 && !resolveBaseSurface(nextPool, this.registry).ok) {
          nextPool = [];
          for (const mod of this.registry.list()) {
            if (!isGameCompatibleWithPlayers(mod, nextCount)) continue;
            const candidate = [...nextPool, mod.id];
            if (resolveBaseSurface(candidate, this.registry).ok) {
              nextPool = candidate;
            }
          }
        }
        const compatibleIds =
          nextPool.length >= 2
            ? new Set(this.interactionRegistry.listCompatible(nextPool).map((m) => m.id))
            : new Set<string>();
        this.config = {
          ...this.config,
          pool: nextPool,
          dependentMode: nextPool.length === 0 ? false : this.config.dependentMode,
          interactionIds: this.config.interactionIds.filter((id) => compatibleIds.has(id))
        };
        this.emitState();
        break;
      }
      case 'update_config': {
        if (!this.sanitizeAndApplyConfig(packet.config, true)) return;
        this.emitState();
        break;
      }
      case 'start_match':
      case 'rematch': {
        if (this.config.pool.length === 0) {
          this.listener.onPacket({
            type: 'error',
            code: 'EMPTY_POOL',
            message: 'Выберите хотя бы одну игру'
          });
          return;
        }
        this.match = createMatch(this.config, this.registry, this.playerCount);
        this.phase = 'playing';
        this.viewerSeatOverride = null;
        this.emitState();
        break;
      }
      case 'game_action': {
        if (!this.match || !this.match.activeGameId) return;
        const activeSeat = this.registry
          .require(this.match.activeGameId)
          .getExpectedSeat(this.match.slots[this.match.activeGameId].state);
        const res = applyMatchAction(
          this.match,
          activeSeat,
          packet.action,
          this.registry,
          this.interactionRegistry
        );
        if (!res.ok) {
          this.listener.onPacket({ type: 'error', code: res.error, message: res.error });
          return;
        }
        this.match = res.state;
        this.phase = res.state.phase === 'finished' ? 'finished' : 'playing';
        this.viewerSeatOverride = null;
        this.emitState();
        break;
      }
      case 'resign_game': {
        if (!this.match) return;
        const actingSeat = this.getActiveViewerSeat();
        const res = resignGame(this.match, actingSeat, packet.gameId, this.registry);
        if (!res.ok) {
          this.listener.onPacket({ type: 'error', code: res.error, message: res.error });
          return;
        }
        this.match = res.state;
        this.phase = res.state.phase === 'finished' ? 'finished' : 'playing';
        this.emitState();
        break;
      }
      case 'resign_match': {
        if (!this.match) return;
        const actingSeat = this.getActiveViewerSeat();
        const res = resignMatch(this.match, actingSeat);
        if (!res.ok) return;
        this.match = res.state;
        this.phase = 'finished';
        this.emitState();
        break;
      }
      case 'back_to_lobby': {
        this.phase = 'lobby';
        this.match = null;
        this.viewerSeatOverride = null;
        this.emitState();
        break;
      }
      case 'ping': {
        this.listener.onPacket({ type: 'pong' });
        break;
      }
      default:
        this.emitState();
        break;
    }
  }

  close(): void {
    this.listener.onStatus?.('disconnected');
  }
}

export class WebSocketTransport implements Transport {
  readonly mode = 'online' as const;
  private ws: WebSocket | null = null;
  private readonly listener: TransportListener;
  private readonly url: string;
  private readonly pending: ClientPacket[] = [];
  private closedManually = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private rejoinPacket: ClientPacket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(url: string, listener: TransportListener) {
    this.url = url;
    this.listener = listener;
    this.connect();
  }

  private connect(): void {
    if (this.closedManually) return;
    this.listener.onStatus?.('connecting');
    try {
      this.ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.addEventListener('open', () => {
      this.listener.onStatus?.('connected');
      if (this.rejoinPacket) {
        this.rawSend(this.rejoinPacket);
      }
      while (this.pending.length > 0) {
        const next = this.pending.shift()!;
        this.rawSend(next);
      }
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.rawSend({ type: 'ping' });
        }
      }, 25000);
    });

    this.ws.addEventListener('message', (ev) => {
      try {
        const packet = JSON.parse(String(ev.data)) as ServerPacket;
        if (packet.type === 'room_state' && packet.room.sessionToken) {
          this.rejoinPacket = {
            type: 'rejoin_room',
            code: packet.room.code,
            sessionToken: packet.room.sessionToken
          };
        }
        this.listener.onPacket(packet);
      } catch {
        // Ignore malformed packets
      }
    });

    this.ws.addEventListener('close', () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      this.listener.onStatus?.('disconnected');
      if (!this.closedManually) {
        this.scheduleReconnect();
      }
    });

    this.ws.addEventListener('error', () => {
      // close event will handle reconnect
    });
  }

  private scheduleReconnect(): void {
    if (this.closedManually || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 1800);
  }

  private rawSend(packet: ClientPacket): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(packet));
    }
  }

  send(packet: ClientPacket): void {
    if (packet.type === 'rejoin_room') {
      this.rejoinPacket = packet;
    }
    if (packet.type === 'leave_room') {
      this.rejoinPacket = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.rawSend(packet);
    } else {
      this.pending.push(packet);
    }
  }

  close(): void {
    this.closedManually = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
