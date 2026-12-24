import { runsOffBat } from './umpire';
import { fieldFromIds, SHOTS, FIELDS } from './tactics';
import {
  BallHistoryEntry,
  BatterStat,
  BowlerStat,
  DeliveryOutcome,
  DeliveryPlan,
  DeliveryType,
  FielderConfig,
  InningsState,
  MatchState,
  ShotInput,
} from './types';
import { createDeliveryPreset, predictDeliveryTrajectory } from './physics';
import { getTeam, getTeamBowlers, TeamCode } from './teams';

/**
 * Balanced classic attacking cricket field setting (9 outfielders + wicketkeeper).
 */
export const STANDARD_FIELD: FielderConfig[] = fieldFromIds();

function createBatterStats(teamCode: TeamCode): BatterStat[] {
  return getTeam(teamCode).players.map((p) => ({
    playerId: p.id,
    name: p.name,
    shortName: p.shortName,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
    dismissalText: 'not out',
  }));
}

function createBowlerStats(teamCode: TeamCode): BowlerStat[] {
  return getTeamBowlers(teamCode).map((p) => ({
    playerId: p.id,
    name: p.name,
    shortName: p.shortName,
    ballsBowled: 0,
    runsConceded: 0,
    wickets: 0,
  }));
}

export function createInningsState(
  battingTeam: 'A' | 'B',
  bowlingTeam: 'A' | 'B',
  battingTeamCode: string,
  bowlingTeamCode: string,
  maxOvers: number,
  maxWickets: number,
): InningsState {
  const batCode = (battingTeamCode as TeamCode) || 'IND';
  const bowlCode = (bowlingTeamCode as TeamCode) || 'AUS';
  return {
    battingTeam,
    bowlingTeam,
    battingTeamCode: batCode,
    bowlingTeamCode: bowlCode,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    maxOvers,
    maxWickets,
    fours: 0,
    sixes: 0,
    extras: 0,
    wides: 0, noBalls: 0, shortBalls: 0, freeHit:false,
    bestShotMeters: 0,
    bestShotSpeedKph: 0,
    overRuns: [0],
    ballLog: [],
    currentOverLog: [],
    strikerIndex: 0,
    nonStrikerIndex: 1,
    nextBatterIndex: 2,
    bowlerIndex: 0,
    batterStats: createBatterStats(batCode),
    bowlerStats: createBowlerStats(bowlCode),
  };
}

export function createMatchState(options: {
  mode: 'solo' | 'multiplayer';
  totalOvers: number;
  maxWickets?: number;
  teamAName?: string;
  teamBName?: string;
  teamACode?: TeamCode;
  teamBCode?: TeamCode;
  battingFirst?: 'A' | 'B';
}): MatchState {
  const maxWickets = options.maxWickets ?? 5;
  const teamACode: TeamCode = options.teamACode ?? 'IND';
  const teamBCode: TeamCode = options.teamBCode ?? 'AUS';
  const teamAName = options.teamAName ?? getTeam(teamACode).name;
  const teamBName = options.teamBName ?? getTeam(teamBCode).name;
  const batFirst = options.battingFirst ?? 'A';
  const bowlFirst = batFirst === 'A' ? 'B' : 'A';
  const batCode = batFirst === 'A' ? teamACode : teamBCode;
  const bowlCode = bowlFirst === 'A' ? teamACode : teamBCode;

  return {
    mode: options.mode,
    inningsNumber: 1,
    totalOvers: options.totalOvers,
    maxWickets,
    targetRuns: null,
    teamAName,
    teamBName,
    teamACode,
    teamBCode,
    currentInnings: createInningsState(batFirst, bowlFirst, batCode, bowlCode, options.totalOvers, maxWickets),
    firstInningsSummary: null,
    winner: null,
    resultText: '',
  };
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completedOvers}.${rem}`;
}

export function calculateRunRate(runs: number, legalBalls: number): string {
  if (legalBalls <= 0) return '0.00';
  return ((runs / legalBalls) * 6).toFixed(2);
}

export function calculateRequiredRate(runsNeeded: number, ballsLeft: number): string {
  if (ballsLeft <= 0) return '—';
  return ((Math.max(0, runsNeeded) / ballsLeft) * 6).toFixed(2);
}

export function formatBallLabel(outcome: DeliveryOutcome): string {
  if (outcome.noBall) return outcome.runs>1 ? 'Nb+'+runsOffBat(outcome) : 'Nb';
  if (outcome.isWicket) return 'W';
  if (outcome.kind === 'wide') return 'Wd';
  if (outcome.kind === 'four') return '4';
  if (outcome.kind === 'six') return '6';
  return String(outcome.runs);
}

/**
 * Applies a completed delivery outcome immutably to MatchState, updating real
 * batter/bowler stats, rotating strike on odd runs & end-of-over, sending in the
 * next batter on wickets, and rotating bowlers each over.
 */
export function applyDeliveryOutcome(
  match: MatchState,
  outcome: DeliveryOutcome,
): { nextMatch: MatchState; inningsEnded: boolean; matchEnded: boolean } {
  const inn = match.currentInnings;
  const batRuns=runsOffBat(outcome);
  const isLegal = !outcome.isExtra;
  const chaseWon=match.inningsNumber===2 && match.targetRuns!==null && inn.runs+outcome.runs>=match.targetRuns;
  const freeHit=!chaseWon && (!!outcome.noBall || (inn.freeHit && !isLegal));
  const prevLegalBalls = inn.legalBalls;
  const nextLegalBalls = prevLegalBalls + (isLegal ? 1 : 0);

  const overIdx = Math.floor(prevLegalBalls / 6);
  const ballInOver = (prevLegalBalls % 6) + (isLegal ? 1 : 0);

  const entry: BallHistoryEntry = {
    over: overIdx + 1,
    ballInOver,
    outcome: outcome.kind,
    runs: outcome.runs,
    isWicket: outcome.isWicket,
    isExtra: outcome.isExtra,
    label: formatBallLabel(outcome),
  };

  const nextOverRuns = [...inn.overRuns];
  while (nextOverRuns.length <= overIdx) nextOverRuns.push(0);
  nextOverRuns[overIdx] += outcome.runs;

  const isOverComplete = isLegal && nextLegalBalls > 0 && nextLegalBalls % 6 === 0;
  const nextCurrentOverLog = isOverComplete ? [] : [...inn.currentOverLog, entry];

  // Update individual batter & bowler scorecards
  const nextBatterStats = inn.batterStats.map((b, i) => {
    if (i !== inn.strikerIndex) return b;
    const dismissal =
      outcome.kind === 'bowled'
        ? `b ${inn.bowlerStats[inn.bowlerIndex]?.shortName ?? ''}`
        : outcome.kind === 'caught'
        ? `c ${outcome.fielderName ?? 'sub'} b ${inn.bowlerStats[inn.bowlerIndex]?.shortName ?? ''}`
        : b.dismissalText;
    return {
      ...b,
      runs: b.runs + batRuns,
      balls: b.balls + Number(outcome.kind!=='wide' && !(outcome.noBall && outcome.timing===null)),
      fours: b.fours + (outcome.kind === 'four' ? 1 : 0),
      sixes: b.sixes + (outcome.kind === 'six' ? 1 : 0),
      out: b.out || outcome.isWicket,
      dismissalText: outcome.isWicket ? dismissal : b.dismissalText,
    };
  });

  const nextBowlerStats = inn.bowlerStats.map((bw, i) => {
    if (i !== inn.bowlerIndex) return bw;
    return {
      ...bw,
      ballsBowled: bw.ballsBowled + (isLegal ? 1 : 0),
      runsConceded: bw.runsConceded + outcome.runs,
      wickets: bw.wickets + (outcome.isWicket ? 1 : 0),
    };
  });

  // Handle next batter on wicket and strike rotation
  let strikerIndex = inn.strikerIndex;
  let nonStrikerIndex = inn.nonStrikerIndex;
  let nextBatterIndex = inn.nextBatterIndex;
  let bowlerIndex = inn.bowlerIndex;

  if (outcome.isWicket && nextBatterIndex < nextBatterStats.length) {
    strikerIndex = nextBatterIndex;
    nextBatterIndex += 1;
  } else if (batRuns % 2 === 1) {
    [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
  }

  if (isOverComplete) {
    [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
    if (nextBowlerStats.length > 0) {
      bowlerIndex = (bowlerIndex + 1) % nextBowlerStats.length;
    }
  }

  const nextInnings: InningsState = {
    ...inn,
    runs: inn.runs + outcome.runs,
    wickets: inn.wickets + (outcome.isWicket ? 1 : 0),
    legalBalls: nextLegalBalls,
    fours: inn.fours + (outcome.kind === 'four' ? 1 : 0),
    sixes: inn.sixes + (outcome.kind === 'six' ? 1 : 0),
    extras: inn.extras + outcome.runs - batRuns,
    wides: inn.wides + Number(outcome.kind==='wide'),
    noBalls: inn.noBalls + Number(!!outcome.noBall),
    freeHit,
    fieldLock: freeHit && strikerIndex===inn.strikerIndex ? [...(outcome.field ?? inn.fieldLock ?? FIELDS[0].ids)] : undefined,
    shortBalls: isOverComplete ? 0 : inn.shortBalls + Number(!!outcome.shortBall),
    bestShotMeters: Math.max(inn.bestShotMeters, outcome.distanceMeters),
    bestShotSpeedKph: Math.max(inn.bestShotSpeedKph, outcome.exitSpeedKph),
    overRuns: nextOverRuns,
    ballLog: [...inn.ballLog, entry],
    currentOverLog: nextCurrentOverLog,
    strikerIndex,
    nonStrikerIndex,
    nextBatterIndex,
    bowlerIndex,
    batterStats: nextBatterStats,
    bowlerStats: nextBowlerStats,
  };

  const maxLegalBalls = inn.maxOvers * 6;
  const allOut = nextInnings.wickets >= nextInnings.maxWickets;
  const oversComplete = nextInnings.legalBalls >= maxLegalBalls;

  const inningsEnded = chaseWon || allOut || oversComplete;

  if (!inningsEnded) {
    return {
      nextMatch: {
        ...match,
        currentInnings: nextInnings,
      },
      inningsEnded: false,
      matchEnded: false,
    };
  }

  if (match.inningsNumber === 1) {
    return {
      nextMatch: {
        ...match,
        currentInnings: nextInnings,
        firstInningsSummary: nextInnings,
        targetRuns: nextInnings.runs + 1,
      },
      inningsEnded: true,
      matchEnded: false,
    };
  }

  const target = match.targetRuns ?? 1;
  const firstRuns = target - 1;
  const secondRuns = nextInnings.runs;
  let winner: 'A' | 'B' | 'tie' = 'tie';
  let resultText = 'Match Tied!';

  const teamName = (t: 'A' | 'B') => (t === 'A' ? match.teamAName : match.teamBName);

  if (secondRuns >= target) {
    winner = nextInnings.battingTeam;
    const wicketsLeft = nextInnings.maxWickets - nextInnings.wickets;
    resultText = `${teamName(winner)} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
  } else if (firstRuns > secondRuns) {
    winner = nextInnings.bowlingTeam;
    const margin = firstRuns - secondRuns;
    resultText = `${teamName(winner)} won by ${margin} run${margin === 1 ? '' : 's'}`;
  }

  return {
    nextMatch: {
      ...match,
      currentInnings: nextInnings,
      winner,
      resultText,
    },
    inningsEnded: true,
    matchEnded: true,
  };
}

export function startSecondInnings(match: MatchState): MatchState {
  if (match.inningsNumber === 2) return match;
  const prev = match.firstInningsSummary ?? match.currentInnings;
  return {
    ...match,
    inningsNumber: 2,
    targetRuns: prev.runs + 1,
    currentInnings: createInningsState(
      prev.bowlingTeam,
      prev.battingTeam,
      prev.bowlingTeamCode,
      prev.battingTeamCode,
      match.totalOvers,
      match.maxWickets,
    ),
  };
}

/**
 * Generates an intelligent, varied AI delivery plan matching the real bowler's style (FAST vs SPIN).
 */
export function generateAiDeliveryPlan(legalBalls: number, bowlerRole: 'FAST' | 'SPIN' | 'AR' = 'FAST'): DeliveryPlan {
  let pool: DeliveryType[];
  if (bowlerRole === 'SPIN') {
    pool = ['spin', 'spin', 'legbreak', 'googly', 'armball', 'flipper', 'slider', 'topspin', 'doosra'];
  } else {
    pool = ['fast', 'outswing', 'inswing', 'bouncer', 'yorker', 'fast', 'slower', 'offcutter', 'legcutter'];
  }
  const pick = pool[(legalBalls + Math.floor(Math.random() * pool.length)) % pool.length];

  const targetX = (Math.random() - 0.42) * 0.62;
  const targetZ =
    pick === 'bouncer'
      ? -1.2 + Math.random() * 2.2
      : pick === 'yorker'
      ? 7.6 + Math.random() * 0.65
      : pick === 'spin'
      ? 3.8 + Math.random() * 2.2
      : 2.8 + Math.random() * 4.4;

  const delivery=createDeliveryPreset(pick,targetX,targetZ);
  delivery.frontFootOverstep=Math.random()<.02;
  const plan = pick==='bouncer' ? 'Short ball' : pick==='yorker' ? 'Death overs'
    : bowlerRole==='SPIN' ? (delivery.spinRpm<0?'Leg spin':'Off spin')
    : legalBalls<2 ? 'New ball' : legalBalls%6>3 ? 'Defend straight' : 'Balanced';
  delivery.field = FIELDS.find(f=>f.name===plan)?.ids;
  return delivery;
}

/**
 * Generates an intelligent AI batting response when player is bowling.
 */
export function generateAiShotInput(plan: DeliveryPlan): ShotInput {
  const rand = Math.random();
  let offset = 0;
  if (rand < 0.14) {
    offset = 0.28 * (Math.random() < 0.5 ? 1 : -1);
  } else if (rand < 0.30) {
    offset = 0.16 * (Math.random() < 0.5 ? 1 : -1);
  } else if (rand < 0.72) {
    offset = (Math.random() - 0.5) * 0.18;
  } else {
    offset = (Math.random() - 0.5) * 0.08;
  }

  const height = predictDeliveryTrajectory(plan).idealContactPos.y;
  const options = SHOTS.filter(s => s.low <= height && height <= s.high && s.form !== 'leave');
  if (options.length && Math.random() < 0.67) {
    const shot = options[Math.floor(Math.random() * options.length)];
    return { shotId:shot.id, aimAngleDeg:shot.angle, footwork:shot.footwork, loft:shot.loft, swingTimeOffsetSec:offset };
  }
  const aimAngleDeg = (Math.random() - 0.5) * 115;
  const loft = Math.random() < 0.36;
  const footwork = plan.targetZ < 2.2 ? 'back' : 'front';

  return {
    aimAngleDeg,
    loft,
    footwork,
    swingTimeOffsetSec: offset,
  };
}
