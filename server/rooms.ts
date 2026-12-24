import { adjudicate, winningPenalty } from '../src/game/umpire';
import { fieldFromIds, validField, lookupShot, DELIVERIES } from '../src/game/tactics';
import type { WebSocket } from 'ws';
import {
  classifyCricketShotName,
  computeBatBallImpact,
  evaluateBallInField,
  predictDeliveryTrajectory,
} from '../src/game/physics';
import {
  applyDeliveryOutcome,
  createMatchState,
  startSecondInnings,
} from '../src/game/rules';
import { getTeam, competitionTeams, TEAM_CODES, TeamCode } from '../src/game/teams';
import type { DeliveryOutcome, DeliveryPlan, ShotInput, Vec3 } from '../src/game/types';
import type {
  ClientMessage,
  PublicRoomListing,
  RoomChatMessage,
  RoomPlayer,
  RoomSnapshot,
  ServerMessage,
} from '../src/shared/protocol';

interface ManagedRoom {
  snapshot: RoomSnapshot;
  sockets: Map<string, WebSocket>;
  deliveryTimer: ReturnType<typeof setTimeout> | null;
  awaitingShot: boolean;
  lastActivityAt: number;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export class CricketRoomManager {
  private rooms = new Map<string, ManagedRoom>();
  private socketMeta = new WeakMap<WebSocket, { roomCode: string; playerId: string }>();

  listPublicRooms(): PublicRoomListing[] {
    const now = Date.now();
    const results: PublicRoomListing[] = [];
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > 60 * 60 * 1000 && room.sockets.size === 0) {
        this.destroyRoom(code);
        continue;
      }
      const host = room.snapshot.players.find((p) => p.id === room.snapshot.hostId);
      results.push({
        code,
        hostName: host?.name ?? 'Host',
        hostTeamCode: host?.teamCode ?? 'IND',
        playerCount: room.snapshot.players.filter((p) => p.connected).length,
        totalOvers: room.snapshot.totalOvers,
        status: room.snapshot.status,
      });
    }
    return results.slice(0, 12);
  }

  handleMessage(ws: WebSocket, raw: string): void {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      sendJson(ws, { type: 'error', message: 'Invalid message payload.' });
      return;
    }

    switch (msg.type) {
      case 'room:list':
        sendJson(ws, { type: 'room:list', rooms: this.listPublicRooms() });
        break;
      case 'room:create':
        this.createRoom(ws, msg.playerId, msg.playerName, msg.teamCode, msg.totalOvers, msg.battingFirst);
        break;
      case 'room:join':
        this.joinRoom(ws, msg.roomCode, msg.playerId, msg.playerName, msg.teamCode);
        break;
      case 'room:leave':
        this.leaveSocket(ws);
        sendJson(ws, { type: 'room:left' });
        break;
      case 'room:update_settings':
        this.updateSettings(ws, msg.totalOvers, msg.battingFirst, msg.teamCode);
        break;
      case 'room:toggle_ready':
        this.toggleReady(ws, msg.ready);
        break;
      case 'match:start':
        this.startMatch(ws);
        break;
      case 'match:rematch':
        this.rematch(ws);
        break;
      case 'innings:start_second':
        this.beginSecondInnings(ws);
        break;
      case 'delivery:bowl':
        this.bowlDelivery(ws, msg.plan);
        break;
      case 'shot:swing':
        this.resolveSwing(ws, msg.shot);
        break;
      case 'chat:send':
        this.sendChat(ws, msg.text);
        break;
    }
  }

  handleDisconnect(ws: WebSocket): void {
    const meta = this.socketMeta.get(ws);
    if (!meta) return;
    const room = this.rooms.get(meta.roomCode);
    if (!room) return;

    if (room.sockets.get(meta.playerId) === ws) {
      room.sockets.delete(meta.playerId);
      const player = room.snapshot.players.find((p) => p.id === meta.playerId);
      if (player) {
        player.connected = false;
      }
      room.lastActivityAt = Date.now();
      this.broadcastState(room);
    }

    if (room.sockets.size === 0 && room.snapshot.status === 'lobby') {
      this.destroyRoom(meta.roomCode);
    }
  }

  private leaveSocket(ws: WebSocket): void {
    const meta = this.socketMeta.get(ws);
    if (!meta) return;
    const room = this.rooms.get(meta.roomCode);
    this.socketMeta.delete(ws);
    if (!room) return;

    if (room.sockets.get(meta.playerId) === ws) {
      room.sockets.delete(meta.playerId);
    }

    if (room.snapshot.status === 'lobby') {
      room.snapshot.players = room.snapshot.players.filter((p) => p.id !== meta.playerId);
      if (room.snapshot.hostId === meta.playerId && room.snapshot.players.length > 0) {
        room.snapshot.hostId = room.snapshot.players[0].id;
      }
    } else {
      const p = room.snapshot.players.find((pl) => pl.id === meta.playerId);
      if (p) p.connected = false;
    }

    if (room.snapshot.players.length === 0 || room.sockets.size === 0) {
      if (room.snapshot.status === 'lobby') {
        this.destroyRoom(meta.roomCode);
        return;
      }
    }
    this.broadcastState(room);
  }

  private createRoom(
    ws: WebSocket,
    playerId: string,
    playerName: string,
    teamCode: TeamCode | undefined,
    totalOvers: number,
    battingFirst: 'A' | 'B',
  ): void {
    this.leaveSocket(ws);
    const cleanName = (playerName || 'Captain').trim().slice(0, 18) || 'Captain';
    const safeOvers = [1, 2, 5].includes(totalOvers) ? totalOvers : 2;
    const safeTeam: TeamCode = teamCode && TEAM_CODES.includes(teamCode) ? teamCode : 'IND';
    const code = generateRoomCode(new Set(this.rooms.keys()));

    const host: RoomPlayer = {
      id: playerId,
      name: cleanName,
      team: 'A',
      teamCode: safeTeam,
      connected: true,
      ready: true,
    };

    const room: ManagedRoom = {
      snapshot: {
        code,
        hostId: playerId,
        totalOvers: safeOvers,
        battingFirst: battingFirst === 'B' ? 'B' : 'A',
        status: 'lobby',
        phase: 'aiming',
        players: [host],
        match: null,
        pendingDelivery: null,
        lastOutcome: null,
        chat: [],
        deliverySeq: 0,
      },
      sockets: new Map([[playerId, ws]]),
      deliveryTimer: null,
      awaitingShot: false,
      lastActivityAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.socketMeta.set(ws, { roomCode: code, playerId });
    this.broadcastState(room);
  }

  private joinRoom(
    ws: WebSocket,
    rawCode: string,
    playerId: string,
    playerName: string,
    teamCode?: TeamCode,
  ): void {
    const code = (rawCode || '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      sendJson(ws, { type: 'error', message: `Room "${code}" not found.` });
      return;
    }

    this.leaveSocket(ws);
    const cleanName = (playerName || 'Player').trim().slice(0, 18) || 'Player';
    const hostCode = room.snapshot.players[0]?.teamCode ?? 'IND';
    const choices=competitionTeams(hostCode);
    const safeTeam=teamCode && teamCode!==hostCode && choices.includes(teamCode)
      ? teamCode : choices.find(c=>c!==hostCode)!;
    const existing = room.snapshot.players.find((p) => p.id === playerId);

    if (existing) {
      existing.connected = true;
      existing.name = cleanName;
      // Reconnect with the original team, even if the lobby defaults changed.
    } else if (room.snapshot.players.length < 2) {
      room.snapshot.players.push({
        id: playerId,
        name: cleanName,
        team: 'B',
        teamCode: safeTeam,
        connected: true,
        ready: true,
      });
    } else {
      sendJson(ws, { type: 'error', message: `Room "${code}" is already full (2/2 players).` });
      return;
    }

    room.sockets.set(playerId, ws);
    room.lastActivityAt = Date.now();
    this.socketMeta.set(ws, { roomCode: code, playerId });
    this.broadcastState(room);
  }

  private updateSettings(ws: WebSocket, totalOvers?: number, battingFirst?: 'A' | 'B', teamCode?: TeamCode): void {
    const room = this.getAuthorizedRoom(ws);
    if (!room) return;
    if (room.room.snapshot.status !== 'lobby') return;

    if (teamCode && TEAM_CODES.includes(teamCode)) {
      const me = room.room.snapshot.players.find((p) => p.id === room.meta.playerId);
      const opponent=room.room.snapshot.players.find(p=>p.id!==room.meta.playerId);
      if (me && teamCode!==opponent?.teamCode && competitionTeams(me.teamCode).includes(teamCode)) {
        me.teamCode=teamCode;
      }
    }

    if (room.meta.playerId === room.room.snapshot.hostId) {
      if (totalOvers && [1, 2, 5].includes(totalOvers)) {
        room.room.snapshot.totalOvers = totalOvers;
      }
      if (battingFirst === 'A' || battingFirst === 'B') {
        room.room.snapshot.battingFirst = battingFirst;
      }
    }
    this.broadcastState(room.room);
  }

  private toggleReady(ws: WebSocket, ready: boolean): void {
    const auth = this.getAuthorizedRoom(ws);
    if (!auth) return;
    const p = auth.room.snapshot.players.find((pl) => pl.id === auth.meta.playerId);
    if (!p) return;
    p.ready = ready;
    this.broadcastState(auth.room);
  }

  private startMatch(ws: WebSocket): void {
    const auth = this.getAuthorizedRoom(ws);
    if (!auth) return;
    const { room, meta } = auth;
    if (meta.playerId !== room.snapshot.hostId) return;
    if (room.snapshot.players.length < 2) {
      sendJson(ws, { type: 'error', message: 'Wait for a friend to join before starting.' });
      return;
    }

    const pA = room.snapshot.players.find((p) => p.team === 'A');
    const pB = room.snapshot.players.find((p) => p.team === 'B');
    const codeA = pA?.teamCode ?? 'IND';
    const codeB = pB?.teamCode ?? 'AUS';
    room.snapshot.match = createMatchState({
      mode: 'multiplayer',
      totalOvers: room.snapshot.totalOvers,
      maxWickets: 5,
      teamACode: codeA,
      teamBCode: codeB,
      teamAName: getTeam(codeA).name,
      teamBName: getTeam(codeB).name,
      battingFirst: room.snapshot.battingFirst,
    });
    room.snapshot.status = 'playing';
    room.snapshot.phase = 'aiming';
    room.snapshot.pendingDelivery = null;
    room.snapshot.lastOutcome = null;
    room.snapshot.deliverySeq = 0;
    room.awaitingShot = false;
    this.clearDeliveryTimer(room);
    this.broadcastState(room);
  }

  private rematch(ws: WebSocket): void {
    const auth = this.getAuthorizedRoom(ws);
    if (!auth) return;
    const { room } = auth;
    if (room.snapshot.players.length < 2) return;

    const pA = room.snapshot.players.find((p) => p.team === 'A');
    const pB = room.snapshot.players.find((p) => p.team === 'B');
    const codeA = pA?.teamCode ?? 'IND';
    const codeB = pB?.teamCode ?? 'AUS';
    room.snapshot.battingFirst = room.snapshot.battingFirst === 'A' ? 'B' : 'A';
    room.snapshot.match = createMatchState({
      mode: 'multiplayer',
      totalOvers: room.snapshot.totalOvers,
      maxWickets: 5,
      teamACode: codeA,
      teamBCode: codeB,
      teamAName: getTeam(codeA).name,
      teamBName: getTeam(codeB).name,
      battingFirst: room.snapshot.battingFirst,
    });
    room.snapshot.status = 'playing';
    room.snapshot.phase = 'aiming';
    room.snapshot.pendingDelivery = null;
    room.snapshot.lastOutcome = null;
    room.awaitingShot = false;
    this.clearDeliveryTimer(room);
    this.broadcastState(room);
  }

  private beginSecondInnings(ws: WebSocket): void {
    const auth = this.getAuthorizedRoom(ws);
    if (!auth) return;
    const { room } = auth;
    if (room.snapshot.status !== 'innings_break' || !room.snapshot.match) return;

    room.snapshot.match = startSecondInnings(room.snapshot.match);
    room.snapshot.status = 'playing';
    room.snapshot.phase = 'aiming';
    room.snapshot.pendingDelivery = null;
    room.snapshot.lastOutcome = null;
    room.awaitingShot = false;
    this.clearDeliveryTimer(room);
    this.broadcastState(room);
  }

  private bowlDelivery(ws: WebSocket, plan: DeliveryPlan): void {
    const auth = this.getAuthorizedRoom(ws);
    if (!auth) return;
    const { room, meta } = auth;
    const match = room.snapshot.match;
    if (!match || room.snapshot.status !== 'playing') return;
    if (room.awaitingShot) return;

    const player = room.snapshot.players.find((p) => p.id === meta.playerId);
    if (!player || player.team !== match.currentInnings.bowlingTeam) {
      sendJson(ws, { type: 'error', message: 'Not your turn to bowl.' });
      return;
    }

    const sanitizedPlan: DeliveryPlan = {
      type: DELIVERIES.find(d => d.type === plan.type)?.type ?? 'fast',
      field: match.currentInnings.fieldLock ?? (plan.field && validField(plan.field) ? [...plan.field] : undefined),
      frontFootOverstep: plan.frontFootOverstep===true,
      targetX: Math.max(-1.25, Math.min(1.25, Number(plan.targetX) || 0)),
      targetZ: Math.max(-2.5, Math.min(8.3, Number.isFinite(plan.targetZ) ? plan.targetZ : 4)),
      speedKph: Math.max(78, Math.min(156, Number(plan.speedKph) || 135)),
      swingForce: Math.max(-1, Math.min(1, Number(plan.swingForce) || 0)),
      spinRpm: Math.max(-2800, Math.min(2800, Number(plan.spinRpm) || 0)),
    };

    room.snapshot.deliverySeq += 1;
    room.snapshot.pendingDelivery = sanitizedPlan;
    room.snapshot.phase = 'in_flight';
    room.awaitingShot = true;
    room.lastActivityAt = Date.now();

    const seq = room.snapshot.deliverySeq;
    const serverTime = Date.now();

    this.broadcast(room, {
      type: 'delivery:started',
      deliverySeq: seq,
      plan: sanitizedPlan,
      serverTime,
    });

    // Server safety timeout: if batter never swings, evaluate left-alone ball
    this.clearDeliveryTimer(room);
    room.deliveryTimer = setTimeout(() => {
      if (room.awaitingShot && room.snapshot.deliverySeq === seq && room.snapshot.pendingDelivery) {
        this.finalizeDelivery(room, room.snapshot.pendingDelivery, null);
      }
    }, 3400);
  }

  private resolveSwing(ws: WebSocket, shot: ShotInput): void {
    const auth = this.getAuthorizedRoom(ws);
    if (!auth) return;
    const { room, meta } = auth;
    const match = room.snapshot.match;
    if (!match || !room.awaitingShot || !room.snapshot.pendingDelivery) return;

    const player = room.snapshot.players.find((p) => p.id === meta.playerId);
    if (!player || player.team !== match.currentInnings.battingTeam) {
      return;
    }

    this.finalizeDelivery(room, room.snapshot.pendingDelivery, shot);
  }

  private finalizeDelivery(
    room: ManagedRoom,
    plan: DeliveryPlan,
    shot: ShotInput | null,
  ): void {
    if (!room.snapshot.match || !room.awaitingShot) return;
    room.awaitingShot = false;
    this.clearDeliveryTimer(room);

    const pred = predictDeliveryTrajectory(plan);
    const hitOrigin = pred.idealContactPos;
    const innings = room.snapshot.match.currentInnings;
    const striker = getTeam(innings.battingTeamCode).players[innings.strikerIndex];
    let exitVel: Vec3 | null = null;
    let contact: DeliveryOutcome | undefined;

    const penalty=winningPenalty(plan,pred,room.snapshot.match);
    const impact = !penalty && shot && Number.isFinite(shot.aimAngleDeg)
      ? computeBatBallImpact(pred.contactVelocity, shot, hitOrigin, striker.battingPower)
      : null;
    if (shot && impact && impact.timing !== 'miss') {
      exitVel = impact.exitVel;
      const result = evaluateBallInField(hitOrigin, exitVel, impact.timing, fieldFromIds(plan.field), shot.aimAngleDeg);
      contact = {
        ...result.outcome,
        shotName: lookupShot(shot.shotId)?.name ?? classifyCricketShotName(shot.aimAngleDeg, shot.footwork, shot.loft),
        timingOffsetMs: Math.round(shot.swingTimeOffsetSec * 1000),
        deliveryType: plan.type,
        deliverySpeedKph: plan.speedKph,
      };
    }
    const outcome = penalty ?? adjudicate(plan,pred,innings,contact,shot?.creaseOffsetX);

    const applied = applyDeliveryOutcome(room.snapshot.match, outcome);
    room.snapshot.match = applied.nextMatch;
    room.snapshot.lastOutcome = outcome;
    room.snapshot.pendingDelivery = null;

    if (applied.matchEnded) {
      room.snapshot.status = 'match_over';
      room.snapshot.phase = 'match_over';
    } else if (applied.inningsEnded) {
      room.snapshot.status = 'innings_break';
      room.snapshot.phase = 'innings_break';
    } else {
      room.snapshot.phase = 'aiming';
    }

    this.broadcast(room, {
      type: 'delivery:resolved',
      deliverySeq: room.snapshot.deliverySeq,
      plan,
      shot,
      exitVel,
      hitOrigin,
      outcome,
      match: applied.nextMatch,
      inningsEnded: applied.inningsEnded,
      matchEnded: applied.matchEnded,
    });
  }

  private sendChat(ws: WebSocket, rawText: string): void {
    const auth = this.getAuthorizedRoom(ws);
    if (!auth) return;
    const text = (rawText || '').trim().slice(0, 120);
    if (!text) return;
    const player = auth.room.snapshot.players.find((p) => p.id === auth.meta.playerId);
    const msg: RoomChatMessage = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderName: player?.name ?? 'Player',
      senderTeam: player?.team ?? null,
      text,
      timestamp: Date.now(),
    };
    auth.room.snapshot.chat = [...auth.room.snapshot.chat.slice(-24), msg];
    this.broadcast(auth.room, { type: 'chat:message', message: msg });
  }

  private getAuthorizedRoom(ws: WebSocket): { room: ManagedRoom; meta: { roomCode: string; playerId: string } } | null {
    const meta = this.socketMeta.get(ws);
    if (!meta) return null;
    const room = this.rooms.get(meta.roomCode);
    if (!room) return null;
    return { room, meta };
  }

  private broadcastState(room: ManagedRoom): void {
    for (const [playerId, sock] of room.sockets.entries()) {
      sendJson(sock, { type: 'room:state', room: room.snapshot, yourId: playerId });
    }
  }

  private broadcast(room: ManagedRoom, msg: ServerMessage): void {
    for (const sock of room.sockets.values()) {
      sendJson(sock, msg);
    }
  }

  private clearDeliveryTimer(room: ManagedRoom): void {
    if (room.deliveryTimer) {
      clearTimeout(room.deliveryTimer);
      room.deliveryTimer = null;
    }
  }

  private destroyRoom(code: string): void {
    const room = this.rooms.get(code);
    if (room) {
      this.clearDeliveryTimer(room);
      this.rooms.delete(code);
    }
  }
}
