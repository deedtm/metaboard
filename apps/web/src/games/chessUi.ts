import type { BoardCellItem, ChessMove, ChessPieceType, ChessPublicState } from '@metaboard/core';
import type { ClientGameContext, ClientGamePlugin } from './types.js';
import { attachPointerDrag, shouldSuppressPostDragClick } from '../ui/drag.js';
import { UI, t } from '../i18n.js';
import wKUrl from '../assets/chess/cardinal/wK.svg';
import wQUrl from '../assets/chess/cardinal/wQ.svg';
import wRUrl from '../assets/chess/cardinal/wR.svg';
import wBUrl from '../assets/chess/cardinal/wB.svg';
import wNUrl from '../assets/chess/cardinal/wN.svg';
import wPUrl from '../assets/chess/cardinal/wP.svg';
import bKUrl from '../assets/chess/cardinal/bK.svg';
import bQUrl from '../assets/chess/cardinal/bQ.svg';
import bRUrl from '../assets/chess/cardinal/bR.svg';
import bBUrl from '../assets/chess/cardinal/bB.svg';
import bNUrl from '../assets/chess/cardinal/bN.svg';
import bPUrl from '../assets/chess/cardinal/bP.svg';

const PIECE_URLS: Record<0 | 1, Record<ChessPieceType, string>> = {
  0: { K: wKUrl, Q: wQUrl, R: wRUrl, B: wBUrl, N: wNUrl, P: wPUrl },
  1: { K: bKUrl, Q: bQUrl, R: bRUrl, B: bBUrl, N: bNUrl, P: bPUrl }
};

let selectedSquare: { row: number; col: number } | null = null;
let pendingPromotion: ChessMove | null = null;
let lastAnimatedMoveKey: string | null = null;
let animMove: {
  key: string;
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  captured: boolean;
} | null = null;

function createChessEmblem(size = 28): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'mb-game-emblem';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  const img = document.createElement('img');
  img.src = wNUrl;
  img.alt = '';
  img.draggable = false;
  img.width = size;
  img.height = size;
  img.style.width = `${size}px`;
  img.style.height = `${size}px`;
  img.style.objectFit = 'contain';
  img.style.display = 'block';
  wrap.appendChild(img);
  return wrap;
}

function createChessPieceSvg(type: ChessPieceType, owner: 0 | 1): string {
  return `<img class="ch-img ch-owner-${owner}" src="${PIECE_URLS[owner][type]}" alt="" draggable="false" />`;
}

function syncMoveAnimation(state: ChessPublicState): void {
  if (!state.lastMove) {
    lastAnimatedMoveKey = null;
    animMove = null;
    return;
  }
  const key = `${state.lastTouchedSeq}:${state.lastMove.fromRow},${state.lastMove.fromCol}->${state.lastMove.toRow},${state.lastMove.toCol}`;
  if (key !== lastAnimatedMoveKey) {
    animMove = {
      key,
      fromRow: state.lastMove.fromRow,
      fromCol: state.lastMove.fromCol,
      toRow: state.lastMove.toRow,
      toCol: state.lastMove.toCol,
      captured: state.lastMove.capture
    };
    lastAnimatedMoveKey = key;
    queueMicrotask(() => {
      if (animMove?.key === key) animMove = null;
    });
  }
}

function clearDragHighlights(): void {
  document.querySelectorAll('.ch-drag-target, .mb-drop-hover').forEach((el) => {
    el.classList.remove('ch-drag-target', 'mb-drop-hover');
  });
}

function executeMove(move: ChessMove, ctx: ClientGameContext): void {
  selectedSquare = null;
  if (move.promotionRequired) {
    pendingPromotion = move;
    ctx.rerender();
    return;
  }
  pendingPromotion = null;
  ctx.sendAction({
    type: 'move',
    fromRow: move.fromRow,
    fromCol: move.fromCol,
    toRow: move.toRow,
    toCol: move.toCol
  });
}

export const chessUiPlugin: ClientGamePlugin = {
  id: 'chess',
  watermarkSvg:
    '<g transform="scale(0.48)"><path fill="currentColor" stroke="none" d="M-443.92-332.95c2.1-1.2 3.32-1.18 5.46-2.2.23 7.43-9.9 7.46-8.08 15.36h26.4s3.1-32.27-16.78-33.62c0 0-1.91-3.6-3.93-3.25 0 0-1.06.84-.45 3.2l-2.3.75s-3.22-2.07-4.13-1.27c-.86.37 1.1 3.28 1.88 3.99-.8 1.14-8.55 12.1-8.96 15.68-.27 2.28 2.02 3.52 3.71 4.12.97.34 1.74.47 1.74.47 1.42-.25 3.34-2.03 5.44-3.23z" transform="matrix(1.0008 0 0 1.0001 462.75 363.26)"/></g>',

  renderIcon(size = 28): HTMLElement {
    return createChessEmblem(size);
  },

  resetUiState(): void {
    selectedSquare = null;
    pendingPromotion = null;
    lastAnimatedMoveKey = null;
    animMove = null;
  },

  renderBoardItem(
    item: BoardCellItem,
    isActive: boolean,
    isGhost: boolean,
    ctx?: ClientGameContext
  ): HTMLElement {
    const owner = (item.ownerSeat ?? 0) as 0 | 1;
    const type = (item.kind as ChessPieceType) || 'P';
    const el = document.createElement('div');
    el.className = `ch-piece ch-p${owner}`;
    if (isGhost) el.classList.add('mb-ghost-el');
    el.innerHTML = createChessPieceSvg(type, owner);

    if (isActive && ctx) {
      const state = ctx.slot.publicState as ChessPublicState;
      syncMoveAnimation(state);
      if (animMove && item.row === animMove.toRow && item.col === animMove.toCol) {
        const sign = ctx.boardFlipped ? -1 : 1;
        const dx = (animMove.fromCol - animMove.toCol) * 125 * sign;
        const dy = (animMove.fromRow - animMove.toRow) * 125 * sign;
        el.style.setProperty('--from-x', `${dx}%`);
        el.style.setProperty('--from-y', `${dy}%`);
        el.classList.add('ch-anim-slide');
      }
      if (type === 'K' && state.inCheckSeat === owner) {
        el.classList.add('ch-king-check');
      }
    }
    return el;
  },

  decorateActiveCell(cellEl: HTMLElement, row: number, col: number, ctx: ClientGameContext): void {
    const state = ctx.slot.publicState as ChessPublicState;
    syncMoveAnimation(state);

    if (
      state.lastMove &&
      ((state.lastMove.fromRow === row && state.lastMove.fromCol === col) ||
        (state.lastMove.toRow === row && state.lastMove.toCol === col))
    ) {
      cellEl.classList.add('ch-last-move');
    }

    if (animMove?.captured && animMove.toRow === row && animMove.toCol === col) {
      const burst = document.createElement('span');
      burst.className = 'ch-capture-burst';
      cellEl.appendChild(burst);
    }

    const piece = state.board[row]?.[col];
    if (piece && piece.type === 'K' && state.inCheckSeat === piece.owner) {
      cellEl.classList.add('ch-in-check');
    }

    if (selectedSquare && selectedSquare.row === row && selectedSquare.col === col && ctx.isMyTurn) {
      cellEl.classList.add('ch-selected');
    }

    if (!ctx.isMyTurn) return;

    if (selectedSquare) {
      const match = state.legalMoves.find(
        (m) =>
          m.fromRow === selectedSquare!.row &&
          m.fromCol === selectedSquare!.col &&
          m.toRow === row &&
          m.toCol === col
      );
      if (match) {
        cellEl.classList.add(match.capture ? 'ch-target-capture' : 'ch-target');
        const dot = document.createElement('span');
        dot.className = 'mb-move-dot';
        cellEl.appendChild(dot);
      }
    }

    if (piece && piece.owner === state.turn) {
      const movesFrom = state.legalMoves.filter((m) => m.fromRow === row && m.fromCol === col);
      if (movesFrom.length > 0) {
        cellEl.classList.add('ch-draggable');
        const targetKeys = new Set(movesFrom.map((m) => `${m.toRow},${m.toCol}`));
        attachPointerDrag(cellEl, {
          createGhost: () => {
            const g = document.createElement('div');
            g.className = `ch-piece ch-p${piece.owner}`;
            g.innerHTML = createChessPieceSvg(piece.type, piece.owner);
            return g;
          },
          onStart: () => {
            selectedSquare = { row, col };
            const board = cellEl.closest('.mb-board');
            if (!board) return;
            for (const m of movesFrom) {
              const tCell = board.querySelector<HTMLElement>(
                `.mb-cell[data-row="${m.toRow}"][data-col="${m.toCol}"]`
              );
              tCell?.classList.add('ch-drag-target');
            }
          },
          onMove: (x, y) => {
            document.querySelectorAll('.mb-drop-hover').forEach((el) => el.classList.remove('mb-drop-hover'));
            const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('.mb-cell');
            if (hit && targetKeys.has(`${hit.dataset.row},${hit.dataset.col}`)) {
              hit.classList.add('mb-drop-hover');
            }
          },
          onDrop: (x, y) => {
            clearDragHighlights();
            const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('.mb-cell');
            if (hit) {
              const tr = Number(hit.dataset.row);
              const tc = Number(hit.dataset.col);
              const found = movesFrom.find((m) => m.toRow === tr && m.toCol === tc);
              if (found) {
                executeMove(found, ctx);
                return;
              }
            }
            ctx.rerender();
          },
          onCancel: () => {
            clearDragHighlights();
          }
        });
      }
    }
  },

  onBoardCellClick(row: number, col: number, ctx: ClientGameContext): void {
    if (shouldSuppressPostDragClick() || !ctx.isMyTurn || pendingPromotion) return;
    const state = ctx.slot.publicState as ChessPublicState;

    if (selectedSquare) {
      const targetMove = state.legalMoves.find(
        (m) =>
          m.fromRow === selectedSquare!.row &&
          m.fromCol === selectedSquare!.col &&
          m.toRow === row &&
          m.toCol === col
      );
      if (targetMove) {
        executeMove(targetMove, ctx);
        return;
      }
    }

    const piece = state.board[row]?.[col];
    if (piece && piece.owner === state.turn) {
      const hasMove = state.legalMoves.some((m) => m.fromRow === row && m.fromCol === col);
      if (hasMove) {
        selectedSquare =
          selectedSquare && selectedSquare.row === row && selectedSquare.col === col
            ? null
            : { row, col };
        ctx.rerender();
      }
      return;
    }

    if (selectedSquare) {
      selectedSquare = null;
      ctx.rerender();
    }
  },

  renderOverlay(ctx: ClientGameContext): HTMLElement | null {
    if (!pendingPromotion) return null;
    const state = ctx.slot.publicState as ChessPublicState;
    if (!ctx.isMyTurn || state.outcome) {
      pendingPromotion = null;
      return null;
    }

    const overlay = document.createElement('div');
    overlay.className = 'ch-promo-overlay';

    const onKey = (ev: KeyboardEvent) => {
      if (!overlay.isConnected) {
        window.removeEventListener('keydown', onKey, { capture: true });
        return;
      }
      if (ev.key === 'Escape') {
        ev.stopImmediatePropagation();
        ev.preventDefault();
        dismiss();
      }
    };
    const dismiss = () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      pendingPromotion = null;
      ctx.rerender();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) dismiss();
    });

    const card = document.createElement('div');
    card.className = 'ch-promo-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const title = document.createElement('div');
    title.className = 'ch-promo-title';
    title.textContent = t(UI.promoteTitle, ctx.lang);

    const row = document.createElement('div');
    row.className = 'ch-promo-row';
    const opts: ('Q' | 'R' | 'B' | 'N')[] = ['Q', 'R', 'B', 'N'];
    for (const pType of opts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ch-promo-btn';
      btn.setAttribute('aria-label', pType);
      btn.innerHTML = createChessPieceSvg(pType, state.turn);
      btn.addEventListener('click', () => {
        window.removeEventListener('keydown', onKey, { capture: true });
        const mv = pendingPromotion!;
        pendingPromotion = null;
        ctx.sendAction({
          type: 'move',
          fromRow: mv.fromRow,
          fromCol: mv.fromCol,
          toRow: mv.toRow,
          toCol: mv.toCol,
          promotion: pType
        });
      });
      row.appendChild(btn);
    }

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'mb-btn mb-btn-soft ch-promo-cancel';
    cancelBtn.textContent = t(UI.cancel, ctx.lang);
    cancelBtn.addEventListener('click', dismiss);

    card.append(title, row, cancelBtn);
    overlay.appendChild(card);
    return overlay;
  },

  renderHud(ctx: ClientGameContext): HTMLElement {
    const state = ctx.slot.publicState as ChessPublicState;
    let wCount = 0;
    let bCount = 0;
    for (const r of state.board) {
      for (const p of r) {
        if (p?.owner === 0) wCount += 1;
        else if (p?.owner === 1) bCount += 1;
      }
    }
    const pill = document.createElement('div');
    pill.className = 'ch-hud-pill';
    pill.innerHTML = `<span class="ch-hud-dot p0"></span><span>${wCount}</span><span class="ck-hud-sep">:</span><span>${bCount}</span><span class="ch-hud-dot p1"></span>`;
    return pill;
  },

  getStatusHint(ctx: ClientGameContext): string | null {
    const state = ctx.slot.publicState as ChessPublicState;
    if (state.outcome || ctx.slot.finished) return null;
    if (state.inCheckSeat !== null) {
      return ctx.lang === 'ru' ? 'Шах!' : 'Check!';
    }
    return null;
  },

  getTurnDotStyle(seat: number): { bg: string; border?: string } {
    return seat === 0
      ? { bg: '#fcfcf8', border: '#222532' }
      : { bg: '#222532', border: '#d4d6de' };
  }
};
