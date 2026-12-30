import { describe, expect, it } from 'vitest';
import { createRng, durakModule } from '../packages/core/src/index.js';

describe('Durak module', () => {
  it('hides opponent cards and deck contents in projection', () => {
    const { rng } = createRng(123);
    const s0 = durakModule.createInitialState({
      playerCount: 2,
      settings: { variant: 'podkidnoy', deckSize: '36', maxThrowIns: '6' },
      baseSurface: { kind: 'cardTable' },
      rng,
      actionSeq: 0
    });

    const p0 = durakModule.projectState(s0, 0);
    const pSpec = durakModule.projectState(s0, 'spectator');

    expect(p0.myHand).toHaveLength(6);
    expect(p0.handCounts).toEqual([6, 6]);
    expect(p0.deckCount).toBe(24);
    expect('deck' in p0).toBe(false);
    expect('hands' in p0).toBe(false);
    expect(pSpec.myHand).toHaveLength(0);
  });

  it('resolves a full attack + take bout as one completed round', () => {
    const { rng } = createRng(55);
    const s0 = durakModule.createInitialState({
      playerCount: 2,
      settings: { variant: 'podkidnoy', deckSize: '36', maxThrowIns: '6' },
      baseSurface: { kind: 'cardTable' },
      rng,
      actionSeq: 0
    });

    const attacker = s0.attackerSeat;
    const defender = attacker === 0 ? 1 : 0;
    const card = s0.hands[attacker][0];

    const r1 = durakModule.applyAction(
      s0,
      attacker,
      { type: 'attack', cardId: card.id },
      { rng, actionSeq: 1 }
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.roundCompleted).toBe(false);
    expect(r1.state.phase).toBe('defend');

    const r2 = durakModule.applyAction(
      r1.state,
      defender,
      { type: 'take' },
      { rng, actionSeq: 2 }
    );
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.roundCompleted).toBe(true);
    expect(r2.state.attackerSeat).toBe(attacker);
    expect(r2.state.hands[defender]).toHaveLength(7);
    expect(r2.state.hands[attacker]).toHaveLength(6);
  });

  it('supports perevodnoy transfer flipping attacker and defender roles', () => {
    const { rng } = createRng(1);
    const state = {
      variant: 'perevodnoy' as const,
      deckSize: 36 as const,
      maxThrowIns: 6,
      trumpSuit: 'S' as const,
      trumpCard: { id: '6S', suit: 'S' as const, rank: 6 },
      deck: [],
      hands: [
        [
          { id: '9H', suit: 'H' as const, rank: 9 },
          { id: '10H', suit: 'H' as const, rank: 10 },
          { id: '10D', suit: 'D' as const, rank: 10 }
        ],
        [
          { id: '9D', suit: 'D' as const, rank: 9 },
          { id: '11C', suit: 'C' as const, rank: 11 }
        ]
      ] as [any[], any[]],
      table: [],
      attackerSeat: 0 as const,
      phase: 'attack' as const,
      lastBoutResult: null,
      outcome: null
    };

    const rAtk = durakModule.applyAction(
      state,
      0,
      { type: 'attack', cardId: '9H' },
      { rng, actionSeq: 1 }
    );
    expect(rAtk.ok).toBe(true);
    if (!rAtk.ok) return;

    const rTr = durakModule.applyAction(
      rAtk.state,
      1,
      { type: 'transfer', cardId: '9D' },
      { rng, actionSeq: 2 }
    );
    expect(rTr.ok).toBe(true);
    if (!rTr.ok) return;
    expect(rTr.state.attackerSeat).toBe(1);
    expect(rTr.state.phase).toBe('defend');
    expect(rTr.state.table).toHaveLength(2);
    expect(rTr.roundCompleted).toBe(false);
  });

  it('supports multi-card same-rank attack and multi-card throw-in with validation', () => {
    const { rng } = createRng(7);
    const state = {
      variant: 'podkidnoy' as const,
      playerCount: 2,
      deckSize: 36 as const,
      maxThrowIns: 6,
      trumpSuit: 'S' as const,
      trumpCard: { id: '6S', suit: 'S' as const, rank: 6 },
      deck: [],
      hands: [
        [
          { id: '7H', suit: 'H' as const, rank: 7 },
          { id: '7D', suit: 'D' as const, rank: 7 },
          { id: '7C', suit: 'C' as const, rank: 7 },
          { id: '9C', suit: 'C' as const, rank: 9 },
          { id: '12H', suit: 'H' as const, rank: 12 }
        ],
        [
          { id: '8H', suit: 'H' as const, rank: 8 },
          { id: '9D', suit: 'D' as const, rank: 9 },
          { id: '10D', suit: 'D' as const, rank: 10 },
          { id: '11C', suit: 'C' as const, rank: 11 }
        ]
      ] as [any[], any[]],
      table: [],
      attackerSeat: 0 as const,
      phase: 'attack' as const,
      lastBoutResult: null,
      outcome: null
    };

    // Rejects mismatched ranks on multi-card attack
    const badAtk = durakModule.applyAction(
      state,
      0,
      { type: 'attack', cardIds: ['7H', '9C'] },
      { rng, actionSeq: 1 }
    );
    expect(badAtk).toEqual({ ok: false, error: 'SAME_RANK_REQUIRED' });

    // Plays two 7s at once
    const rAtk = durakModule.applyAction(
      state,
      0,
      { type: 'attack', cardIds: ['7H', '7D'] },
      { rng, actionSeq: 2 }
    );
    expect(rAtk.ok).toBe(true);
    if (!rAtk.ok) return;
    expect(rAtk.state.table).toHaveLength(2);
    expect(rAtk.state.phase).toBe('defend');

    // Defender beats both cards (8H beats 7H, 9D beats 7D)
    const rDef1 = durakModule.applyAction(
      rAtk.state,
      1,
      { type: 'defend', pairIndex: 0, cardId: '8H' },
      { rng, actionSeq: 3 }
    );
    expect(rDef1.ok).toBe(true);
    if (!rDef1.ok) return;
    const rDef2 = durakModule.applyAction(
      rDef1.state,
      1,
      { type: 'defend', pairIndex: 1, cardId: '9D' },
      { rng, actionSeq: 4 }
    );
    expect(rDef2.ok).toBe(true);
    if (!rDef2.ok) return;
    expect(rDef2.state.phase).toBe('throwIn');

    // Rejects throwing an unmatched rank in a batch
    const badThrow = durakModule.applyAction(
      rDef2.state,
      0,
      { type: 'throw', cardIds: ['7C', '12H'] },
      { rng, actionSeq: 5 }
    );
    expect(badThrow).toEqual({ ok: false, error: 'INVALID_RANK' });

    // Throws two matching cards (7C + 9C) at once (defender has 2 cards left!)
    const rThrow = durakModule.applyAction(
      rDef2.state,
      0,
      { type: 'throw', cardIds: ['7C', '9C'] },
      { rng, actionSeq: 6 }
    );
    expect(rThrow.ok).toBe(true);
    if (!rThrow.ok) return;
    expect(rThrow.state.table).toHaveLength(4);
    expect(rThrow.state.phase).toBe('defend');
  });

  it('rejects multi-card attack exceeding defender hand size', () => {
    const { rng } = createRng(9);
    const state = {
      variant: 'podkidnoy' as const,
      playerCount: 2,
      deckSize: 36 as const,
      maxThrowIns: 6,
      trumpSuit: 'S' as const,
      trumpCard: { id: '6S', suit: 'S' as const, rank: 6 },
      deck: [],
      hands: [
        [
          { id: '8H', suit: 'H' as const, rank: 8 },
          { id: '8D', suit: 'D' as const, rank: 8 }
        ],
        [{ id: '10H', suit: 'H' as const, rank: 10 }]
      ] as [any[], any[]],
      table: [],
      attackerSeat: 0 as const,
      phase: 'attack' as const,
      lastBoutResult: null,
      outcome: null
    };

    const res = durakModule.applyAction(
      state,
      0,
      { type: 'attack', cardIds: ['8H', '8D'] },
      { rng, actionSeq: 1 }
    );
    expect(res).toEqual({ ok: false, error: 'MAX_CARDS' });
  });
});
