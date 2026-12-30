import { GameRegistry, InteractionRegistry } from '../registry.js';
import { checkersModule } from './checkers.js';
import { chessModule } from './chess.js';
import { goModule } from './go.js';
import { minesweeperModule } from './minesweeper.js';
import { durakModule } from './durak.js';
import { reversiModule } from './reversi.js';
import { battleshipModule } from './battleship.js';
import {
  mineBlastInteraction,
  checkersCrownToChessInteraction,
  durakTributeInteraction,
  goCaptureTributeInteraction,
  chessCaptureRevealInteraction,
  shipBlastInteraction,
  reversiRadarInteraction
} from '../interactions/index.js';

export { checkersModule, getCheckersLegalMoves } from './checkers.js';
export type {
  CheckersAction,
  CheckersMove,
  CheckersPublicState,
  CheckersState,
  CheckersVariant,
  CheckerPiece
} from './checkers.js';

export { chessModule, getChessLegalMoves } from './chess.js';
export type {
  ChessAction,
  ChessLastMove,
  ChessMove,
  ChessPiece,
  ChessPieceType,
  ChessPublicState,
  ChessState,
  ChessVariant
} from './chess.js';

export { goModule } from './go.js';
export type {
  GoAction,
  GoCaptureGoal,
  GoPublicState,
  GoState
} from './go.js';

export { minesweeperModule } from './minesweeper.js';
export type {
  MinesweeperAction,
  MinesweeperMode,
  MinesweeperPublicState,
  MinesweeperState,
  PublicMineCell
} from './minesweeper.js';

export { durakModule } from './durak.js';
export type {
  Card,
  DurakAction,
  DurakPhase,
  DurakPublicState,
  DurakState,
  DurakVariant,
  Suit,
  TablePair
} from './durak.js';

export { reversiModule, getReversiLegalMoves, countReversiDiscs } from './reversi.js';
export type {
  ReversiAction,
  ReversiMove,
  ReversiPublicState,
  ReversiState,
  ReversiVariant
} from './reversi.js';

export { battleshipModule } from './battleship.js';
export type {
  BattleshipAction,
  BattleshipMode,
  BattleshipPublicState,
  BattleshipState,
  PublicSeaCell,
  SeaCell,
  Ship
} from './battleship.js';

export function createDefaultGameRegistry(): GameRegistry {
  return new GameRegistry()
    .register(checkersModule)
    .register(chessModule)
    .register(goModule)
    .register(minesweeperModule)
    .register(durakModule)
    .register(reversiModule)
    .register(battleshipModule);
}

/** Stage 3 & 4: crossover interaction modules registered for Dependent ("Chaos") mode. */
export function createDefaultInteractionRegistry(): InteractionRegistry {
  return new InteractionRegistry()
    .register(mineBlastInteraction)
    .register(checkersCrownToChessInteraction)
    .register(durakTributeInteraction)
    .register(goCaptureTributeInteraction)
    .register(chessCaptureRevealInteraction)
    .register(shipBlastInteraction)
    .register(reversiRadarInteraction);
}
