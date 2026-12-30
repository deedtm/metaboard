import type { BoardCellItem, GoPublicState } from '@metaboard/core';
import type { ClientGameContext, ClientGamePlugin } from './types.js';
import { UI, t } from '../i18n.js';
import { playUiTap } from '../feedback/sound.js';

let lastAnimatedKey: string | null = null;
let animCoord: { key: string; row: number; col: number } | null = null;

function createGoEmblem(size = 28): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'mb-game-emblem';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  wrap.innerHTML = `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <path d="M8 14h24M8 26h24M14 8v24M26 8v24" stroke="#626b82" stroke-width="2" stroke-linecap="round"/>
    <circle cx="14" cy="14" r="6.8" fill="#1f2436" stroke="#f3f0e8" stroke-width="1.6"/>
    <circle cx="26" cy="26" r="6.8" fill="#fffdf8" stroke="#269486" stroke-width="2"/>
  </svg>`;
  return wrap;
}

function syncPlaceAnimation(state: GoPublicState): void {
  if (!state.lastMove || state.lastMove.type !== 'place') {
    lastAnimatedKey = null;
    animCoord = null;
    return;
  }
  const key = `${state.lastTouchedSeq}:${state.lastMove.row},${state.lastMove.col}`;
  if (key !== lastAnimatedKey) {
    animCoord = { key, row: state.lastMove.row, col: state.lastMove.col };
    lastAnimatedKey = key;
    queueMicrotask(() => {
      if (animCoord?.key === key) animCoord = null;
    });
  }
}

export const goUiPlugin: ClientGamePlugin = {
  id: 'go',
  watermarkSvg:
    '<path d="M3 8h18M3 16h18M8 3v18M16 3v18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="8" r="4" stroke="none"/><circle cx="16" cy="16" r="4" fill="none" stroke="currentColor" stroke-width="2"/>',

  renderIcon(size = 28): HTMLElement {
    return createGoEmblem(size);
  },

  resetUiState(): void {
    lastAnimatedKey = null;
    animCoord = null;
  },

  renderBoardItem(
    item: BoardCellItem,
    isActive: boolean,
    isGhost: boolean,
    ctx?: ClientGameContext
  ): HTMLElement {
    const owner = (item.ownerSeat ?? 0) as 0 | 1;
    const stone = document.createElement('div');
    stone.className = `go-stone go-stone-p${owner}`;
    if (isGhost) stone.classList.add('mb-ghost-el');

    if (isActive && ctx) {
      const state = ctx.slot.publicState as GoPublicState;
      syncPlaceAnimation(state);
      if (
        state.lastMove?.type === 'place' &&
        state.lastMove.row === item.row &&
        state.lastMove.col === item.col
      ) {
        const dot = document.createElement('span');
        dot.className = 'go-last-dot';
        stone.appendChild(dot);
      }
      if (animCoord && animCoord.row === item.row && animCoord.col === item.col) {
        stone.classList.add('go-anim-place');
      }
    }
    return stone;
  },

  decorateActiveIntersection(
    nodeEl: HTMLElement,
    row: number,
    col: number,
    ctx: ClientGameContext
  ): void {
    const state = ctx.slot.publicState as GoPublicState;
    syncPlaceAnimation(state);

    const occupied = state.board[row]?.[col] !== null;
    const isKo = state.koPoint?.row === row && state.koPoint?.col === col;

    if (isKo) {
      nodeEl.classList.add('go-ko');
    }

    if (ctx.isMyTurn && !occupied && !isKo && !state.outcome) {
      nodeEl.classList.add('go-playable', `go-preview-p${state.turn}`);
      nodeEl.setAttribute('aria-label', `${row + 1},${col + 1}`);
    } else {
      nodeEl.setAttribute('disabled', 'true');
    }
  },

  onIntersectionClick(row: number, col: number, ctx: ClientGameContext): void {
    if (!ctx.isMyTurn) return;
    const state = ctx.slot.publicState as GoPublicState;
    if (state.outcome || state.board[row]?.[col] !== null) return;
    if (state.koPoint?.row === row && state.koPoint?.col === col) return;
    ctx.sendAction({ type: 'place', row, col });
  },

  renderHud(ctx: ClientGameContext): HTMLElement {
    const state = ctx.slot.publicState as GoPublicState;
    const wrap = document.createElement('div');
    wrap.className = 'go-toolbar';

    const capPill = document.createElement('span');
    capPill.className = 'go-cap-pill';
    const goal = state.captureGoal === 'atari5' ? '/5' : '';
    capPill.innerHTML = `<span class="go-dot p0"></span><span>${state.captures[0]}${goal}</span><span class="ck-hud-sep">:</span><span>${state.captures[1]}${goal}</span><span class="go-dot p1"></span>`;
    wrap.appendChild(capPill);

    if (!state.outcome) {
      const passBtn = document.createElement('button');
      passBtn.type = 'button';
      passBtn.className = 'mb-btn mb-btn-soft go-pass-btn';
      passBtn.textContent = t(UI.passBtn, ctx.lang);
      passBtn.disabled = !ctx.isMyTurn;
      passBtn.addEventListener('click', () => {
        playUiTap(ctx.soundEnabled);
        ctx.sendAction({ type: 'pass' });
      });
      wrap.appendChild(passBtn);
    }

    return wrap;
  },

  getStatusHint(ctx: ClientGameContext): string | null {
    const state = ctx.slot.publicState as GoPublicState;
    if (state.consecutivePasses === 1 && !state.outcome) {
      return ctx.lang === 'ru' ? 'Пас' : 'Pass';
    }
    return null;
  },

  getTurnDotStyle(seat: number): { bg: string; border?: string } {
    return seat === 0
      ? { bg: '#1a1f33', border: 'rgba(255, 255, 255, 0.48)' }
      : { bg: '#fffdf8', border: 'rgba(31, 36, 54, 0.45)' };
  }
};
