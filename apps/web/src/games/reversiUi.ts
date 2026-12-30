import type { BoardCellItem, ReversiPublicState } from '@metaboard/core';
import type { ClientGameContext, ClientGamePlugin } from './types.js';

let prevBoard: (0 | 1 | null)[][] | null = null;
let lastTrackedSeq = -1;
let newlyPlacedKey: string | null = null;
let newlyFlippedKeys = new Set<string>();

function createReversiEmblem(size = 28): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'mb-game-emblem';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  wrap.innerHTML = `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <rect x="3" y="3" width="34" height="34" rx="10" fill="#6f52d4"/>
    <rect x="8" y="8" width="10.5" height="10.5" rx="3.2" fill="#f6f2ff" stroke="#5338b3" stroke-width="1.4"/>
    <rect x="21.5" y="21.5" width="10.5" height="10.5" rx="3.2" fill="#2a1d47" stroke="#b9a4ff" stroke-width="1.5"/>
    <rect x="22" y="8.5" width="9.5" height="9.5" rx="2.8" fill="#2a1d47" stroke="#b9a4ff" stroke-width="1.3"/>
    <rect x="8.5" y="22" width="9.5" height="9.5" rx="2.8" fill="#f6f2ff" stroke="#5338b3" stroke-width="1.3"/>
    <polygon points="13.25,10.8 15.7,13.25 13.25,15.7 10.8,13.25" fill="#6f52d4" fill-opacity="0.72"/>
    <polygon points="26.75,24.3 29.2,26.75 26.75,29.2 24.3,26.75" fill="#b9a4ff" fill-opacity="0.88"/>
  </svg>`;
  return wrap;
}

function syncDiff(state: ReversiPublicState): void {
  if (state.lastTouchedSeq === lastTrackedSeq) return;
  newlyPlacedKey = null;
  newlyFlippedKeys = new Set<string>();

  if (prevBoard && lastTrackedSeq >= 0) {
    for (let r = 0; r < state.board.length; r += 1) {
      for (let c = 0; c < state.board[r].length; c += 1) {
        const cur = state.board[r][c];
        const prev = prevBoard[r]?.[c] ?? null;
        if (cur === null || cur === prev) continue;
        const key = `${r},${c}`;
        if (prev === null) {
          newlyPlacedKey = key;
        } else {
          newlyFlippedKeys.add(key);
        }
      }
    }
  }
  prevBoard = state.board.map((row) => [...row]);
  lastTrackedSeq = state.lastTouchedSeq;
  if (newlyPlacedKey || newlyFlippedKeys.size > 0) {
    const seqSnap = lastTrackedSeq;
    queueMicrotask(() => {
      if (lastTrackedSeq === seqSnap) {
        newlyPlacedKey = null;
        newlyFlippedKeys = new Set();
      }
    });
  }
}

export const reversiUiPlugin: ClientGamePlugin = {
  id: 'reversi',
  watermarkSvg:
    '<rect x="3" y="3" width="8" height="8" rx="2.5" stroke="none"/><rect x="13" y="13" width="8" height="8" rx="2.5" stroke="none"/><rect x="13.5" y="3.5" width="7" height="7" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><rect x="3.5" y="13.5" width="7" height="7" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/>',

  renderIcon(size = 28): HTMLElement {
    return createReversiEmblem(size);
  },

  resetUiState(): void {
    prevBoard = null;
    lastTrackedSeq = -1;
    newlyPlacedKey = null;
    newlyFlippedKeys = new Set();
  },

  getTurnDotStyle(seat: number): { bg: string; border?: string } {
    if (seat === 0) {
      return { bg: '#2a1d47', border: '#b9a4ff' };
    }
    return { bg: '#f6f2ff', border: '#6f52d4' };
  },

  renderBoardItem(
    item: BoardCellItem,
    isActive: boolean,
    isGhost: boolean,
    ctx?: ClientGameContext
  ): HTMLElement {
    const owner = (item.ownerSeat ?? 0) as 0 | 1;
    const disc = document.createElement('div');
    disc.className = `rev-disc rev-p${owner}`;
    if (isGhost) disc.classList.add('mb-ghost-el');

    const pip = document.createElement('span');
    pip.className = 'rev-pip';
    disc.appendChild(pip);

    if (isActive && ctx) {
      const state = ctx.slot.publicState as ReversiPublicState;
      syncDiff(state);
      const key = `${item.row},${item.col}`;
      if (key === newlyPlacedKey) {
        disc.classList.add('rev-anim-place');
      } else if (newlyFlippedKeys.has(key)) {
        disc.classList.add('rev-anim-flip');
      }
      if (state.lastMove && state.lastMove.row === item.row && state.lastMove.col === item.col) {
        disc.classList.add('is-last-move');
      }
    }
    return disc;
  },

  decorateActiveCell(cellEl: HTMLElement, row: number, col: number, ctx: ClientGameContext): void {
    const state = ctx.slot.publicState as ReversiPublicState;
    syncDiff(state);
    cellEl.classList.add('rev-cell');

    if (state.variant === 'corners2') {
      const isCorner = (row === 0 || row === 7) && (col === 0 || col === 7);
      if (isCorner) cellEl.classList.add('rev-corner-bonus');
    }

    if (
      ctx.isMyTurn &&
      !state.outcome &&
      state.legalMoves.some(([mr, mc]) => mr === row && mc === col)
    ) {
      cellEl.classList.add('rev-legal', `rev-legal-p${state.turn}`);
      cellEl.setAttribute('aria-label', `${row + 1},${col + 1}`);
    }
  },

  onBoardCellClick(row: number, col: number, ctx: ClientGameContext): void {
    if (!ctx.isMyTurn) return;
    const state = ctx.slot.publicState as ReversiPublicState;
    if (state.outcome) return;
    const isLegal = state.legalMoves.some(([mr, mc]) => mr === row && mc === col);
    if (!isLegal) return;
    ctx.sendAction({ type: 'place', row, col });
  },

  renderHud(ctx: ClientGameContext): HTMLElement {
    const state = ctx.slot.publicState as ReversiPublicState;
    const pill = document.createElement('span');
    pill.className = 'rev-score-pill';

    const d0 = document.createElement('span');
    d0.className = 'rev-hud-dot rev-p0';
    const txt = document.createElement('span');
    txt.className = 'rev-hud-nums';
    txt.textContent = `${state.counts[0]}:${state.counts[1]}`;
    const d1 = document.createElement('span');
    d1.className = 'rev-hud-dot rev-p1';

    pill.append(d0, txt, d1);
    return pill;
  },

  getStatusHint(): string | null {
    return null;
  }
};
