import assert from 'node:assert/strict';
import {test} from 'node:test';
import {adjudicate,winningPenalty} from './umpire';
import {createDeliveryPreset, predictDeliveryTrajectory, isWideDelivery} from './physics';
import {applyDeliveryOutcome, createMatchState, startSecondInnings} from './rules';
import {fieldFromIds,validField,manualSpot,FIELDS} from './tactics';
import {getTeam,IPL_CODES,INTERNATIONAL_CODES,getTeamBowlers} from './teams';
import type {DeliveryOutcome,MatchState,DeliveryPlan} from './types';

const fresh=(ipl=false)=>createMatchState({mode:'solo',totalOvers:1,
  teamACode:ipl?'CSK':'IND',teamBCode:ipl?'MI':'AUS'});
const yorker=createDeliveryPreset('yorker',0,8.1);
const overstep={...yorker,frontFootOverstep:true};
const wide=createDeliveryPreset('fast',1.25,4);
const bouncer=createDeliveryPreset('bouncer',0,-1);
const hit=(runs:number, caught=false):DeliveryOutcome=>({
  kind:caught?'caught':runs===6?'six':runs===4?'four':runs?'run':'dot',
  runs,isExtra:false,isWicket:caught,timing:'perfect',distanceMeters:20,
  exitSpeedKph:92,shotAngleDeg:15,commentary:'',
});
function play(m:MatchState,p:DeliveryPlan,contact?:DeliveryOutcome) {
  const result=winningPenalty(p,predictDeliveryTrajectory(p),m) ?? adjudicate(p,predictDeliveryTrajectory(p),m.currentInnings,contact);
  return applyDeliveryOutcome(m,result).nextMatch;
}

test('all 249 IPL registrations are distinct and every team has a playable XI',()=>{
  const ids=new Set<string>();
  assert.equal(IPL_CODES.length,10);
  assert.equal(INTERNATIONAL_CODES.length,8);
  for (const code of [...IPL_CODES,...INTERNATIONAL_CODES]) {
    const t=getTeam(code);
    assert.equal(t.players.length,11,code);
    assert.ok(t.players.some(p=>p.role==='WK'),code);
    assert.ok(getTeamBowlers(code).length>=4,code);
    if(!IPL_CODES.includes(code)) continue;
    assert.ok(t.players.filter(p=>p.overseas).length<=4,code);
    assert.equal(t.squad?.length,code==='MI'?24:25);
    t.squad!.forEach(p=>ids.add(p.id));
  }
  assert.equal(ids.size,249);
});

test('manual positions use the same metres in a validated formation',()=>{
  const layout=FIELDS[0].ids.slice();
  layout[1]=manualSpot(16.68,3.91);
  assert.ok(validField(layout));
  assert.equal(fieldFromIds(layout)[2].baseX,16.7);
  assert.equal(fieldFromIds(layout)[2].baseZ,3.9);
  for(const invalid of [manualSpot(0,0),manualSpot(64,0),manualSpot(2.7,14.8),'@NaN,0','@0,1e100']) {
    layout[1]=invalid;
    assert.ok(!validField(layout));
  }
});

test('unreachable wides use line, height and guard, and are revoked by contact',()=>{
  assert.equal(play(fresh(),wide).currentInnings.wides,1);
  assert.equal(play(fresh(),wide,hit(4)).currentInnings.wides,0);
  assert.equal(play(fresh(),createDeliveryPreset('fast',-.85,4)).currentInnings.wides,1);
  assert.equal(play(fresh(),createDeliveryPreset('bouncer',0,-2.5)).currentInnings.wides,1);
  const point={x:.97,y:.4,z:8.84};
  assert.ok(isWideDelivery(point));
  assert.ok(!isWideDelivery(point,.23));
  assert.ok(!isWideDelivery({...point,x:.81},-.35));
});

test('no ball overrides a wide, awards the penalty separately and protects the stumps',()=>{
  const innings=play(fresh(),{...wide,frontFootOverstep:true}).currentInnings;
  assert.deepEqual([innings.runs,innings.wides,innings.noBalls,innings.legalBalls],[1,0,1,0]);
  const bowled=play(fresh(),overstep).currentInnings;
  assert.equal(bowled.wickets,0);
  assert.ok(bowled.freeHit);
  for(const n of [1,2,4,6]){
    const i=play(fresh(),overstep,hit(n)).currentInnings;
    assert.equal(i.batterStats[0].runs,n);
    assert.equal(i.bowlerStats[0].runsConceded,n+1);
    assert.equal(i.runs,n+1);
    assert.equal(i.extras,1);
    assert.equal(i.strikerIndex,n%2);
    assert.equal(i.ballLog[0].label,'Nb+'+n);
    assert.equal(i.sixes,Number(n===6));
    assert.equal(i.fours,Number(n===4));
    assert.equal(!!i.fieldLock,n%2===0);
  }
});

test('free hit survives illegal balls, cancels catches and bowled, then expires',()=>{
  let m=play(fresh(),overstep,hit(0,true));
  m=play(m,wide);
  m=play(m,overstep);
  assert.deepEqual([m.currentInnings.freeHit,m.currentInnings.legalBalls,m.currentInnings.extras],[true,0,3]);
  assert.equal(play(m,yorker).currentInnings.wickets,0);
  m=play(m,yorker,hit(0,true));
  assert.equal(m.currentInnings.wickets,0);
  assert.equal(m.currentInnings.freeHit,false);
  assert.equal(m.currentInnings.fieldLock,undefined);
  assert.equal(play(m,yorker).currentInnings.wickets,1);
});

test('short ball limits differ in international and IPL fixtures',()=>{
  for(const ipl of [true,false]){
    let m=fresh(ipl);
    for(let i=0;i<(ipl?2:1);i++) m=play(m,bouncer);
    assert.equal(m.currentInnings.noBalls,0);
    assert.equal(play(m,bouncer).currentInnings.noBalls,1);
    while(!m.firstInningsSummary) m=play(m,yorker,hit(0));
    assert.equal(m.currentInnings.shortBalls,0);
  }
});

test('the sixth ball is re-bowled after a wide and no ball, and an extra can win a chase',()=>{
  let m=fresh();
  for(let i=0;i<5;i++) m=play(m,yorker,hit(0));
  m=play(play(m,wide),overstep);
  assert.equal(m.currentInnings.legalBalls,5);
  assert.equal(m.firstInningsSummary,null);
  m=startSecondInnings(play(m,yorker));
  assert.equal(m.targetRuns,3);
  m=play(play(play(m,wide),wide),wide);
  assert.equal(m.winner,'B');
  assert.equal(m.currentInnings.legalBalls,0);
});

test('a no-ball with scores level ends the chase before a six can be scored',()=>{
  const chase=startSecondInnings(fresh(true));
  const m=play(chase,overstep,hit(6));
  assert.equal(m.winner,'B');
  const i=m.currentInnings;
  assert.deepEqual([i.runs,i.extras,i.legalBalls,i.sixes,i.batterStats[0].balls,i.freeHit],[1,1,0,0,0,false]);
});
