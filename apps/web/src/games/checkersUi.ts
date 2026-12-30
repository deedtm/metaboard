import type { BoardCellItem, CheckersPublicState } from '@metaboard/core';
import type { ClientGameContext, ClientGamePlugin } from './types.js';
import { attachPointerDrag, shouldSuppressPostDragClick } from '../ui/drag.js';

let selectedSquare: { row: number; col: number } | null = null;
let lastAnimatedMoveKey: string | null = null;
let animMove: {
  key: string;
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  captured: boolean;
  promoted: boolean;
} | null = null;
let prevCapturedTotal = 0;
let prevKings = new Set<string>();

function createCheckersEmblem(size = 28): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'mb-game-emblem';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  wrap.innerHTML = `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <circle cx="25" cy="17" r="11" fill="#269486" stroke="#e0f2fe" stroke-width="2.5"/>
    <circle cx="15" cy="23" r="11.5" fill="#df5f43" stroke="#fff5f1" stroke-width="2.5"/>
    <path d="M10.5 25.5L9.5 19.5l3.2 2.4L15 18l2.3 3.9 3.2-2.4-1 6h-9z" fill="#ffe58f"/>
  </svg>`;
  return wrap;
}

function syncMoveAnimation(state: CheckersPublicState): void {
  const curKings = new Set<string>();
  for (let r = 0; r < state.board.length; r += 1) {
    for (let c = 0; c < state.board[r].length; c += 1) {
      if (state.board[r][c]?.king) curKings.add(`${r},${c}`);
    }
  }
  if (!state.lastMove) {
    lastAnimatedMoveKey = null;
    animMove = null;
    prevCapturedTotal = state.capturedCounts[0] + state.capturedCounts[1];
    prevKings = curKings;
    return;
  }
  const key = `${state.lastMove.fromRow},${state.lastMove.fromCol}->${state.lastMove.toRow},${state.lastMove.toCol}:${state.capturedCounts[0] + state.capturedCounts[1]}`;
  if (key !== lastAnimatedMoveKey) {
    const capTotal = state.capturedCounts[0] + state.capturedCounts[1];
    const landed = state.board[state.lastMove.toRow]?.[state.lastMove.toCol];
    const wasKing = prevKings.has(`${state.lastMove.fromRow},${state.lastMove.fromCol}`);
    animMove = {
      key,
      fromRow: state.lastMove.fromRow,
      fromCol: state.lastMove.fromCol,
      toRow: state.lastMove.toRow,
      toCol: state.lastMove.toCol,
      captured: capTotal > prevCapturedTotal,
      promoted: Boolean(landed?.king) && !wasKing
    };
    prevCapturedTotal = capTotal;
    lastAnimatedMoveKey = key;
    prevKings = curKings;
    queueMicrotask(() => {
      if (animMove?.key === key) animMove = null;
    });
  } else {
    prevKings = curKings;
  }
}

function createCheckerElement(
  item: BoardCellItem,
  isActive: boolean,
  isGhost: boolean,
  ctx?: ClientGameContext
): HTMLElement {
  const el = document.createElement('div');
  el.className = `ck-piece ck-p${item.ownerSeat ?? 0} ${item.kind === 'king' ? 'ck-king' : ''}`;
  if (isGhost) el.classList.add('mb-ghost-el');
  if (item.kind === 'king') {
    const crown = document.createElement('span');
    crown.className = 'ck-crown';
    crown.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M4 17.5L3 7l5 4.2L12 5l4 6.2L21 7l-1 10.5H4z" fill="#fff4c2" stroke="#92400e" stroke-width="1.4" stroke-linejoin="round"/>
    </svg>`;
    el.appendChild(crown);
  }

  if (isActive && ctx) {
    const state = ctx.slot.publicState as CheckersPublicState;
    syncMoveAnimation(state);
    if (animMove && item.row === animMove.toRow && item.col === animMove.toCol) {
      const sign = ctx.boardFlipped ? -1 : 1;
      const dx = (animMove.fromCol - animMove.toCol) * 125 * sign;
      const dy = (animMove.fromRow - animMove.toRow) * 125 * sign;
      el.style.setProperty('--from-x', `${dx}%`);
      el.style.setProperty('--from-y', `${dy}%`);
      el.classList.add('ck-anim-slide');
      if (animMove.promoted) el.classList.add('ck-king-pop');
    }
  }
  return el;
}

export const checkersUiPlugin: ClientGamePlugin = {
  id: 'checkers',
  watermarkSvg:
    '<circle cx="10" cy="14" r="6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="14" cy="10" r="6" fill="currentColor" stroke="none"/><path d="M11 11.5l1.2-2.2 1.8 1.5 1.8-1.5 1.2 2.2z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>',

  renderIcon(size = 28): HTMLElement {
    return createCheckersEmblem(size);
  },

  resetUiState(): void {
    selectedSquare = null;
    lastAnimatedMoveKey = null;
    animMove = null;
    prevCapturedTotal = 0;
    prevKings = new Set();
  },

  renderBoardItem(
    item: BoardCellItem,
    isActive: boolean,
    isGhost: boolean,
    ctx?: ClientGameContext
  ): HTMLElement {
    return createCheckerElement(item, isActive, isGhost, ctx);
  },

  decorateActiveCell(cellEl: HTMLElement, row: number, col: number, ctx: ClientGameContext): void {
    const state = ctx.slot.publicState as CheckersPublicState;
    syncMoveAnimation(state);

    if (
      state.lastMove &&
      ((state.lastMove.fromRow === row && state.lastMove.fromCol === col) ||
        (state.lastMove.toRow === row && state.lastMove.toCol === col))
    ) {
      cellEl.classList.add('ck-last-move');
    }

    if (animMove?.captured && animMove.toRow === row && animMove.toCol === col) {
      const burst = document.createElement('span');
      burst.className = 'ck-capture-burst';
      cellEl.appendChild(burst);
    }

    const activeSel = state.mustContinueFrom ?? selectedSquare;
    if (activeSel && activeSel.row === row && activeSel.col === col && ctx.isMyTurn) {
      cellEl.classList.add('ck-selected');
    }

    if (ctx.isMyTurn) {
      if (state.hasMandatoryCapture) {
        const mustPiece = state.legalMoves.some((m) => m.fromRow === row && m.fromCol === col);
        if (mustPiece) cellEl.classList.add('ck-must-capture');
      }

      if (activeSel) {
        const matching = state.legalMoves.filter(
          (m) =>
            m.fromRow === activeSel.row &&
            m.fromCol === activeSel.col &&
            m.toRow === row &&
            m.toCol === col
        );
        if (matching.length > 0) {
          cellEl.classList.add(matching[0].capturedRow !== undefined ? 'ck-target-capture' : 'ck-target');
          const dot = document.createElement('span');
          dot.className = 'mb-move-dot';
          cellEl.appendChild(dot);
        }
      }

      // Attach pointer drag-and-drop on movable checkers
      const piece = state.board[row]?.[col];
      const movesFrom =
        piece && piece.owner === state.turn && (!state.mustContinueFrom || (state.mustContinueFrom.row === row && state.mustContinueFrom.col === col))
          ? state.legalMoves.filter((m) => m.fromRow === row && m.fromCol === col)
          : [];
      if (piece && movesFrom.length > 0) {
        cellEl.classList.add('ck-draggable');
        const targetKeys = new Set(movesFrom.map((m) => `${m.toRow},${m.toCol}`));
        attachPointerDrag(cellEl, {
          createGhost: () => {
            const g = document.createElement('div');
            g.className = `ck-piece ck-p${piece.owner} ${piece.king ? 'ck-king' : ''}`;
            if (piece.king) {
              g.innerHTML = `<span class="ck-crown"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 17.5L3 7l5 4.2L12 5l4 6.2L21 7l-1 10.5H4z" fill="#fff4c2" stroke="#92400e" stroke-width="1.4" stroke-linejoin="round"/></svg></span>`;
            }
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
              tCell?.classList.add(m.capturedRow !== undefined ? 'ck-drag-target-cap' : 'ck-drag-target');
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
            document.querySelectorAll('.ck-drag-target, .ck-drag-target-cap, .mb-drop-hover').forEach((el) => {
              el.classList.remove('ck-drag-target', 'ck-drag-target-cap', 'mb-drop-hover');
            });
            const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('.mb-cell');
            if (hit) {
              const tr = Number(hit.dataset.row);
              const tc = Number(hit.dataset.col);
              const targetMove = movesFrom.find((m) => m.toRow === tr && m.toCol === tc);
              if (targetMove) {
                selectedSquare = null;
                ctx.sendAction({
                  type: 'move',
                  fromRow: targetMove.fromRow,
                  fromCol: targetMove.fromCol,
                  toRow: targetMove.toRow,
                  toCol: targetMove.toCol
                });
                return;
              }
            }
            ctx.rerender();
          },
          onCancel: () => {
            document.querySelectorAll('.ck-drag-target, .ck-drag-target-cap, .mb-drop-hover').forEach((el) => {
              el.classList.remove('ck-drag-target', 'ck-drag-target-cap', 'mb-drop-hover');
            });
          }
        });
      }
    }
  },

  onBoardCellClick(row: number, col: number, ctx: ClientGameContext): void {
    if (shouldSuppressPostDragClick() || !ctx.isMyTurn) return;
    const state = ctx.slot.publicState as CheckersPublicState;
    const activeSel = state.mustContinueFrom ?? selectedSquare;

    if (activeSel) {
      const targetMove = state.legalMoves.find(
        (m) =>
          m.fromRow === activeSel.row &&
          m.fromCol === activeSel.col &&
          m.toRow === row &&
          m.toCol === col
      );
      if (targetMove) {
        selectedSquare = null;
        ctx.sendAction({
          type: 'move',
          fromRow: targetMove.fromRow,
          fromCol: targetMove.fromCol,
          toRow: targetMove.toRow,
          toCol: targetMove.toCol
        });
        return;
      }
    }

    if (state.mustContinueFrom) {
      return;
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

  renderHud(ctx: ClientGameContext): HTMLElement {
    const state = ctx.slot.publicState as CheckersPublicState;
    let p0 = 0;
    let p1 = 0;
    for (const row of state.board) {
      for (const cell of row) {
        if (cell?.owner === 0) p0 += 1;
        else if (cell?.owner === 1) p1 += 1;
      }
    }
    const pill = document.createElement('div');
    pill.className = 'ck-hud-pill';
    pill.innerHTML = `<span class="ck-hud-dot p0"></span><span>${p0}</span><span class="ck-hud-sep">:</span><span>${p1}</span><span class="ck-hud-dot p1"></span>`;
    return pill;
  },

  getStatusHint(ctx: ClientGameContext): string | null {
    const state = ctx.slot.publicState as CheckersPublicState;
    if (state.mustContinueFrom) {
      return ctx.lang === 'ru' ? 'Бей ещё' : 'Jump again';
    }
    if (state.hasMandatoryCapture) {
      return ctx.lang === 'ru' ? 'Нужно бить' : 'Must jump';
    }
    return null;
  }
};
