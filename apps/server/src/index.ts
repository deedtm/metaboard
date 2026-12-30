import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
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
  type CatalogGameEntry,
  type MatchConfig,
  type MatchState
} from '@metaboard/core';
import {
  createServerCatalogLoader,
  DEFAULT_SERVER_CATALOG_URL,
  type ServerCatalogLoader
} from './catalogLoader.js';
import {
  createDefaultMatchConfig,
  type ClientPacket,
  type PublicLobbySummary,
  type RoomPlayer,
  type RoomSnapshot,
  type ServerPacket
} from '@metaboard/proto';

interface ClientEntry {
  sessionToken: string;
  nickname: string;
  seat: number | 'spectator';
  ready: boolean;
  isHost: boolean;
  ws: WebSocket | null;
}

interface Room {
  code: string;
  phase: 'lobby' | 'playing' | 'finished';
  isPublic: boolean;
  maxPlayersLimit: number | null;
  createdAt: number;
  config: MatchConfig;
  match: MatchState | null;
  clients: ClientEntry[];
  turnDeadlineAt: number | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  lastActivityAt: number;
}

export interface ServerOptions {
  host?: string;
  port?: number;
  serveStatic?: boolean;
  staticDir?: string;
  catalogUrl?: string | null;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL_MS = 1000 * 60 * 60 * 2;
const ROULETTE_GRACE_MS = 1150;

function generateCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = '';
    for (let i = 0; i < 6; i += 1) {
      code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function generateToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

function sanitizeNickname(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().slice(0, 20);
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function startMetaBoardServer(options: ServerOptions = {}): Promise<{
  server: http.Server;
  wss: WebSocketServer;
  port: number;
  host: string;
  close(): Promise<void>;
}> {
  const host = options.host ?? process.env.HOST ?? '0.0.0.0';
  const port = options.port ?? Number(process.env.PORT ?? 8080);
  const serveStatic =
    options.serveStatic ?? (process.env.SERVE_STATIC !== 'false' && process.env.SERVE_STATIC !== '0');

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const defaultStaticDir = path.resolve(moduleDir, '../../web/dist');
  const staticDir = path.resolve(options.staticDir ?? defaultStaticDir);

  const gameRegistry = createDefaultGameRegistry();
  const interactionRegistry = createDefaultInteractionRegistry();
  const officialGameIds = new Set(gameRegistry.list().map((m) => m.id));
  const resolvedCatalogUrl =
    options.catalogUrl === null
      ? null
      : (options.catalogUrl ?? process.env.CATALOG_URL ?? DEFAULT_SERVER_CATALOG_URL).trim() || null;
  const catalogLoader: ServerCatalogLoader | null = resolvedCatalogUrl
    ? createServerCatalogLoader({
        catalogUrl: resolvedCatalogUrl,
        gameRegistry,
        interactionRegistry,
        officialGameIds
      })
    : null;
  const rooms = new Map<string, Room>();
  const socketToClient = new Map<WebSocket, { room: Room; entry: ClientEntry }>();

  function clearRoomTimer(room: Room): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadlineAt = null;
  }

  function scheduleTurnTimer(room: Room, switchedGame: boolean): void {
    clearRoomTimer(room);
    if (room.phase !== 'playing' || !room.match || !room.match.activeGameId) return;
    const sec = room.match.config.turnTimerSec;
    if (!sec || sec <= 0) return;

    const totalMs = sec * 1000 + (switchedGame ? ROULETTE_GRACE_MS : 0);
    room.turnDeadlineAt = Date.now() + totalMs;
    const targetRound = room.match.roundNumber;
    const targetSeq = room.match.actionSeq;

    room.turnTimer = setTimeout(() => {
      if (!room.match || room.phase !== 'playing') return;
      if (room.match.roundNumber !== targetRound || room.match.actionSeq !== targetSeq) return;
      const gameId = room.match.activeGameId;
      if (!gameId) return;
      const mod = gameRegistry.require(gameId);
      const seat = mod.getExpectedSeat(room.match.slots[gameId].state);
      const res = resignGame(room.match, seat, gameId, gameRegistry);
      if (res.ok) {
        room.match = res.state;
        room.phase = res.state.phase === 'finished' ? 'finished' : 'playing';
        scheduleTurnTimer(room, true);
        broadcastRoom(room);
      }
    }, totalMs);
  }

  function sendPacket(ws: WebSocket | null, packet: ServerPacket): void {
    if (ws && ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(packet));
    }
  }

  function computePoolMaxPlayers(pool: readonly string[]): number {
    if (pool.length === 0) return 6;
    let cap = 6;
    for (const id of pool) {
      const mod = gameRegistry.get(id);
      if (mod && mod.maxPlayers < cap) {
        cap = mod.maxPlayers;
      }
    }
    return Math.max(2, Math.min(6, cap));
  }

  function computeEffectiveMaxPlayers(room: Room): number {
    const seated = room.clients.filter((c) => c.seat !== 'spectator').length;
    const poolCap = computePoolMaxPlayers(room.config.pool);
    const raw =
      room.maxPlayersLimit !== null ? Math.min(poolCap, room.maxPlayersLimit) : poolCap;
    return Math.max(2, seated, raw);
  }

  function buildSnapshot(room: Room, viewer: ClientEntry): RoomSnapshot {
    const players: RoomPlayer[] = room.clients
      .filter((c) => c.seat !== 'spectator')
      .sort((a, b) => Number(a.seat) - Number(b.seat))
      .map((c) => ({
        seat: c.seat,
        nickname: c.nickname,
        ready: c.ready,
        connected: c.ws !== null && c.ws.readyState === c.ws.OPEN,
        isHost: c.isHost
      }));

    const spectatorCount = room.clients.filter((c) => c.seat === 'spectator').length;

    return {
      code: room.code,
      mode: 'online',
      phase: room.phase,
      isPublic: room.isPublic,
      maxPlayers: computeEffectiveMaxPlayers(room),
      maxPlayersLimit: room.maxPlayersLimit,
      players,
      spectatorCount,
      config: room.config,
      yourSeat: viewer.seat,
      sessionToken: viewer.sessionToken,
      turnDeadlineAt: room.turnDeadlineAt,
      match: room.match
        ? projectMatchState(room.match, viewer.seat, gameRegistry)
        : null,
      serverGameIds: gameRegistry.list().map((m) => m.id),
      catalogEntries: room.config.pool
        .filter((id) => !officialGameIds.has(id))
        .map((id) => catalogLoader?.getEntry(id))
        .filter((e): e is CatalogGameEntry => Boolean(e))
    };
  }

  function broadcastRoom(room: Room): void {
    room.lastActivityAt = Date.now();
    for (const entry of room.clients) {
      if (entry.ws) {
        sendPacket(entry.ws, { type: 'room_state', room: buildSnapshot(room, entry) });
      }
    }
  }

  function detachSocket(ws: WebSocket, removeIfLobby: boolean): void {
    const binding = socketToClient.get(ws);
    if (!binding) return;
    socketToClient.delete(ws);
    const { room, entry } = binding;
    if (entry.ws === ws) {
      entry.ws = null;
    }

    if (removeIfLobby && room.phase === 'lobby') {
      room.clients = room.clients.filter((c) => c !== entry);
      if (entry.isHost && room.clients.length > 0) {
        const nextHost = room.clients.find((c) => c.seat !== 'spectator') ?? room.clients[0];
        nextHost.isHost = true;
      }
      if (room.clients.length === 0) {
        clearRoomTimer(room);
        rooms.delete(room.code);
        return;
      }
    }

    broadcastRoom(room);
  }

  function syncConfigForPlayerCount(room: Room): void {
    const seatedCount = Math.max(
      2,
      room.clients.filter((c) => c.seat !== 'spectator').length
    );
    let nextPool = room.config.pool.filter((id) => {
      const mod = gameRegistry.get(id);
      return mod ? isGameCompatibleWithPlayers(mod, seatedCount) : false;
    });
    if (nextPool.length > 0 && !resolveBaseSurface(nextPool, gameRegistry).ok) {
      nextPool = [];
      for (const mod of gameRegistry.list()) {
        if (!isGameCompatibleWithPlayers(mod, seatedCount)) continue;
        const candidate = [...nextPool, mod.id];
        if (resolveBaseSurface(candidate, gameRegistry).ok) {
          nextPool = candidate;
        }
      }
    }
    const compatIds =
      nextPool.length >= 2
        ? new Set(interactionRegistry.listCompatible(nextPool).map((m) => m.id))
        : new Set<string>();
    room.config = {
      ...room.config,
      pool: nextPool,
      dependentMode: nextPool.length === 0 ? false : room.config.dependentMode,
      interactionIds: room.config.interactionIds.filter((id) => compatIds.has(id))
    };
  }

  function sanitizeConfig(raw: Partial<MatchConfig>, base: MatchConfig, playerCount = 2): MatchConfig {
    const validIds = new Set(gameRegistry.list().map((m) => m.id));
    const candidatePool = Array.isArray(raw.pool)
      ? [
          ...new Set(
            raw.pool.filter((id) => {
              if (typeof id !== 'string' || !validIds.has(id)) return false;
              const mod = gameRegistry.get(id);
              return mod ? isGameCompatibleWithPlayers(mod, playerCount) : false;
            })
          )
        ]
      : base.pool;
    const pool =
      Array.isArray(raw.pool) && raw.pool.length === 0
        ? []
        : candidatePool.length > 0 && resolveBaseSurface(candidatePool, gameRegistry).ok
          ? candidatePool
          : base.pool;

    const mergedSettings: Record<string, Record<string, unknown>> = { ...base.gameSettings };
    if (raw.gameSettings && typeof raw.gameSettings === 'object') {
      for (const [gameId, settings] of Object.entries(raw.gameSettings)) {
        if (!validIds.has(gameId) || typeof settings !== 'object' || !settings) continue;
        mergedSettings[gameId] = gameRegistry.resolveSettings(gameId, {
          ...(mergedSettings[gameId] ?? {}),
          ...settings
        });
      }
    }

    const rouletteMode =
      raw.rouletteMode === 'bag' ||
      raw.rouletteMode === 'noRepeat' ||
      raw.rouletteMode === 'pureRandom'
        ? raw.rouletteMode
        : base.rouletteMode;

    let turnTimerSec = base.turnTimerSec;
    if (raw.turnTimerSec !== undefined) {
      if (raw.turnTimerSec === null || raw.turnTimerSec === 0) {
        turnTimerSec = null;
      } else {
        const n = Number(raw.turnTimerSec);
        turnTimerSec = Number.isFinite(n) ? Math.min(300, Math.max(10, Math.round(n))) : null;
      }
    }

    const rawDependentMode =
      raw.dependentMode !== undefined ? Boolean(raw.dependentMode) : base.dependentMode;
    const dependentMode = pool.length === 0 ? false : rawDependentMode;
    const prevCompatibleIds =
      base.pool.length >= 2
        ? new Set(interactionRegistry.listCompatible(base.pool).map((m) => m.id))
        : new Set<string>();
    const compatibleIds =
      pool.length >= 2
        ? new Set(interactionRegistry.listCompatible(pool).map((m) => m.id))
        : new Set<string>();
    let interactionIds: string[];
    if (Array.isArray(raw.interactionIds)) {
      interactionIds = [...new Set(raw.interactionIds.filter((id) => typeof id === 'string' && compatibleIds.has(id)))];
    } else {
      interactionIds = base.interactionIds.filter((id) => compatibleIds.has(id));
      if (dependentMode) {
        const seen = new Set(interactionIds);
        for (const id of compatibleIds) {
          if (!prevCompatibleIds.has(id) && !seen.has(id)) {
            interactionIds.push(id);
            seen.add(id);
          }
        }
      }
    }
    if (dependentMode && !base.dependentMode && interactionIds.length === 0 && raw.interactionIds === undefined) {
      interactionIds = [...compatibleIds];
    }

    return {
      pool,
      gameSettings: mergedSettings,
      rouletteMode,
      paceSync: raw.paceSync !== undefined ? Boolean(raw.paceSync) : base.paceSync,
      earlyMajorityWin:
        raw.earlyMajorityWin !== undefined ? Boolean(raw.earlyMajorityWin) : base.earlyMajorityWin,
      turnTimerSec,
      dependentMode,
      interactionIds
    };
  }

  async function handlePacket(ws: WebSocket, packet: ClientPacket): Promise<void> {
    if (packet.type === 'ping') {
      sendPacket(ws, { type: 'pong' });
      return;
    }

    if (packet.type === 'create_room') {
      if (catalogLoader && Array.isArray(packet.config?.pool) && packet.config.pool.length > 0) {
        await catalogLoader.ensureGamesLoaded(packet.config.pool);
      }
      detachSocket(ws, true);
      const code = generateCode(new Set(rooms.keys()));
      const baseConfig = createDefaultMatchConfig(gameRegistry);
      const config = packet.config ? sanitizeConfig(packet.config, baseConfig) : baseConfig;
      const entry: ClientEntry = {
        sessionToken: generateToken(),
        nickname: sanitizeNickname(packet.nickname, 'Игрок 1'),
        seat: 0,
        ready: true,
        isHost: true,
        ws
      };
      const now = Date.now();
      const room: Room = {
        code,
        phase: 'lobby',
        isPublic: false,
        maxPlayersLimit: null,
        createdAt: now,
        config,
        match: null,
        clients: [entry],
        turnDeadlineAt: null,
        turnTimer: null,
        lastActivityAt: now
      };
      rooms.set(code, room);
      socketToClient.set(ws, { room, entry });
      sendPacket(ws, { type: 'room_state', room: buildSnapshot(room, entry) });
      return;
    }

    if (packet.type === 'join_room') {
      const code = String(packet.code ?? '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        sendPacket(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Комната не найдена' });
        return;
      }
      detachSocket(ws, true);

      const usedSeats = new Set(
        room.clients.filter((c) => c.seat !== 'spectator').map((c) => c.seat)
      );
      const seatLimit =
        room.isPublic || room.maxPlayersLimit !== null ? computeEffectiveMaxPlayers(room) : 6;
      let seat: number | 'spectator' = 'spectator';
      if (room.phase === 'lobby' && usedSeats.size < seatLimit) {
        for (let s = 0; s < 6; s += 1) {
          if (!usedSeats.has(s)) {
            seat = s;
            break;
          }
        }
      }

      const entry: ClientEntry = {
        sessionToken: generateToken(),
        nickname: sanitizeNickname(
          packet.nickname,
          seat === 'spectator' ? 'Зритель' : `Игрок ${seat + 1}`
        ),
        seat,
        ready: seat !== 'spectator' ? false : true,
        isHost: false,
        ws
      };
      room.clients.push(entry);
      socketToClient.set(ws, { room, entry });
      if (room.phase === 'lobby' && seat !== 'spectator') {
        syncConfigForPlayerCount(room);
      }
      broadcastRoom(room);
      return;
    }

    if (packet.type === 'rejoin_room') {
      const code = String(packet.code ?? '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        sendPacket(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Комната не найдена' });
        return;
      }
      const entry = room.clients.find((c) => c.sessionToken === packet.sessionToken);
      if (!entry) {
        sendPacket(ws, { type: 'error', code: 'SESSION_EXPIRED', message: 'Сессия истекла' });
        return;
      }
      if (entry.ws && entry.ws !== ws) {
        socketToClient.delete(entry.ws);
      }
      entry.ws = ws;
      socketToClient.set(ws, { room, entry });
      broadcastRoom(room);
      return;
    }

    const binding = socketToClient.get(ws);
    if (!binding) {
      sendPacket(ws, { type: 'error', code: 'NOT_IN_ROOM', message: 'Вы не в комнате' });
      return;
    }
    const { room, entry } = binding;

    switch (packet.type) {
      case 'leave_room': {
        detachSocket(ws, true);
        break;
      }
      case 'update_config': {
        if (!entry.isHost) {
          sendPacket(ws, { type: 'error', code: 'HOST_ONLY', message: 'Только хост меняет настройки' });
          return;
        }
        if (room.phase !== 'lobby') {
          sendPacket(ws, { type: 'error', code: 'MATCH_ACTIVE', message: 'Матч уже идёт' });
          return;
        }
        if (catalogLoader && Array.isArray(packet.config?.pool) && packet.config.pool.length > 0) {
          await catalogLoader.ensureGamesLoaded(packet.config.pool);
        }
        const seatedCount = Math.max(
          2,
          room.clients.filter((c) => c.seat !== 'spectator').length
        );
        room.config = sanitizeConfig(packet.config, room.config, seatedCount);
        broadcastRoom(room);
        break;
      }
      case 'set_room_access': {
        if (!entry.isHost) {
          sendPacket(ws, { type: 'error', code: 'HOST_ONLY', message: 'Только хост меняет доступ к лобби' });
          return;
        }
        if (room.phase !== 'lobby') {
          sendPacket(ws, { type: 'error', code: 'MATCH_ACTIVE', message: 'Матч уже идёт' });
          return;
        }
        if (packet.isPublic !== undefined) {
          room.isPublic = Boolean(packet.isPublic);
        }
        if (packet.maxPlayersLimit !== undefined) {
          if (packet.maxPlayersLimit === null || packet.maxPlayersLimit === 0) {
            room.maxPlayersLimit = null;
          } else {
            const seatedCount = room.clients.filter((c) => c.seat !== 'spectator').length;
            const n = Number(packet.maxPlayersLimit);
            if (Number.isFinite(n)) {
              room.maxPlayersLimit = Math.min(6, Math.max(2, seatedCount, Math.round(n)));
            }
          }
        }
        broadcastRoom(room);
        break;
      }
      case 'set_ready': {
        if (entry.seat === 'spectator') return;
        entry.ready = Boolean(packet.ready);
        broadcastRoom(room);
        break;
      }
      case 'start_match':
      case 'rematch': {
        if (!entry.isHost) {
          sendPacket(ws, { type: 'error', code: 'HOST_ONLY', message: 'Только хост запускает матч' });
          return;
        }
        const seatedCount = room.clients.filter((c) => c.seat !== 'spectator').length;
        if (seatedCount < 2) {
          sendPacket(ws, { type: 'error', code: 'NEED_PLAYERS', message: 'Нужно 2 игрока в комнате' });
          return;
        }
        if (room.config.pool.length === 0) {
          sendPacket(ws, { type: 'error', code: 'EMPTY_POOL', message: 'Выберите хотя бы одну игру' });
          return;
        }
        room.match = createMatch(room.config, gameRegistry, seatedCount);
        room.phase = 'playing';
        scheduleTurnTimer(room, true);
        broadcastRoom(room);
        break;
      }
      case 'game_action': {
        if (!room.match || room.phase !== 'playing') {
          sendPacket(ws, { type: 'error', code: 'MATCH_NOT_ACTIVE', message: 'Матч не активен' });
          return;
        }
        if (entry.seat === 'spectator') {
          sendPacket(ws, { type: 'error', code: 'SPECTATOR_READONLY', message: 'Зрители не могут ходить' });
          return;
        }
        const prevRound = room.match.roundNumber;
        const res = applyMatchAction(
          room.match,
          entry.seat,
          packet.action,
          gameRegistry,
          interactionRegistry
        );
        if (!res.ok) {
          sendPacket(ws, { type: 'error', code: res.error, message: res.error });
          return;
        }
        room.match = res.state;
        room.phase = res.state.phase === 'finished' ? 'finished' : 'playing';
        scheduleTurnTimer(room, res.state.roundNumber !== prevRound);
        broadcastRoom(room);
        break;
      }
      case 'resign_game': {
        if (!room.match || room.phase !== 'playing' || entry.seat === 'spectator') return;
        const res = resignGame(room.match, entry.seat, packet.gameId, gameRegistry);
        if (!res.ok) {
          sendPacket(ws, { type: 'error', code: res.error, message: res.error });
          return;
        }
        room.match = res.state;
        room.phase = res.state.phase === 'finished' ? 'finished' : 'playing';
        scheduleTurnTimer(room, true);
        broadcastRoom(room);
        break;
      }
      case 'resign_match': {
        if (!room.match || room.phase !== 'playing' || entry.seat === 'spectator') return;
        const res = resignMatch(room.match, entry.seat);
        if (!res.ok) return;
        clearRoomTimer(room);
        room.match = res.state;
        room.phase = 'finished';
        broadcastRoom(room);
        break;
      }
      case 'back_to_lobby': {
        if (!entry.isHost) return;
        clearRoomTimer(room);
        room.match = null;
        room.phase = 'lobby';
        broadcastRoom(room);
        break;
      }
    }
  }

  function handleHttp(req: http.IncomingMessage, res: http.ServerResponse): void {
    const rawUrl = req.url ?? '/';
    const urlPath = rawUrl.split('?')[0];

    if (urlPath === '/lobbies') {
      const lobbies: PublicLobbySummary[] = [];
      for (const room of rooms.values()) {
        if (!room.isPublic || room.phase !== 'lobby') continue;
        const seated = room.clients.filter((c) => c.seat !== 'spectator');
        if (seated.length === 0) continue;
        const host = room.clients.find((c) => c.isHost) ?? seated[0];
        lobbies.push({
          code: room.code,
          hostNickname: host.nickname,
          playerCount: seated.length,
          maxPlayers: computeEffectiveMaxPlayers(room),
          pool: [...room.config.pool],
          dependentMode: room.config.dependentMode,
          interactionIds: room.config.dependentMode ? [...room.config.interactionIds] : [],
          turnTimerSec: room.config.turnTimerSec,
          createdAt: room.createdAt
        });
      }
      lobbies.sort((a, b) => {
        const aOpen = a.playerCount < a.maxPlayers ? 1 : 0;
        const bOpen = b.playerCount < b.maxPlayers ? 1 : 0;
        if (aOpen !== bOpen) return bOpen - aOpen;
        return b.createdAt - a.createdAt;
      });
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'access-control-allow-origin': '*'
      });
      res.end(JSON.stringify({ lobbies }));
      return;
    }

    if (urlPath === '/health') {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'access-control-allow-origin': '*'
      });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: rooms.size,
          games: gameRegistry.list().map((g) => g.id),
          officialGames: [...officialGameIds],
          catalogGames: catalogLoader ? catalogLoader.listLoadedIds() : [],
          interactions: interactionRegistry.list().map((ix) => ix.id),
          version: '0.1.0'
        })
      );
      return;
    }

    if (!serveStatic) {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('MetaBoard WebSocket server is running.');
      return;
    }

    if (!fs.existsSync(staticDir)) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Static build not found. Run npm run build first.');
      return;
    }

    const requestedPath =
      urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
    let filePath = path.resolve(staticDir, requestedPath);

    // Strictly prevent path traversal outside staticDir
    if (filePath !== staticDir && !filePath.startsWith(staticDir + path.sep)) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(staticDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const isHtml = ext === '.html';

    res.writeHead(200, {
      'content-type': contentType,
      'cache-control': isHtml ? 'no-cache' : 'public, max-age=3600'
    });
    fs.createReadStream(filePath).pipe(res);
  }

  const server = http.createServer(handleHttp);
  const wss = new WebSocketServer({ server });

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      try {
        const packet = JSON.parse(String(data)) as ClientPacket;
        void handlePacket(ws, packet).catch((err) => {
          console.warn('[ws] handlePacket error:', err instanceof Error ? err.message : String(err));
          sendPacket(ws, { type: 'error', code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка' });
        });
      } catch {
        sendPacket(ws, { type: 'error', code: 'BAD_JSON', message: 'Неверный формат сообщения' });
      }
    });
    ws.on('close', () => {
      detachSocket(ws, false);
    });
  });

  let catalogInterval: ReturnType<typeof setInterval> | null = null;
  if (catalogLoader) {
    void catalogLoader.refresh(true);
    catalogInterval = setInterval(() => {
      void catalogLoader.refresh(true);
    }, 5 * 60_000);
    catalogInterval.unref?.();
  }

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      const anyConnected = room.clients.some((c) => c.ws !== null);
      if (!anyConnected && now - room.lastActivityAt > ROOM_TTL_MS) {
        clearRoomTimer(room);
        rooms.delete(code);
      }
    }
  }, 60_000);
  cleanupInterval.unref?.();

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    wss,
    port: actualPort,
    host,
    close: async () => {
      clearInterval(cleanupInterval);
      if (catalogInterval) clearInterval(catalogInterval);
      for (const room of rooms.values()) clearRoomTimer(room);
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  startMetaBoardServer()
    .then(({ host, port }) => {
      console.log(`MetaBoard server listening on http://${host}:${port}`);
    })
    .catch((err) => {
      console.error('Failed to start MetaBoard server:', err);
      process.exit(1);
    });
}
