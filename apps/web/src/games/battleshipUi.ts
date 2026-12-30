import type { BattleshipPublicState, BoardCellItem } from '@metaboard/core';
import type { ClientGameContext, ClientGamePlugin } from './types.js';
import { attachPointerDrag, shouldSuppressPostDragClick } from '../ui/drag.js';
import { createIcon } from '../ui/icons.js';
import { UI, t } from '../i18n.js';
import { playUiTap, playUiToggle } from '../feedback/sound.js';

interface SelectedShipState {
  id: number;
  grabOffset: number;
  pivotRow: number;
  pivotCol: number;
}

let lastAnimKey: string | null = null;
let animShot: { key: string; row: number; col: number; result: 'miss' | 'hit' | 'sink' } | null = null;
let mobileTab: 'attack' | 'own' = 'attack';
let selectedShip: SelectedShipState | null = null;
let lastViewerSeat: number | 'spectator' | null = null;
let lastPhase: string | null = null;

function canPlaceLocal(
  board: NonNullable<BattleshipPublicState['ownBoard']>,
  rows: number,
  cols: number,
  cells: [number, number][],
  ignoreShipId: number
): boolean {
  for (const [r, c] of cells) {
    if (r < 0 || c < 0 || r >= rows || c >= cols) return false;
    for (let nr = r - 1; nr <= r + 1; nr += 1) {
      for (let nc = c - 1; nc <= c + 1; nc += 1) {
        if (nr >= 0 && nc >= 0 && nr < rows && nc < cols) {
          const nb = board[nr][nc];
          if (nb.hasShip && nb.shipId !== ignoreShipId) return false;
        }
      }
    }
  }
  return true;
}

function clearShipDropPreview(): void {
  document.querySelectorAll('.bs-drop-valid, .bs-drop-invalid').forEach((el) => {
    el.classList.remove('bs-drop-valid', 'bs-drop-invalid');
  });
}

function cellCoordsAtPoint(clientX: number, clientY: number): { row: number; col: number } | null {
  const els = document.elementsFromPoint(clientX, clientY);
  for (const el of els) {
    const cell = (el as HTMLElement).closest?.('.bs-cell[data-row][data-col]') as HTMLElement | null;
    if (!cell) continue;
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    if (Number.isInteger(row) && Number.isInteger(col)) {
      return { row, col };
    }
  }
  return null;
}

function syncUiContext(state: BattleshipPublicState, viewerSeat: number | 'spectator'): void {
  if (lastViewerSeat !== viewerSeat || lastPhase !== state.phase) {
    lastViewerSeat = viewerSeat;
    lastPhase = state.phase;
    selectedShip = null;
    if (state.phase === 'setup' || !state.ownBoard) {
      mobileTab = 'attack';
    }
  }
  if (state.phase === 'setup' && state.ownShips?.length) {
    const existing = selectedShip ? state.ownShips.find((s) => s.id === selectedShip!.id) : undefined;
    if (!existing) {
      const firstMulti = state.ownShips.find((s) => s.cells.length > 1) ?? state.ownShips[0];
      const midIdx = Math.floor((firstMulti.cells.length - 1) / 2);
      const [pr, pc] = firstMulti.cells[midIdx];
      selectedShip = { id: firstMulti.id, grabOffset: midIdx, pivotRow: pr, pivotCol: pc };
    } else {
      const stillOnShip = existing.cells.findIndex(
        ([r, c]) => r === selectedShip!.pivotRow && c === selectedShip!.pivotCol
      );
      if (stillOnShip >= 0) {
        selectedShip = { ...selectedShip!, grabOffset: stillOnShip };
      } else {
        const clamped = Math.min(selectedShip!.grabOffset, existing.cells.length - 1);
        const [pr, pc] = existing.cells[clamped];
        selectedShip = { id: existing.id, grabOffset: clamped, pivotRow: pr, pivotCol: pc };
      }
    }
  }
}

function isOwnBoardOnMain(state: BattleshipPublicState): boolean {
  if (state.mode !== 'duel' || !state.ownBoard) return false;
  if (state.phase === 'setup') return true;
  if (mobileTab !== 'own') return false;
  return typeof window === 'undefined' || window.innerWidth < 1120;
}

function createBattleshipEmblem(size = 28): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'mb-game-emblem';
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  wrap.innerHTML = `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <rect x="3" y="3" width="34" height="34" rx="10" fill="#269486"/>
    <circle cx="20" cy="20" r="11" fill="none" stroke="#d7fff9" stroke-width="2.2"/>
    <path d="M20 6v6M20 28v6M6 20h6M28 20h6" stroke="#d7fff9" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="20" cy="20" r="3.6" fill="#df5f43" stroke="#fff7f3" stroke-width="1.4"/>
  </svg>`;
  return wrap;
}

function syncShotAnim(state: BattleshipPublicState, viewerSeat: number): void {
  if (
    state.phase !== 'battle' ||
    !state.lastShot ||
    (state.mode !== 'arena' && state.lastShot.seat !== viewerSeat)
  ) {
    lastAnimKey = null;
    animShot = null;
    return;
  }
  const key = `${state.lastShot.row},${state.lastShot.col}:${state.lastShot.seat}:${state.scores.join(',')}:${state.lastShot.result}`;
  if (key !== lastAnimKey) {
    lastAnimKey = key;
    animShot = { key, row: state.lastShot.row, col: state.lastShot.col, result: state.lastShot.result };
    queueMicrotask(() => {
      if (animShot?.key === key) animShot = null;
    });
  }
}

function createHitSvg(): string {
  return `<svg viewBox="0 0 28 28" width="76%" height="76%" aria-hidden="true">
    <path d="M7 7l14 14M21 7L7 21" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/>
  </svg>`;
}

function createSunkSvg(): string {
  return `<svg viewBox="0 0 28 28" width="78%" height="78%" aria-hidden="true">
    <rect x="4" y="4" width="20" height="20" rx="5" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="2.2"/>
    <path d="M8.5 8.5l11 11M19.5 8.5l-11 11" stroke="currentColor" stroke-width="3.1" stroke-linecap="round"/>
  </svg>`;
}

export const battleshipUiPlugin: ClientGamePlugin = {
  id: 'battleship',
  watermarkSvg:
    '<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="12" r="2.2" stroke="none"/>',

  renderIcon(size = 28): HTMLElement {
    return createBattleshipEmblem(size);
  },

  resetUiState(): void {
    lastAnimKey = null;
    animShot = null;
    mobileTab = 'attack';
    selectedShip = null;
    lastViewerSeat = null;
    lastPhase = null;
    clearShipDropPreview();
  },

  renderBoardItem(
    item: BoardCellItem,
    isActive: boolean,
    isGhost: boolean,
    ctx?: ClientGameContext
  ): HTMLElement {
    const el = document.createElement('div');
    el.className = `bs-item bs-${item.kind}`;
    if (typeof item.ownerSeat === 'number') {
      el.classList.add(`bs-by-p${item.ownerSeat}`);
    }
    if (isGhost) el.classList.add('mb-ghost-el');

    if (item.kind === 'hit') {
      el.innerHTML = createHitSvg();
    } else if (item.kind === 'sunk') {
      el.innerHTML = createSunkSvg();
    } else if (item.kind === 'radar') {
      el.innerHTML = '<span class="bs-radar-dot"></span>';
    } else {
      el.innerHTML = '<span class="bs-miss-dot"></span>';
    }

    if (isActive && ctx) {
      const state = ctx.slot.publicState as BattleshipPublicState;
      const viewerSeat = typeof ctx.yourSeat === 'number' ? ctx.yourSeat : state.turn;
      syncShotAnim(state, viewerSeat);
      if (animShot && animShot.row === item.row && animShot.col === item.col) {
        el.classList.add(animShot.result === 'miss' ? 'bs-anim-miss' : 'bs-anim-hit');
      }
    }
    return el;
  },

  decorateActiveCell(cellEl: HTMLElement, row: number, col: number, ctx: ClientGameContext): void {
    const state = ctx.slot.publicState as BattleshipPublicState;
    syncUiContext(state, ctx.yourSeat);
    const viewerSeat = typeof ctx.yourSeat === 'number' ? ctx.yourSeat : state.turn;
    cellEl.classList.add('bs-cell');

    if (isOwnBoardOnMain(state) && state.ownBoard) {
      const own = state.ownBoard[row]?.[col];
      if (!own) return;
      cellEl.classList.add('bs-own-mode');
      if (state.phase === 'setup') {
        cellEl.classList.add('bs-setup-cell');
      }
      if (own.hasShip) {
        cellEl.classList.add('bs-own-ship');
        if (state.phase === 'setup' && own.shipId !== null) {
          if (selectedShip && own.shipId === selectedShip.id) {
            cellEl.classList.add('bs-ship-selected');
            if (row === selectedShip.pivotRow && col === selectedShip.pivotCol) {
              cellEl.classList.add('bs-ship-pivot');
            }
          }
          if (ctx.isMyTurn && state.ownShips) {
            const ship = state.ownShips.find((s) => s.id === own.shipId);
            if (ship) {
              const grabOffset = Math.max(
                0,
                ship.cells.findIndex(([r, c]) => r === row && c === col)
              );
              const dr = ship.horiz ? 0 : 1;
              const dc = ship.horiz ? 1 : 0;
              const computeCand = (tr: number, tc: number): [number, number][] =>
                Array.from({ length: ship.cells.length }, (_, i) => [
                  tr - dr * grabOffset + dr * i,
                  tc - dc * grabOffset + dc * i
                ]);

              attachPointerDrag(cellEl, {
                threshold: 6,
                createGhost() {
                  const ghost = document.createElement('div');
                  ghost.className = 'bs-drag-ship-ghost';
                  ghost.textContent = String(ship.cells.length);
                  return ghost;
                },
                onStart() {
                  selectedShip = { id: ship.id, grabOffset, pivotRow: row, pivotCol: col };
                },
                onMove(cx, cy) {
                  clearShipDropPreview();
                  const hit = cellCoordsAtPoint(cx, cy);
                  if (!hit || !state.ownBoard) return;
                  const cand = computeCand(hit.row, hit.col);
                  const valid = canPlaceLocal(state.ownBoard, state.rows, state.cols, cand, ship.id);
                  const cls = valid ? 'bs-drop-valid' : 'bs-drop-invalid';
                  for (const [cr, cc] of cand) {
                    if (cr < 0 || cc < 0 || cr >= state.rows || cc >= state.cols) continue;
                    const tEl = document.querySelector<HTMLElement>(
                      `.bs-cell[data-row="${cr}"][data-col="${cc}"]`
                    );
                    tEl?.classList.add(cls);
                  }
                },
                onDrop(cx, cy) {
                  clearShipDropPreview();
                  const hit = cellCoordsAtPoint(cx, cy);
                  if (!hit || !state.ownBoard) return;
                  if (hit.row === row && hit.col === col) {
                    ctx.rerender();
                    return;
                  }
                  selectedShip = {
                    id: ship.id,
                    grabOffset,
                    pivotRow: hit.row,
                    pivotCol: hit.col
                  };
                  ctx.sendAction({
                    type: 'moveShip',
                    shipId: ship.id,
                    row: hit.row,
                    col: hit.col,
                    grabOffset
                  });
                },
                onCancel() {
                  clearShipDropPreview();
                }
              });
            }
          }
        }
      } else if (state.phase === 'setup' && selectedShip !== null && ctx.isMyTurn) {
        cellEl.classList.add('bs-setup-drop');
      }
      if (own.shot) {
        if (own.sunk) {
          cellEl.classList.add('bs-own-sunk');
          cellEl.innerHTML = `<span class="bs-own-mark bs-sunk">${createSunkSvg()}</span>`;
        } else if (own.hit) {
          cellEl.classList.add('bs-own-hit');
          cellEl.innerHTML = `<span class="bs-own-mark bs-hit">${createHitSvg()}</span>`;
        } else {
          cellEl.classList.add('bs-own-miss');
          cellEl.innerHTML = '<span class="bs-own-mark bs-miss"><span class="bs-miss-dot"></span></span>';
        }
      }
      if (state.phase === 'setup' && ctx.isMyTurn) {
        cellEl.setAttribute('aria-label', `${row + 1},${col + 1}`);
      }
      return;
    }

    syncShotAnim(state, viewerSeat);
    const cell = state.targetBoard[row]?.[col];
    if (!cell) return;

    if (state.mode === 'duel' && state.ownBoard?.[row]?.[col]?.hasShip) {
      cellEl.classList.add('bs-has-own-ship');
    }

    if (cell.shot) {
      cellEl.classList.add('bs-shot');
      if (cell.sunk) cellEl.classList.add('bs-cell-sunk');
      else if (cell.hit) cellEl.classList.add('bs-cell-hit');
      else cellEl.classList.add('bs-cell-miss');
    } else if (cell.radarWater) {
      cellEl.classList.add('bs-cell-radar');
    } else if (ctx.isMyTurn && !state.outcome) {
      cellEl.classList.add('bs-playable');
      cellEl.setAttribute('aria-label', `${row + 1},${col + 1}`);
    }

    if (
      cell.shot &&
      state.lastShot &&
      (state.mode === 'arena' || state.lastShot.seat === viewerSeat) &&
      state.lastShot.row === row &&
      state.lastShot.col === col
    ) {
      cellEl.classList.add('bs-last');
    }
  },

  onBoardCellClick(row: number, col: number, ctx: ClientGameContext): void {
    if (shouldSuppressPostDragClick()) return;
    if (!ctx.isMyTurn) return;
    const state = ctx.slot.publicState as BattleshipPublicState;
    syncUiContext(state, ctx.yourSeat);
    if (state.outcome) return;

    if (state.phase === 'setup' && state.ownBoard) {
      const own = state.ownBoard[row]?.[col];
      if (!own) return;
      if (own.hasShip && own.shipId !== null) {
        const ship = state.ownShips?.find((s) => s.id === own.shipId);
        const grabOffset = ship
          ? Math.max(
              0,
              ship.cells.findIndex(([r, c]) => r === row && c === col)
            )
          : 0;
        if (selectedShip && selectedShip.id === own.shipId) {
          selectedShip = { id: own.shipId, grabOffset, pivotRow: row, pivotCol: col };
          playUiTap(ctx.soundEnabled);
          ctx.sendAction({
            type: 'rotate',
            shipId: own.shipId,
            pivotRow: row,
            pivotCol: col
          });
        } else {
          selectedShip = { id: own.shipId, grabOffset, pivotRow: row, pivotCol: col };
          playUiTap(ctx.soundEnabled);
          ctx.rerender();
        }
        return;
      }
      if (selectedShip !== null) {
        const nextPivot = { ...selectedShip, pivotRow: row, pivotCol: col };
        selectedShip = nextPivot;
        ctx.sendAction({
          type: 'moveShip',
          shipId: nextPivot.id,
          row,
          col,
          grabOffset: nextPivot.grabOffset
        });
      }
      return;
    }

    if (isOwnBoardOnMain(state)) return;

    const cell = state.targetBoard[row]?.[col];
    if (!cell || cell.shot || cell.radarWater) return;
    ctx.sendAction({ type: 'fire', row, col });
  },

  renderHud(ctx: ClientGameContext): HTMLElement {
    const state = ctx.slot.publicState as BattleshipPublicState;
    syncUiContext(state, ctx.yourSeat);
    const wrap = document.createElement('div');
    wrap.className = 'bs-hud';

    if (state.phase === 'setup') {
      const phasePill = document.createElement('span');
      phasePill.className = 'ms-count-pill bs-phase-pill';
      phasePill.appendChild(createIcon('shield', 13));
      const pTxt = document.createElement('span');
      pTxt.textContent = t(UI.bsSetupPhase, ctx.lang);
      phasePill.appendChild(pTxt);
      wrap.appendChild(phasePill);
      return wrap;
    }

    const shipsPill = document.createElement('span');
    shipsPill.className = 'ms-count-pill bs-fleet-counts';
    if (state.mode === 'arena') {
      shipsPill.appendChild(createIcon('target', 13));
      const sTxt = document.createElement('span');
      sTxt.textContent = `${state.shipsAlive[0] ?? 0}`;
      shipsPill.appendChild(sTxt);
    } else {
      const mySeat = typeof ctx.yourSeat === 'number' ? ctx.yourSeat : state.turn;
      const targetIdx = mySeat === 0 ? 1 : 0;
      const enemyGrp = document.createElement('span');
      enemyGrp.className = 'bs-cnt-grp is-enemy';
      enemyGrp.appendChild(createIcon('target', 13));
      const eNum = document.createElement('span');
      eNum.textContent = String(state.shipsAlive[targetIdx] ?? 0);
      enemyGrp.appendChild(eNum);

      const sep = document.createElement('span');
      sep.className = 'bs-cnt-sep';
      sep.textContent = '·';

      const myGrp = document.createElement('span');
      myGrp.className = 'bs-cnt-grp is-own';
      myGrp.appendChild(createIcon('shield', 13));
      const mNum = document.createElement('span');
      mNum.textContent = String(state.shipsAlive[mySeat] ?? 0);
      myGrp.appendChild(mNum);

      shipsPill.append(enemyGrp, sep, myGrp);
    }
    wrap.appendChild(shipsPill);

    if (state.mode === 'arena') {
      const mySeat = typeof ctx.yourSeat === 'number' ? ctx.yourSeat : state.turn;
      const scorePill = document.createElement('span');
      scorePill.className = 'ms-count-pill bs-score-pill';
      scorePill.textContent = `+${state.scores[mySeat] ?? 0}`;
      wrap.appendChild(scorePill);
    } else if (state.ownBoard) {
      // Mobile / narrow-screen toggle (hidden >= 1120px where desktop side minimap is visible)
      const seg = document.createElement('div');
      seg.className = 'mb-segmented-inline bs-mobile-fleet-toggle';

      const atkBtn = document.createElement('button');
      atkBtn.type = 'button';
      atkBtn.className = `mb-seg-btn ${mobileTab === 'attack' ? 'active' : ''}`;
      atkBtn.setAttribute('aria-pressed', String(mobileTab === 'attack'));
      atkBtn.appendChild(createIcon('target', 13));
      const aLbl = document.createElement('span');
      aLbl.textContent = t(UI.bsAttackTab, ctx.lang);
      atkBtn.appendChild(aLbl);
      atkBtn.addEventListener('click', () => {
        if (mobileTab === 'attack') return;
        mobileTab = 'attack';
        playUiToggle(ctx.soundEnabled, false);
        ctx.rerender();
      });

      const ownBtn = document.createElement('button');
      ownBtn.type = 'button';
      ownBtn.className = `mb-seg-btn ${mobileTab === 'own' ? 'active' : ''}`;
      ownBtn.setAttribute('aria-pressed', String(mobileTab === 'own'));
      ownBtn.appendChild(createIcon('shield', 13));
      const oLbl = document.createElement('span');
      oLbl.textContent = t(UI.bsMyFleetTab, ctx.lang);
      ownBtn.appendChild(oLbl);
      ownBtn.addEventListener('click', () => {
        if (mobileTab === 'own') return;
        mobileTab = 'own';
        playUiToggle(ctx.soundEnabled, true);
        ctx.rerender();
      });

      seg.append(atkBtn, ownBtn);
      wrap.appendChild(seg);
    }

    return wrap;
  },

  renderToolbar(ctx: ClientGameContext): HTMLElement | null {
    const state = ctx.slot.publicState as BattleshipPublicState;
    syncUiContext(state, ctx.yourSeat);
    if (state.phase !== 'setup' || !ctx.isMyTurn || !state.ownBoard) return null;

    const bar = document.createElement('div');
    bar.className = 'bs-setup-toolbar';

    const randBtn = document.createElement('button');
    randBtn.type = 'button';
    randBtn.className = 'mb-btn mb-btn-soft bs-setup-btn';
    randBtn.appendChild(createIcon('dice', 15));
    const rndLbl = document.createElement('span');
    rndLbl.textContent = t(UI.bsRandomize, ctx.lang);
    randBtn.appendChild(rndLbl);
    randBtn.addEventListener('click', () => {
      selectedShip = null;
      playUiTap(ctx.soundEnabled);
      ctx.sendAction({ type: 'randomize' });
    });

    const readyBtn = document.createElement('button');
    readyBtn.type = 'button';
    readyBtn.className = 'mb-btn mb-btn-primary bs-setup-btn';
    readyBtn.appendChild(createIcon('check', 15));
    const okLbl = document.createElement('span');
    okLbl.textContent = t(UI.bsReadyBattle, ctx.lang);
    readyBtn.appendChild(okLbl);
    readyBtn.addEventListener('click', () => {
      selectedShip = null;
      playUiTap(ctx.soundEnabled);
      ctx.sendAction({ type: 'confirmSetup' });
    });

    const hint = document.createElement('div');
    hint.className = 'bs-setup-hint';
    hint.textContent = t(UI.bsSetupDragHint, ctx.lang);

    bar.append(randBtn, readyBtn, hint);
    return bar;
  },

  renderSidePanel(ctx: ClientGameContext): HTMLElement | null {
    const state = ctx.slot.publicState as BattleshipPublicState;
    syncUiContext(state, ctx.yourSeat);
    if (state.mode !== 'duel' || state.phase !== 'battle' || !state.ownBoard || typeof ctx.yourSeat !== 'number') {
      return null;
    }

    const panel = document.createElement('aside');
    panel.className = 'bs-minimap-card';
    panel.setAttribute('aria-label', t(UI.bsMyFleetTab, ctx.lang));

    const head = document.createElement('div');
    head.className = 'bs-minimap-head';
    const title = document.createElement('span');
    title.className = 'bs-minimap-title';
    title.appendChild(createIcon('shield', 14));
    const tTxt = document.createElement('span');
    tTxt.textContent = t(UI.bsMyFleetTab, ctx.lang);
    title.appendChild(tTxt);

    const alive = state.shipsAlive[ctx.yourSeat] ?? 0;
    const total = state.ownShips?.length ?? alive;
    const badge = document.createElement('span');
    badge.className = 'bs-minimap-badge';
    badge.textContent = `${alive}/${total}`;
    head.append(title, badge);

    const grid = document.createElement('div');
    grid.className = 'bs-minimap-grid';
    grid.style.setProperty('--bs-rows', String(state.rows));
    grid.style.setProperty('--bs-cols', String(state.cols));

    for (let vr = 0; vr < state.rows; vr += 1) {
      for (let vc = 0; vc < state.cols; vc += 1) {
        const r = ctx.boardFlipped ? state.rows - 1 - vr : vr;
        const c = ctx.boardFlipped ? state.cols - 1 - vc : vc;
        const own = state.ownBoard[r]?.[c];
        const cell = document.createElement('span');
        cell.className = 'bs-mini-cell';
        if (own?.hasShip) cell.classList.add('is-ship');
        if (own?.shot) {
          if (own.sunk) cell.classList.add('is-sunk');
          else if (own.hit) cell.classList.add('is-hit');
          else cell.classList.add('is-miss');
        }
        grid.appendChild(cell);
      }
    }

    panel.append(head, grid);
    return panel;
  },

  getStatusHint(): string | null {
    return null;
  }
};
