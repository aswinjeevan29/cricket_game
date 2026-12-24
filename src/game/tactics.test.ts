import assert from 'node:assert/strict';
import test from 'node:test';
import { DELIVERIES, FIELDS, POSITIONS, SHOTS, fieldFromIds, validField } from './tactics';
import { computeBatBallImpact, createDeliveryPreset, evaluateBallInField, predictDeliveryTrajectory } from './physics';
import { callDelivery } from './commentary';
import { createMatchState } from './rules';
import type { DeliveryOutcome } from './types';

test('all 14 fields have nine distinct outfielders and a fixed keeper', () => {
  assert.equal(FIELDS.length,14);
  assert.equal(new Set(POSITIONS.map(p=>p.id)).size,56);
  assert.equal(new Set(FIELDS.map(f=>f.ids.slice().sort().join())).size,14);
  for(const layout of FIELDS) {
    assert.ok(validField(layout.ids),layout.name);
    const lineup=fieldFromIds(layout.ids);
    assert.equal(lineup[0].id,'wk');
    assert.deepEqual(lineup.slice(1).map(f=>f.id),layout.ids);
    for(const config of lineup) assert.ok(Math.hypot(config.baseX,config.baseZ)<64);
  }
  for (const ids of [
    Array(9).fill('slip'), ['bogus',...FIELDS[0].ids.slice(1)],
    ['legslip','leggully','fine','point','cover','midoff','midon','slip','extra'],
    ['deepcover','deepextra','third','fine','longon','longoff','midon','slip','extra']
  ]) {
    assert.equal(validField(ids),false);
    assert.deepEqual(fieldFromIds(ids),fieldFromIds());
  }
});

test('setting a close catcher changes a live scoring shot into a wicket', () => {
  const origin={x:0,y:.9,z:8.65}, velocity={x:12,y:1,z:-5.2};
  const result=(field:string[])=>evaluateBallInField(origin,velocity,'perfect',fieldFromIds(field),86);
  const open=result(FIELDS[0].ids);
  const close=result(FIELDS[3].ids);
  assert.notEqual(open.outcome.kind,'caught');
  assert.equal(close.interceptFielderId,'sillypoint');
  assert.equal(close.outcome.kind,'caught');
});

test('all delivery types have distinct flight, spin direction and rebound',()=>{
  const contacts=new Map(DELIVERIES.map(({type})=>{
    const p=predictDeliveryTrajectory(createDeliveryPreset(type,0,4));
    assert.ok(Number.isFinite(p.idealContactTime) && p.bouncePoint);
    return [type,p.idealContactPos];
  }));
  assert.equal(new Set([...contacts.values()].map(p=>p.y.toFixed(5))).size,16);
  assert.ok(contacts.get('topspin')!.y>contacts.get('flipper')!.y);
  assert.ok(contacts.get('legbreak')!.x>0 && contacts.get('googly')!.x<0);
});

test('35 strokes have distinct contact behaviour including a deliberate leave',()=>{
  const velocities = new Map<string,number>();
  const incoming={x:0,y:0,z:31};
  const outputs=new Set<string>();
  for(const s of SHOTS) {
    const h=computeBatBallImpact(incoming,{
      shotId:s.id,footwork:s.footwork,loft:s.loft,aimAngleDeg:s.angle,swingTimeOffsetSec:0,
    },{x:0,y:(s.low+s.high)*.5,z:8.65});
    assert.equal(h.timing,s.form==='leave'?'miss':'perfect',s.name);
    const vel=h.exitVel;
    assert.ok([vel.x,vel.y,vel.z].every(Number.isFinite));
    velocities.set(s.id,Math.hypot(vel.x,vel.y,vel.z));
    outputs.add(JSON.stringify(vel));
    if(s.form==='leave') assert.deepEqual(vel,incoming);
  }
  assert.equal(outputs.size,35);
  assert.ok(velocities.get('front-foot-defence')!<velocities.get('chip-over-mid-off')!);
  assert.ok(velocities.get('chip-over-mid-off')!<velocities.get('lofted-straight-drive')!);
});

test('commentary takes the score before the ball and prioritises a successful chase',()=>{
  const m=createMatchState({mode:'solo',totalOvers:1,maxWickets:5,teamAName:'Home',teamBName:'Away'});
  m.currentInnings.batterStats[0].runs=48;
  const b:DeliveryOutcome={kind:'four',timing:'perfect',isExtra:false,isWicket:false,runs:4,
    distanceMeters:70,shotAngleDeg:0,exitSpeedKph:118,commentary:''};
  assert.match(callDelivery(m,b),/fifty/);
  m.targetRuns=3;
  assert.match(callDelivery(m,b),/winning runs/);
  assert.equal(m.currentInnings.batterStats[0].runs,48);
});

test('repeating a front-foot loft has different outcomes across lines and lengths',()=>{
  const results=new Set<string>();
  for(const x of [-.24,-.09,.07,.22,.35]) for(const z of [2.9,4,5.1,6.5,7.15]) {
    const p=predictDeliveryTrajectory(createDeliveryPreset('fast',x,z));
    const impact=computeBatBallImpact(p.contactVelocity,{
      aimAngleDeg:0,footwork:'front',loft:true,swingTimeOffsetSec:0
    },p.idealContactPos,1.12);
    const field=evaluateBallInField(p.idealContactPos,impact.exitVel,impact.timing,fieldFromIds(),0);
    results.add(field.outcome.kind);
  }
  assert.ok(results.has('six') && results.has('caught') && results.size>=3);
});
