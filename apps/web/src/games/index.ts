import type { ClientGamePlugin } from './types.js';
import { checkersUiPlugin } from './checkersUi.js';
import { chessUiPlugin } from './chessUi.js';
import { goUiPlugin } from './goUi.js';
import { minesweeperUiPlugin } from './minesweeperUi.js';
import { durakUiPlugin } from './durakUi.js';
import { reversiUiPlugin } from './reversiUi.js';
import { battleshipUiPlugin } from './battleshipUi.js';

export type { ClientGameContext, ClientGamePlugin } from './types.js';

const plugins = new Map<string, ClientGamePlugin>([
  [checkersUiPlugin.id, checkersUiPlugin],
  [chessUiPlugin.id, chessUiPlugin],
  [goUiPlugin.id, goUiPlugin],
  [minesweeperUiPlugin.id, minesweeperUiPlugin],
  [durakUiPlugin.id, durakUiPlugin],
  [reversiUiPlugin.id, reversiUiPlugin],
  [battleshipUiPlugin.id, battleshipUiPlugin]
]);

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
