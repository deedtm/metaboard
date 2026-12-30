import type { BoardCellItem, MinesweeperPublicState } from '@metaboard/core';
import type { ClientGameContext, ClientGamePlugin } from './types.js';
import { createIcon } from '../ui/icons.js';
import { UI, t } from '../i18n.js';
import { playUiToggle } from '../feedback/sound.js';

let flagMode = false;
let prevRevealed = new Set<string>();
let prevFlagged = new Set<string>();
let newlyRevealed = new Set<string>();
let newlyFlagged = new Set<string>();
let lastTrackedSeq = -1;
let lastTrackedSeat: number | 'spectator' | null = null;

function createMinesEmblem(size = 28): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'mb-game-emblem';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  wrap.innerHTML = `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <path d="M20 5v6M20 29v6M5 20h6M29 20h6M9.4 9.4l4.2 4.2M26.4 26.4l4.2 4.2M30.6 9.4l-4.2 4.2M13.6 26.4l-4.2 4.2" stroke="#269486" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="20" cy="20" r="10.5" fill="var(--ms-emblem-body, #273156)" stroke="var(--ms-emblem-ring, transparent)" stroke-width="1.4"/>
    <circle cx="16.5" cy="16.5" r="3.2" fill="#9bf0e4"/>
    <path d="M26 7l7 4-7 4V7z" fill="#df5f43"/>
  </svg>`;
  return wrap;
}

function createMineSvg(): string {
  return `<svg viewBox="0 0 32 32" width="76%" height="76%" aria-hidden="true">
    <path d="M16 4v5M16 23v5M4 16h5M23 16h5M7.5 7.5l3.5 3.5M21 21l3.5 3.5M24.5 7.5L21 11M11 21l-3.5 3.5" stroke="var(--ms-mine-ink)" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="16" cy="16" r="8" fill="var(--ms-mine-ink)"/>
    <circle cx="13.2" cy="13.2" r="2.4" fill="var(--ms-mine-shine)"/>
  </svg>`;
}

function createFlagSvg(): string {
  return `<svg viewBox="0 0 28 28" width="68%" height="68%" aria-hidden="true">
    <path d="M8 24V5" stroke="var(--ms-flag-pole)" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M8 5.5l13 4.8L8 15.2V5.5z" fill="var(--accent)" stroke="var(--ms-flag-edge)" stroke-width="1.2" stroke-linejoin="round"/>
  </svg>`;
}

function syncDiff(
  state: MinesweeperPublicState,
  seq: number,
  viewerSeat: number | 'spectator'
): void {
  if (seq === lastTrackedSeq && viewerSeat === lastTrackedSeat) return;
  const seatChanged = lastTrackedSeat !== null && viewerSeat !== lastTrackedSeat;
  const curRev = new Set<string>();
  const curFlag = new Set<string>();
  newlyRevealed = new Set<string>();
  newlyFlagged = new Set<string>();

  for (let r = 0; r < state.rows; r += 1) {
    for (let c = 0; c < state.cols; c += 1) {
      const cell = state.board[r][c];
      const key = `${r},${c}`;
      if (cell.revealed) {
        curRev.add(key);
        if (!seatChanged && lastTrackedSeq >= 0 && !prevRevealed.has(key)) {
          newlyRevealed.add(key);
        }
      }
      if (cell.flaggedBy !== null && !cell.revealed) {
        curFlag.add(key);
        if (!seatChanged && lastTrackedSeq >= 0 && !prevFlagged.has(key)) {
          newlyFlagged.add(key);
        }
      }
    }
  }
  prevRevealed = curRev;
  prevFlagged = curFlag;
  lastTrackedSeq = seq;
  lastTrackedSeat = viewerSeat;
  if (newlyRevealed.size > 0 || newlyFlagged.size > 0) {
    queueMicrotask(() => {
      if (lastTrackedSeq === seq && lastTrackedSeat === viewerSeat) {
        newlyRevealed = new Set();
        newlyFlagged = new Set();
      }
    });
  }
}

function createMinesItem(item: BoardCellItem, isGhost: boolean, isNewFlag: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = `ms-item ms-${item.kind} ${item.variant ?? ''}`;
  if (isGhost) el.classList.add('mb-ghost-el');
  if (isNewFlag) el.classList.add('ms-anim-flag');
  if (item.kind === 'mine') {
    el.innerHTML = createMineSvg();
  } else if (item.kind === 'flag') {
    el.innerHTML = createFlagSvg();
  } else {
    el.textContent = item.label ?? '';
  }
  return el;
}

export const minesweeperUiPlugin: ClientGamePlugin = {
  id: 'minesweeper',
  watermarkSvg:
    '<path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="5.5" stroke="none"/>',

  renderIcon(size = 28): HTMLElement {
    return createMinesEmblem(size);
  },

  resetUiState(): void {
    flagMode = false;
    prevRevealed = new Set();
    prevFlagged = new Set();
    newlyRevealed = new Set();
    newlyFlagged = new Set();
    lastTrackedSeq = -1;
    lastTrackedSeat = null;
  },

  renderBoardItem(
    item: BoardCellItem,
    isActive: boolean,
    isGhost: boolean,
    ctx?: ClientGameContext
  ): HTMLElement {
    if (isActive && ctx) {
      const state = ctx.slot.publicState as MinesweeperPublicState;
      syncDiff(state, ctx.slot.lastTouchedSeq, ctx.yourSeat);
    }
    const isNewFlag = isActive && item.kind === 'flag' && newlyFlagged.has(`${item.row},${item.col}`);
    return createMinesItem(item, isGhost, isNewFlag);
  },

  decorateActiveCell(cellEl: HTMLElement, row: number, col: number, ctx: ClientGameContext): void {
    const state = ctx.slot.publicState as MinesweeperPublicState;
    syncDiff(state, ctx.slot.lastTouchedSeq, ctx.yourSeat);
    const cell = state.board[row]?.[col];
    if (!cell) return;

    const key = `${row},${col}`;
    if (cell.revealed) {
      cellEl.classList.add('ms-open');
      if (newlyRevealed.has(key)) {
        const origin = state.lastRevealed;
        const dist = origin
          ? Math.max(Math.abs(row - origin.row), Math.abs(col - origin.col))
          : 0;
        cellEl.style.setProperty('--reveal-delay', `${Math.min(260, dist * 28)}ms`);
        cellEl.classList.add('ms-anim-reveal');
      }
      if (cell.exploded) {
        cellEl.classList.add('ms-exploded');
        if (newlyRevealed.has(key)) {
          cellEl.classList.add('ms-anim-boom');
        }
      }
    } else {
      cellEl.classList.add('ms-closed');
      if (cell.flaggedBy !== null) cellEl.classList.add('ms-flagged');
    }

    if (state.lastRevealed && state.lastRevealed.row === row && state.lastRevealed.col === col) {
      cellEl.classList.add('ms-last');
    }
  },

  onBoardCellClick(row: number, col: number, ctx: ClientGameContext): void {
    if (!ctx.isMyTurn) return;
    const state = ctx.slot.publicState as MinesweeperPublicState;
    const cell = state.board[row]?.[col];
    if (!cell || cell.revealed) return;

    if (flagMode) {
      ctx.sendAction({ type: 'flag', row, col });
    } else if (cell.flaggedBy === null) {
      ctx.sendAction({ type: 'reveal', row, col });
    }
  },

  onBoardCellRightClick(row: number, col: number, ctx: ClientGameContext): void {
    if (!ctx.isMyTurn) return;
    const state = ctx.slot.publicState as MinesweeperPublicState;
    const cell = state.board[row]?.[col];
    if (!cell || cell.revealed) return;
    ctx.sendAction({ type: 'flag', row, col });
  },

  renderHud(ctx: ClientGameContext): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'ms-toolbar';

    const state = ctx.slot.publicState as MinesweeperPublicState;
    const isMulti = state.lives.length > 2;
    const focusSeat = typeof ctx.yourSeat === 'number' ? ctx.yourSeat : state.turn;
    if (state.mode === 'lives3') {
      const lifePill = document.createElement('span');
      lifePill.className = 'ms-count-pill ms-mode-pill';
      lifePill.appendChild(createIcon('heart', 13));
      const lTxt = document.createElement('span');
      if (isMulti) {
        const alive = state.lives.filter((l) => l > 0).length;
        lTxt.textContent = `${state.lives[focusSeat] ?? 0} · ${alive}/${state.lives.length}`;
      } else {
        lTxt.textContent = `${state.lives[0]}:${state.lives[1]}`;
      }
      lifePill.appendChild(lTxt);
      wrap.appendChild(lifePill);
    } else if (state.mode === 'mineHunt') {
      const huntPill = document.createElement('span');
      huntPill.className = 'ms-count-pill ms-mode-pill';
      huntPill.appendChild(createIcon('mine', 13));
      const hTxt = document.createElement('span');
      if (isMulti) {
        const foundSum = state.minesFound.reduce((a, b) => a + b, 0);
        const rem = Math.max(0, state.mineCount - foundSum);
        hTxt.textContent = `${state.minesFound[focusSeat] ?? 0} · ${rem}`;
      } else {
        hTxt.textContent = `${state.minesFound[0]}:${state.minesFound[1]}/${Math.floor(state.mineCount / 2) + 1}`;
      }
      huntPill.appendChild(hTxt);
      wrap.appendChild(huntPill);
    }

    const countPill = document.createElement('span');
    countPill.className = 'ms-count-pill';
    countPill.appendChild(createIcon('flag', 13));
    const countTxt = document.createElement('span');
    countTxt.textContent = `${state.flagsCount}/${state.mineCount}`;
    countPill.appendChild(countTxt);
    wrap.appendChild(countPill);

    const seg = document.createElement('div');
    seg.className = 'mb-segmented-inline';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = `mb-seg-btn ${!flagMode ? 'active' : ''}`;
    openBtn.setAttribute('aria-pressed', String(!flagMode));
    openBtn.appendChild(createIcon('shovel', 14));
    const openLbl = document.createElement('span');
    openLbl.textContent = t(UI.openMode, ctx.lang);
    openBtn.appendChild(openLbl);
    openBtn.addEventListener('click', () => {
      if (!flagMode) return;
      flagMode = false;
      playUiToggle(ctx.soundEnabled, false);
      ctx.rerender();
    });

    const flagBtn = document.createElement('button');
    flagBtn.type = 'button';
    flagBtn.className = `mb-seg-btn ${flagMode ? 'active' : ''}`;
    flagBtn.setAttribute('aria-pressed', String(flagMode));
    flagBtn.appendChild(createIcon('flag', 14));
    const flagLbl = document.createElement('span');
    flagLbl.textContent = t(UI.flagMode, ctx.lang);
    flagBtn.appendChild(flagLbl);
    flagBtn.addEventListener('click', () => {
      if (flagMode) return;
      flagMode = true;
      playUiToggle(ctx.soundEnabled, true);
      ctx.rerender();
    });

    seg.append(openBtn, flagBtn);
    wrap.appendChild(seg);
    return wrap;
  },

  getStatusHint(): string | null {
    return null;
  }
};
