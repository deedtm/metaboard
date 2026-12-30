import type {
  GameActionContext,
  GameEvent,
  InteractionModule,
  ModuleEffectCue
} from '../types.js';
import { sortHand, type DurakState } from '../games/durak.js';

export const goCaptureTributeInteraction: InteractionModule = {
  id: 'go-card-tribute',
  name: { ru: 'Камни в карты', en: 'Stone Tribute' },
  description: {
    ru: 'Захват камней в го заставляет соперника добрать +1 карту в дураке',
    en: 'Capturing stones in Go forces the opponent to draw +1 card in Durak'
  },
  sourceGames: ['go'],
  targetGames: ['durak'],

  applyEvent(
    event: GameEvent,
    statesByGame: Record<string, unknown>,
    _ctx: GameActionContext
  ): { statesByGame: Record<string, unknown>; cues: ModuleEffectCue[] } {
    if (event.type !== 'capture' || typeof event.seat !== 'number') {
      return { statesByGame, cues: [] };
    }

    const durak = statesByGame.durak as DurakState | undefined;
    if (!durak || durak.outcome || durak.deck.length === 0) {
      return { statesByGame, cues: [] };
    }

    const opp = (event.seat + 1) % durak.hands.length;
    const deck = [...durak.deck];
    const drawn = deck.pop()!;
    const hands = durak.hands.map((h) => [...h]);
    hands[opp] = sortHand([...hands[opp], drawn], durak.trumpSuit);

    return {
      statesByGame: {
        ...statesByGame,
        durak: {
          ...durak,
          deck,
          hands
        }
      },
      cues: [
        {
          gameId: 'go',
          type: 'ixGoCardTribute',
          timing: 'immediate',
          banner: {
            text: { ru: 'СОПЕРНИКУ +1 КАРТА!', en: 'FOE DRAWS +1 CARD!' },
            detailTitle: { ru: 'Хаос · Камни в карты', en: 'Chaos · Stone Tribute' },
            detail: {
              ru: `И${opp + 1} добирает +1 карту из колоды в дураке`,
              en: `P${opp + 1} draws +1 card from the deck in Durak`
            },
            detailDurationMs: 4200,
            color: '#269486',
            style: 'splash',
            tiltDeg: 5,
            durationMs: 900
          },
          sound: {
            id: 'ix-go-card',
            tones: [
              { freq: 420, endFreq: 740, durationMs: 95, wave: 'triangle', gain: 0.13, filterHz: 2000 },
              { freq: 620, delayMs: 70, durationMs: 90, wave: 'sine', gain: 0.13, filterHz: 2100 }
            ]
          },
          haptic: { pattern: [22, 22], reason: 'impact' }
        }
      ]
    };
  }
};
