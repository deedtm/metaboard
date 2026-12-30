import http from 'node:http';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startMetaBoardServer } from '../apps/server/src/index.js';
import type { ServerPacket } from '../packages/proto/src/index.js';

function waitForPacket(
  ws: WebSocket,
  predicate: (pkt: ServerPacket) => boolean
): Promise<ServerPacket> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for packet'));
    }, 4000);
    const onMsg = (raw: WebSocket.RawData) => {
      const pkt = JSON.parse(String(raw)) as ServerPacket;
      if (predicate(pkt)) {
        cleanup();
        resolve(pkt);
      }
    };
    const cleanup = () => {
      clearTimeout(timer);
      ws.off('message', onMsg);
    };
    ws.on('message', onMsg);
  });
}

describe('MetaBoard unified server', () => {
  let srv: Awaited<ReturnType<typeof startMetaBoardServer>>;

  beforeAll(async () => {
    srv = await startMetaBoardServer({ host: '127.0.0.1', port: 0, serveStatic: false, catalogUrl: null });
  });

  afterAll(async () => {
    await srv.close();
  });

  it('serves /health with game and interaction lists', async () => {
    const res = await fetch(`http://127.0.0.1:${srv.port}/health`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; games: string[]; interactions: string[] };
    expect(json.ok).toBe(true);
    expect(json.games).toEqual(
      expect.arrayContaining(['checkers', 'chess', 'go', 'minesweeper', 'durak', 'reversi', 'battleship'])
    );
    expect(json.interactions).toEqual(
      expect.arrayContaining([
        'mine-blast',
        'crown-to-knight',
        'durak-tribute',
        'go-card-tribute',
        'chess-recon',
        'ship-blast',
        'reversi-radar'
      ])
    );
  });

  it('sanitizes dependentMode and interactionIds on update_config', async () => {
    const url = `ws://127.0.0.1:${srv.port}`;
    const ws1 = new WebSocket(url);
    await new Promise<void>((r) => ws1.once('open', () => r()));

    try {
      const pCreate = waitForPacket(ws1, (p) => p.type === 'room_state');
      ws1.send(JSON.stringify({ type: 'create_room', nickname: 'Host' }));
      const created = (await pCreate) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(created.room.config.pool).toEqual([]);

      // Select all 7 games explicitly, then enable dependentMode -> auto-fills compatible IDs
      const pAuto = waitForPacket(
        ws1,
        (p) =>
          p.type === 'room_state' &&
          p.room.config.dependentMode === true &&
          p.room.config.pool.length === 7
      );
      ws1.send(
        JSON.stringify({
          type: 'update_config',
          config: {
            pool: ['checkers', 'chess', 'go', 'minesweeper', 'durak', 'reversi', 'battleship'],
            dependentMode: true
          }
        })
      );
      const autoRoom = (await pAuto) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(autoRoom.room.config.interactionIds).toEqual(
        expect.arrayContaining([
          'mine-blast',
          'crown-to-knight',
          'durak-tribute',
          'go-card-tribute',
          'chess-recon'
        ])
      );

      // Filter out unknown or incompatible interactionIds when pool shrinks
      const pShrink = waitForPacket(
        ws1,
        (p) => p.type === 'room_state' && p.room.config.pool.length === 2
      );
      ws1.send(
        JSON.stringify({
          type: 'update_config',
          config: {
            pool: ['checkers', 'chess'],
            dependentMode: true,
            interactionIds: ['crown-to-knight', 'go-card-tribute', 'unknown-ix']
          }
        })
      );
      const shrunkRoom = (await pShrink) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(shrunkRoom.room.config.interactionIds).toEqual(['crown-to-knight']);

      // Shrink pool to 1 game while dependentMode stays true -> clears interactionIds
      const pOne = waitForPacket(
        ws1,
        (p) => p.type === 'room_state' && p.room.config.pool.length === 1
      );
      ws1.send(JSON.stringify({ type: 'update_config', config: { pool: ['checkers'] } }));
      const oneRoom = (await pOne) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(oneRoom.room.config.dependentMode).toBe(true);
      expect(oneRoom.room.config.interactionIds).toEqual([]);

      // Expand pool back without passing interactionIds -> auto-restores newly compatible IDs
      const pExpand = waitForPacket(
        ws1,
        (p) => p.type === 'room_state' && p.room.config.pool.length === 2
      );
      ws1.send(JSON.stringify({ type: 'update_config', config: { pool: ['checkers', 'chess'] } }));
      const expandedRoom = (await pExpand) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(expandedRoom.room.config.interactionIds).toEqual(['crown-to-knight']);

      // Turning dependentMode off disables cleanly
      const pOff = waitForPacket(
        ws1,
        (p) => p.type === 'room_state' && p.room.config.dependentMode === false
      );
      ws1.send(JSON.stringify({ type: 'update_config', config: { dependentMode: false } }));
      const offRoom = (await pOff) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(offRoom.room.config.dependentMode).toBe(false);
    } finally {
      ws1.close();
    }
  });

  it('runs a room, starts a match, enforces secret projection, and supports rejoin', async () => {
    const url = `ws://127.0.0.1:${srv.port}`;
    const ws1 = new WebSocket(url);
    const ws2 = new WebSocket(url);
    await Promise.all([
      new Promise<void>((r) => ws1.once('open', () => r())),
      new Promise<void>((r) => ws2.once('open', () => r()))
    ]);

    const pCreate = waitForPacket(ws1, (p) => p.type === 'room_state');
    ws1.send(JSON.stringify({ type: 'create_room', nickname: 'Alice' }));
    const created = (await pCreate) as Extract<ServerPacket, { type: 'room_state' }>;
    const code = created.room.code;
    const token1 = created.room.sessionToken!;

    const pJoin = waitForPacket(ws2, (p) => p.type === 'room_state' && p.room.players.length === 2);
    ws2.send(JSON.stringify({ type: 'join_room', code, nickname: 'Bob' }));
    await pJoin;

    // Starting a match with 2 players but an empty pool must reject with EMPTY_POOL
    const pErrEmpty = waitForPacket(ws1, (p) => p.type === 'error');
    ws1.send(JSON.stringify({ type: 'start_match' }));
    const errEmpty = (await pErrEmpty) as Extract<ServerPacket, { type: 'error' }>;
    expect(errEmpty.code).toBe('EMPTY_POOL');

    const pPool = waitForPacket(ws1, (p) => p.type === 'room_state' && p.room.config.pool.length === 7);
    ws1.send(
      JSON.stringify({
        type: 'update_config',
        config: {
          pool: ['checkers', 'chess', 'go', 'minesweeper', 'durak', 'reversi', 'battleship']
        }
      })
    );
    await pPool;

    const pStart1 = waitForPacket(ws1, (p) => p.type === 'room_state' && p.room.phase === 'playing');
    const pStart2 = waitForPacket(ws2, (p) => p.type === 'room_state' && p.room.phase === 'playing');
    ws1.send(JSON.stringify({ type: 'start_match' }));
    const s1 = (await pStart1) as Extract<ServerPacket, { type: 'room_state' }>;
    const s2 = (await pStart2) as Extract<ServerPacket, { type: 'room_state' }>;

    // Secrets must NEVER leak between players
    const dk1 = s1.room.match!.slots.durak.publicState as Record<string, unknown>;
    const dk2 = s2.room.match!.slots.durak.publicState as Record<string, unknown>;
    expect(dk1.deck).toBeUndefined();
    expect(dk1.hands).toBeUndefined();
    expect(dk1.myHand).not.toEqual(dk2.myHand);

    // Rejoin by sessionToken simulates F5 reload
    ws1.close();
    const ws1b = new WebSocket(url);
    await new Promise<void>((r) => ws1b.once('open', () => r()));
    const pRejoin = waitForPacket(
      ws1b,
      (p) => p.type === 'room_state' && p.room.phase === 'playing'
    );
    ws1b.send(JSON.stringify({ type: 'rejoin_room', code, sessionToken: token1 }));
    const rejoined = (await pRejoin) as Extract<ServerPacket, { type: 'room_state' }>;
    expect(rejoined.room.yourSeat).toBe(0);

    // A 3rd client joins as spectator with hidden hands and cannot send game actions
    const ws3 = new WebSocket(url);
    await new Promise<void>((r) => ws3.once('open', () => r()));
    const pSpec = waitForPacket(ws3, (p) => p.type === 'room_state');
    ws3.send(JSON.stringify({ type: 'join_room', code, nickname: 'Spec' }));
    const specSnap = (await pSpec) as Extract<ServerPacket, { type: 'room_state' }>;
    expect(specSnap.room.yourSeat).toBe('spectator');
    const dkSpec = specSnap.room.match!.slots.durak.publicState as { myHand: unknown[] };
    expect(dkSpec.myHand).toEqual([]);

    const pErr = waitForPacket(ws3, (p) => p.type === 'error');
    ws3.send(JSON.stringify({ type: 'game_action', action: { type: 'pass' } }));
    const errPkt = (await pErr) as Extract<ServerPacket, { type: 'error' }>;
    try {
      expect(errPkt.code).toBe('SPECTATOR_READONLY');
    } finally {
      ws1b.close();
      ws2.close();
      ws3.close();
    }
  });

  it('seats 3 players in lobby and auto-filters 2P-only games', async () => {
    const url = `ws://127.0.0.1:${srv.port}`;
    const ws1 = new WebSocket(url);
    const ws2 = new WebSocket(url);
    const ws3 = new WebSocket(url);
    await Promise.all([
      new Promise<void>((r) => ws1.once('open', () => r())),
      new Promise<void>((r) => ws2.once('open', () => r())),
      new Promise<void>((r) => ws3.once('open', () => r()))
    ]);

    try {
      const pCreate = waitForPacket(ws1, (p) => p.type === 'room_state');
      ws1.send(JSON.stringify({ type: 'create_room', nickname: 'Host3P' }));
      const created = (await pCreate) as Extract<ServerPacket, { type: 'room_state' }>;
      const code = created.room.code;

      const pPool = waitForPacket(ws1, (p) => p.type === 'room_state' && p.room.config.pool.length === 7);
      ws1.send(
        JSON.stringify({
          type: 'update_config',
          config: {
            pool: ['checkers', 'chess', 'go', 'minesweeper', 'durak', 'reversi', 'battleship']
          }
        })
      );
      await pPool;

      const p2 = waitForPacket(ws2, (p) => p.type === 'room_state' && p.room.players.length === 2);
      ws2.send(JSON.stringify({ type: 'join_room', code, nickname: 'P2' }));
      await p2;

      const p3 = waitForPacket(ws3, (p) => p.type === 'room_state' && p.room.players.length === 3);
      ws3.send(JSON.stringify({ type: 'join_room', code, nickname: 'P3' }));
      const snap3 = (await p3) as Extract<ServerPacket, { type: 'room_state' }>;

      expect(snap3.room.yourSeat).toBe(2);
      expect(snap3.room.players).toHaveLength(3);
      expect(snap3.room.config.pool).not.toContain('chess');
      expect(snap3.room.config.pool).not.toContain('checkers');
      expect(snap3.room.config.pool).not.toContain('go');
      expect(snap3.room.config.pool).not.toContain('reversi');
      expect(snap3.room.config.pool).toEqual(
        expect.arrayContaining(['minesweeper', 'durak', 'battleship'])
      );
    } finally {
      ws1.close();
      ws2.close();
      ws3.close();
    }
  });

  it('restores client-supplied initial config on create_room while sanitizing invalid entries', async () => {
    const url = `ws://127.0.0.1:${srv.port}`;
    const ws1 = new WebSocket(url);
    await new Promise<void>((r) => ws1.once('open', () => r()));

    try {
      const pCreate = waitForPacket(ws1, (p) => p.type === 'room_state');
      ws1.send(
        JSON.stringify({
          type: 'create_room',
          nickname: 'SavedHost',
          config: {
            pool: ['battleship', 'chess', 'nonexistent-game'],
            turnTimerSec: 30,
            rouletteMode: 'noRepeat',
            earlyMajorityWin: false,
            gameSettings: {
              battleship: { placement: 'manual' }
            }
          }
        })
      );
      const created = (await pCreate) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(created.room.config.pool).toEqual(['battleship', 'chess']);
      expect(created.room.config.turnTimerSec).toBe(30);
      expect(created.room.config.rouletteMode).toBe('noRepeat');
      expect(created.room.config.earlyMajorityWin).toBe(false);
      expect(created.room.config.gameSettings.battleship.placement).toBe('manual');
    } finally {
      ws1.close();
    }
  });

  it('defaults rooms to private, exposes public lobbies on /lobbies, enforces host-only and seat cap', async () => {
    const httpBase = `http://127.0.0.1:${srv.port}`;
    const wsUrl = `ws://127.0.0.1:${srv.port}`;
    const wsHost = new WebSocket(wsUrl);
    const ws2 = new WebSocket(wsUrl);
    const ws3 = new WebSocket(wsUrl);
    const ws4 = new WebSocket(wsUrl);
    await Promise.all([
      new Promise<void>((r) => wsHost.once('open', () => r())),
      new Promise<void>((r) => ws2.once('open', () => r())),
      new Promise<void>((r) => ws3.once('open', () => r())),
      new Promise<void>((r) => ws4.once('open', () => r()))
    ]);

    try {
      const pCreate = waitForPacket(wsHost, (p) => p.type === 'room_state');
      wsHost.send(
        JSON.stringify({
          type: 'create_room',
          nickname: 'OpenHost',
          config: {
            pool: ['durak', 'minesweeper', 'battleship'],
            dependentMode: true
          }
        })
      );
      const created = (await pCreate) as Extract<ServerPacket, { type: 'room_state' }>;
      const code = created.room.code;

      // Default must be closed (private)
      expect(created.room.isPublic).toBe(false);
      expect(created.room.maxPlayers).toBe(6);
      const privRes = await fetch(`${httpBase}/lobbies`);
      expect(privRes.status).toBe(200);
      expect(privRes.headers.get('access-control-allow-origin')).toBe('*');
      const privBody = (await privRes.json()) as { lobbies: Array<{ code: string }> };
      expect(privBody.lobbies.some((l) => l.code === code)).toBe(false);

      // Host opens lobby with explicit cap 3
      const pPublic = waitForPacket(
        wsHost,
        (p) => p.type === 'room_state' && p.room.isPublic && p.room.maxPlayers === 3
      );
      wsHost.send(JSON.stringify({ type: 'set_room_access', isPublic: true, maxPlayersLimit: 3 }));
      const pubSnap = (await pPublic) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(pubSnap.room.maxPlayersLimit).toBe(3);

      const pubRes = await fetch(`${httpBase}/lobbies`);
      const pubBody = (await pubRes.json()) as {
        lobbies: Array<{
          code: string;
          hostNickname: string;
          playerCount: number;
          maxPlayers: number;
          pool: string[];
          dependentMode: boolean;
          interactionIds: string[];
        }>;
      };
      const entry = pubBody.lobbies.find((l) => l.code === code);
      expect(entry).toBeDefined();
      expect(entry?.hostNickname).toBe('OpenHost');
      expect(entry?.playerCount).toBe(1);
      expect(entry?.maxPlayers).toBe(3);
      expect(entry?.pool).toEqual(['durak', 'minesweeper', 'battleship']);
      expect(entry?.dependentMode).toBe(true);

      // Player 2 joins -> non-host cannot change access
      const p2 = waitForPacket(ws2, (p) => p.type === 'room_state' && p.room.players.length === 2);
      ws2.send(JSON.stringify({ type: 'join_room', code, nickname: 'Guest2' }));
      await p2;

      const pHostOnlyErr = waitForPacket(ws2, (p) => p.type === 'error');
      ws2.send(JSON.stringify({ type: 'set_room_access', isPublic: false }));
      const hostOnlyErr = (await pHostOnlyErr) as Extract<ServerPacket, { type: 'error' }>;
      expect(hostOnlyErr.code).toBe('HOST_ONLY');

      // Player 3 fills the 3rd seat; Player 4 becomes spectator
      const p3 = waitForPacket(ws3, (p) => p.type === 'room_state' && p.room.players.length === 3);
      ws3.send(JSON.stringify({ type: 'join_room', code, nickname: 'Guest3' }));
      const snap3 = (await p3) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(snap3.room.yourSeat).toBe(2);

      const p4 = waitForPacket(ws4, (p) => p.type === 'room_state');
      ws4.send(JSON.stringify({ type: 'join_room', code, nickname: 'Extra4' }));
      const snap4 = (await p4) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(snap4.room.yourSeat).toBe('spectator');

      // Starting match removes room from /lobbies; back_to_lobby restores it
      const pStart = waitForPacket(wsHost, (p) => p.type === 'room_state' && p.room.phase === 'playing');
      wsHost.send(JSON.stringify({ type: 'start_match' }));
      await pStart;
      const midBody = (await (await fetch(`${httpBase}/lobbies`)).json()) as {
        lobbies: Array<{ code: string }>;
      };
      expect(midBody.lobbies.some((l) => l.code === code)).toBe(false);

      const pBack = waitForPacket(wsHost, (p) => p.type === 'room_state' && p.room.phase === 'lobby');
      wsHost.send(JSON.stringify({ type: 'back_to_lobby' }));
      await pBack;
      const backBody = (await (await fetch(`${httpBase}/lobbies`)).json()) as {
        lobbies: Array<{ code: string }>;
      };
      expect(backBody.lobbies.some((l) => l.code === code)).toBe(true);

      // Closing lobby removes it from /lobbies
      const pClose = waitForPacket(wsHost, (p) => p.type === 'room_state' && !p.room.isPublic);
      wsHost.send(JSON.stringify({ type: 'set_room_access', isPublic: false }));
      await pClose;
      const endBody = (await (await fetch(`${httpBase}/lobbies`)).json()) as {
        lobbies: Array<{ code: string }>;
      };
      expect(endBody.lobbies.some((l) => l.code === code)).toBe(false);
    } finally {
      wsHost.close();
      ws2.close();
      ws3.close();
      ws4.close();
    }
  });
});

describe('MetaBoard server catalog auto-loading', () => {
  it('loads SHA-256 verified catalog games + Chaos interactions and serves them in online rooms', async () => {
    const bundleSource = `
      const mod = {
        id: 'mock-tap',
        name: { ru: 'Тест', en: 'Mock Tap' },
        description: { ru: 'Тестовая игра', en: 'Mock game' },
        rules: [{ ru: 'Нажми', en: 'Tap' }],
        icon: 'mock-tap',
        accentColor: '#3b82c4',
        minPlayers: 2,
        maxPlayers: 2,
        estimatedRounds: 2,
        surfaceRequirement: {
          kind: 'grid',
          minRows: 4, maxRows: 10, minCols: 4, maxCols: 10,
          preferredRows: 8, preferredCols: 8, gridStyle: 'plain'
        },
        settingsSchema: [],
        createInitialState: () => ({ turn: 0, turnsInRound: 0, count: 0 }),
        projectState: (s) => ({ ...s }),
        getExpectedSeat: (s) => s.turn,
        applyAction: (s, seat, act) => {
          if (!act || act.type !== 'tap') return { ok: false, error: 'BAD' };
          if (seat !== s.turn) return { ok: false, error: 'TURN' };
          const done = s.turnsInRound === 1;
          return {
            ok: true,
            state: { turn: (seat + 1) % 2, turnsInRound: done ? 0 : 1, count: s.count + 1 },
            roundCompleted: done,
            events: [{ gameId: 'mock-tap', type: 'tap', seat }],
            cues: []
          };
        }
      };
      const ix = {
        id: 'mock-tap-spark',
        name: { ru: 'Искра', en: 'Spark' },
        description: { ru: 'Тестовый хаос', en: 'Mock chaos' },
        sourceGames: ['mock-tap'],
        targetGames: ['minesweeper'],
        applyEvent: (_ev, statesByGame) => ({ statesByGame, cues: [] })
      };
      export default { module: mod, ui: { id: 'mock-tap', renderIcon: () => null }, styles: '', interactions: [ix] };
    `;
    const sha256 = crypto.createHash('sha256').update(bundleSource).digest('hex');

    let mockPort = 0;
    const mockServer = http.createServer((req, res) => {
      if (req.url === '/bundle.mjs') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
        res.end(bundleSource);
        return;
      }
      if (req.url === '/index.json') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            updatedAt: new Date().toISOString(),
            totalCount: 1,
            games: [
              {
                id: 'mock-tap',
                version: '1.0.0',
                name: { ru: 'Тест', en: 'Mock Tap' },
                description: { ru: 'Тест', en: 'Test' },
                author: { name: 'MetaBoard', handle: 'metaboard', verified: true },
                tags: ['grid'],
                minPlayers: 2,
                maxPlayers: 2,
                surfaceKind: 'grid',
                accentColor: '#3b82c4',
                bundleUrl: `http://127.0.0.1:${mockPort}/bundle.mjs`,
                sha256,
                downloads: 0,
                tier: 'community',
                publishedAt: new Date().toISOString()
              }
            ]
          })
        );
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((r) => mockServer.listen(0, '127.0.0.1', () => r()));
    mockPort = (mockServer.address() as { port: number }).port;

    const srv = await startMetaBoardServer({
      host: '127.0.0.1',
      port: 0,
      serveStatic: false,
      catalogUrl: `http://127.0.0.1:${mockPort}/index.json`
    });
    const ws1 = new WebSocket(`ws://127.0.0.1:${srv.port}`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${srv.port}`);

    try {
      await Promise.all([
        new Promise<void>((r) => ws1.once('open', () => r())),
        new Promise<void>((r) => ws2.once('open', () => r()))
      ]);

      const pCreated = waitForPacket(ws1, (p) => p.type === 'room_state');
      ws1.send(
        JSON.stringify({
          type: 'create_room',
          nickname: 'Host',
          config: { pool: ['mock-tap', 'minesweeper'], dependentMode: true }
        })
      );
      const created = (await pCreated) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(created.room.config.pool).toEqual(['mock-tap', 'minesweeper']);
      expect(created.room.serverGameIds).toContain('mock-tap');
      expect(created.room.catalogEntries?.map((e) => e.id)).toEqual(['mock-tap']);

      const health = (await (await fetch(`http://127.0.0.1:${srv.port}/health`)).json()) as {
        catalogGames: string[];
        interactions: string[];
      };
      expect(health.catalogGames).toContain('mock-tap');
      expect(health.interactions).toContain('mock-tap-spark');

      const pJoined = waitForPacket(ws2, (p) => p.type === 'room_state' && p.room.players.length === 2);
      ws2.send(JSON.stringify({ type: 'join_room', code: created.room.code, nickname: 'Guest' }));
      const joined = (await pJoined) as Extract<ServerPacket, { type: 'room_state' }>;
      expect(joined.room.catalogEntries?.[0]?.sha256).toBe(sha256);

      const pStart = waitForPacket(ws1, (p) => p.type === 'room_state' && p.room.phase === 'playing');
      ws1.send(JSON.stringify({ type: 'start_match' }));
      await pStart;
    } finally {
      ws1.close();
      ws2.close();
      await srv.close();
      await new Promise<void>((r) => mockServer.close(() => r()));
    }
  });
});
