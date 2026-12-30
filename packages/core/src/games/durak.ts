import type {
  GameActionContext,
  GameActionResult,
  GameCreateContext,
  GameEvent,
  GameModule,
  GameOutcome,
  LocalizedText,
  ModuleEffectCue
} from '../types.js';

export type Suit = 'S' | 'H' | 'D' | 'C';
export type DurakVariant = 'podkidnoy' | 'perevodnoy';
export type DurakPhase = 'attack' | 'defend' | 'throwIn';

export interface Card {
  id: string;
  suit: Suit;
  /** 2..14 (11=J, 12=Q, 13=K, 14=A). */
  rank: number;
}

export interface TablePair {
  attack: Card;
  defense: Card | null;
}

export type DurakAction =
  | { type: 'attack'; cardId?: string; cardIds?: string[] }
  | { type: 'defend'; pairIndex: number; cardId: string }
  | { type: 'transfer'; cardId: string }
  | { type: 'throw'; cardId?: string; cardIds?: string[] }
  | { type: 'bito' }
  | { type: 'take' };

export interface DurakState {
  variant: DurakVariant;
  playerCount: number;
  deckSize: 36 | 52;
  maxThrowIns: number;
  trumpSuit: Suit;
  /** Face-up bottom card of the deck (kept for display even when deck hits 0). */
  trumpCard: Card | null;
  deck: Card[];
  hands: Card[][];
  table: TablePair[];
  attackerSeat: number;
  phase: DurakPhase;
  lastBoutResult: LocalizedText | null;
  outcome: GameOutcome | null;
}

export interface DurakPublicState {
  variant: DurakVariant;
  playerCount: number;
  deckSize: 36 | 52;
  maxThrowIns: number;
  trumpSuit: Suit;
  trumpCard: Card | null;
  deckCount: number;
  /** Visible only to the viewer seat (empty for spectators). */
  myHand: Card[];
  handCounts: number[];
  table: TablePair[];
  attackerSeat: number;
  defenderSeat: number;
  phase: DurakPhase;
  expectedSeat: number;
  validCardIds: string[];
  canTransfer: boolean;
  canBito: boolean;
  canTake: boolean;
  lastBoutResult: LocalizedText | null;
  outcome: GameOutcome | null;
  /** Only populated when game is finished so all hands can be revealed at the end. */
  revealedHands?: Card[][];
}

const ACCENT = '#df5f43';
const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

function buildDeck(deckSize: 36 | 52): Card[] {
  const minRank = deckSize === 36 ? 6 : 2;
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = minRank; rank <= 14; rank += 1) {
      deck.push({ id: `${rank}${suit}`, suit, rank });
    }
  }
  return deck;
}

export function sortHand(hand: Card[], trumpSuit: Suit): Card[] {
  return [...hand].sort((a, b) => {
    const aTrump = a.suit === trumpSuit ? 1 : 0;
    const bTrump = b.suit === trumpSuit ? 1 : 0;
    if (aTrump !== bTrump) return aTrump - bTrump;
    if (a.rank !== b.rank) return a.rank - b.rank;
    return SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
  });
}

function canBeat(attack: Card, defense: Card, trumpSuit: Suit): boolean {
  if (defense.suit === attack.suit) return defense.rank > attack.rank;
  if (defense.suit === trumpSuit && attack.suit !== trumpSuit) return true;
  return false;
}

function tableRanks(table: readonly TablePair[]): Set<number> {
  const ranks = new Set<number>();
  for (const pair of table) {
    ranks.add(pair.attack.rank);
    if (pair.defense) ranks.add(pair.defense.rank);
  }
  return ranks;
}

function getDefenderSeat(attackerSeat: number, handsOrCount: readonly Card[][] | number): number {
  const count = typeof handsOrCount === 'number' ? handsOrCount : handsOrCount.length;
  if (typeof handsOrCount === 'number') {
    return (attackerSeat + 1) % Math.max(1, count);
  }
  for (let i = 1; i <= count; i += 1) {
    const idx = (attackerSeat + i) % count;
    if (handsOrCount[idx].length > 0) return idx;
  }
  return (attackerSeat + 1) % Math.max(1, count);
}

function drawUpToSix(hands: Card[][], deck: Card[], firstSeat: number, trumpSuit: Suit): void {
  const n = hands.length;
  for (let i = 0; i < n; i += 1) {
    const seat = (firstSeat + i) % n;
    while (hands[seat].length < 6 && deck.length > 0) {
      const card = deck.pop()!;
      hands[seat].push(card);
    }
    hands[seat] = sortHand(hands[seat], trumpSuit);
  }
}

function checkOutcome(deckLen: number, hands: Card[][]): GameOutcome | null {
  if (deckLen > 0) return null;
  const empty = hands.map((h, i) => (h.length === 0 ? i : -1)).filter((i) => i >= 0);
  if (empty.length === 0) return null;
  if (empty.length === 1) {
    return {
      winnerSeat: empty[0],
      reason: 'EMPTY_HAND',
      reasonText: { ru: 'Вышел без карт', en: 'Emptied hand first' }
    };
  }
  return {
    winnerSeat: null,
    reason: 'BOTH_EMPTY',
    reasonText: { ru: 'Ничья — несколько игроков вышли сразу', en: 'Draw — multiple empty hands' }
  };
}

function computeExpectedSeat(state: DurakState): number {
  return state.phase === 'defend'
    ? getDefenderSeat(state.attackerSeat, state.hands)
    : state.attackerSeat;
}

function extractCardIds(action: { cardId?: unknown; cardIds?: unknown }): string[] | null {
  if (Array.isArray(action.cardIds)) {
    if (action.cardIds.length === 0) return null;
    if (!action.cardIds.every((id) => typeof id === 'string' && id.length > 0)) return null;
    const ids = action.cardIds as string[];
    if (new Set(ids).size !== ids.length) return null;
    return ids;
  }
  if (typeof action.cardId === 'string' && action.cardId.length > 0) {
    return [action.cardId];
  }
  return null;
}

function canTransferNow(state: DurakState): boolean {
  if (state.variant !== 'perevodnoy') return false;
  if (state.phase !== 'defend') return false;
  if (state.table.length === 0) return false;
  if (state.table.some((p) => p.defense !== null)) return false;
  const rank = state.table[0].attack.rank;
  if (!state.table.every((p) => p.attack.rank === rank)) return false;
  const defSeat = getDefenderSeat(state.attackerSeat, state.hands);
  const nextDef = getDefenderSeat(defSeat, state.hands);
  if (state.hands[nextDef].length < state.table.length + 1) return false;
  return state.hands[defSeat].some((c) => c.rank === rank);
}

function computeValidCardIds(state: DurakState, viewerSeat: number | 'spectator'): {
  validCardIds: string[];
  canTransfer: boolean;
  canBito: boolean;
  canTake: boolean;
} {
  if (state.outcome || typeof viewerSeat !== 'number') {
    return { validCardIds: [], canTransfer: false, canBito: false, canTake: false };
  }
  const expected = computeExpectedSeat(state);
  if (viewerSeat !== expected) {
    return { validCardIds: [], canTransfer: false, canBito: false, canTake: false };
  }

  const hand = state.hands[viewerSeat];
  const defSeat = getDefenderSeat(state.attackerSeat, state.hands);

  if (state.phase === 'attack') {
    return {
      validCardIds: hand.map((c) => c.id),
      canTransfer: false,
      canBito: false,
      canTake: false
    };
  }

  if (state.phase === 'defend') {
    const uncovered = state.table.filter((p) => p.defense === null);
    const validSet = new Set<string>();
    for (const card of hand) {
      if (uncovered.some((p) => canBeat(p.attack, card, state.trumpSuit))) {
        validSet.add(card.id);
      }
    }
    const transfer = canTransferNow(state);
    if (transfer) {
      const rank = state.table[0].attack.rank;
      for (const card of hand) {
        if (card.rank === rank) validSet.add(card.id);
      }
    }
    return {
      validCardIds: [...validSet],
      canTransfer: transfer,
      canBito: false,
      canTake: true
    };
  }

  // throwIn
  const ranks = tableRanks(state.table);
  const canMore =
    state.table.length < state.maxThrowIns && state.hands[defSeat].length > 0;
  const validIds = canMore
    ? hand.filter((c) => ranks.has(c.rank)).map((c) => c.id)
    : [];

  return {
    validCardIds: validIds,
    canTransfer: false,
    canBito: true,
    canTake: false
  };
}

function findLowestTrumpOwner(hands: Card[][], trumpSuit: Suit): number {
  let lowestSeat = 0;
  let lowestRank = Infinity;
  for (let seat = 0; seat < hands.length; seat += 1) {
    for (const card of hands[seat]) {
      if (card.suit === trumpSuit && card.rank < lowestRank) {
        lowestRank = card.rank;
        lowestSeat = seat;
      }
    }
  }
  return lowestSeat;
}

function finalizeBito(
  state: DurakState,
  hands: Card[][],
  deck: Card[],
  events: GameEvent[],
  cues: ModuleEffectCue[]
): GameActionResult<DurakState> {
  const prevDef = getDefenderSeat(state.attackerSeat, hands);
  drawUpToSix(hands, deck, state.attackerSeat, state.trumpSuit);
  const nextAttacker = hands[prevDef].length > 0 ? prevDef : getDefenderSeat(prevDef, hands);
  const outcome = checkOutcome(deck.length, hands);
  const lastBoutResult: LocalizedText = { ru: 'БИТО', en: 'CLEAR' };

  events.push({ gameId: 'durak', type: 'bito', seat: state.attackerSeat });
  cues.push({
    gameId: 'durak',
    type: 'bito',
    banner: {
      text: { ru: 'БИТО!', en: 'CLEAR!' },
      color: ACCENT,
      style: 'splash',
      tiltDeg: -4,
      durationMs: 860
    },
    sound: {
      id: 'durak-bito',
      tones: [
        { freq: 440, durationMs: 85, wave: 'triangle', gain: 0.13, filterHz: 1800 },
        { freq: 620, delayMs: 65, durationMs: 130, wave: 'sine', gain: 0.14, filterHz: 2100 }
      ]
    }
  });

  return {
    ok: true,
    state: {
      ...state,
      deck,
      hands,
      table: [],
      attackerSeat: nextAttacker,
      phase: 'attack',
      lastBoutResult,
      outcome
    },
    roundCompleted: true,
    outcome: outcome ?? undefined,
    events,
    cues
  };
}

export const durakModule: GameModule<DurakState, DurakPublicState> = {
  id: 'durak',
  name: { ru: 'Дурак', en: 'Durak' },
  description: {
    ru: 'Карточная дуэль поверх доски (козырь, подкидной / переводной)',
    en: 'Card duel over the board (trumps, throw-in / transfer)'
  },
  rules: [
    {
      ru: 'Бейте карту старшей той же масти или козырем. За раунд играется один кон до «Бито» или «Взять».',
      en: 'Beat each card with a higher same-suit card or a trump. One bout plays per round until Clear or Take.'
    },
    {
      ru: 'Побеждает тот, кто первым останется без карт после того, как закончится колода.',
      en: 'First player to empty their hand after the deck runs out wins.'
    }
  ],
  getRules(settings: Record<string, unknown>): readonly LocalizedText[] {
    const deckSize = Number(settings.deckSize) === 52 ? 52 : 36;
    const maxThrowIns = Number(settings.maxThrowIns) === 4 ? 4 : 6;
    const out: LocalizedText[] = [...(durakModule.rules ?? [])];
    if (settings.variant === 'perevodnoy') {
      out.push({
        ru: `Переводной (${deckSize} карт, до ${maxThrowIns} за кон): защитник может перевести атаку картой того же достоинства; по ходу кона можно подкидывать равные достоинства со стола.`,
        en: `Transfer (${deckSize}-card deck, up to ${maxThrowIns} per bout): defender can pass the attack with a matching rank, and matching table ranks can be thrown in.`
      });
    } else {
      out.push({
        ru: `Подкидной (${deckSize} карт, до ${maxThrowIns} за кон): по ходу кона можно подкидывать карты тех же достоинств, что уже лежат на столе.`,
        en: `Throw-in (${deckSize}-card deck, up to ${maxThrowIns} per bout): during a bout you can throw in cards matching any rank already on the table.`
      });
    }
    return out;
  },
  icon: '🃏',
  accentColor: ACCENT,
  minPlayers: 2,
  maxPlayers: 6,
  estimatedRounds: 10,
  surfaceRequirement: { kind: 'overlay', overlayType: 'cardTable' },
  settingsSchema: [
    {
      key: 'variant',
      type: 'select',
      label: { ru: 'Режим', en: 'Mode' },
      defaultValue: 'podkidnoy',
      options: [
        {
          value: 'podkidnoy',
          label: { ru: 'Подкидной', en: 'Throw-in' },
          description: {
            ru: 'Можно подкидывать карты тех же достоинств со стола',
            en: 'Throw in cards matching any rank on table'
          }
        },
        {
          value: 'perevodnoy',
          label: { ru: 'Переводной', en: 'Transfer' },
          description: {
            ru: 'Защитник может перевести атаку равным достоинством',
            en: 'Defender can pass an attack with the same rank'
          }
        }
      ]
    },
    {
      key: 'deckSize',
      type: 'select',
      label: { ru: 'Колода', en: 'Deck' },
      defaultValue: '36',
      options: [
        {
          value: '36',
          label: { ru: '36 карт', en: '36 cards' },
          description: { ru: 'От шестёрки до туза', en: '6 through Ace' }
        },
        {
          value: '52',
          label: { ru: '52 карты', en: '52 cards' },
          description: { ru: 'Полная колода от двойки', en: 'Full 2 through Ace deck' }
        }
      ]
    },
    {
      key: 'maxThrowIns',
      type: 'select',
      label: { ru: 'Карт за кон', en: 'Cards / bout' },
      defaultValue: '6',
      options: [
        {
          value: '6',
          label: { ru: 'До 6', en: 'Up to 6' },
          description: { ru: 'Классический длинный кон', en: 'Classic bout up to 6 cards' }
        },
        {
          value: '4',
          label: { ru: 'До 4', en: 'Up to 4' },
          description: { ru: 'Быстрые короткие коны', en: 'Snappier short bouts' }
        }
      ]
    }
  ],
  switchCue: {
    sound: {
      id: 'durak-switch',
      tones: [
        { freq: 420, endFreq: 560, durationMs: 90, wave: 'sine', gain: 0.08, filterHz: 1500 },
        { freq: 560, endFreq: 720, delayMs: 70, durationMs: 100, wave: 'sine', gain: 0.07, filterHz: 1700 }
      ]
    },
    haptic: { pattern: [18], reason: 'switch' }
  },

  createInitialState(ctx: GameCreateContext): DurakState {
    const variant: DurakVariant =
      ctx.settings.variant === 'perevodnoy' ? 'perevodnoy' : 'podkidnoy';
    const deckSize: 36 | 52 = Number(ctx.settings.deckSize) === 52 ? 52 : 36;
    const maxThrowIns = Number(ctx.settings.maxThrowIns) === 4 ? 4 : 6;

    const playerCount = Math.max(2, Math.min(6, ctx.playerCount || 2));
    const shuffled = ctx.rng.shuffle(buildDeck(deckSize));
    // Bottom card (index 0) is the face-up trump; we pop() from the end of array.
    const trumpCard = shuffled[0];
    const trumpSuit = trumpCard.suit;

    const hands: Card[][] = Array.from({ length: playerCount }, () => []);
    for (let i = 0; i < 6; i += 1) {
      for (let s = 0; s < playerCount; s += 1) {
        if (shuffled.length > 0) {
          hands[s].push(shuffled.pop()!);
        }
      }
    }
    for (let s = 0; s < playerCount; s += 1) {
      hands[s] = sortHand(hands[s], trumpSuit);
    }

    const attackerSeat = findLowestTrumpOwner(hands, trumpSuit);

    return {
      variant,
      playerCount,
      deckSize,
      maxThrowIns,
      trumpSuit,
      trumpCard,
      deck: shuffled,
      hands,
      table: [],
      attackerSeat,
      phase: 'attack',
      lastBoutResult: null,
      outcome: null
    };
  },

  projectState(state: DurakState, viewerSeat: number | 'spectator'): DurakPublicState {
    const info = computeValidCardIds(state, viewerSeat);
    const myHand =
      typeof viewerSeat === 'number' && state.hands[viewerSeat]
        ? [...state.hands[viewerSeat]]
        : [];

    const pub: DurakPublicState = {
      variant: state.variant,
      playerCount: state.playerCount,
      deckSize: state.deckSize,
      maxThrowIns: state.maxThrowIns,
      trumpSuit: state.trumpSuit,
      trumpCard: state.trumpCard ? { ...state.trumpCard } : null,
      deckCount: state.deck.length,
      myHand,
      handCounts: state.hands.map((h) => h.length),
      table: state.table.map((p) => ({
        attack: { ...p.attack },
        defense: p.defense ? { ...p.defense } : null
      })),
      attackerSeat: state.attackerSeat,
      defenderSeat: getDefenderSeat(state.attackerSeat, state.hands),
      phase: state.phase,
      expectedSeat: computeExpectedSeat(state),
      validCardIds: info.validCardIds,
      canTransfer: info.canTransfer,
      canBito: info.canBito,
      canTake: info.canTake,
      lastBoutResult: state.lastBoutResult,
      outcome: state.outcome
    };

    if (state.outcome) {
      pub.revealedHands = state.hands.map((h) => [...h]);
    }

    return pub;
  },

  getExpectedSeat(state: DurakState): number {
    return computeExpectedSeat(state);
  },

  applyAction(
    state: DurakState,
    seat: number,
    rawAction: unknown
  ): GameActionResult<DurakState> {
    if (state.outcome) return { ok: false, error: 'GAME_FINISHED' };
    const expected = computeExpectedSeat(state);
    if (seat !== expected) return { ok: false, error: 'NOT_YOUR_TURN' };

    const action = rawAction as Partial<DurakAction>;
    if (!action || typeof action.type !== 'string') {
      return { ok: false, error: 'INVALID_ACTION' };
    }

    const deck = [...state.deck];
    const hands: Card[][] = state.hands.map((h) => [...h]);
    const table: TablePair[] = state.table.map((p) => ({ ...p }));
    const defSeat = getDefenderSeat(state.attackerSeat, hands);
    const events: GameEvent[] = [];
    const cues: ModuleEffectCue[] = [];

    if (action.type === 'attack') {
      if (state.phase !== 'attack') return { ok: false, error: 'WRONG_PHASE' };
      const ids = extractCardIds(action);
      if (!ids) return { ok: false, error: 'INVALID_ACTION' };
      const hand = hands[seat];
      const idSet = new Set(ids);
      const cards: Card[] = [];
      for (const id of ids) {
        const found = hand.find((c) => c.id === id);
        if (!found) return { ok: false, error: 'CARD_NOT_IN_HAND' };
        cards.push(found);
      }
      const firstRank = cards[0].rank;
      if (!cards.every((c) => c.rank === firstRank)) {
        return { ok: false, error: 'SAME_RANK_REQUIRED' };
      }
      if (cards.length > state.maxThrowIns || cards.length > hands[defSeat].length) {
        return { ok: false, error: 'MAX_CARDS' };
      }

      hands[seat] = hand.filter((c) => !idSet.has(c.id));
      for (const card of cards) {
        table.push({ attack: card, defense: null });
      }

      cues.push({
        gameId: 'durak',
        type: 'playCard',
        sound: {
          id: 'durak-card',
          tones: [{ freq: 340, endFreq: 250, durationMs: 75, wave: 'sine', gain: 0.08, filterHz: 1100 }]
        }
      });
      events.push({
        gameId: 'durak',
        type: 'attack',
        seat,
        payload: { cardId: cards[0].id, cardIds: cards.map((c) => c.id), count: cards.length }
      });

      return {
        ok: true,
        state: { ...state, hands, table, phase: 'defend' },
        roundCompleted: false,
        events,
        cues
      };
    }

    if (action.type === 'defend') {
      if (state.phase !== 'defend') return { ok: false, error: 'WRONG_PHASE' };
      const pairIndex = typeof action.pairIndex === 'number' ? action.pairIndex : -1;
      const pair = table[pairIndex];
      if (!pair || pair.defense !== null) return { ok: false, error: 'INVALID_PAIR' };
      const idx = hands[seat as 0 | 1].findIndex((c) => c.id === action.cardId);
      if (idx === -1) return { ok: false, error: 'CARD_NOT_IN_HAND' };
      const card = hands[seat as 0 | 1][idx];
      if (!canBeat(pair.attack, card, state.trumpSuit)) {
        return { ok: false, error: 'CANNOT_BEAT' };
      }

      hands[seat as 0 | 1].splice(idx, 1);
      table[pairIndex] = { ...pair, defense: card };

      cues.push({
        gameId: 'durak',
        type: 'defend',
        sound: {
          id: 'durak-defend',
          tones: [{ freq: 460, endFreq: 370, durationMs: 85, wave: 'sine', gain: 0.09, filterHz: 1300 }]
        }
      });
      events.push({ gameId: 'durak', type: 'defend', seat, payload: { cardId: card.id } });

      const stillUncovered = table.some((p) => p.defense === null);
      if (stillUncovered) {
        return {
          ok: true,
          state: { ...state, hands, table, phase: 'defend' },
          roundCompleted: false,
          events,
          cues
        };
      }

      // Auto-bito if defender ran out of cards or reached throw-in cap or attacker has no matching ranks
      const ranks = tableRanks(table);
      const attackerCanThrow =
        table.length < state.maxThrowIns &&
        hands[defSeat].length > 0 &&
        hands[state.attackerSeat].some((c) => ranks.has(c.rank));

      if (!attackerCanThrow) {
        return finalizeBito({ ...state, table }, hands, deck, events, cues);
      }

      return {
        ok: true,
        state: { ...state, hands, table, phase: 'throwIn' },
        roundCompleted: false,
        events,
        cues
      };
    }

    if (action.type === 'transfer') {
      if (!canTransferNow(state)) return { ok: false, error: 'CANNOT_TRANSFER' };
      const idx = hands[seat as 0 | 1].findIndex((c) => c.id === action.cardId);
      if (idx === -1) return { ok: false, error: 'CARD_NOT_IN_HAND' };
      const card = hands[seat as 0 | 1][idx];
      if (card.rank !== table[0].attack.rank) return { ok: false, error: 'INVALID_RANK' };

      hands[seat as 0 | 1].splice(idx, 1);
      table.push({ attack: card, defense: null });

      cues.push({
        gameId: 'durak',
        type: 'transfer',
        banner: {
          text: { ru: 'ПЕРЕВОД!', en: 'TRANSFER!' },
          color: '#269486',
          style: 'splash',
          tiltDeg: 5,
          durationMs: 880
        },
        sound: {
          id: 'durak-transfer',
          tones: [
            { freq: 440, durationMs: 75, wave: 'triangle', gain: 0.14, filterHz: 1900 },
            { freq: 690, delayMs: 60, durationMs: 120, wave: 'sine', gain: 0.15, filterHz: 2200 }
          ]
        },
        haptic: { pattern: [20, 30, 20], reason: 'impact' }
      });
      events.push({ gameId: 'durak', type: 'transfer', seat, payload: { cardId: card.id } });

      // Check immediate win if deck is empty and transferring player just emptied their hand
      const outcome = checkOutcome(deck.length, hands);
      if (outcome) {
        return {
          ok: true,
          state: {
            ...state,
            hands,
            table,
            attackerSeat: defSeat,
            phase: 'defend',
            outcome
          },
          roundCompleted: true,
          outcome,
          events,
          cues
        };
      }

      // Roles flip! Former defender becomes attacker, former attacker must defend all cards now.
      return {
        ok: true,
        state: {
          ...state,
          hands,
          table,
          attackerSeat: defSeat,
          phase: 'defend'
        },
        roundCompleted: false,
        events,
        cues
      };
    }

    if (action.type === 'throw') {
      if (state.phase !== 'throwIn') return { ok: false, error: 'WRONG_PHASE' };
      if (hands[defSeat].length === 0) return { ok: false, error: 'DEFENDER_EMPTY' };
      const ids = extractCardIds(action);
      if (!ids) return { ok: false, error: 'INVALID_ACTION' };
      const remainingSlots = Math.min(state.maxThrowIns - table.length, hands[defSeat].length);
      if (remainingSlots <= 0 || ids.length > remainingSlots) {
        return { ok: false, error: 'MAX_CARDS' };
      }

      const hand = hands[seat];
      const idSet = new Set(ids);
      const ranks = tableRanks(table);
      const cards: Card[] = [];
      for (const id of ids) {
        const found = hand.find((c) => c.id === id);
        if (!found) return { ok: false, error: 'CARD_NOT_IN_HAND' };
        cards.push(found);
      }
      if (!cards.every((c) => ranks.has(c.rank))) {
        return { ok: false, error: 'INVALID_RANK' };
      }

      hands[seat] = hand.filter((c) => !idSet.has(c.id));
      for (const card of cards) {
        table.push({ attack: card, defense: null });
      }

      cues.push({
        gameId: 'durak',
        type: 'throw',
        sound: {
          id: 'durak-card',
          tones: [{ freq: 370, endFreq: 280, durationMs: 70, wave: 'sine', gain: 0.08, filterHz: 1150 }]
        }
      });
      events.push({
        gameId: 'durak',
        type: 'throw',
        seat,
        payload: { cardId: cards[0].id, cardIds: cards.map((c) => c.id), count: cards.length }
      });

      return {
        ok: true,
        state: { ...state, hands, table, phase: 'defend' },
        roundCompleted: false,
        events,
        cues
      };
    }

    if (action.type === 'bito') {
      if (state.phase !== 'throwIn') return { ok: false, error: 'WRONG_PHASE' };
      return finalizeBito({ ...state, table }, hands, deck, events, cues);
    }

    if (action.type === 'take') {
      if (state.phase !== 'defend') return { ok: false, error: 'WRONG_PHASE' };
      for (const pair of table) {
        hands[defSeat].push(pair.attack);
        if (pair.defense) hands[defSeat].push(pair.defense);
      }
      hands[defSeat] = sortHand(hands[defSeat], state.trumpSuit);
      drawUpToSix(hands, deck, state.attackerSeat, state.trumpSuit);

      const outcome = checkOutcome(deck.length, hands);
      const nextAttacker =
        state.playerCount === 2 ? state.attackerSeat : getDefenderSeat(defSeat, hands);
      const lastBoutResult: LocalizedText = {
        ru: `И${defSeat + 1} взял карты`,
        en: `P${defSeat + 1} took cards`
      };

      events.push({ gameId: 'durak', type: 'take', seat: defSeat });
      cues.push({
        gameId: 'durak',
        type: 'take',
        banner: {
          text: { ru: 'ВЗЯЛ!', en: 'TOOK!' },
          color: '#d44646',
          style: 'splash',
          tiltDeg: -5,
          durationMs: 860
        },
        sound: {
          id: 'durak-take',
          tones: [{ freq: 330, endFreq: 175, durationMs: 180, wave: 'triangle', gain: 0.13, filterHz: 1050 }]
        }
      });

      return {
        ok: true,
        state: {
          ...state,
          deck,
          hands,
          table: [],
          attackerSeat: nextAttacker,
          phase: 'attack',
          lastBoutResult,
          outcome
        },
        roundCompleted: true,
        outcome: outcome ?? undefined,
        events,
        cues
      };
    }

    return { ok: false, error: 'INVALID_ACTION' };
  },

  getSummaryBadge(publicState: DurakPublicState): LocalizedText {
    const sym = SUIT_SYMBOL[publicState.trumpSuit];
    return {
      ru: `${sym} ${publicState.deckCount}`,
      en: `${sym} ${publicState.deckCount}`
    };
  },

  getTurnEntryCues(
    state: DurakState,
    activeSeat: number,
    context?: { fromSwitch: boolean; prevState?: DurakState }
  ): ModuleEffectCue[] {
    if (state.outcome) return [];
    const fromSwitch = context?.fromSwitch ?? true;
    const prev = context?.prevState;
    const defenderSeat = getDefenderSeat(state.attackerSeat, state.hands);
    if (state.phase === 'defend' && defenderSeat === activeSeat) {
      const uncoveredTrump = state.table.some(
        (pair) => !pair.defense && pair.attack.suit === state.trumpSuit
      );
      const newestPair = state.table[state.table.length - 1];
      const newAttackIsTrump = Boolean(
        prev &&
          state.table.length > prev.table.length &&
          newestPair &&
          !newestPair.defense &&
          newestPair.attack.suit === state.trumpSuit
      );
      if (uncoveredTrump && (fromSwitch || newAttackIsTrump)) {
        return [
          {
            gameId: 'durak',
            type: 'trumpAttack',
            banner: {
              text: { ru: 'КОЗЫРЬ!', en: 'TRUMP!' },
              color: ACCENT,
              style: 'splash',
              tiltDeg: -5,
              durationMs: 860
            },
            sound: {
              id: 'durak-trump',
              tones: [
                { freq: 480, endFreq: 680, durationMs: 80, wave: 'triangle', gain: 0.13, filterHz: 1900 }
              ]
            },
            haptic: { pattern: [18, 22], reason: 'threat' },
            targetSeats: [activeSeat]
          }
        ];
      }
    }
    const isFinalNow = state.deck.length === 0 && state.table.length === 0 && state.hands[activeSeat].length <= 2;
    const wasFinalBefore = Boolean(
      prev && prev.deck.length === 0 && prev.table.length === 0 && prev.hands[activeSeat].length <= 2
    );
    if (isFinalNow && (fromSwitch || !wasFinalBefore)) {
      return [
        {
          gameId: 'durak',
          type: 'finalCards',
          banner: {
            text: { ru: 'ФИНАЛ!', en: 'FINAL CARDS!' },
            color: ACCENT,
            style: 'splash',
            tiltDeg: 4,
            durationMs: 820
          },
          sound: {
            id: 'durak-final',
            tones: [
              { freq: 523, durationMs: 70, wave: 'sine', gain: 0.11, filterHz: 1800 },
              { freq: 659, delayMs: 60, durationMs: 110, wave: 'triangle', gain: 0.12, filterHz: 2100 }
            ]
          },
          targetSeats: [activeSeat]
        }
      ];
    }
    return [];
  }
};
