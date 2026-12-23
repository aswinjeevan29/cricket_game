import {
  BallSimState,
  DeliveryOutcome,
  DeliveryPlan,
  DeliveryType,
  FielderConfig,
  PITCH_CONSTANTS,
  ShotInput,
  ShotTiming,
  TrajectoryPoint,
  Vec3,
} from './types';

const BALL_AREA = Math.PI * PITCH_CONSTANTS.BALL_RADIUS * PITCH_CONSTANTS.BALL_RADIUS;
const DRAG_COEFF = 0.48; // Leather cricket ball drag coefficient
const MAGNUS_FACTOR = 0.00018; // Calibrated lateral swing/drift sensitivity
const PITCH_RESTITUTION = 0.56;
const OUTFIELD_RESTITUTION = 0.40;
const PITCH_FRICTION = 0.14;
const OUTFIELD_GRASS_FRICTION = 0.34;
const ROLLING_DECEL = 4.2; // m/s^2 rolling slowdown on outfield grass
const PITCH_ROLLING_DECEL = 1.9;

export function createDeliveryPreset(type: DeliveryType, targetX: number, targetZ: number): DeliveryPlan {
  const clampedX = Math.max(-0.95, Math.min(0.95, targetX));
  const clampedZ = Math.max(-2.5, Math.min(8.3, targetZ));

  switch (type) {
    case 'fast':
      return {
        type,
        targetX: clampedX,
        targetZ: clampedZ,
        speedKph: 146,
        swingForce: 0.08,
        spinRpm: 120,
      };
    case 'outswing':
      return {
        type,
        targetX: clampedX,
        targetZ: clampedZ,
        speedKph: 136,
        swingForce: 0.85,
        spinRpm: -320,
      };
    case 'inswing':
      return {
        type,
        targetX: clampedX,
        targetZ: clampedZ,
        speedKph: 134,
        swingForce: -0.85,
        spinRpm: 360,
      };
    case 'spin':
      return {
        type,
        targetX: clampedX,
        targetZ: clampedZ,
        speedKph: 88,
        swingForce: -0.18,
        spinRpm: 2200,
      };
    case 'bouncer':
      return {
        type,
        targetX: clampedX,
        targetZ: Math.min(clampedZ, 1.8),
        speedKph: 142,
        swingForce: 0.05,
        spinRpm: -250,
      };
    case 'yorker':
      return {
        type,
        targetX: clampedX,
        targetZ: Math.max(7.6, Math.min(8.3, clampedZ)),
        speedKph: 148,
        swingForce: 0.14,
        spinRpm: 160,
      };
  }
}

export type DeliveryLengthLabel = 'Yorker' | 'Full' | 'Good' | 'Short';

/**
 * Classifies pitching length matching TV broadcast pitch maps.
 */
export function getDeliveryLengthLabel(targetZ: number): DeliveryLengthLabel {
  if (targetZ >= 7.2) return 'Yorker';
  if (targetZ >= 5.2) return 'Full';
  if (targetZ >= 2.2) return 'Good';
  return 'Short';
}

/**
 * Maps player aim angle, footwork, and loft intent to authentic cricket shot names.
 */
export function classifyCricketShotName(
  aimAngleDeg: number,
  footwork: 'front' | 'back',
  loft: boolean,
): string {
  const a = aimAngleDeg; // -85 (leg/fine) .. 0 (straight) .. +85 (off/point)
  if (Math.abs(a) <= 14) {
    return loft ? 'Lofted Straight Drive' : 'Straight Drive';
  }
  if (a > 14 && a <= 42) {
    if (loft) return 'Inside-Out Loft';
    return footwork === 'front' ? 'Cover Drive' : 'Punched Drive';
  }
  if (a > 42 && a <= 68) {
    return loft ? 'Lofted Cut' : footwork === 'back' ? 'Square Cut' : 'Square Drive';
  }
  if (a > 68) {
    return loft ? 'Upper Cut' : 'Late Cut';
  }
  if (a < -14 && a >= -40) {
    return loft ? 'Lofted On Drive' : 'On Drive';
  }
  if (a < -40 && a >= -68) {
    if (loft) return footwork === 'back' ? 'Pull Six Shot' : 'Slog Sweep';
    return footwork === 'back' ? 'Pull Shot' : 'Mid-Wicket Whip';
  }
  return loft ? 'Hook Shot' : 'Square Leg Flick';
}

export function createInitialBallState(plan: DeliveryPlan, releaseOffsetX = 0.32): BallSimState {
  const startPos: Vec3 = {
    x: releaseOffsetX,
    y: PITCH_CONSTANTS.BOWLER_RELEASE_Y,
    z: PITCH_CONSTANTS.BOWLER_RELEASE_Z,
  };

  const vel = solveReleaseVelocity(startPos, plan);
  // Spin vector: Y = sidespin (off/leg break), Z = swing seam axis tilt
  const spinY = (plan.spinRpm * 2 * Math.PI) / 60;
  const spinZ = -plan.swingForce * 42;

  return {
    pos: { ...startPos },
    vel,
    spin: { x: 0, y: spinY, z: spinZ },
    bounced: false,
    bounceCount: 0,
    bouncePoint: null,
    hitBat: false,
    hitStumps: false,
    crossedBoundary: false,
    maxHeight: startPos.y,
    trail: [{ ...startPos }],
  };
}

/**
 * Solves initial release velocity so a delivery from startPos reaches the
 * target pitch coordinates (targetX, y=BALL_RADIUS, targetZ) under gravity,
 * air drag, and Magnus swing drift.
 */
export function solveReleaseVelocity(startPos: Vec3, plan: DeliveryPlan): Vec3 {
  const speedMs = Math.max(18, Math.min(46, plan.speedKph / 3.6));
  const dz = plan.targetZ - startPos.z;
  const dx = plan.targetX - startPos.x;
  const dy = PITCH_CONSTANTS.BALL_RADIUS - startPos.y;

  // Estimate flight time accounting loosely for average air drag
  const flatDist = Math.hypot(dx, dz);
  const effectiveSpeed = speedMs * 0.93;
  const flightTime = Math.max(0.18, Math.min(1.15, flatDist / effectiveSpeed));

  // Approximate drag compensation on horizontal velocity
  const dragBoost = 1 + 0.095 * flightTime * (speedMs / 35);
  const vz = (dz / flightTime) * dragBoost;

  // Compensate slightly for swing acceleration so target remains accurate & playable
  const swingAccelX = plan.swingForce * 1.45;
  const vx = (dx - 0.5 * swingAccelX * flightTime * flightTime) / flightTime * dragBoost * 0.98;

  // Vertical launch velocity to land at y = BALL_RADIUS at flightTime
  const vy = (dy + 0.5 * PITCH_CONSTANTS.GRAVITY * flightTime * flightTime) / flightTime;

  return { x: vx, y: vy, z: vz };
}

/**
 * Advances cricket ball physics by one fixed timestep dt (seconds).
 */
export function stepBallPhysics(state: BallSimState, dt: number): void {
  const { pos, vel, spin } = state;

  const speed = Math.hypot(vel.x, vel.y, vel.z);

  // Air drag force -> acceleration
  if (speed > 0.05) {
    const dragAccelMag =
      (0.5 * PITCH_CONSTANTS.AIR_DENSITY * DRAG_COEFF * BALL_AREA * speed) /
      PITCH_CONSTANTS.BALL_MASS;
    vel.x -= vel.x * dragAccelMag * dt;
    vel.y -= vel.y * dragAccelMag * dt;
    vel.z -= vel.z * dragAccelMag * dt;
  }

  // Magnus force (omega x v) for realistic swing in air and flight drift
  if (!state.hitBat && speed > 5) {
    const magnusX = (spin.y * vel.z - spin.z * vel.y) * MAGNUS_FACTOR * 0.055;
    const magnusY = (spin.z * vel.x - spin.x * vel.z) * MAGNUS_FACTOR * 0.015;
    // Also add classic seam swing force before the bounce
    const seamDrift = !state.bounced && Math.abs(spin.z) > 1 ? (-spin.z / 42) * 1.35 : 0;
    vel.x += (magnusX + seamDrift) * dt;
    vel.y += magnusY * dt;
  }

  // Gravity
  vel.y -= PITCH_CONSTANTS.GRAVITY * dt;

  // Integrate position
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
  pos.z += vel.z * dt;

  if (pos.y > state.maxHeight) {
    state.maxHeight = pos.y;
  }

  // Ground bounce / rolling physics
  if (pos.y <= PITCH_CONSTANTS.BALL_RADIUS) {
    pos.y = PITCH_CONSTANTS.BALL_RADIUS;
    const onPitch =
      Math.abs(pos.x) <= PITCH_CONSTANTS.HALF_WIDTH &&
      Math.abs(pos.z) <= PITCH_CONSTANTS.HALF_LENGTH + 1.8;

    if (vel.y < -0.65) {
      // Genuine bounce
      if (!state.bounced) {
        state.bounced = true;
        state.bouncePoint = { x: pos.x, y: pos.y, z: pos.z };
      }
      state.bounceCount += 1;

      const e = onPitch ? PITCH_RESTITUTION : OUTFIELD_RESTITUTION;
      const friction = onPitch ? PITCH_FRICTION : OUTFIELD_GRASS_FRICTION;

      // Vertical bounce; bouncers/spinners bite naturally
      vel.y = -vel.y * e;

      // Horizontal slowdown
      vel.z *= 1 - friction;
      vel.x *= 1 - friction * 0.85;

      // Realistic spin turn off the pitch!
      // Positive spin.y (off-spin) grips and breaks sharply toward -X (leg side for RHB)
      if (onPitch && Math.abs(spin.y) > 15 && !state.hitBat) {
        const turnDeltaX = -(spin.y / 230) * 3.1;
        vel.x += turnDeltaX;
        // Spin loses energy after gripping the deck
        spin.y *= 0.42;
      } else if (!onPitch) {
        spin.y *= 0.55;
      }
    } else {
      // Rolling along grass or clay pitch
      vel.y = 0;
      const hSpeed = Math.hypot(vel.x, vel.z);
      const decel = onPitch ? PITCH_ROLLING_DECEL : ROLLING_DECEL;
      if (hSpeed <= decel * dt) {
        vel.x = 0;
        vel.z = 0;
      } else {
        const factor = (hSpeed - decel * dt) / hSpeed;
        vel.x *= factor;
        vel.z *= factor;
      }
    }
  }
}

/**
 * Checks whether the ball segment crossed the striker's 3 wooden stumps.
 */
export function checkStumpsCollision(prevPos: Vec3, nextPos: Vec3, stumpsZ: number = PITCH_CONSTANTS.HALF_LENGTH): boolean {
  const minZ = Math.min(prevPos.z, nextPos.z);
  const maxZ = Math.max(prevPos.z, nextPos.z);
  if (stumpsZ < minZ - PITCH_CONSTANTS.BALL_RADIUS || stumpsZ > maxZ + PITCH_CONSTANTS.BALL_RADIUS) {
    return false;
  }

  const dz = nextPos.z - prevPos.z;
  const t = Math.abs(dz) > 1e-6 ? Math.max(0, Math.min(1, (stumpsZ - prevPos.z) / dz)) : 0.5;
  const ix = prevPos.x + (nextPos.x - prevPos.x) * t;
  const iy = prevPos.y + (nextPos.y - prevPos.y) * t;

  const halfStumpSpan = PITCH_CONSTANTS.STUMP_WIDTH / 2 + PITCH_CONSTANTS.BALL_RADIUS + PITCH_CONSTANTS.STUMP_RADIUS;
  const maxStumpH = PITCH_CONSTANTS.STUMP_HEIGHT + PITCH_CONSTANTS.BALL_RADIUS;

  return Math.abs(ix) <= halfStumpSpan && iy >= 0 && iy <= maxStumpH;
}

/**
 * Computes delivery trajectory preview & ideal bat contact time at the striker's crease.
 */
export function predictDeliveryTrajectory(plan: DeliveryPlan, maxTime = 1.6): {
  points: TrajectoryPoint[];
  bouncePoint: Vec3 | null;
  idealContactTime: number;
  idealContactPos: Vec3;
  hitsStumps: boolean;
} {
  const sim = createInitialBallState(plan);
  const dt = 0.008;
  const points: TrajectoryPoint[] = [];
  let idealContactTime = 0.55;
  let idealContactPos: Vec3 = { x: 0, y: 0.75, z: PITCH_CONSTANTS.BATTER_STANCE_Z };
  let capturedContact = false;
  let hitsStumps = false;
  const batterZ = PITCH_CONSTANTS.BATTER_STANCE_Z;

  for (let t = 0; t <= maxTime; t += dt) {
    const prev = { ...sim.pos };
    stepBallPhysics(sim, dt);

    if (Math.round(t / dt) % 2 === 0) {
      points.push({ t, pos: { ...sim.pos } });
    }

    if (!capturedContact && sim.pos.z >= batterZ) {
      capturedContact = true;
      idealContactTime = t;
      idealContactPos = { ...sim.pos };
    }

    if (!hitsStumps && checkStumpsCollision(prev, sim.pos)) {
      hitsStumps = true;
    }

    if (sim.pos.z > PITCH_CONSTANTS.HALF_LENGTH + 2.5) {
      break;
    }
  }

  return {
    points,
    bouncePoint: sim.bouncePoint,
    idealContactTime,
    idealContactPos,
    hitsStumps,
  };
}

/**
 * Classifies bat swing timing accuracy based on offset from ideal contact time.
 */
export function classifyShotTiming(offsetSec: number): ShotTiming {
  const abs = Math.abs(offsetSec);
  if (abs <= 0.055) return 'perfect';
  if (abs <= 0.13) return 'good';
  if (abs <= 0.24) return offsetSec < 0 ? 'early' : 'late';
  return 'miss';
}

/**
 * Resolves realistic bat-ball collision physics given timing, loft, footwork,
 * and incoming ball velocity.
 */
export function computeBatBallImpact(
  ballVel: Vec3,
  shot: ShotInput,
): { timing: ShotTiming; exitVel: Vec3; sweetSpotQuality: number } {
  const timing = classifyShotTiming(shot.swingTimeOffsetSec);

  if (timing === 'miss') {
    return { timing, exitVel: { ...ballVel }, sweetSpotQuality: 0 };
  }

  const incomingSpeed = Math.hypot(ballVel.x, ballVel.y, ballVel.z);
  const footworkBonus = shot.footwork === 'front' ? 1.04 : 0.96;

  let powerMultiplier = 1.0;
  let sweetSpotQuality = 1.0;
  let elevationDeg = shot.loft ? 31 : 8;
  let angleScatterDeg = 0;

  switch (timing) {
    case 'perfect':
      powerMultiplier = shot.loft ? 1.08 : 0.96;
      sweetSpotQuality = 1.0;
      elevationDeg = shot.loft ? 32 : 6;
      break;
    case 'good':
      powerMultiplier = shot.loft ? 0.86 : 0.78;
      sweetSpotQuality = 0.76;
      elevationDeg = shot.loft ? 35 : 10;
      angleScatterDeg = (shot.swingTimeOffsetSec >= 0 ? 1 : -1) * 8;
      break;
    case 'early':
      // Leading edge / mistimed high pop-up
      powerMultiplier = 0.56;
      sweetSpotQuality = 0.35;
      elevationDeg = shot.loft ? 48 : 22;
      angleScatterDeg = -22;
      break;
    case 'late':
      // Thick outside edge flying behind square
      powerMultiplier = 0.52;
      sweetSpotQuality = 0.32;
      elevationDeg = shot.loft ? 42 : 16;
      angleScatterDeg = 28;
      break;
  }

  // Exit speed: blends pace-on-ball with bat swing power (m/s)
  const baseExitSpeed = (16 + incomingSpeed * 0.62) * powerMultiplier * footworkBonus;
  const exitSpeed = Math.max(8, Math.min(40.5, baseExitSpeed));

  const azRad = ((shot.aimAngleDeg + angleScatterDeg) * Math.PI) / 180;
  const elRad = (elevationDeg * Math.PI) / 180;

  const horiz = exitSpeed * Math.cos(elRad);
  // 0 deg = straight back past bowler (-Z), +X = off side, -X = leg side
  const exitVel: Vec3 = {
    x: Math.sin(azRad) * horiz,
    y: Math.sin(elRad) * exitSpeed,
    z: -Math.cos(azRad) * horiz,
  };

  return { timing, exitVel, sweetSpotQuality };
}

/**
 * Checks if a delivery was pitched wildly outside the batter's reachable crease (Wide ball).
 */
export function isWideDelivery(contactPos: Vec3): boolean {
  return Math.abs(contactPos.x) > 1.08;
}

/**
 * Simulates the complete outcome of a hit ball against the active fielding setup.
 */
export function evaluateBallInField(
  hitOrigin: Vec3,
  exitVel: Vec3,
  timing: ShotTiming,
  fielders: FielderConfig[],
  shotAngleDeg: number,
): { outcome: DeliveryOutcome; finalPos: Vec3; bounceBeforeBoundary: boolean; interceptFielderId: string | null } {
  const sim: BallSimState = {
    pos: { ...hitOrigin },
    vel: { ...exitVel },
    spin: { x: 0, y: 0, z: 0 },
    bounced: false,
    bounceCount: 0,
    bouncePoint: null,
    hitBat: true,
    hitStumps: false,
    crossedBoundary: false,
    maxHeight: hitOrigin.y,
    trail: [],
  };

  const dt = 0.025;
  const maxTime = 9.0;
  let caughtBy: FielderConfig | null = null;
  let stoppedBy: FielderConfig | null = null;
  let crossedRope = false;
  let bouncedBeforeRope = false;

  for (let t = 0; t <= maxTime; t += dt) {
    stepBallPhysics(sim, dt);

    const radialDist = Math.hypot(sim.pos.x, sim.pos.z);

    // Boundary check
    if (radialDist >= PITCH_CONSTANTS.BOUNDARY_RADIUS) {
      crossedRope = true;
      bouncedBeforeRope = sim.bounceCount > 0;
      break;
    }

    // Check catch / ground intercept by any fielder after brief reaction delay
    if (t > 0.28) {
      for (const f of fielders) {
        const distToBall = Math.hypot(f.baseX - sim.pos.x, f.baseZ - sim.pos.z);
        const reachDist = f.speed * (t - 0.2) + 1.45;

        // Clean catch in the air!
        if (
          sim.bounceCount === 0 &&
          sim.pos.y >= 0.25 &&
          sim.pos.y <= 2.35 &&
          distToBall <= reachDist
        ) {
          caughtBy = f;
          break;
        }

        // Ground intercept / stop
        if (
          sim.bounceCount >= 1 &&
          sim.pos.y <= 0.9 &&
          distToBall <= reachDist * 0.95 &&
          Math.hypot(sim.vel.x, sim.vel.z) < 28
        ) {
          stoppedBy = f;
          break;
        }
      }
      if (caughtBy || stoppedBy) break;
    }

    // Ball came to rest
    if (sim.bounceCount >= 1 && Math.hypot(sim.vel.x, sim.vel.z) < 0.4) {
      break;
    }
  }

  const distMeters = Math.round(Math.hypot(sim.pos.x - hitOrigin.x, sim.pos.z - hitOrigin.z));
  const exitSpeedKph = Math.round(Math.hypot(exitVel.x, exitVel.y, exitVel.z) * 3.6);

  if (caughtBy) {
    return {
      outcome: {
        kind: 'caught',
        runs: 0,
        isExtra: false,
        isWicket: true,
        timing,
        distanceMeters: distMeters,
        exitSpeedKph,
        shotAngleDeg,
        fielderName: caughtBy.name,
        commentary: `Caught! ${caughtBy.name} takes it cleanly!`,
      },
      finalPos: sim.pos,
      bounceBeforeBoundary: false,
      interceptFielderId: caughtBy.id,
    };
  }

  if (crossedRope && !bouncedBeforeRope) {
    return {
      outcome: {
        kind: 'six',
        runs: 6,
        isExtra: false,
        isWicket: false,
        timing,
        distanceMeters: Math.max(PITCH_CONSTANTS.BOUNDARY_RADIUS + 4, distMeters),
        exitSpeedKph,
        shotAngleDeg,
        commentary: timing === 'perfect' ? `Massive SIX! Cleared the rope cleanly!` : `Over the rope for SIX!`,
      },
      finalPos: sim.pos,
      bounceBeforeBoundary: false,
      interceptFielderId: null,
    };
  }

  if (crossedRope) {
    return {
      outcome: {
        kind: 'four',
        runs: 4,
        isExtra: false,
        isWicket: false,
        timing,
        distanceMeters: Math.max(PITCH_CONSTANTS.BOUNDARY_RADIUS, distMeters),
        exitSpeedKph,
        shotAngleDeg,
        commentary: `Cracking shot! Races away for FOUR!`,
      },
      finalPos: sim.pos,
      bounceBeforeBoundary: true,
      interceptFielderId: null,
    };
  }

  // Runs scored based on ball travel distance & gap quality
  let runs = 0;
  if (distMeters >= 44) runs = 3;
  else if (distMeters >= 24) runs = 2;
  else if (distMeters >= 11) runs = 1;

  const commentary =
    runs === 0
      ? `Solidly defended, straight to ${stoppedBy?.name ?? 'the infield'}.`
      : runs === 1
      ? `Pushed into the gap for a quick single.`
      : runs === 2
      ? `Placed well! They push back for two.`
      : `Superb placement in the deep — three runs taken!`;

  return {
    outcome: {
      kind: runs === 0 ? 'dot' : 'run',
      runs,
      isExtra: false,
      isWicket: false,
      timing,
      distanceMeters: distMeters,
      exitSpeedKph,
      shotAngleDeg,
      fielderName: stoppedBy?.name,
      commentary,
    },
    finalPos: sim.pos,
    bounceBeforeBoundary: true,
    interceptFielderId: stoppedBy?.id ?? null,
  };
}
