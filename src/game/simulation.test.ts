import { DELIVERIES } from './tactics';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PHYSICS_STEP, createDeliveryPreset, createInitialBallState, predictDeliveryTrajectory,
  computeBatBallImpact, evaluateBallInField, sprintDistance, stepBallPhysics, struckBall,
} from './physics';
import { STANDARD_FIELD } from './rules';
import { PITCH_CONSTANTS as P } from './types';

test('each delivery uses the requested release speed and pitches on its marker', () => {
  for (const {type:kind} of DELIVERIES) {
    for (const x of [-0.76, 0, 0.76]) {
      for (const z of [-1, 4.4, 7.9]) {
        const plan = createDeliveryPreset(kind, x, z);
        const { vel } = createInitialBallState(plan);
        assert.ok(Math.abs(Math.hypot(vel.x, vel.y, vel.z) * 3.6 - plan.speedKph) < 0.01);
        const pred = predictDeliveryTrajectory(plan);
        assert.ok(pred.bouncePoint);
        const error = Math.hypot(pred.bouncePoint.x - plan.targetX, pred.bouncePoint.z - plan.targetZ);
        assert.ok(error < 0.015, kind + ' missed by ' + error + ' m');
        assert.equal(pred.idealContactPos.z, P.BATTER_STANCE_Z);
        const state = createInitialBallState(plan);
        for (let t = 0; t < pred.idealContactTime; t += PHYSICS_STEP) stepBallPhysics(state, PHYSICS_STEP);
        assert.ok(state.pos.z >= P.BATTER_STANCE_Z);
        assert.deepEqual(state.vel, pred.contactVelocity);
      }
    }
  }
});

test('reach, stance, footwork and power influence the same contact model', () => {
  const shot = { aimAngleDeg: 23, loft: true, footwork: 'front' as const, swingTimeOffsetSec: 0 };
  const line = { x: 1.02, y: 0.35, z: P.BATTER_STANCE_Z };
  const vel = { x: 0, y: 3, z: 30 };
  assert.equal(computeBatBallImpact(vel, shot, line).timing, 'miss');
  const reach = computeBatBallImpact(vel, { ...shot, creaseOffsetX: 0.35 }, line);
  assert.equal(reach.timing, 'perfect');
  const high = { ...line, x: 0.1, y: 1.15 };
  const back = computeBatBallImpact(vel, { ...shot, footwork: 'back' }, high);
  assert.ok(back.exitVel.y > computeBatBallImpact(vel, shot, high).exitVel.y);
  assert.ok(computeBatBallImpact(vel, shot, high, 1.1).exitVel.y > computeBatBallImpact(vel, shot, high, 0.9).exitVel.y);
});

test('intercepts and boundaries occur at the simulated time and position', () => {
  const origin = { x: 0, y: 0.6, z: P.BATTER_STANCE_Z };
  assert.equal(STANDARD_FIELD.length, 10);
  assert.equal(sprintDistance(7, 0.2), 0);
  assert.ok(sprintDistance(7, 0.5) < 0.5);
  const results = new Set<string>();
  for (const velocity of [{ x: 30, y: 3, z: -1 }, { x: 2, y: 22, z: -32 }, { x: 26, y: 4, z: -1 }]) {
    const flight = evaluateBallInField(origin, velocity, 'good', STANDARD_FIELD, 40);
    results.add(flight.outcome.kind);
    const ball = struckBall(origin, velocity);
    for (let t = 0; t < flight.duration; t += PHYSICS_STEP) stepBallPhysics(ball, PHYSICS_STEP);
    assert.deepEqual(ball.pos, flight.finalPos);
    if (flight.interceptFielderId) {
      const f = STANDARD_FIELD.find(x => x.id === flight.interceptFielderId)!;
      assert.ok(Math.hypot(ball.pos.x - f.baseX, ball.pos.z - f.baseZ) <= sprintDistance(f.speed, flight.duration) + 0.82);
    }
  }
  assert.ok(results.has('six'));
  assert.ok(results.has('caught'));
});
