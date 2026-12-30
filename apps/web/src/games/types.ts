import type { BoardCellItem, Lang, ProjectedGameSlot } from '@metaboard/core';
import type { BoardViewMode } from '../state/prefs.js';

export interface ClientGameContext {
  slot: ProjectedGameSlot;
  yourSeat: number | 'spectator';
  isMyTurn: boolean;
  isSandbox: boolean;
  lang: Lang;
  soundEnabled: boolean;
  myAvatarId: number;
  viewMode: BoardViewMode;
  boardFlipped?: boolean;
  players?: readonly { nickname: string }[];
  sendAction(action: unknown): void;
  rerender(): void;
}

export interface ClientGamePlugin {
  readonly id: string;
  /** Modular custom SVG emblem representing this game across lobby, scoreboard, and modals. */
  renderIcon(size?: number): HTMLElement;
  /** Optional monochrome 24×24 SVG markup (using currentColor) for the diagonal drifting background watermark. */
  readonly watermarkSvg?: string;
  renderBoardItem?(
    item: BoardCellItem,
    isActive: boolean,
    isGhost: boolean,
    ctx?: ClientGameContext
  ): HTMLElement;
  decorateActiveCell?(cellEl: HTMLElement, row: number, col: number, ctx: ClientGameContext): void;
  onBoardCellClick?(row: number, col: number, ctx: ClientGameContext): void;
  onBoardCellRightClick?(row: number, col: number, ctx: ClientGameContext): void;
  decorateActiveIntersection?(nodeEl: HTMLElement, row: number, col: number, ctx: ClientGameContext): void;
  onIntersectionClick?(row: number, col: number, ctx: ClientGameContext): void;
  renderOverlay?(ctx: ClientGameContext): HTMLElement | null;
  /** Standalone authentic HUD owned completely by this game module. */
  renderHud?(ctx: ClientGameContext): HTMLElement | null;
  renderToolbar?(ctx: ClientGameContext): HTMLElement | null;
  /** Optional desktop side panel (e.g., own fleet minimap) mounted inside the match stage. */
  renderSidePanel?(ctx: ClientGameContext): HTMLElement | null;
  getStatusHint?(ctx: ClientGameContext): string | null;
  /** Optional turn-dot color override matching the game's actual piece/stone color. */
  getTurnDotStyle?(seat: number): { bg: string; border?: string } | null;
  resetUiState?(): void;
}
