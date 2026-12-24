import type { DeliveryOutcome, DeliveryPlan, InningsState, MatchState } from './types';
import { isWideDelivery, predictDeliveryTrajectory } from './physics';
import { FIELDS, validField } from './tactics';
import { isIPL } from './teams';

export type Prediction = ReturnType<typeof predictDeliveryTrajectory>;

// Both renderers and the room server resolve the same ball at the crease.
// For a hit, "contact" carries the simulated catch, stop or boundary.
// No-ball penalties are separate from the runs off the bat.
export function adjudicate(plan:DeliveryPlan, prediction:Prediction, innings?:InningsState,
                          contact?:DeliveryOutcome, shuffle=0):DeliveryOutcome {
  const crease=prediction.atCrease;
  const shortBall=plan.speedKph>=110 && prediction.creaseBounces>0 && crease.y>1.45;
  const allowed=innings && isIPL(innings.bowlingTeamCode)?2:1;
  const reason = plan.frontFootOverstep ? 'Front foot'
    : prediction.creaseBounces>1 ? 'Double bounce'
    : !prediction.creaseBounces && crease.y>1 ? 'High full toss'
    : shortBall && (innings?.shortBalls??0)>=allowed ? 'Bouncer limit' : undefined;
  const field = innings?.fieldLock ?? (plan.field && validField(plan.field) ? plan.field : FIELDS[0].ids);
  const raw:DeliveryOutcome = contact ?? {
    kind:prediction.hitsStumps?'bowled':'dot', isWicket:prediction.hitsStumps, isExtra:false,
    runs:0, timing:'miss', exitSpeedKph:0, distanceMeters:0, shotAngleDeg:0,
    commentary:prediction.hitsStumps?'Bowled!':'Through to the keeper.',
  };
  const result:DeliveryOutcome={...raw,field,shortBall,deliveryType:plan.type,deliverySpeedKph:plan.speedKph};
  if (!contact && !prediction.hitsStumps && !reason && isWideDelivery(crease,shuffle)) {
    return {...result,kind:'wide',timing:null,runs:1,isExtra:true,commentary:'Wide. One extra.'};
  }
  if ((reason || innings?.freeHit) && (raw.kind==='caught' || raw.kind==='bowled')) {
    result.protectedWicket=raw.kind;
    result.kind='dot';
    result.isWicket=false;
    result.runs=0;
    result.commentary='Free hit. No dismissal.';
  }
  if(reason){
    result.noBall=reason;
    result.isExtra=true;
    result.runs++;
    result.commentary='No ball. Free hit to follow.';
  }
  return result;
}

export function runsOffBat(ball:DeliveryOutcome) {
  return ball.kind==='wide' ? 0 : Math.max(0,ball.runs-Number(!!ball.noBall));
}

// IPL 16.5.1 and 21.15. The penalty is instant. When scores are level,
// play ends before any subsequent contact can contribute to the chase.
export function winningPenalty(plan:DeliveryPlan,prediction:Prediction,match?:MatchState) {
  if(!match || match.inningsNumber!==2 || match.targetRuns!==match.currentInnings.runs+1) return;
  const call=adjudicate(plan,prediction,match.currentInnings);
  if(!call.noBall) return;
  return {...call,protectedWicket:undefined,timing:null,commentary:'The no-ball wins the match.'};
}
