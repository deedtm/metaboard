import type { ClientGamePlugin } from './types.js';
import { checkersUiPlugin } from './checkersUi.js';
import { chessUiPlugin } from './chessUi.js';
import { goUiPlugin } from './goUi.js';
import { minesweeperUiPlugin } from './minesweeperUi.js';
import { durakUiPlugin } from './durakUi.js';
import { reversiUiPlugin } from './reversiUi.js';
import { battleshipUiPlugin } from './battleshipUi.js';

export type { ClientGameContext, ClientGamePlugin } from './types.js';

export const OFFICIAL_GAME_IDS: ReadonlySet<string> = new Set([
  checkersUiPlugin.id,
  chessUiPlugin.id,
  goUiPlugin.id,
  minesweeperUiPlugin.id,
  durakUiPlugin.id,
  reversiUiPlugin.id,
  battleshipUiPlugin.id
]);

const plugins = new Map<string, ClientGamePlugin>([
  [checkersUiPlugin.id, checkersUiPlugin],
  [chessUiPlugin.id, chessUiPlugin],
  [goUiPlugin.id, goUiPlugin],
  [minesweeperUiPlugin.id, minesweeperUiPlugin],
  [durakUiPlugin.id, durakUiPlugin],
  [reversiUiPlugin.id, reversiUiPlugin],
  [battleshipUiPlugin.id, battleshipUiPlugin]
]);

export function registerClientGamePlugin(plugin: ClientGamePlugin, styles?: string): void {
  if (OFFICIAL_GAME_IDS.has(plugin.id)) {
    throw new Error(`Cannot override official game plugin "${plugin.id}"`);
  }
  plugins.set(plugin.id, plugin);
  if (typeof document !== 'undefined') {
    const existing = document.head.querySelector(`style[data-mb-ext-style="${plugin.id}"]`);
    if (existing) existing.remove();
    if (styles && styles.trim()) {
      const styleEl = document.createElement('style');
      styleEl.dataset.mbExtStyle = plugin.id;
      styleEl.textContent = styles;
      document.head.appendChild(styleEl);
    }
  }
}

export function unregisterClientGamePlugin(gameId: string): boolean {
  if (OFFICIAL_GAME_IDS.has(gameId)) return false;
  if (typeof document !== 'undefined') {
    document.head.querySelector(`style[data-mb-ext-style="${gameId}"]`)?.remove();
  }
  return plugins.delete(gameId);
}

export function getClientGamePlugin(gameId: string): ClientGamePlugin | undefined {
  return plugins.get(gameId);
}

export function listClientGamePlugins(): ClientGamePlugin[] {
  return [...plugins.values()];
}

export function resetAllClientGamePlugins(): void {
  for (const plugin of plugins.values()) {
    plugin.resetUiState?.();
  }
}
