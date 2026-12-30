import { describe, expect, it } from 'vitest';
import {
  applyMatchAction,
  checkersCrownToChessInteraction,
  chessCaptureRevealInteraction,
  createDefaultInteractionRegistry,
  createDefaultGameRegistry,
  createMatch,
  createRng,
  durakTributeInteraction,
  goCaptureTributeInteraction,
  mineBlastInteraction,
  reversiRadarInteraction,
  shipBlastInteraction,
  type BattleshipState,
  type CheckersState,
  type ChessState,
  type DurakState,
  type MatchConfig,
  type MinesweeperState,
  type ReversiState
} from '../packages/core/src/index.js';

function baseConfig(overrides: Partial<MatchConfig> = {}): MatchConfig {
  return {
    pool: ['checkers', 'chess', 'go', 'minesweeper', 'durak'],
    gameSettings: {
      minesweeper: { mode: 'lives3', mineCount: '10' }
    },
    rouletteMode: 'bag',
    paceSync: false,
    earlyMajorityWin: false,
    turnTimerSec: null,
    dependentMode: true,
    interactionIds: [
      'mine-blast',
      'crown-to-knight',
      'durak-tribute',
      'go-card-tribute',
      'chess-recon'
    ],
    seed: 1337,
    ...overrides
  };
}

function makeEmptyChessBoard(): ChessState['board'] {
  return Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null));
}

function makeEmptyCheckersBoard(): CheckersState['board'] {
  return Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null));
}

describe('InteractionRegistry.listCompatible', () => {
  it('requires distinct source and target games present in pool', () => {
    const ixReg = createDefaultInteractionRegistry();
    expect(ixReg.listCompatible(['chess'])).toEqual([]);
    expect(ixReg.listCompatible(['checkers', 'chess']).map((m) => m.id)).toEqual([
      'crown-to-knight'
    ]);
    expect(ixReg.listCompatible(['go', 'durak']).map((m) => m.id)).toEqual(['go-card-tribute']);
    expect(ixReg.listCompatible(['chess', 'minesweeper']).map((m) => m.id)).toEqual(
      expect.arrayContaining(['mine-blast', 'chess-recon'])
    );
    expect(
      ixReg.listCompatible(['checkers', 'chess', 'go', 'minesweeper', 'durak']).map((m) => m.id)
    ).toHaveLength(5);
    expect(
      ixReg
        .listCompatible(['checkers', 'chess', 'go', 'minesweeper', 'durak', 'reversi', 'battleship'])
        .map((m) => m.id)
    ).toEqual(expect.arrayContaining(['ship-blast', 'reversi-radar']));
  });

  it('every game module defines concise localized rules (ru & en)', () => {
    const reg = createDefaultGameRegistry();
    for (const mod of reg.list()) {
      expect(mod.rules && mod.rules.length >= 2).toBe(true);
      for (const r of mod.rules ?? []) {
        expect(r.ru.trim().length).toBeGreaterThan(10);
        expect(r.en.trim().length).toBeGreaterThan(10);
      }
    }
  });
});

describe('mineBlastInteraction', () => {
  it('blasts nearest non-king chess piece and checker, protects kings, last checker, and mustContinueFrom', () => {
    const reg = createDefaultGameRegistry();
    const match = createMatch(baseConfig(), reg);
    const { rng } = createRng(1);

    const chess = structuredClone(match.slots.chess.state) as ChessState;
    chess.board = makeEmptyChessBoard();
    chess.board[4][4] = { type: 'K', owner: 0 };
    chess.board[0][0] = { type: 'K', owner: 1 };
    chess.board[4][5] = { type: 'P', owner: 1 };

    const checkers = structuredClone(match.slots.checkers.state) as CheckersState;
    checkers.board = makeEmptyCheckersBoard();
    checkers.board[5][4] = { owner: 0, king: false, lastTouchedSeq: 0 }; // only piece of seat 0 -> protected (and jump victim)
    checkers.board[4][3] = { owner: 1, king: false, lastTouchedSeq: 0 }; // mustContinueFrom -> protected
    checkers.board[5][5] = { owner: 1, king: false, lastTouchedSeq: 0 }; // removable
    checkers.turn = 1;
    checkers.mustContinueFrom = { row: 4, col: 3 };

    const res = mineBlastInteraction.applyEvent(
      { gameId: 'minesweeper', type: 'mineHit', row: 4, col: 4, seat: 0 },
      { chess, checkers },
      { rng, actionSeq: 12 }
    );

    const nextChess = res.statesByGame.chess as ChessState;
    const nextCheckers = res.statesByGame.checkers as CheckersState;
    expect(nextChess.board[4][4]?.type).toBe('K');
    expect(nextChess.board[4][5]).toBeNull();
    expect(nextCheckers.board[5][4]).not.toBeNull();
    expect(nextCheckers.board[4][3]).not.toBeNull();
    expect(nextCheckers.board[5][5]).toBeNull();
    expect(res.cues.length).toBe(1);
    expect(res.cues[0].banner?.style).toBe('splash');
    expect(res.cues[0].banner?.detailTitle?.ru).toContain('Минная волна');
    expect(res.cues[0].banner?.detail?.ru).toMatch(/шахматах.*f4/i);
    expect(res.cues[0].banner?.detail?.ru).toMatch(/шашках.*f3/i);
    expect(res.cues[0].banner?.detail?.en).toMatch(/f4 in Chess/i);
    expect(res.cues[0].banner?.detail?.en).toMatch(/f3 in Checkers/i);

    // Clears stale enPassantTarget when blasting a double-pushed pawn
    const epChess = structuredClone(match.slots.chess.state) as ChessState;
    epChess.board = makeEmptyChessBoard();
    epChess.board[7][4] = { type: 'K', owner: 0 };
    epChess.board[0][4] = { type: 'K', owner: 1 };
    epChess.board[3][3] = { type: 'P', owner: 1 };
    epChess.turn = 0;
    epChess.enPassantTarget = { row: 2, col: 3 };
    const epRes = mineBlastInteraction.applyEvent(
      { gameId: 'minesweeper', type: 'mineHit', row: 3, col: 3, seat: 0 },
      { chess: epChess },
      { rng, actionSeq: 13 }
    );
    expect((epRes.statesByGame.chess as ChessState).enPassantTarget).toBeNull();

    // Skips blasting a checker if removing it leaves the active player with 0 legal moves
    const lockedCheckers = structuredClone(match.slots.checkers.state) as CheckersState;
    lockedCheckers.board = makeEmptyCheckersBoard();
    lockedCheckers.board[0][1] = { owner: 0, king: false, lastTouchedSeq: 0 }; // blocked man (no moves)
    lockedCheckers.board[6][3] = { owner: 0, king: false, lastTouchedSeq: 0 }; // only movable piece
    lockedCheckers.turn = 0;
    const lockRes = mineBlastInteraction.applyEvent(
      { gameId: 'minesweeper', type: 'mineHit', row: 6, col: 3, seat: 1 },
      { checkers: lockedCheckers },
      { rng, actionSeq: 14 }
    );
    expect((lockRes.statesByGame.checkers as CheckersState).board[6][3]).not.toBeNull();
    expect(lockRes.cues).toEqual([]);
  });
});

describe('checkersCrownToChessInteraction', () => {
  it('promotes the furthest safe pawn to a knight and never checks the non-turn player', () => {
    const reg = createDefaultGameRegistry();
    const match = createMatch(baseConfig(), reg);
    const { rng } = createRng(2);

    const chess = structuredClone(match.slots.chess.state) as ChessState;
    chess.board = makeEmptyChessBoard();
    chess.board[7][4] = { type: 'K', owner: 0 };
    chess.board[0][3] = { type: 'K', owner: 1 };
    chess.board[5][2] = { type: 'P', owner: 0 }; // less advanced (safe)
    chess.board[2][2] = { type: 'P', owner: 0 }; // furthest -> knight on (2,2) checks black king on (0,3)
    chess.turn = 1; // black to move next -> legal check!

    const res = checkersCrownToChessInteraction.applyEvent(
      { gameId: 'checkers', type: 'move', seat: 0, payload: { promoted: true } },
      { chess },
      { rng, actionSeq: 7 }
    );

    const nextChess = res.statesByGame.chess as ChessState;
    expect(nextChess.board[5][2]?.type).toBe('P');
    expect(nextChess.board[2][2]).toEqual({ type: 'N', owner: 0 });
    expect(nextChess.inCheckSeat).toBe(1);
    expect(res.cues[0]?.type).toBe('ixCrownToKnight');
    expect(res.cues[0]?.banner?.detailTitle?.ru).toContain('Дамка в коня');
    expect(res.cues[0]?.banner?.detail?.ru).toMatch(/c6.*коня/);
    expect(res.cues[0]?.banner?.detail?.en).toMatch(/c6.*knight/i);

    // When it is White's own turn (turn=0), promoting (2,2) would leave non-turn Black in check -> falls back to (5,2)
    const chessWhiteTurn = structuredClone(chess);
    chessWhiteTurn.turn = 0;
    const resSafe = checkersCrownToChessInteraction.applyEvent(
      { gameId: 'checkers', type: 'move', seat: 0, payload: { promoted: true } },
      { chess: chessWhiteTurn },
      { rng, actionSeq: 8 }
    );
    const nextSafe = resSafe.statesByGame.chess as ChessState;
    expect(nextSafe.board[2][2]?.type).toBe('P');
    expect(nextSafe.board[5][2]).toEqual({ type: 'N', owner: 0 });
    expect(nextSafe.inCheckSeat).toBeNull();
  });
});

describe('durakTributeInteraction', () => {
  it('removes a pawn first, falls back to checker, then minesweeper life while preserving minimums', () => {
    const reg = createDefaultGameRegistry();
    const match = createMatch(baseConfig(), reg);
    const { rng } = createRng(3);

    // 1. Chess pawn exists -> removes pawn
    const r1 = durakTributeInteraction.applyEvent(
      { gameId: 'durak', type: 'take', seat: 0 },
      {
        chess: structuredClone(match.slots.chess.state),
        checkers: structuredClone(match.slots.checkers.state),
        minesweeper: structuredClone(match.slots.minesweeper.state)
      },
      { rng, actionSeq: 1 }
    );
    const pawnsLeft = (r1.statesByGame.chess as ChessState).board
      .flat()
      .filter((p) => p?.owner === 0 && p.type === 'P').length;
    expect(pawnsLeft).toBe(7);
    expect(r1.cues[0]?.banner?.detailTitle?.ru).toContain('Штраф за взятие');
    expect(r1.cues[0]?.banner?.detail?.ru).toMatch(/пешку на [a-h][1-8] в шахматах/);

    // 2. No chess pawns -> removes checker (if > 1 piece)
    const chessNoPawns = structuredClone(match.slots.chess.state) as ChessState;
    chessNoPawns.board = makeEmptyChessBoard();
    chessNoPawns.board[7][4] = { type: 'K', owner: 0 };
    chessNoPawns.board[0][4] = { type: 'K', owner: 1 };
    const r2 = durakTributeInteraction.applyEvent(
      { gameId: 'durak', type: 'take', seat: 0 },
      {
        chess: chessNoPawns,
        checkers: structuredClone(match.slots.checkers.state),
        minesweeper: structuredClone(match.slots.minesweeper.state)
      },
      { rng, actionSeq: 2 }
    );
    const checkersLeft = (r2.statesByGame.checkers as CheckersState).board
      .flat()
      .filter((p) => p?.owner === 0).length;
    expect(checkersLeft).toBe(11);
    expect(r2.cues[0]?.banner?.detail?.ru).toMatch(/шашку на [a-h][1-8] в шашках/);

    // 3. Only 1 checker left -> decrements minesweeper lives3 down to min 1
    const oneChecker = structuredClone(match.slots.checkers.state) as CheckersState;
    oneChecker.board = makeEmptyCheckersBoard();
    oneChecker.board[6][1] = { owner: 0, king: false, lastTouchedSeq: 0 };
    const mines = structuredClone(match.slots.minesweeper.state) as MinesweeperState;
    mines.lives = [3, 3];
    const r3 = durakTributeInteraction.applyEvent(
      { gameId: 'durak', type: 'take', seat: 0 },
      { chess: chessNoPawns, checkers: oneChecker, minesweeper: mines },
      { rng, actionSeq: 3 }
    );
    expect((r3.statesByGame.minesweeper as MinesweeperState).lives[0]).toBe(2);
    expect(r3.cues[0]?.banner?.detail?.ru).toContain('осталось 2');
    expect(r3.cues[0]?.banner?.detail?.en).toContain('2 left');

    const minesLastLife = { ...mines, lives: [1, 3] as [number, number] };
    const r4 = durakTributeInteraction.applyEvent(
      { gameId: 'durak', type: 'take', seat: 0 },
      { chess: chessNoPawns, checkers: oneChecker, minesweeper: minesLastLife },
      { rng, actionSeq: 4 }
    );
    expect((r4.statesByGame.minesweeper as MinesweeperState).lives[0]).toBe(1);
    expect(r4.cues).toEqual([]);
  });
});

describe('goCaptureTributeInteraction', () => {
  it('forces opponent to draw +1 sorted card from durak deck on capture', () => {
    const reg = createDefaultGameRegistry();
    const match = createMatch(baseConfig(), reg);
    const { rng } = createRng(4);
    const durak = structuredClone(match.slots.durak.state) as DurakState;
    const deckBefore = durak.deck.length;
    const oppHandBefore = durak.hands[1].length;
    const drawnCard = durak.deck[durak.deck.length - 1];

    const res = goCaptureTributeInteraction.applyEvent(
      { gameId: 'go', type: 'capture', seat: 0 },
      { durak },
      { rng, actionSeq: 5 }
    );
    const nextDurak = res.statesByGame.durak as DurakState;
    expect(nextDurak.deck.length).toBe(deckBefore - 1);
    expect(nextDurak.hands[1].length).toBe(oppHandBefore + 1);
    expect(nextDurak.hands[1].some((c) => c.id === drawnCard.id)).toBe(true);
    expect(res.cues[0]?.type).toBe('ixGoCardTribute');
    expect(res.cues[0]?.banner?.detailTitle?.ru).toContain('Камни в карты');
    expect(res.cues[0]?.banner?.detail?.ru).toContain('+1 карту');
    // Must NEVER leak the drawn card rank/suit in the public banner
    expect(res.cues[0]?.banner?.detail?.ru).not.toContain(drawnCard.id);
    expect(res.cues[0]?.banner?.detail?.en).not.toContain(drawnCard.id);
  });
});

describe('chessCaptureRevealInteraction', () => {
  it('flags a mine at capture coords or safely reveals cells keeping >= 1 unrevealed safe cell', () => {
    const reg = createDefaultGameRegistry();
    const match = createMatch(baseConfig(), reg);
    const { rng } = createRng(5);
    const mines = structuredClone(match.slots.minesweeper.state) as MinesweeperState;
    mines.minesPlaced = true;
    mines.board = Array.from({ length: 8 }, () =>
      Array.from({ length: 8 }, () => ({
        mine: false,
        revealed: false,
        flaggedBySeats: [],
        flagSeqs: {},
        adjacent: 1,
        revealedBy: null,
        exploded: false,
        lastTouchedSeq: 0
      }))
    );
    mines.board[3][4].mine = true;

    const rFlag = chessCaptureRevealInteraction.applyEvent(
      { gameId: 'chess', type: 'capture', seat: 0, row: 3, col: 4 },
      { minesweeper: mines },
      { rng, actionSeq: 8 }
    );
    expect((rFlag.statesByGame.minesweeper as MinesweeperState).board[3][4].flaggedBySeats).toEqual([0]);
    expect(rFlag.cues[0]?.targetSeats).toEqual([0]);
    expect(rFlag.cues[0]?.banner?.detailTitle?.ru).toContain('Разведка боем');
    expect(rFlag.cues[0]?.banner?.detail?.ru).toContain('E4');
    expect(rFlag.cues[0]?.banner?.detail?.en).toContain('E4');

    const rReveal = chessCaptureRevealInteraction.applyEvent(
      { gameId: 'chess', type: 'capture', seat: 0, row: 1, col: 1 },
      { minesweeper: mines },
      { rng, actionSeq: 9 }
    );
    const nextMines = rReveal.statesByGame.minesweeper as MinesweeperState;
    const opened = nextMines.board.flat().filter((c) => c.revealed).length;
    expect(opened).toBeGreaterThan(0);
    expect(opened).toBeLessThanOrEqual(2);
    expect(rReveal.cues[0]?.banner?.detail?.ru).toContain(`клеток: ${opened}`);
    expect(rReveal.cues[0]?.banner?.detail?.en).toContain(`revealed ${opened}`);

    // Only 1 safe unrevealed cell left -> must NOT auto-finish Minesweeper
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        if (!mines.board[r][c].mine) mines.board[r][c].revealed = true;
      }
    }
    mines.board[0][0].revealed = false;
    const rKeepOne = chessCaptureRevealInteraction.applyEvent(
      { gameId: 'chess', type: 'capture', seat: 0, row: 0, col: 0 },
      { minesweeper: mines },
      { rng, actionSeq: 10 }
    );
    expect((rKeepOne.statesByGame.minesweeper as MinesweeperState).board[0][0].revealed).toBe(false);
    expect(rKeepOne.cues).toEqual([]);
  });
});

describe('applyMatchAction Phase 3 dispatch', () => {
  it('triggers go-card-tribute when dependentMode is on, skips when off or target finished', () => {
    const reg = createDefaultGameRegistry();
    const ixReg = createDefaultInteractionRegistry();

    const makeGoSetup = (dependentMode: boolean, durakFinished: boolean) => {
      const m = createMatch(baseConfig({ pool: ['go', 'durak'], dependentMode }), reg);
      m.activeGameId = 'go';
      const goState = m.slots.go.state as {
        size: number;
        board: (0 | 1 | null)[][];
        turn: 0 | 1;
      };
      // Black (0) captures White (1) at corner (0,0) by playing (1,0)
      goState.board[0][0] = 1;
      goState.board[0][1] = 0;
      goState.turn = 0;
      m.slots.durak.finished = durakFinished;
      return m;
    };

    const mOn = makeGoSetup(true, false);
    const oppBefore = (mOn.slots.durak.state as DurakState).hands[1].length;
    const rOn = applyMatchAction(mOn, 0, { type: 'place', row: 1, col: 0 }, reg, ixReg);
    expect(rOn.ok).toBe(true);
    if (!rOn.ok) return;
    expect((rOn.state.slots.durak.state as DurakState).hands[1].length).toBe(oppBefore + 1);
    expect(rOn.state.lastCues.some((c) => c.type === 'ixGoCardTribute')).toBe(true);

    const mOff = makeGoSetup(false, false);
    const rOff = applyMatchAction(mOff, 0, { type: 'place', row: 1, col: 0 }, reg, ixReg);
    expect(rOff.ok).toBe(true);
    if (!rOff.ok) return;
    expect((rOff.state.slots.durak.state as DurakState).hands[1].length).toBe(oppBefore);
    expect(rOff.state.lastCues.some((c) => c.type === 'ixGoCardTribute')).toBe(false);

    const mDone = makeGoSetup(true, true);
    const rDone = applyMatchAction(mDone, 0, { type: 'place', row: 1, col: 0 }, reg, ixReg);
    expect(rDone.ok).toBe(true);
    if (!rDone.ok) return;
    expect((rDone.state.slots.durak.state as DurakState).hands[1].length).toBe(oppBefore);
  });
});

describe('Stage 4 Chaos interactions', () => {
  it('shipBlast flips an enemy disc in reversi without soft-locking', () => {
    const reg = createDefaultGameRegistry();
    const match = createMatch(baseConfig({ pool: ['battleship', 'reversi'] }), reg);
    const { rng } = createRng(41);
    const reversi = structuredClone(match.slots.reversi.state) as ReversiState;

    const res = shipBlastInteraction.applyEvent(
      { gameId: 'battleship', type: 'sink', seat: 0, row: 3, col: 3 },
      { reversi },
      { rng, actionSeq: 10 }
    );
    const nextRev = res.statesByGame.reversi as ReversiState;
    expect(nextRev.counts[0]).toBe(3);
    expect(nextRev.counts[1]).toBe(1);
    expect(res.cues.some((c) => c.type === 'ixShipBlast' && c.banner?.style === 'splash')).toBe(true);
    expect(res.cues[0]?.banner?.detailTitle?.ru).toContain('Торпедный залп');
    expect(res.cues[0]?.banner?.detail?.ru).toMatch(/В реверси фишка на [A-H][1-8]/);
    expect(res.cues[0]?.banner?.detail?.en).toMatch(/Flipped Reversi disc at [A-H][1-8]/);
  });

  it('reversiRadar reveals safe water in battleship on 3+ flipped discs', () => {
    const reg = createDefaultGameRegistry();
    const match = createMatch(baseConfig({ pool: ['reversi', 'battleship'] }), reg);
    const { rng } = createRng(42);
    const bs = structuredClone(match.slots.battleship.state) as BattleshipState;

    const resNoop = reversiRadarInteraction.applyEvent(
      { gameId: 'reversi', type: 'place', seat: 0, row: 4, col: 4, payload: { flippedCount: 2 } },
      { battleship: bs },
      { rng, actionSeq: 11 }
    );
    expect(resNoop.cues).toEqual([]);

    const res = reversiRadarInteraction.applyEvent(
      { gameId: 'reversi', type: 'place', seat: 0, row: 4, col: 4, payload: { flippedCount: 3 } },
      { battleship: bs },
      { rng, actionSeq: 12 }
    );
    const nextBs = res.statesByGame.battleship as BattleshipState;
    const scannedCount = nextBs.boards[1].flat().filter((c) => c.radarWater).length;
    expect(scannedCount).toBe(1);
    expect(res.cues.some((c) => c.type === 'ixReversiRadar' && c.banner?.style === 'splash')).toBe(true);
    expect(res.cues[0]?.banner?.detailTitle?.ru).toContain('Радар реверси');
    expect(res.cues[0]?.banner?.detail?.ru).toMatch(/В морском бое отмечена пустая вода на клетке [A-H][1-8]/);
    expect(res.cues[0]?.banner?.detail?.en).toMatch(/Marked safe water at [A-H][1-8] in Battleship/);
  });
});
