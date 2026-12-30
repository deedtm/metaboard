#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const rawId = process.argv[2];
const targetArg = process.argv[3];

if (!rawId || !/^[a-z0-9][a-z0-9._-]{1,48}$/.test(rawId)) {
  console.error('Usage: npm run create-game <game-id> [target-dir]');
  console.error('  <game-id> must match /^[a-z0-9][a-z0-9._-]{1,48}$/');
  process.exit(1);
}

const targetDir = path.resolve(targetArg ?? path.join(process.cwd(), rawId));
if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0) {
  console.error(`Target directory is not empty: ${targetDir}`);
  process.exit(1);
}

const pascal = rawId
  .split(/[-_.]+/)
  .filter(Boolean)
  .map((s) => s[0].toUpperCase() + s.slice(1))
  .join('');

fs.mkdirSync(targetDir, { recursive: true });

const manifest = {
  id: rawId,
  version: '0.1.0',
  author: {
    name: 'Your Name',
    handle: 'your-handle',
    url: 'https://github.com/your-handle'
  },
  license: 'GPL-3.0-or-later',
  tags: ['grid', 'strategy'],
  tier: 'community',
  minCoreVersion: '0.1.0'
};

const gameTs = `/**
 * Unified MetaBoard GameModule for "${rawId}".
 * Mirrors the exact same contract as official games so promoting this module
 * to Official requires copying it with minimal or zero code changes.
 */
export interface ${pascal}State {
  rows: number;
  cols: number;
  turnSeat: number;
  turnsInRound: 0 | 1;
  board: Array<number | null>;
  winnerSeat: number | null;
}

export interface ${pascal}PublicState {
  rows: number;
  cols: number;
  turnSeat: number;
  turnsInRound: 0 | 1;
  board: Array<number | null>;
  winnerSeat: number | null;
}

export const ${pascal}Module = {
  id: '${rawId}',
  name: { ru: '${pascal}', en: '${pascal}' },
  description: {
    ru: 'Заготовка игры на сетке — замените правила на свои.',
    en: 'Starter grid game — replace the rules with your own.'
  },
  rules: [
    {
      ru: 'Игроки по очереди ставят фишки на свободные клетки.',
      en: 'Players take turns placing tokens on empty cells.'
    },
    {
      ru: 'Соберите 3 в ряд по горизонтали или вертикали, чтобы победить.',
      en: 'Align 3 tokens horizontally or vertically to win.'
    }
  ],
  icon: 'grid',
  accentColor: '#3b97d3',
  minPlayers: 2,
  maxPlayers: 2,
  estimatedRounds: 6,
  surfaceRequirement: {
    kind: 'grid' as const,
    minRows: 3,
    maxRows: 10,
    minCols: 3,
    maxCols: 10,
    preferredRows: 8,
    preferredCols: 8,
    gridStyle: 'plain' as const
  },
  settingsSchema: [],
  switchCue: {
    sound: {
      id: '${rawId}-switch',
      tones: [
        { freq: 440, endFreq: 554, durationMs: 90, wave: 'triangle', gain: 0.08, filterHz: 1600 }
      ]
    },
    haptic: { pattern: [16], reason: 'switch' as const }
  },

  createInitialState(ctx: { baseSurface: { kind: string; rows?: number; cols?: number } }): ${pascal}State {
    const rows = ctx.baseSurface.rows ?? 8;
    const cols = ctx.baseSurface.cols ?? 8;
    return {
      rows,
      cols,
      turnSeat: 0,
      turnsInRound: 0,
      board: Array(rows * cols).fill(null),
      winnerSeat: null
    };
  },

  projectState(state: ${pascal}State): ${pascal}PublicState {
    return {
      rows: state.rows,
      cols: state.cols,
      turnSeat: state.turnSeat,
      turnsInRound: state.turnsInRound,
      board: [...state.board],
      winnerSeat: state.winnerSeat
    };
  },

  getExpectedSeat(state: ${pascal}State): number {
    return state.turnSeat;
  },

  getBoardItems(pub: ${pascal}PublicState) {
    const items = [];
    for (let r = 0; r < pub.rows; r += 1) {
      for (let c = 0; c < pub.cols; c += 1) {
        const owner = pub.board[r * pub.cols + c];
        if (owner === null) continue;
        items.push({
          row: r,
          col: c,
          gameId: '${rawId}',
          accentColor: '#3b97d3',
          kind: 'token',
          ownerSeat: owner,
          lastTouchedSeq: 1,
          phantomSlot: 'center' as const
        });
      }
    }
    return items;
  },

  applyAction(state: ${pascal}State, seat: number, action: unknown) {
    if (!action || typeof action !== 'object') {
      return { ok: false as const, error: 'INVALID_ACTION' };
    }
    const act = action as { type?: string; row?: number; col?: number };
    if (act.type !== 'place') {
      return { ok: false as const, error: 'INVALID_ACTION' };
    }
    if (seat !== state.turnSeat || state.winnerSeat !== null) {
      return { ok: false as const, error: 'NOT_YOUR_TURN' };
    }
    const r = Number(act.row);
    const c = Number(act.col);
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || r >= state.rows || c >= state.cols) {
      return { ok: false as const, error: 'OUT_OF_BOUNDS' };
    }
    const idx = r * state.cols + c;
    if (state.board[idx] !== null) {
      return { ok: false as const, error: 'CELL_OCCUPIED' };
    }
    const nextBoard = [...state.board];
    nextBoard[idx] = seat;

    const hasThree = (dr: number, dc: number) => {
      let count = 1;
      for (const dir of [-1, 1]) {
        for (let step = 1; step < 3; step += 1) {
          const nr = r + dr * dir * step;
          const nc = c + dc * dir * step;
          if (nr < 0 || nc < 0 || nr >= state.rows || nc >= state.cols) break;
          if (nextBoard[nr * state.cols + nc] !== seat) break;
          count += 1;
        }
      }
      return count >= 3;
    };

    const won = hasThree(0, 1) || hasThree(1, 0);
    const full = nextBoard.every((v) => v !== null);
    // Recommended pacing: switch games after both players complete a turn in the round.
    const roundCompleted = won || full || state.turnsInRound === 1;
    const nextState: ${pascal}State = {
      ...state,
      board: nextBoard,
      turnSeat: won || full ? state.turnSeat : (seat + 1) % 2,
      turnsInRound: roundCompleted ? 0 : 1,
      winnerSeat: won ? seat : null
    };

    return {
      ok: true as const,
      state: nextState,
      roundCompleted,
      ...(won
        ? {
            outcome: {
              winnerSeat: seat,
              reason: 'THREE_IN_A_ROW',
              reasonText: { ru: '3 в ряд!', en: 'Three in a row!' }
            }
          }
        : full
          ? {
              outcome: {
                winnerSeat: null,
                reason: 'DRAW',
                reasonText: { ru: 'Ничья', en: 'Draw' }
              }
            }
          : {}),
      events: [{ gameId: '${rawId}', type: 'place', seat, row: r, col: c }],
      cues: []
    };
  }
};
`;

const uiTs = `export const ${pascal}UiPlugin = {
  id: '${rawId}',

  renderIcon(size = 24): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'mb-game-emblem';
    wrap.style.width = size + 'px';
    wrap.style.height = size + 'px';
    wrap.innerHTML =
      '<svg viewBox="0 0 40 40" width="' + size + '" height="' + size + '">' +
      '<rect x="3" y="3" width="34" height="34" rx="9" fill="#3b97d3"/>' +
      '<circle cx="14" cy="20" r="5" fill="#fff"/>' +
      '<circle cx="26" cy="20" r="5" fill="#1f2436"/>' +
      '</svg>';
    return wrap;
  },

  renderBoardItem(item: { ownerSeat?: number }, _isActive: boolean, isGhost: boolean): HTMLElement {
    const el = document.createElement('span');
    el.style.width = isGhost ? '42%' : '68%';
    el.style.height = isGhost ? '42%' : '68%';
    el.style.borderRadius = '999px';
    el.style.background = item.ownerSeat === 0 ? '#df5f43' : '#269486';
    el.style.border = '2px solid rgba(255,255,255,0.85)';
    el.style.display = 'block';
    return el;
  },

  onBoardCellClick(row: number, col: number, ctx: { isMyTurn: boolean; sendAction(a: unknown): void }) {
    if (!ctx.isMyTurn) return;
    ctx.sendAction({ type: 'place', row, col });
  }
};
`;

const indexTs = `import { ${pascal}Module } from './game.js';
import { ${pascal}UiPlugin } from './ui.js';

export { ${pascal}Module, ${pascal}UiPlugin };

export default {
  module: ${pascal}Module,
  ui: ${pascal}UiPlugin,
  styles: '',
  // Optional Chaos Mode links (can target official or other catalog games):
  // interactions: [
  //   {
  //     id: '${rawId}-spark',
  //     name: { ru: 'Искра', en: 'Spark' },
  //     description: { ru: 'Описание эффекта', en: 'Effect description' },
  //     sourceGames: ['${rawId}'],
  //     targetGames: ['minesweeper'],
  //     applyEvent(event, statesByGame, ctx) {
  //       const target = statesByGame.minesweeper;
  //       if (!target || target.outcome) return { statesByGame, cues: [] };
  //       return {
  //         statesByGame,
  //         cues: [
  //           {
  //             gameId: '${rawId}',
  //             type: 'ixSpark',
  //             timing: 'immediate',
  //             banner: {
  //               text: { ru: 'ИСКРА!', en: 'SPARK!' },
  //               detailTitle: { ru: 'Хаос · Искра', en: 'Chaos · Spark' },
  //               detail: { ru: 'Что именно произошло', en: 'What changed' },
  //               detailDurationMs: 4200,
  //               color: '#3b97d3',
  //               style: 'splash',
  //               durationMs: 880
  //             }
  //           }
  //         ]
  //       };
  //     }
  //   }
  // ]
  interactions: []
};
`;

const testTs = `import { describe, expect, it } from 'vitest';
import { ${pascal}Module } from './game.js';

describe('${pascal}Module', () => {
  it('places a piece and switches turns', () => {
    const init = ${pascal}Module.createInitialState({
      baseSurface: { kind: 'grid', rows: 8, cols: 8 }
    });
    const res = ${pascal}Module.applyAction(init, 0, { type: 'place', row: 0, col: 0 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(${pascal}Module.getExpectedSeat(res.state)).toBe(1);
    }
  });
});
`;

const readmeMd = `# ${pascal} (\`${rawId}\`)

Community game module for **MetaBoard**.

## Local validation
\`\`\`bash
npm run validate-game ${targetArg ?? `./${rawId}`}
\`\`\`

## Submission
1. Bundle \`index.ts\` into a single ESM \`.mjs\` file (e.g. via \`esbuild\` or \`vite build\`).
2. Compute its SHA-256 checksum.
3. Open a PR in [\`deedtm/metaboard-catalog\`](https://github.com/deedtm/metaboard-catalog) with your manifest & bundle URL.
`;

fs.writeFileSync(path.join(targetDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(targetDir, 'game.ts'), gameTs);
fs.writeFileSync(path.join(targetDir, 'ui.ts'), uiTs);
fs.writeFileSync(path.join(targetDir, 'index.ts'), indexTs);
fs.writeFileSync(path.join(targetDir, 'game.test.ts'), testTs);
fs.writeFileSync(path.join(targetDir, 'README.md'), readmeMd);

console.log(`Scaffolded MetaBoard game "${rawId}" in ${targetDir}`);
console.log('Next step: run `npm run validate-game ' + (targetArg ?? `./${rawId}`) + '`');
