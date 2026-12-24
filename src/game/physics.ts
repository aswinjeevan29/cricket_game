import { lookupShot } from './tactics';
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
export const PHYSICS_STEP = 1 / 240;
const PITCH_RESTITUTION = 0.62;
const OUTFIELD_RESTITUTION = 0.40;
const PITCH_FRICTION = 0.14;
const OUTFIELD_GRASS_FRICTION = 0.20;
const ROLLING_DECEL = 2.8; // m/s^2 rolling slowdown on outfield grass
const PITCH_ROLLING_DECEL = 1.9;

// Release speed, seam bias, side spin (rpm) and overspin (rpm).
const releases: Record<DeliveryType, [number, number, number, number]> = {
  fast:[146,.08,120,-420], outswing:[136,.85,-320,-540], inswing:[134,-.85,360,-540],
  spin:[88,-.18,2200,700], bouncer:[142,.05,-250,380], yorker:[148,.14,160,-420],
  slower:[111,.09,60,-940], offcutter:[121,-.27,1070,320], legcutter:[124,.24,-980,290],
  legbreak:[82,.14,-2360,880], googly:[85,.21,1890,1210], topspin:[90,.04,90,2250],
  armball:[97,-.56,55,-590], flipper:[94,.08,-170,-2010], slider:[91,.22,-620,-1440],
  doosra:[87,-.19,-1760,1090],
};

export function createDeliveryPreset(type: DeliveryType, targetX: number, targetZ: number): DeliveryPlan {
  const [speedKph,swingForce,spinRpm] = releases[type];
  const z = Math.max(-2.5, Math.min(8.3, targetZ));
  return {
    type, speedKph, swingForce, spinRpm,
    targetX: Math.max(-1.25, Math.min(1.25, targetX)),
    targetZ: type === 'bouncer' ? Math.min(z,1.8) : type === 'yorker' ? Math.max(7.6,z) : z,
  };
}

function releaseSpin(plan: DeliveryPlan) {
  return {x: releases[plan.type][3] * Math.PI / 30, y: plan.spinRpm * Math.PI / 30, z: -plan.swingForce * 42};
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
  const a = aimAngleDeg;
  if (a > 105) return loft ? 'Ramp' : 'Late Cut';
  if (a < -105) return loft ? 'Hook' : 'Leg Glance';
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
    z: PITCH_CONSTANTS.BOWLER_RELEASE_Z + (plan.frontFootOverstep ? .28 : 0),
  };

  const vel = solveReleaseVelocity(startPos, plan);
  return {
    pos: { ...startPos },
    vel,
    spin: releaseSpin(plan),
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

  // Shoot at the target using the same integrator as live play. Correct the
  // slopes, then normalize so the speed gun reports actual release speed.
  let slopeX = dx / dz;
  let slopeY = dy / dz + 0.5 * PITCH_CONSTANTS.GRAVITY * dz / speedMs ** 2;
  const spin = releaseSpin(plan);
  const launch = () => {
    const z = speedMs / Math.hypot(slopeX, slopeY, 1);
    return { x: slopeX * z, y: slopeY * z, z };
  };
  for (let pass = 0; pass < 4; pass++) {
    const pos = { ...startPos };
    const vel = launch();
    for (let i = 0; i < 480 && pos.z < plan.targetZ; i++) {
      advanceFlight(pos, vel, spin, false, false, PHYSICS_STEP);
    }
    const excess = (pos.z - plan.targetZ) / vel.z;
    slopeX += (plan.targetX - pos.x + vel.x * excess) / dz;
    slopeY += (PITCH_CONSTANTS.BALL_RADIUS - pos.y + vel.y * excess) / dz;
  }
  return launch();
}

const DRAG = 0.5 * PITCH_CONSTANTS.AIR_DENSITY * DRAG_COEFF * BALL_AREA / PITCH_CONSTANTS.BALL_MASS;

function advanceFlight(pos: Vec3, vel: Vec3, spin: Vec3, bounced: boolean, hit: boolean, dt: number) {
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  const drag = DRAG * speed;
  const seam = hit || bounced ? 0 : -spin.z / 42 * 2.15 * (speed / 36) ** 2;
  const lift = hit ? 0.00044 : MAGNUS_FACTOR;
  const ax = seam + lift * (spin.y * vel.z - spin.z * vel.y) - drag * vel.x;
  const ay = lift * (spin.z * vel.x - spin.x * vel.z) - drag * vel.y - PITCH_CONSTANTS.GRAVITY;
  const az = lift * (spin.x * vel.y - spin.y * vel.x) - drag * vel.z;
  pos.x += (vel.x + 0.5 * ax * dt) * dt;
  pos.y += (vel.y + 0.5 * ay * dt) * dt;
  pos.z += (vel.z + 0.5 * az * dt) * dt;
  vel.x += ax * dt;
  vel.y += ay * dt;
  vel.z += az * dt;
}

export function stepBallPhysics(state: BallSimState, dt: number): void {
  const { pos, vel, spin } = state;
  const startY = pos.y;
  advanceFlight(pos, vel, spin, state.bounced, state.hitBat, dt);
  if (pos.y > state.maxHeight) {
    state.maxHeight = pos.y;
  }

  // Ground bounce / rolling physics
  if (pos.y <= PITCH_CONSTANTS.BALL_RADIUS) {
    // Recover the fraction beyond impact, including the horizontal
    // distance that would otherwise be lost to fixed-step rounding.
    const floor = PITCH_CONSTANTS.BALL_RADIUS;
    const tail = vel.y < -0.65 ? dt * (floor - pos.y) / Math.max(1e-9, startY - pos.y) : 0;
    pos.x -= vel.x * tail;
    pos.z -= vel.z * tail;
    pos.y = floor;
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
      const bite = onPitch && !state.hitBat ? Math.max(-1, Math.min(1, spin.x / 234)) : 0;
      vel.y = -vel.y * (e + bite * 0.105);

      // Horizontal slowdown
      vel.z *= 1 - friction - bite * 0.046;
      vel.x *= 1 - friction * 0.85;

      spin.x *= 0.48;
      // Positive spin.y (off-spin) grips and breaks sharply toward -X (leg side for RHB)
      if (onPitch && Math.abs(spin.y) > 15 && !state.hitBat) {
        const turnDeltaX = -(spin.y / 230) * 3.1;
        vel.x += turnDeltaX;
        // Spin loses energy after gripping the deck
        spin.y *= 0.42;
      } else if (!onPitch) {
        spin.y *= 0.55;
      }
      if (tail > 0) advanceFlight(pos, vel, spin, true, state.hitBat, tail);
    } else {
      // Rolling along grass or clay pitch
      vel.y = 0;
      const hSpeed = Math.hypot(vel.x, vel.z);
      // No-slip rolling, omega cross radius cancels surface velocity.
      spin.x = vel.z / floor;
      spin.z = -vel.x / floor;
      spin.y *= Math.exp(-dt * 3);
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

  const halfStumpSpan = PITCH_CONSTANTS.STUMP_WIDTH / 2 + PITCH_CONSTANTS.BALL_RADIUS;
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
  contactVelocity: Vec3;
  hitsStumps: boolean;
  atCrease: Vec3;
  creaseBounces: number;
} {
  const sim = createInitialBallState(plan);
  const dt = PHYSICS_STEP;
  let contactVelocity = { ...sim.vel };
  const points: TrajectoryPoint[] = [];
  let idealContactTime = 0.55;
  let idealContactPos: Vec3 = { x: 0, y: 0.75, z: PITCH_CONSTANTS.BATTER_STANCE_Z };
  let capturedContact = false;
  let hitsStumps = false;
  const batterZ = PITCH_CONSTANTS.BATTER_STANCE_Z;
  const creaseZ = PITCH_CONSTANTS.HALF_LENGTH-PITCH_CONSTANTS.CREASE_DIST;
  let atCrease:Vec3|undefined;
  let creaseBounces=0;

  for (let t = 0; t < maxTime; t += dt) {
    const prev = { ...sim.pos };
    stepBallPhysics(sim, dt);

    if (Math.round(t / dt) % 2 === 0) {
      points.push({ t: t + dt, pos: { ...sim.pos } });
    }

    if (!atCrease && sim.pos.z>=creaseZ) {
      const f=(creaseZ-prev.z)/(sim.pos.z-prev.z);
      atCrease={x:prev.x+(sim.pos.x-prev.x)*f,y:prev.y+(sim.pos.y-prev.y)*f,z:creaseZ};
      creaseBounces=sim.bounceCount;
    }
    if (!capturedContact && sim.pos.z >= batterZ) {
      capturedContact = true;
      const fraction = (batterZ - prev.z) / (sim.pos.z - prev.z);
      idealContactTime = t + dt * fraction;
      contactVelocity = { ...sim.vel };
      idealContactPos = {
        x: prev.x + (sim.pos.x - prev.x) * fraction,
        y: prev.y + (sim.pos.y - prev.y) * fraction,
        z: batterZ,
      };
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
    contactVelocity,
    hitsStumps, atCrease:atCrease ?? idealContactPos, creaseBounces,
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
  contact?: Vec3,
  power = 1,
): { timing: ShotTiming; exitVel: Vec3; sweetSpotQuality: number } {
  const timing = classifyShotTiming(shot.swingTimeOffsetSec);

  const stroke = lookupShot(shot.shotId);
  const shuffle = Math.max(-0.35, Math.min(0.35, shot.creaseOffsetX ?? 0));
  const reach = contact ? Math.abs(contact.x - shuffle) : 0;
  const y = contact?.y ?? 0.47;
  const mismatch = stroke ? Math.max(0, stroke.low-y, y-stroke.high) : 0;
  const offset = shot.swingTimeOffsetSec;
  // Residual error after the step and wrist adjustment. The outside of the
  // ball must still intersect the blade (108 mm face, 72 mm ball).
  const lateral = Math.max(0,reach-0.65)*0.36 + Math.abs(offset)*0.32;
  if (!Number.isFinite(lateral) || lateral > 0.054 + PITCH_CONSTANTS.BALL_RADIUS ||
      y > 1.9 || mismatch > 0.55 || timing === 'miss' || stroke?.form === 'leave') {
    return { timing:'miss', exitVel:{ ...ballVel }, sweetSpotQuality:0 };
  }

  const defensive = stroke?.form === 'block';
  const wrongFoot = !stroke && ((shot.footwork === 'back') !== (y > .87));
  const edge = Math.max(0,lateral - .04) / .05;
  // A vertical loft needs room to accelerate under the ball. A short
  // ball jams a front-foot drive. A yorker struck by the toe has much
  // less leverage. Cross-bat shots have their own contact bands instead.
  const verticalLoft = shot.loft && (stroke ? stroke.form==='drive' : Math.abs(shot.aimAngleDeg)<55);
  const highDrive = verticalLoft && shot.footwork==='front' ? Math.min(.6,Math.max(0,y-.36)) : 0;
  const toe = verticalLoft ? Math.max(0,.18-y) : 0;
  const offLine = verticalLoft ? Math.max(0,reach-.09) : 0;
  const leverageLoss = highDrive*.61 + offLine*.63 + toe*1.12;
  const timingLoss = Math.min(.32, Math.abs(offset)**2 * (verticalLoft ? 46 : 24));
  const sweetSpotQuality = Math.max(.08, 1 - (lateral/.09)**2 - mismatch*1.55 - timingLoss - leverageLoss
    - Math.max(0,reach-.32)*.43 - (wrongFoot ? .24 : 0));
  // One-dimensional impulse along the stroke. Off-centre hits rotate the
  // bat about its grip and reduce the effective mass at the contact point.
  const mass = 1 / (1 / 1.13 + lateral ** 2 / .003 + mismatch ** 2 / .12);
  const cor = defensive ? .23 : .24 + .245*sweetSpotQuality;
  const batSpeed = (stroke?.speed ?? (shot.loft ? 21.8 : 20)) * power * (.24+.76*sweetSpotQuality);
  const incidence = Math.cos(shot.aimAngleDeg * Math.PI/360);
  const incoming = Math.max(0, ballVel.z * incidence - ballVel.x * Math.sin(shot.aimAngleDeg*Math.PI/360));
  const impulse = (1+cor)*(batSpeed+incoming)/(1/mass + 1/PITCH_CONSTANTS.BALL_MASS);
  const normalSpeed = impulse/PITCH_CONSTANTS.BALL_MASS - incoming;
  const glance = Math.sqrt(Math.max(0,1-incidence**2)) * ballVel.z * .68 * sweetSpotQuality;
  const exitSpeed = Math.hypot(Math.max(0,normalSpeed),glance);
  const scatter = (contact ? Math.sign(contact.x-shuffle)*offLine*34 : 0) + Math.sign(offset) * (Math.abs(offset)**2 * 430 + edge*29);
  const elevation = (stroke?.elevation ?? (shot.loft ? 32 : 5))
    + (defensive ? 0 : (1-sweetSpotQuality)*(offset<0 ? 21 : 13))
    - highDrive*51 - toe*78 - offLine*18
    - Math.atan2(ballVel.y,Math.max(1,ballVel.z))*5;
  const azRad = (shot.aimAngleDeg + scatter) * Math.PI / 180;
  const elRad = elevation * Math.PI / 180;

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
export function isWideDelivery(contactPos: Vec3, creaseOffsetX=0): boolean {
  const offset=Math.max(-.35,Math.min(.35,creaseOffsetX));
  // Approximate the reach of a right-handed batter from both normal and
  // actual guard. Movement away from the ball cannot manufacture a wide.
  const {x,y}=contactPos;
  return y>1.84 || Math.abs(x)>1.32 || x>.89+Math.max(0,offset) || x<-.45+Math.min(0,offset);
}

export function sprintDistance(speed: number, time: number) {
  const moving = Math.max(0, time - 0.24);
  const accelerationTime = Math.min(1.05, moving);
  return speed * (moving - accelerationTime + accelerationTime ** 2 / 2.1);
}

export function struckBall(hitOrigin: Vec3, exitVel: Vec3): BallSimState {
  return {
    pos: { ...hitOrigin },
    vel: { ...exitVel },
    spin: { x: -exitVel.z * 2, y: exitVel.x * 0.55, z: exitVel.x * 2 },
    bounced: false,
    bounceCount: 0,
    bouncePoint: null,
    hitBat: true,
    hitStumps: false,
    crossedBoundary: false,
    maxHeight: hitOrigin.y,
    trail: [],
  };
}

export function evaluateBallInField(
  hitOrigin: Vec3,
  exitVel: Vec3,
  timing: ShotTiming,
  fielders: FielderConfig[],
  shotAngleDeg: number,
): { outcome: DeliveryOutcome; duration: number; finalPos: Vec3; bounceBeforeBoundary: boolean; interceptFielderId: string | null } {
  const sim = struckBall(hitOrigin, exitVel);
  const dt = PHYSICS_STEP;
  let duration = 0;
  const maxTime = 9.0;
  let caughtBy: FielderConfig | null = null;
  let stoppedBy: FielderConfig | null = null;
  let crossedRope = false;
  let bouncedBeforeRope = false;

  for (let t = dt; t <= maxTime; t += dt) {
    duration = t;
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
        const reachDist = sprintDistance(f.speed, t) + 0.82;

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
          distToBall <= reachDist &&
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
      duration,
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
        distanceMeters: distMeters,
        exitSpeedKph,
        shotAngleDeg,
        commentary: timing === 'perfect' ? `Massive SIX! Cleared the rope cleanly!` : `Over the rope for SIX!`,
      },
      duration,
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
        distanceMeters: distMeters,
        exitSpeedKph,
        shotAngleDeg,
        commentary: `Cracking shot! Races away for FOUR!`,
      },
      duration,
      finalPos: sim.pos,
      bounceBeforeBoundary: true,
      interceptFielderId: null,
    };
  }

  // Time to gather, throw to the closer wicket and break it, compared
  // with an opening sprint and subsequent turns between the creases.
  const throwDistance = Math.hypot(sim.pos.x, Math.abs(sim.pos.z) - PITCH_CONSTANTS.HALF_LENGTH);
  const returnTime = duration + 0.53 + throwDistance / 29;
  const runs = Math.max(0, Math.min(3, Math.floor((returnTime - 0.38) / 3.05)));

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
    duration,
    finalPos: sim.pos,
    bounceBeforeBoundary: true,
    interceptFielderId: stoppedBy?.id ?? null,
  };
}
