import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeliveryOutcome, DeliveryPlan, MatchState, ShotInput, Vec3 } from '../game/types';
import type {
  ClientMessage,
  PublicRoomListing,
  RoomChatMessage,
  RoomSnapshot,
  ServerMessage,
} from '../shared/protocol';

export interface MultiplayerEvents {
  onDeliveryStarted?: (deliverySeq: number, plan: DeliveryPlan) => void;
  onDeliveryResolved?: (payload: {
    plan: DeliveryPlan;
    shot: ShotInput | null;
    exitVel: Vec3 | null;
    hitOrigin: Vec3 | null;
    outcome: DeliveryOutcome;
    match: MatchState;
    inningsEnded: boolean;
    matchEnded: boolean;
  }) => void;
}

function getOrCreatePlayerId(): string {
  try {
    const key = 'crease_player_id';
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const id = `p_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, id);
    return id;
  } catch {
    return `p_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function useMultiplayer(events: MultiplayerEvents) {
  const wsRef = useRef<WebSocket | null>(null);
  const eventsRef = useRef(events);
  eventsRef.current = events;

  const [playerId] = useState<string>(() => getOrCreatePlayerId());
  const [connected, setConnected] = useState(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomListing[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [chat, setChat] = useState<RoomChatMessage[]>([]);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(false);

  const connect = useCallback(() => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setError(null);
      ws.send(JSON.stringify({ type: 'room:list' } satisfies ClientMessage));
    };

    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'room:list':
          setPublicRooms(msg.rooms);
          break;
        case 'room:state':
          setRoom(msg.room);
          setChat(msg.room.chat);
          setError(null);
          break;
        case 'room:left':
          setRoom(null);
          setChat([]);
          break;
        case 'chat:message':
          setChat((prev) => [...prev.slice(-24), msg.message]);
          break;
        case 'delivery:started':
          eventsRef.current.onDeliveryStarted?.(msg.deliverySeq, msg.plan);
          break;
        case 'delivery:resolved':
          setRoom((prev) =>
            prev
              ? {
                  ...prev,
                  match: msg.match,
                  lastOutcome: msg.outcome,
                  pendingDelivery: null,
                  status: msg.matchEnded ? 'match_over' : msg.inningsEnded ? 'innings_break' : 'playing',
                }
              : prev,
          );
          eventsRef.current.onDeliveryResolved?.({
            plan: msg.plan,
            shot: msg.shot,
            exitVel: msg.exitVel,
            hitOrigin: msg.hitOrigin,
            outcome: msg.outcome,
            match: msg.match,
            inningsEnded: msg.inningsEnded,
            matchEnded: msg.matchEnded,
          });
          break;
        case 'error':
          setError(msg.message);
          break;
      }
    };

    ws.onclose = () => {
      setConnected(false);
      wsRef.current = null;
      if (activeRef.current) {
        reconnectTimerRef.current = setTimeout(connect, 1800);
      }
    };

    ws.onerror = () => {
      setConnected(false);
    };
  }, []);

  const ensureActive = useCallback(() => {
    activeRef.current = true;
    connect();
  }, [connect]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    ensureActive();
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else if (ws) {
      const waitOpen = () => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      };
      ws.addEventListener('open', waitOpen, { once: true });
    }
  }, [ensureActive]);

  return {
    playerId,
    connected,
    room,
    publicRooms,
    chat,
    error,
    clearError: () => setError(null),
    ensureActive,
    refreshRooms: () => send({ type: 'room:list' }),
    createRoom: (playerName: string, teamCode: import('../game/teams').TeamCode, totalOvers: number, battingFirst: 'A' | 'B') =>
      send({ type: 'room:create', playerId, playerName, teamCode, totalOvers, battingFirst }),
    joinRoom: (roomCode: string, playerName: string, teamCode?: import('../game/teams').TeamCode) =>
      send({ type: 'room:join', roomCode, playerId, playerName, teamCode }),
    leaveRoom: () => send({ type: 'room:leave' }),
    updateSettings: (totalOvers?: number, battingFirst?: 'A' | 'B', teamCode?: import('../game/teams').TeamCode) =>
      send({ type: 'room:update_settings', totalOvers, battingFirst, teamCode }),
    startMatch: () => send({ type: 'match:start' }),
    rematch: () => send({ type: 'match:rematch' }),
    startSecondInnings: () => send({ type: 'innings:start_second' }),
    bowlDelivery: (plan: DeliveryPlan) => send({ type: 'delivery:bowl', plan }),
    sendSwing: (shot: ShotInput, contactPos: Vec3) => send({ type: 'shot:swing', shot, contactPos }),
    sendChat: (text: string) => send({ type: 'chat:send', text }),
  };
}
