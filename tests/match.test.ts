import { describe, expect, it } from 'vitest';
import {
  applyMatchAction,
  createDefaultGameRegistry,
  createMatch,
  resignGame
} from '../packages/core/src/index.js';
import { LocalSandboxTransport, type ServerPacket } from '../packages/proto/src/index.js';

describe('MatchEngine', () => {
  it('supports optional paceSync scaling fast games into Best-of series with +1 match point', () => {
    const registry = createDefaultGameRegistry();
    const match = createMatch(
      {
        pool: ['checkers', 'minesweeper', 'durak'],
        gameSettings: {},
        rouletteMode: 'bag',
        paceSync: true,
        earlyMajorityWin: false,
        turnTimerSec: null,
        dependentMode: false,
        interactionIds: [],
        seed: 2026
      },
      registry
    );

    expect(match.slots.checkers.seriesBestOf).toBe(1);
    expect(match.slots.minesweeper.seriesBestOf).toBeGreaterThan(1);
    expect(match.slots.durak.seriesBestOf).toBeGreaterThan(1);
  });

  it('ends early when earlyMajorityWin is enabled', () => {
    const registry = createDefaultGameRegistry();
    const m0 = createMatch(
      {
        pool: ['checkers', 'minesweeper', 'durak'],
        gameSettings: {},
        rouletteMode: 'bag',
        paceSync: false,
        earlyMajorityWin: true,
        turnTimerSec: null,
        dependentMode: false,
        interactionIds: [],
        seed: 77
      },
      registry
    );

    const r1 = resignGame(m0, 1, 'checkers', registry);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.state.phase).toBe('playing');
    expect(r1.state.scores).toEqual([1, 0]);

    const r2 = resignGame(r1.state, 1, 'durak', registry);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.state.phase).toBe('finished');
    expect(r2.state.winnerSeat).toBe(0);
    expect(r2.state.scores).toEqual([2, 0]);
  });

  it('rotates through all games evenly using bag roulette mode', () => {
    const registry = createDefaultGameRegistry();
    let state = createMatch(
      {
        pool: ['checkers', 'minesweeper', 'durak'],
        gameSettings: {},
        rouletteMode: 'bag',
        paceSync: false,
        earlyMajorityWin: true,
        turnTimerSec: null,
        dependentMode: false,
        interactionIds: [],
        seed: 42
      },
      registry
    );

    const seen = new Set<string>([state.activeGameId!]);
    expect(state.bag).toHaveLength(2);
    for (const id of state.bag) seen.add(id);
    expect(seen.size).toBe(3);

    // Play a quick resign check? Better: verify invalid action never mutates state
    const bad = applyMatchAction(state, 99, { type: 'bogus' }, registry);
    expect(bad.ok).toBe(false);
  });

  it('tags turn-entry cues as onSwitch when switching games away from a forced state', () => {
    const registry = createDefaultGameRegistry();
    const state = createMatch(
      {
        pool: ['checkers', 'chess'],
        gameSettings: {},
        rouletteMode: 'noRepeat',
        paceSync: false,
        earlyMajorityWin: false,
        turnTimerSec: null,
        dependentMode: false,
        interactionIds: [],
        seed: 7
      },
      registry
    );
    // Force checkers as active and give P0 a move that forces P1 to capture at round end
    const board = Array.from({ length: 8 }, () => Array(8).fill(null));
    board[5][2] = { owner: 0, king: false, lastTouchedSeq: 0 };
    board[3][4] = { owner: 1, king: false, lastTouchedSeq: 0 };
    board[7][0] = { owner: 0, king: false, lastTouchedSeq: 0 };
    board[0][7] = { owner: 1, king: false, lastTouchedSeq: 0 };
    const rigged = {
      ...state,
      activeGameId: 'checkers',
      slots: {
        ...state.slots,
        checkers: {
          ...state.slots.checkers,
          state: {
            variant: 'russian',
            board,
            turn: 0,
            mustContinueFrom: null,
            turnsInRound: 1,
            quietMoves: 0,
            lastMove: null,
            capturedCounts: [0, 0],
            outcome: null
          }
        }
      }
    };
    const r = applyMatchAction(
      rigged,
      0,
      { type: 'move', fromRow: 5, fromCol: 2, toRow: 4, toCol: 3 },
      registry
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.activeGameId).toBe('chess');
    // Checkers mandatoryCapture must NOT leak on the switch away into Chess!
    expect(r.state.lastCues.some((c) => c.gameId === 'checkers' && c.type === 'mandatoryCapture')).toBe(false);
    // The switch cue into Chess must be marked timing: 'onSwitch'
    expect(r.state.lastCues.some((c) => c.gameId === 'chess' && c.timing === 'onSwitch')).toBe(true);
  });

  it('supports 4-player matches with compatible games and dynamic scores', () => {
    const registry = createDefaultGameRegistry();
    const match = createMatch(
      {
        pool: ['minesweeper', 'durak', 'battleship'],
        gameSettings: {},
        rouletteMode: 'bag',
        paceSync: false,
        earlyMajorityWin: true,
        turnTimerSec: null,
        dependentMode: false,
        interactionIds: [],
        seed: 2027
      },
      registry,
      4
    );
    expect(match.playerCount).toBe(4);
    expect(match.scores).toEqual([0, 0, 0, 0]);
    expect(match.slots.minesweeper.seriesWins).toEqual([0, 0, 0, 0]);
    expect(match.slots.durak.seriesWins).toEqual([0, 0, 0, 0]);
    expect(match.slots.battleship.seriesWins).toEqual([0, 0, 0, 0]);
  });

  it('restores sanitized initialConfig in LocalSandboxTransport', async () => {
    const packets: ServerPacket[] = [];
    const tx = new LocalSandboxTransport(
      {
        onPacket(pkt) {
          packets.push(pkt);
        }
      },
      undefined,
      undefined,
      undefined,
      {
        pool: ['battleship', 'unknown-game'],
        turnTimerSec: 20,
        gameSettings: {
          battleship: { placement: 'manual' }
        }
      }
    );
    await Promise.resolve();
    const statePkt = packets.find((p) => p.type === 'room_state');
    expect(statePkt).toBeDefined();
    if (statePkt?.type !== 'room_state') return;
    expect(statePkt.room.config.pool).toEqual(['battleship']);
    expect(statePkt.room.config.turnTimerSec).toBe(20);
    expect(statePkt.room.config.gameSettings.battleship.placement).toBe('manual');
    tx.close();
  });
});
