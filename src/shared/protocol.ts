import type {
  DeliveryOutcome,
  DeliveryPlan,
  MatchState,
  PlayPhase,
  ShotInput,
  Vec3,
} from '../game/types';
import type { TeamCode } from '../game/teams';

export interface RoomPlayer {
  id: string;
  name: string;
  team: 'A' | 'B';
  teamCode: TeamCode;
  connected: boolean;
  ready: boolean;
}

export interface RoomChatMessage {
  id: string;
  senderName: string;
  senderTeam: 'A' | 'B' | null;
  text: string;
  timestamp: number;
}

export interface RoomSnapshot {
  code: string;
  hostId: string;
  totalOvers: number;
  battingFirst: 'A' | 'B';
  status: 'lobby' | 'playing' | 'innings_break' | 'match_over';
  phase: PlayPhase;
  players: RoomPlayer[];
  match: MatchState | null;
  pendingDelivery: DeliveryPlan | null;
  lastOutcome: DeliveryOutcome | null;
  chat: RoomChatMessage[];
  deliverySeq: number;
}

export interface PublicRoomListing {
  code: string;
  hostName: string;
  hostTeamCode: TeamCode;
  playerCount: number;
  totalOvers: number;
  status: 'lobby' | 'playing' | 'innings_break' | 'match_over';
}

export type ClientMessage =
  | { type: 'room:list' }
  | {
      type: 'room:create';
      playerId: string;
      playerName: string;
      teamCode: TeamCode;
      totalOvers: number;
      battingFirst: 'A' | 'B';
    }
  | {
      type: 'room:join';
      roomCode: string;
      playerId: string;
      playerName: string;
      teamCode?: TeamCode;
    }
  | { type: 'room:leave' }
  | { type: 'room:update_settings'; totalOvers?: number; battingFirst?: 'A' | 'B'; teamCode?: TeamCode }
  | { type: 'room:toggle_ready'; ready: boolean }
  | { type: 'match:start' }
  | { type: 'match:rematch' }
  | { type: 'innings:start_second' }
  | { type: 'delivery:bowl'; plan: DeliveryPlan }
  | { type: 'shot:swing'; shot: ShotInput; contactPos: Vec3 }
  | { type: 'chat:send'; text: string };

export type ServerMessage =
  | { type: 'room:list'; rooms: PublicRoomListing[] }
  | { type: 'room:state'; room: RoomSnapshot; yourId: string }
  | { type: 'room:left' }
  | { type: 'delivery:started'; deliverySeq: number; plan: DeliveryPlan; serverTime: number }
  | {
      type: 'delivery:resolved';
      deliverySeq: number;
      plan: DeliveryPlan;
      shot: ShotInput | null;
      exitVel: Vec3 | null;
      hitOrigin: Vec3 | null;
      outcome: DeliveryOutcome;
      match: MatchState;
      inningsEnded: boolean;
      matchEnded: boolean;
    }
  | { type: 'chat:message'; message: RoomChatMessage }
  | { type: 'error'; message: string };
