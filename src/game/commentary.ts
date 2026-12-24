import type { DeliveryOutcome, MatchState } from './types';
import { DELIVERIES } from './tactics';

// Use the state at release. Strike and even innings can change before the
// ball reaches the rope on a network client.
export function callDelivery(m: MatchState | undefined, ball: DeliveryOutcome) {
  if (!m) return ball.commentary;
  const inn = m.currentInnings;
  const bat = inn.batterStats[inn.strikerIndex];
  const name = bat?.shortName ?? 'The batter';
  const bowler = inn.bowlerStats[inn.bowlerIndex]?.shortName ?? 'The bowler';
  const needed = m.targetRuns === null ? null : m.targetRuns - inn.runs - ball.runs;
  const left = inn.maxOvers * 6 - inn.legalBalls - Number(!ball.isExtra);
  const shot = ball.shotName?.toLowerCase();
  const type = DELIVERIES.find(d=>d.type===ball.deliveryType)?.name.toLowerCase() ?? 'delivery';
  const where = ball.fielderName?.toLowerCase();
  if (ball.noBall) {
    if(needed!==null && needed<=0) return 'No ball. That settles the chase!';
    const detail=ball.protectedWicket ? ' Not out!' : ball.runs>1 ? ' '+(ball.runs-1)+' off the bat.' : '';
    return 'No ball ('+ball.noBall.toLowerCase()+').'+detail+' Free hit next.';
  }
  if (ball.protectedWicket) return ball.protectedWicket==='caught' ? 'Caught, but it is a free hit. No wicket.' : 'Stumps down on a free hit. Not out!';
  if (needed !== null && needed <= 0) {
    return ball.isExtra ? 'A wide settles it! That’s the chase.' : name + ' hits the winning runs for ' + inn.battingTeamCode + '!';
  }
  if (ball.isWicket) {
    if (inn.currentOverLog.slice(-2).filter(b=>b.isWicket).length === 2) return 'Three in three! A hat-trick for ' + bowler + '!';
    if (ball.kind === 'caught') return 'Taken at ' + (where ?? 'the rope') + '! ' + name + ' goes for ' + (bat?.runs ?? 0) + '.';
    return shot==='leave' ? 'Left it alone and lost off stump!' : bowler + ' beats the bat. The stumps are down!';
  }
  if (ball.kind==='wide' && inn.freeHit) return 'Wide! The free hit carries over.';
  if (ball.isExtra) return 'Too wide from ' + bowler + '. One more to bowl.';
  if (bat && bat.runs < 100 && bat.runs+ball.runs >= 100) return 'A hundred for ' + name + ' from ' + (bat.balls+1) + ' balls!';
  if (bat && bat.runs < 50 && bat.runs+ball.runs >= 50) return 'That brings up fifty for ' + name + '!';
  if (needed && left>0 && left<=6) return (ball.runs ? ball.runs + ' off that one. ' : 'Dot ball. ') + needed + ' needed from ' + left + '.';
  if (ball.kind==='six') return name + ' clears the rope! ' + ball.distanceMeters + ' metres on the full.';
  if (ball.kind==='four') return shot ? 'Four! That ' + shot + ' splits the field.' : 'Past the last fielder and away for four!';
  if (ball.kind==='run') return ball.runs===1 ? (where ? 'One to ' + where + '. They turn down a second.' : 'A quick single into the gap.') :
      ball.runs===2 ? 'They turn quickly and get back for two.' : 'A long chase in the deep. They run three!';
  if (shot==='leave') return name + ' lets it through to the keeper.';
  if (ball.timing==='miss') return 'Beaten by the ' + type + ' from ' + bowler + '.';
  if (where) return 'Straight to ' + where + '. No run there.';
  return shot?.includes('defence') ? 'Soft hands. The ball drops by the crease.' : 'No way through the ring this time.';
}
