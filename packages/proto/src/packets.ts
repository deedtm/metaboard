import type { CatalogGameEntry, MatchConfig, ProjectedMatchState } from '@metaboard/core';

export interface RoomPlayer {
  seat: number | 'spectator';
  nickname: string;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
}

export interface PublicLobbySummary {
  code: string;
  hostNickname: string;
  playerCount: number;
  maxPlayers: number;
  pool: string[];
  dependentMode: boolean;
  interactionIds: string[];
  turnTimerSec: number | null;
  createdAt: number;
}

export interface RoomSnapshot {
  code: string;
  mode: 'online' | 'sandbox';
  phase: 'lobby' | 'playing' | 'finished';
  isPublic: boolean;
  maxPlayers: number;
  maxPlayersLimit: number | null;
  players: RoomPlayer[];
  spectatorCount: number;
  config: MatchConfig;
  yourSeat: number | 'spectator';
  sessionToken?: string;
  turnDeadlineAt: number | null;
  match: ProjectedMatchState | null;
  /** Game IDs loaded on the server (official + approved catalog games). */
  serverGameIds?: string[];
  /** Approved catalog entries for non-official games currently in room.config.pool. */
  catalogEntries?: CatalogGameEntry[];
}

export type ClientPacket =
  | { type: 'create_room'; nickname: string; config?: Partial<MatchConfig> }
  | { type: 'join_room'; code: string; nickname: string }
  | { type: 'rejoin_room'; code: string; sessionToken: string }
  | { type: 'update_config'; config: Partial<MatchConfig> }
  | { type: 'set_room_access'; isPublic?: boolean; maxPlayersLimit?: number | null }
  | { type: 'set_sandbox_players'; count: number }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_match' }
  | { type: 'game_action'; action: unknown }
  | { type: 'resign_game'; gameId: string }
  | { type: 'resign_match' }
  | { type: 'rematch' }
  | { type: 'back_to_lobby' }
  | { type: 'leave_room' }
  | { type: 'ping' };

export type ServerPacket =
  | { type: 'room_state'; room: RoomSnapshot }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong' };
