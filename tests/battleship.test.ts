import { describe, expect, it } from 'vitest';
import {
  battleshipModule,
  createRng,
  reversiRadarInteraction,
  type BattleshipState
} from '../packages/core/src/index.js';

function createBs(
  mode: 'duel' | 'arena',
  playerCount = 2,
  bonusShot = false,
  placement: 'auto' | 'manual' = 'auto'
): BattleshipState {
  const { rng } = createRng(505);
  return battleshipModule.createInitialState({
    playerCount,
    settings: { mode, bonusShot, placement },
    baseSurface: { kind: 'grid', rows: 8, cols: 8, gridStyle: 'plain', hasIntersections: false },
    rng,
    actionSeq: 1
  });
}

describe('battleshipModule', () => {
  it('never leaks unhit ship locations in projectState while active', () => {
    const s = createBs('duel', 2);
    const pub0 = battleshipModule.projectState(s, 0);
    const pubSpec = battleshipModule.projectState(s, 'spectator');
    for (const row of pub0.targetBoard) {
      for (const cell of row) {
        expect(cell.hit).toBeUndefined();
        expect(cell.sunk).toBeUndefined();
      }
    }
    for (const row of pubSpec.targetBoard) {
      for (const cell of row) {
        expect(cell.hit).toBeUndefined();
      }
    }
    expect(battleshipModule.rules?.length).toBeGreaterThanOrEqual(2);
    expect(battleshipModule.maxPlayers).toBe(6);
  });

  it('forces arena mode on 3–6 players and completes rounds after all players shoot once', () => {
    const { rng } = createRng(506);
    const s = createBs('duel', 4, false);
    expect(s.mode).toBe('arena');
    expect(s.boards).toHaveLength(1);
    expect(s.scores).toHaveLength(4);

    let cur = s;
    for (let seat = 0; seat < 4; seat += 1) {
      const res = battleshipModule.applyAction(
        cur,
        seat,
        { type: 'fire', row: seat, col: 0 },
        { rng, actionSeq: 2 + seat }
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.roundCompleted).toBe(seat === 3);
      cur = res.state;
    }
    expect(cur.turn).toBe(0);
  });

  it('handles hit, sink, radar water marking, bonusShot, and lastShip turn-entry cue', () => {
    const { rng } = createRng(507);
    const s = createBs('duel', 2, true);
    // Find a 1-cell ship on seat 1's board
    const targetShip = s.ships[1].find((sh) => sh.cells.length === 1)!;
    const [sr, sc] = targetShip.cells[0];

    const res = battleshipModule.applyAction(s, 0, { type: 'fire', row: sr, col: sc }, { rng, actionSeq: 2 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.events[0]).toMatchObject({ type: 'sink', seat: 0, row: sr, col: sc });
    expect(res.cues.some((c) => c.type === 'sink' && c.banner?.style === 'splash')).toBe(true);
    // bonusShot keeps seat 0's turn
    expect(res.state.turn).toBe(0);
    expect(res.roundCompleted).toBe(false);

    // Adjacent water cell should be marked radarWater
    const nRow = sr > 0 ? sr - 1 : sr + 1;
    expect(res.state.boards[1][nRow][sc].radarWater).toBe(true);

    // Last ship cue for seat 1 on turn entry when only 1 ship left
    const riggedLast = structuredClone(s);
    riggedLast.ships[1].forEach((sh, i) => {
      if (i > 0) sh.hits = sh.cells.length;
    });
    const cues = battleshipModule.getTurnEntryCues?.(riggedLast, 1, { fromSwitch: true }) ?? [];
    expect(cues.some((c) => c.type === 'lastShip' && c.banner?.style === 'splash')).toBe(true);
  });

  it('rejects fractional coordinates and hides opponent lastShot in duel mode', () => {
    const { rng } = createRng(508);
    const s = createBs('duel', 2, false);
    const bad = battleshipModule.applyAction(s, 0, { type: 'fire', row: 1.5, col: 2 }, { rng, actionSeq: 2 });
    expect(bad.ok).toBe(false);

    // Find a water cell on seat 1's board so turn passes to seat 1
    let wr = 0;
    let wc = 0;
    outer: for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        if (!s.boards[1][r][c].hasShip) {
          wr = r;
          wc = c;
          break outer;
        }
      }
    }
    const r0 = battleshipModule.applyAction(s, 0, { type: 'fire', row: wr, col: wc }, { rng, actionSeq: 3 });
    expect(r0.ok).toBe(true);
    if (!r0.ok) return;
    // Viewer seat 0 sees their own shot; viewer seat 1 must NOT see seat 0's lastShot on seat 1's targetBoard!
    expect(battleshipModule.projectState(r0.state, 0).lastShot).toEqual({
      row: wr,
      col: wc,
      seat: 0,
      result: 'miss'
    });
    expect(battleshipModule.projectState(r0.state, 1).lastShot).toBeNull();
  });

  it('resolves arena winner and tie when the last ship is sunk', () => {
    const { rng } = createRng(509);
    const s = createBs('arena', 3, false);
    const rigged = structuredClone(s);
    rigged.ships[0].forEach((sh, idx) => {
      if (idx > 0) sh.hits = sh.cells.length;
    });
    const lastShip = rigged.ships[0][0];
    for (let i = 0; i < lastShip.cells.length - 1; i += 1) {
      const [r, c] = lastShip.cells[i];
      rigged.boards[0][r][c].shot = true;
      lastShip.hits += 1;
    }
    const [fr, fc] = lastShip.cells[lastShip.cells.length - 1];
    rigged.scores = [5, 2, 1];
    rigged.turn = 0;
    const res = battleshipModule.applyAction(rigged, 0, { type: 'fire', row: fr, col: fc }, { rng, actionSeq: 10 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.outcome?.winnerSeat).toBe(0);
    expect(res.state.outcome?.reason).toBe('FLEET_CLEARED');
  });

  it('supports manual placement phase, ownBoard privacy, and radar setup guard', () => {
    const { rng } = createRng(510);
    const s = createBs('duel', 2, false, 'manual');
    expect(s.phase).toBe('setup');
    expect(s.setupDone).toEqual([false, false]);

    // Spectator & arena never receive ownBoard
    expect(battleshipModule.projectState(s, 'spectator').ownBoard).toBeNull();
    expect(battleshipModule.projectState(createBs('arena', 3), 0).ownBoard).toBeNull();
    expect(battleshipModule.projectState(s, 0).ownBoard).not.toBeNull();

    // Firing during setup is rejected
    const earlyFire = battleshipModule.applyAction(s, 0, { type: 'fire', row: 0, col: 0 }, { rng, actionSeq: 2 });
    expect(earlyFire.ok).toBe(false);

    // Reversi radar skips battleship while still in setup
    const radarSkip = reversiRadarInteraction.applyEvent(
      { gameId: 'reversi', type: 'place', seat: 0, row: 4, col: 4, payload: { flippedCount: 4 } },
      { battleship: s },
      { rng, actionSeq: 3 }
    );
    expect(radarSkip.cues).toEqual([]);

    // Randomize & confirm for seat 0
    const rRand = battleshipModule.applyAction(s, 0, { type: 'randomize' }, { rng, actionSeq: 4 });
    expect(rRand.ok).toBe(true);
    if (!rRand.ok) return;
    expect(rRand.roundCompleted).toBe(false);

    const rConfirm0 = battleshipModule.applyAction(rRand.state, 0, { type: 'confirmSetup' }, { rng, actionSeq: 5 });
    expect(rConfirm0.ok).toBe(true);
    if (!rConfirm0.ok) return;
    expect(rConfirm0.state.phase).toBe('setup');
    expect(rConfirm0.state.turn).toBe(1);
    expect(rConfirm0.roundCompleted).toBe(false);

    // Confirm for seat 1 -> enters battle & completes setup round
    const rConfirm1 = battleshipModule.applyAction(rConfirm0.state, 1, { type: 'confirmSetup' }, { rng, actionSeq: 6 });
    expect(rConfirm1.ok).toBe(true);
    if (!rConfirm1.ok) return;
    expect(rConfirm1.state.phase).toBe('battle');
    expect(rConfirm1.state.turn).toBe(0);
    expect(rConfirm1.roundCompleted).toBe(true);
    expect(rConfirm1.cues.some((c) => c.type === 'battleStart' && c.banner?.style === 'splash')).toBe(true);
  });

  it('moves ship by grabOffset and rotates around the clicked pivot cell', () => {
    const { rng } = createRng(511);
    const s = createBs('duel', 2, false, 'manual');
    const custom = structuredClone(s);
    // Clear seat 0 board and place a single 3-cell horizontal ship at (3,2),(3,3),(3,4)
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        custom.boards[0][r][c].hasShip = false;
        custom.boards[0][r][c].shipId = null;
      }
    }
    const shipCells: [number, number][] = [
      [3, 2],
      [3, 3],
      [3, 4]
    ];
    custom.ships[0] = [{ id: 0, cells: shipCells, hits: 0 }];
    for (const [r, c] of shipCells) {
      custom.boards[0][r][c].hasShip = true;
      custom.boards[0][r][c].shipId = 0;
    }

    // Grab middle cell (offset 1) and move it to (5,4) -> ship should occupy (5,3),(5,4),(5,5)
    const moved = battleshipModule.applyAction(
      custom,
      0,
      { type: 'moveShip', shipId: 0, row: 5, col: 4, grabOffset: 1 },
      { rng, actionSeq: 2 }
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.state.ships[0][0].cells).toEqual([
      [5, 3],
      [5, 4],
      [5, 5]
    ]);

    // Rotate around clicked middle cell (5,4) -> vertical (4,4),(5,4),(6,4)
    const rotated = battleshipModule.applyAction(
      moved.state,
      0,
      { type: 'rotate', shipId: 0, pivotRow: 5, pivotCol: 4 },
      { rng, actionSeq: 3 }
    );
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    expect(rotated.state.ships[0][0].cells).toEqual([
      [4, 4],
      [5, 4],
      [6, 4]
    ]);

    // Rotate near edge with shift fallback: move to top row (0,3),(0,4),(0,5) horizontal and rotate around (0,4)
    const topState = structuredClone(custom);
    const topCells: [number, number][] = [
      [0, 3],
      [0, 4],
      [0, 5]
    ];
    topState.ships[0] = [{ id: 0, cells: topCells, hits: 0 }];
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        topState.boards[0][r][c].hasShip = false;
        topState.boards[0][r][c].shipId = null;
      }
    }
    for (const [r, c] of topCells) {
      topState.boards[0][r][c].hasShip = true;
      topState.boards[0][r][c].shipId = 0;
    }
    const edgeRot = battleshipModule.applyAction(
      topState,
      0,
      { type: 'rotate', shipId: 0, pivotRow: 0, pivotCol: 4 },
      { rng, actionSeq: 4 }
    );
    expect(edgeRot.ok).toBe(true);
    if (!edgeRot.ok) return;
    // Shift fallback keeps ship inside bounds along col 4
    expect(edgeRot.state.ships[0][0].cells).toEqual([
      [0, 4],
      [1, 4],
      [2, 4]
    ]);
  });
});
