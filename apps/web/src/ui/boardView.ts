import type { BoardCellItem, GameRegistry, Lang, ProjectedMatchState } from '@metaboard/core';
import type { RoomSnapshot } from '@metaboard/proto';
import type { BoardViewMode } from '../state/prefs.js';
import { getClientGamePlugin, type ClientGameContext } from '../games/index.js';
import { replacePlayerTokens, t } from '../i18n.js';

export interface BoardViewOptions {
  match: ProjectedMatchState;
  phase: RoomSnapshot['phase'];
  interactive?: boolean;
  registry: GameRegistry;
  yourSeat: number | 'spectator';
  isSandbox: boolean;
  soundEnabled: boolean;
  myAvatarId: number;
  viewMode: BoardViewMode;
  hidePhantoms: boolean;
  spotlightGameId: string | null;
  lang: Lang;
  players?: readonly { nickname: string }[];
  sendAction(action: unknown): void;
  rerender(): void;
}

const GO_HOSHI_9: readonly [number, number][] = [
  [2, 2],
  [2, 6],
  [4, 4],
  [6, 2],
  [6, 6]
];

export function renderUnifiedBoard(opts: BoardViewOptions): HTMLElement {
  const { match, registry, viewMode, hidePhantoms, spotlightGameId, lang } = opts;
  const activeId = match.activeGameId;
  const activeMod = activeId ? registry.get(activeId) : undefined;
  const activeSlot = activeId ? match.slots[activeId] : undefined;
  const activePlugin = activeId ? getClientGamePlugin(activeId) : undefined;
  const isCellGridActive = activeMod?.surfaceRequirement.kind === 'grid';
  const isIntersectionActive = activeMod?.surfaceRequirement.kind === 'intersections';
  const isGridActive = isCellGridActive || isIntersectionActive;
  const baseSurface = match.baseSurface;

  const isMyTurn =
    opts.phase === 'playing' &&
    opts.interactive !== false &&
    activeSlot !== undefined &&
    !activeSlot.finished &&
    typeof opts.yourSeat === 'number' &&
    activeSlot.expectedSeat === opts.yourSeat;

  const boardFlipped =
    opts.yourSeat === 1 &&
    match.config.pool.some((id) => Boolean(registry.get(id)?.flipForSeat1));

  const activeCtx: ClientGameContext | null =
    activeSlot && activePlugin
      ? {
          slot: activeSlot,
          yourSeat: opts.yourSeat,
          isMyTurn,
          isSandbox: opts.isSandbox,
          lang,
          soundEnabled: opts.soundEnabled,
          myAvatarId: opts.myAvatarId,
          viewMode,
          boardFlipped,
          players: opts.players,
          sendAction: opts.sendAction,
          rerender: opts.rerender
        }
      : null;

  const cellItems = new Map<string, BoardCellItem[]>();
  const intersectionItems = new Map<string, BoardCellItem[]>();
  for (const gameId of match.config.pool) {
    const slot = match.slots[gameId];
    if (!slot || !slot.boardItems || slot.boardItems.length === 0) continue;
    const mod = registry.require(gameId);
    const targetMap =
      mod.surfaceRequirement.kind === 'intersections' ? intersectionItems : cellItems;
    for (const item of slot.boardItems) {
      const key = `${item.row},${item.col}`;
      const list = targetMap.get(key) ?? [];
      list.push(item);
      targetMap.set(key, list);
    }
  }

  const hasIntersections = baseSurface.kind === 'grid' && baseSurface.hasIntersections;
  const isGoBoardStyle =
    hasIntersections && isIntersectionActive && baseSurface.gridStyle === 'plain';

  const stage = document.createElement('div');
  stage.className = `mb-board-stage ${baseSurface.kind === 'cardTable' ? 'is-card-only' : ''} ${!isGridActive ? 'is-overlay-active' : ''} ${hasIntersections ? 'has-intersections' : ''} ${isGoBoardStyle ? 'is-go-surface' : ''}`;
  stage.dataset.viewMode = viewMode;
  if (activeMod) {
    stage.style.setProperty('--active-accent', activeMod.accentColor);
  }
  if (activeSlot && !activeSlot.finished) {
    const turnStyle = activePlugin?.getTurnDotStyle?.(activeSlot.expectedSeat);
    const turnBorder =
      turnStyle?.bg ??
      (activeSlot.expectedSeat === 0
        ? 'var(--accent)'
        : activeSlot.expectedSeat === 1
          ? 'var(--accent-2)'
          : 'var(--accent)');
    stage.style.setProperty('--turn-border', turnBorder);
  }

  if (baseSurface.kind === 'grid') {
    const boardInner = document.createElement('div');
    boardInner.className = 'mb-board-inner';

    const board = document.createElement('div');
    board.className = `mb-board mb-grid-${baseSurface.gridStyle} ${isGridActive ? 'is-grid-active' : 'is-under-overlay'} ${isIntersectionActive ? 'is-intersections-active' : ''}`;
    board.dataset.viewMode = viewMode;
    board.dataset.flipped = boardFlipped ? 'true' : 'false';
    board.style.setProperty('--grid-rows', String(baseSurface.rows));
    board.style.setProperty('--grid-cols', String(baseSurface.cols));

    for (let vr = 0; vr < baseSurface.rows; vr += 1) {
      for (let vc = 0; vc < baseSurface.cols; vc += 1) {
        const r = boardFlipped ? baseSurface.rows - 1 - vr : vr;
        const c = boardFlipped ? baseSurface.cols - 1 - vc : vc;
        const cell = document.createElement('div');
        const isDark = (r + c) % 2 === 1;
        cell.className = `mb-cell ${isDark ? 'dark' : 'light'}`;
        cell.dataset.row = String(r);
        cell.dataset.col = String(c);

        const items = cellItems.get(`${r},${c}`) ?? [];

        if (items.length > 0) {
          if (viewMode === 'recency') {
            const sorted = [...items].sort((a, b) => {
              const aAct = a.gameId === activeId ? 1 : 0;
              const bAct = b.gameId === activeId ? 1 : 0;
              if (aAct !== bAct) return aAct - bAct;
              return a.lastTouchedSeq - b.lastTouchedSeq;
            });

            const spotlightItem = spotlightGameId
              ? sorted.find((it) => it.gameId === spotlightGameId)
              : undefined;
            const top = spotlightItem ?? sorted[sorted.length - 1];
            const topPlugin = getClientGamePlugin(top.gameId);

            if (topPlugin?.renderBoardItem) {
              const isTopActive = top.gameId === activeId;
              const el = topPlugin.renderBoardItem(
                top,
                isTopActive,
                false,
                isTopActive ? activeCtx ?? undefined : undefined
              );
              el.classList.add('mb-layer-item', 'mb-slot-center', 'mb-solid-top');
              if (isIntersectionActive && spotlightGameId !== top.gameId) {
                el.classList.add('mb-under-intersections');
              }
              cell.appendChild(el);
            }

            if (sorted.length > 1) {
              const underneath = [...sorted].reverse().find((it) => it !== top)!;
              const dot = document.createElement('span');
              dot.className = 'mb-stack-dot';
              dot.style.background = underneath.accentColor;
              cell.appendChild(dot);
            }

            cell.title = sorted
              .map((it) => {
                const raw = it.tooltip ? t(it.tooltip, lang) : it.gameId;
                return opts.players ? replacePlayerTokens(raw, opts.players, lang, opts.isSandbox) : raw;
              })
              .join('\n');
          } else {
            const ordered = [...items].sort((a, b) => {
              const aActive = a.gameId === activeId ? 1 : 0;
              const bActive = b.gameId === activeId ? 1 : 0;
              if (aActive !== bActive) return aActive - bActive;
              return a.lastTouchedSeq - b.lastTouchedSeq;
            });

            for (const item of ordered) {
              const isItemActive = item.gameId === activeId;
              const isSpotlighted = spotlightGameId === item.gameId;
              if (!isItemActive && hidePhantoms && !isSpotlighted) continue;

              const plugin = getClientGamePlugin(item.gameId);
              if (!plugin?.renderBoardItem) continue;

              const isGhost = !isItemActive && !isSpotlighted;
              const el = plugin.renderBoardItem(
                item,
                isItemActive,
                isGhost,
                isItemActive ? activeCtx ?? undefined : undefined
              );
              el.classList.add('mb-layer-item', `mb-slot-${isItemActive ? 'center' : item.phantomSlot}`);
              if (isSpotlighted && !isItemActive) {
                el.classList.add('mb-spotlight-el');
              }
              cell.appendChild(el);
            }

            cell.title = items
              .map((it) => {
                const raw = it.tooltip ? t(it.tooltip, lang) : it.gameId;
                return opts.players ? replacePlayerTokens(raw, opts.players, lang, opts.isSandbox) : raw;
              })
              .join('\n');
          }
        }

        if (isCellGridActive && activePlugin && activeCtx) {
          activePlugin.decorateActiveCell?.(cell, r, c, activeCtx);
          cell.addEventListener('click', () => activePlugin.onBoardCellClick?.(r, c, activeCtx));
          cell.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            activePlugin.onBoardCellRightClick?.(r, c, activeCtx);
          });
        }

        board.appendChild(cell);
      }
    }

    boardInner.appendChild(board);

    if (hasIntersections) {
      const intLayer = document.createElement('div');
      intLayer.className = `mb-intersections ${isIntersectionActive ? 'is-active' : 'is-inactive'}`;
      const rows = baseSurface.rows;
      const cols = baseSurface.cols;

      if (rows === 8 && cols === 8 && (isIntersectionActive || !isCellGridActive)) {
        for (const [hr, hc] of GO_HOSHI_9) {
          const hoshi = document.createElement('span');
          hoshi.className = 'go-hoshi';
          hoshi.style.left = `${(hc / cols) * 100}%`;
          hoshi.style.top = `${(hr / rows) * 100}%`;
          intLayer.appendChild(hoshi);
        }
      }

      for (let r = 0; r <= rows; r += 1) {
        for (let c = 0; c <= cols; c += 1) {
          const items = intersectionItems.get(`${r},${c}`) ?? [];
          const hasVisibleItem = items.some(
            (it) => it.gameId === activeId || spotlightGameId === it.gameId || viewMode === 'recency' || !hidePhantoms
          );
          if (!isIntersectionActive && !hasVisibleItem) continue;

          const node = document.createElement(isIntersectionActive ? 'button' : 'div');
          if (node instanceof HTMLButtonElement) node.type = 'button';
          node.className = 'mb-intersection';
          node.dataset.row = String(r);
          node.dataset.col = String(c);
          const vr = boardFlipped ? rows - r : r;
          const vc = boardFlipped ? cols - c : c;
          node.style.left = `${(vc / cols) * 100}%`;
          node.style.top = `${(vr / rows) * 100}%`;

          for (const item of items) {
            const isItemActive = item.gameId === activeId;
            const isSpotlighted = spotlightGameId === item.gameId;
            if (!isItemActive && viewMode === 'phantom' && hidePhantoms && !isSpotlighted) continue;
            const plugin = getClientGamePlugin(item.gameId);
            if (!plugin?.renderBoardItem) continue;
            const isGhost = viewMode === 'phantom' && !isItemActive && !isSpotlighted;
            const el = plugin.renderBoardItem(
              item,
              isItemActive,
              isGhost,
              isItemActive ? activeCtx ?? undefined : undefined
            );
            if (isSpotlighted && !isItemActive) {
              el.classList.add('mb-spotlight-el');
              node.classList.add('is-spotlight-node');
            }
            if (viewMode === 'recency' && !isItemActive && !isSpotlighted) {
              el.classList.add('mb-solid-under');
            }
            node.appendChild(el);
          }

          if (isIntersectionActive && activePlugin && activeCtx) {
            activePlugin.decorateActiveIntersection?.(node, r, c, activeCtx);
            node.addEventListener('click', () =>
              activePlugin.onIntersectionClick?.(r, c, activeCtx)
            );
          }

          intLayer.appendChild(node);
        }
      }

      boardInner.appendChild(intLayer);
    }

    stage.appendChild(boardInner);
  }

  // Render module overlay (Durak card table OR Chess pawn promotion chooser!)
  if (activePlugin && activeCtx && activePlugin.renderOverlay) {
    const overlay = activePlugin.renderOverlay(activeCtx);
    if (overlay) {
      stage.appendChild(overlay);
    }
  }

  return stage;
}
