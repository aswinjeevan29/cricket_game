import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkStumpsCollision,
  classifyCricketShotName,
  classifyShotTiming,
  computeBatBallImpact,
  createDeliveryPreset,
  createInitialBallState,
  evaluateBallInField,
  getDeliveryLengthLabel,
  predictDeliveryTrajectory,
  stepBallPhysics,
} from './physics';
import {
  applyDeliveryOutcome,
  calculateRunRate,
  createMatchState,
  formatOvers,
  STANDARD_FIELD,
  startSecondInnings,
} from './rules';
import { PITCH_CONSTANTS } from './types';

test('delivery lands near target pitch coordinates and bounces up', () => {
  const plan = createDeliveryPreset('fast', 0.1, 4.5);
  const prediction = predictDeliveryTrajectory(plan);

  assert.ok(prediction.bouncePoint, 'ball should bounce on the pitch');
  assert.ok(
    Math.abs(prediction.bouncePoint.z - 4.5) < 1.3,
    `expected bounce near z=4.5, got ${prediction.bouncePoint.z}`,
  );
  assert.ok(
    prediction.idealContactTime > 0.25 && prediction.idealContactTime < 0.9,
    `expected realistic flight time, got ${prediction.idealContactTime}`,
  );
});

test('outswing and inswing deliveries drift laterally in opposite directions', () => {
  const out = createDeliveryPreset('outswing', 0, 5.0);
  const inn = createDeliveryPreset('inswing', 0, 5.0);

  const simOut = createInitialBallState(out);
  const simIn = createInitialBallState(inn);

  // Measure pure lateral drift starting from identical velocity
  simIn.vel = { ...simOut.vel };

  for (let i = 0; i < 40; i++) {
    stepBallPhysics(simOut, 0.01);
    stepBallPhysics(simIn, 0.01);
  }

  assert.ok(
    simOut.pos.x > simIn.pos.x + 0.08,
    `expected outswing (${simOut.pos.x}) to swing further off-side than inswing (${simIn.pos.x})`,
  );
});

test('off-spin delivery turns sharply after pitching', () => {
  const spin = createDeliveryPreset('spin', 0.2, 4.5);
  const sim = createInitialBallState(spin);

  // Force clean straight delivery to isolate spin turn after bounce
  sim.pos = { x: 0.2, y: 0.12, z: 4.4 };
  sim.vel = { x: 0, y: -4.2, z: 22 };

  stepBallPhysics(sim, 0.04);
  assert.equal(sim.bounced, true);
  assert.ok(sim.vel.x < -0.5, `expected off-spin to turn toward leg (-X), got vel.x=${sim.vel.x}`);
});

test('stumps collision detects straight yorker accurately and ignores wide ball', () => {
  const z = PITCH_CONSTANTS.HALF_LENGTH;
  assert.equal(
    checkStumpsCollision({ x: 0.02, y: 0.45, z: z - 0.5 }, { x: 0.02, y: 0.40, z: z + 0.5 }, z),
    true,
  );
  assert.equal(
    checkStumpsCollision({ x: 0.65, y: 0.45, z: z - 0.5 }, { x: 0.65, y: 0.40, z: z + 0.5 }, z),
    false,
  );
  assert.equal(
    checkStumpsCollision({ x: 0.0, y: 1.1, z: z - 0.5 }, { x: 0.0, y: 1.05, z: z + 0.5 }, z),
    false,
  );
});

test('bat timing windows and sweet-spot exit speeds behave realistically', () => {
  assert.equal(classifyShotTiming(0.02), 'perfect');
  assert.equal(classifyShotTiming(-0.09), 'good');
  assert.equal(classifyShotTiming(-0.18), 'early');
  assert.equal(classifyShotTiming(0.19), 'late');
  assert.equal(classifyShotTiming(0.35), 'miss');

  const perf = computeBatBallImpact(
    { x: 0, y: -1, z: 36 },
    { aimAngleDeg: 0, loft: true, footwork: 'front', swingTimeOffsetSec: 0.01 },
  );
  assert.equal(perf.timing, 'perfect');
  assert.ok(perf.exitVel.z < -25, 'perfect straight drive should travel fast back down the ground');
  assert.ok(perf.exitVel.y > 12, 'lofted shot should climb sharply');
});

test('perfect lofted shot into open gap clears boundary for SIX', () => {
  const { outcome } = evaluateBallInField(
    { x: 0, y: 0.9, z: 8.6 },
    { x: 2.5, y: 19.5, z: -31.0 },
    'perfect',
    STANDARD_FIELD,
    5,
  );
  assert.equal(outcome.kind, 'six');
  assert.equal(outcome.runs, 6);
});

test('match state machine handles overs, innings switch, and chase victory', () => {
  let match = createMatchState({ mode: 'solo', totalOvers: 1, maxWickets: 2, teamAName: 'Home', teamBName: 'Away' });

  // Score 6 off first ball
  let res = applyDeliveryOutcome(match, {
    kind: 'six',
    runs: 6,
    isExtra: false,
    isWicket: false,
    timing: 'perfect',
    distanceMeters: 78,
    exitSpeedKph: 142,
    shotAngleDeg: 0,
    commentary: 'SIX!',
  });
  match = res.nextMatch;
  assert.equal(match.currentInnings.runs, 6);
  assert.equal(formatOvers(match.currentInnings.legalBalls), '0.1');
  assert.equal(calculateRunRate(match.currentInnings.runs, match.currentInnings.legalBalls), '36.00');

  // Wide ball adds 1 run without incrementing legal ball count
  res = applyDeliveryOutcome(match, {
    kind: 'wide',
    runs: 1,
    isExtra: true,
    isWicket: false,
    timing: null,
    distanceMeters: 0,
    exitSpeedKph: 0,
    shotAngleDeg: 0,
    commentary: 'Wide!',
  });
  match = res.nextMatch;
  assert.equal(match.currentInnings.runs, 7);
  assert.equal(match.currentInnings.legalBalls, 1);

  // Two wickets end innings
  res = applyDeliveryOutcome(match, {
    kind: 'bowled',
    runs: 0,
    isExtra: false,
    isWicket: true,
    timing: 'miss',
    distanceMeters: 0,
    exitSpeedKph: 0,
    shotAngleDeg: 0,
    commentary: 'Bowled!',
  });
  match = res.nextMatch;
  assert.equal(res.inningsEnded, false);

  res = applyDeliveryOutcome(match, {
    kind: 'bowled',
    runs: 0,
    isExtra: false,
    isWicket: true,
    timing: 'miss',
    distanceMeters: 0,
    exitSpeedKph: 0,
    shotAngleDeg: 0,
    commentary: 'Bowled!',
  });
  match = res.nextMatch;
  assert.equal(res.inningsEnded, true);
  assert.equal(res.matchEnded, false);
  assert.equal(match.targetRuns, 8);

  // Start second innings and chase target in 2 hits
  match = startSecondInnings(match);
  assert.equal(match.inningsNumber, 2);
  assert.equal(match.currentInnings.battingTeam, 'B');

  res = applyDeliveryOutcome(match, {
    kind: 'four',
    runs: 4,
    isExtra: false,
    isWicket: false,
    timing: 'good',
    distanceMeters: 64,
    exitSpeedKph: 120,
    shotAngleDeg: 25,
    commentary: 'FOUR!',
  });
  match = res.nextMatch;
  assert.equal(res.matchEnded, false);

  res = applyDeliveryOutcome(match, {
    kind: 'four',
    runs: 4,
    isExtra: false,
    isWicket: false,
    timing: 'perfect',
    distanceMeters: 66,
    exitSpeedKph: 128,
    shotAngleDeg: -20,
    commentary: 'FOUR!',
  });
  match = res.nextMatch;
  assert.equal(res.matchEnded, true);
  assert.equal(match.winner, 'B');
  assert.match(match.resultText, /Away won by 2 wickets/);
});

test('real team player stats track runs, strike rotation, wickets, and bowler rotation', () => {
  let match = createMatchState({
    mode: 'solo',
    totalOvers: 2,
    maxWickets: 5,
    teamACode: 'IND',
    teamBCode: 'AUS',
    teamAName: 'India',
    teamBName: 'Australia',
  });

  // Initial openers and opening bowler
  assert.equal(match.currentInnings.batterStats[match.currentInnings.strikerIndex].shortName, 'R. Sharma');
  assert.equal(match.currentInnings.batterStats[match.currentInnings.nonStrikerIndex].shortName, 'Y. Jaiswal');
  const firstBowler = match.currentInnings.bowlerStats[match.currentInnings.bowlerIndex].name;

  // Ball 1: single rotates strike to Jaiswal
  match = applyDeliveryOutcome(match, {
    kind: 'run',
    runs: 1,
    isExtra: false,
    isWicket: false,
    timing: 'good',
    distanceMeters: 28,
    exitSpeedKph: 95,
    shotAngleDeg: 18,
    commentary: '1 run',
  }).nextMatch;
  assert.equal(match.currentInnings.batterStats[0].runs, 1);
  assert.equal(match.currentInnings.batterStats[0].balls, 1);
  assert.equal(match.currentInnings.strikerIndex, 1);
  assert.equal(match.currentInnings.nonStrikerIndex, 0);

  // Ball 2: wicket brings Virat Kohli (index 2) to crease
  match = applyDeliveryOutcome(match, {
    kind: 'bowled',
    runs: 0,
    isExtra: false,
    isWicket: true,
    timing: 'miss',
    distanceMeters: 0,
    exitSpeedKph: 0,
    shotAngleDeg: 0,
    commentary: 'Bowled!',
  }).nextMatch;
  assert.equal(match.currentInnings.batterStats[1].out, true);
  assert.equal(match.currentInnings.strikerIndex, 2);
  assert.equal(match.currentInnings.batterStats[2].shortName, 'V. Kohli');
  assert.equal(match.currentInnings.bowlerStats[0].wickets, 1);

  // Balls 3-6: dot balls finish the over, rotate strike and bowler
  for (let i = 0; i < 4; i++) {
    match = applyDeliveryOutcome(match, {
      kind: 'dot',
      runs: 0,
      isExtra: false,
      isWicket: false,
      timing: 'early',
      distanceMeters: 6,
      exitSpeedKph: 45,
      shotAngleDeg: 0,
      commentary: 'Dot ball',
    }).nextMatch;
  }

  assert.equal(match.currentInnings.legalBalls, 6);
  assert.equal(match.currentInnings.strikerIndex, 0);
  assert.equal(match.currentInnings.nonStrikerIndex, 2);
  assert.notEqual(match.currentInnings.bowlerStats[match.currentInnings.bowlerIndex].name, firstBowler);
});

test('yorker delivery preset, pitch length classifier, and shot naming work accurately', () => {
  const yorker = createDeliveryPreset('yorker', 0.0, 2.0);
  assert.ok(yorker.targetZ >= 7.6, `expected yorker pinned near stumps, got z=${yorker.targetZ}`);
  assert.equal(yorker.speedKph, 148);
  assert.equal(getDeliveryLengthLabel(yorker.targetZ), 'Yorker');
  assert.equal(getDeliveryLengthLabel(5.8), 'Full');
  assert.equal(getDeliveryLengthLabel(3.6), 'Good');
  assert.equal(getDeliveryLengthLabel(0.5), 'Short');

  assert.equal(classifyCricketShotName(0, 'front', false), 'Straight Drive');
  assert.equal(classifyCricketShotName(28, 'front', false), 'Cover Drive');
  assert.equal(classifyCricketShotName(52, 'back', false), 'Square Cut');
  assert.equal(classifyCricketShotName(-55, 'back', true), 'Pull Six Shot');
  assert.equal(classifyCricketShotName(28, 'front', true), 'Inside-Out Loft');
});


