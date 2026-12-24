import { FIELDS,manualSpot } from './tactics';
import type { DeliveryPlan } from './types';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import { CricketRoomManager } from '../../server/rooms';
import type { ClientMessage, ServerMessage } from '../shared/protocol';
import { createDeliveryPreset, predictDeliveryTrajectory } from './physics';

function twoClients() {
  const room = new CricketRoomManager();
  const player = () => {
    const messages: ServerMessage[] = [];
    const socket = { readyState: 1, OPEN: 1, send(data: string) { messages.push(JSON.parse(data)); } } as WebSocket;
    return {
      send: (msg: ClientMessage) => room.handleMessage(socket, JSON.stringify(msg)),
      latest: () => messages.at(-1),
    };
  };
  return {host:player(),guest:player()};
}

test('two room clients receive the same contact, score and wicket', () => {
  const {host,guest}=twoClients();
  host.send({ type: 'room:create', playerId: 'a', playerName: 'Blue', teamCode: 'IND', totalOvers: 1, battingFirst: 'A' });
  const lobby = host.latest();
  assert.ok(lobby?.type === 'room:state');
  guest.send({ type: 'room:join', playerId: 'b', playerName: 'Gold', teamCode: 'AUS', roomCode: lobby.room.code });
  host.send({ type: 'match:start' });
  const plan = createDeliveryPreset('yorker', 0, 8.1);
  const swing = (offset: number) => {
    guest.send({ type: 'delivery:bowl', plan });
    host.send({ type: 'shot:swing', shot: {
      aimAngleDeg: 0, loft: true, footwork: 'front', swingTimeOffsetSec: offset,
    }, contactPos: { x: 2, y: 8, z: -1 } });
    const result = host.latest();
    assert.ok(result?.type === 'delivery:resolved');
    assert.deepEqual(result, guest.latest());
    assert.deepEqual(result.hitOrigin, predictDeliveryTrajectory(plan).idealContactPos);
    return result;
  };
  const hit = swing(0);
  assert.equal(hit.outcome.kind, 'six');
  assert.equal(hit.match.currentInnings.runs, 6);
  const miss = swing(0.4);
  assert.equal(miss.outcome.kind, 'bowled');
  assert.equal(miss.match.currentInnings.legalBalls, 2);
  assert.equal(miss.match.currentInnings.wickets, 1);
});

test('IPL rooms keep both clients on the same custom field through a no-ball and wide',()=>{
  const {host,guest}=twoClients();
  host.send({type:'room:create',playerId:'a',playerName:'A',teamCode:'CSK',totalOvers:1,battingFirst:'A'});
  const lobby=host.latest();
  assert.ok(lobby?.type==='room:state');
  guest.send({type:'room:join',playerId:'b',playerName:'B',teamCode:'IND',roomCode:lobby.room.code});
  guest.send({type:'room:update_settings',teamCode:'MI'});
  guest.send({type:'room:update_settings',teamCode:'CSK'});
  guest.send({type:'room:update_settings',teamCode:'AUS'});
  host.send({type:'match:start'});
  const field=[...FIELDS[0].ids];
  field[7]=manualSpot(12,-39);
  function leave(plan:DeliveryPlan,lock:boolean) {
    guest.send({type:'delivery:bowl',plan});
    const start=host.latest();
    assert.ok(start?.type==='delivery:started');
    assert.deepEqual(start,guest.latest());
    assert.deepEqual(start.plan.field,lock?field:plan.field);
    host.send({type:'shot:swing',shot:{shotId:'leave',aimAngleDeg:0,loft:false,footwork:'back',swingTimeOffsetSec:0},
      contactPos:{x:0,y:0,z:0}});
    const reply=guest.latest();
    assert.ok(reply?.type==='delivery:resolved');
    assert.deepEqual(reply,host.latest());
    assert.equal(reply.match.teamACode,'CSK');
    assert.equal(reply.match.teamBCode,'MI');
    return reply.match.currentInnings;
  }
  const straight=createDeliveryPreset('yorker',0,8.1);
  const first=leave({...straight,field,frontFootOverstep:true},false);
  assert.deepEqual(first.fieldLock,field);
  assert.equal(first.noBalls,1);
  assert.equal(first.wickets,0);
  const second=leave({...createDeliveryPreset('fast',1.25,4),field:FIELDS[2].ids},true);
  assert.ok(second.freeHit);
  assert.equal(second.wides,1);
  const third=leave(straight,true);
  assert.deepEqual([third.legalBalls,third.wickets,third.runs,third.freeHit],[1,0,2,false]);
  const fourth=leave({...straight,field:FIELDS[1].ids},false);
  assert.equal(fourth.wickets,1);
});
