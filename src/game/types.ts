/**
 * Core types and physical constants for Crease 3D Cricket.
 * Coordinate system (Three.js right-handed, 1 unit = 1 meter):
 *   Origin (0, 0, 0) = center of the 22-yard pitch.
 *   +Z = striker's end (batter stands near z = +9.2, stumps at z = +10.06).
 *   -Z = bowler's end (stumps at z = -10.06, bowler releases near z = -9.0).
 *   +X = off side (for a right-handed batter facing -Z).
 *   -X = leg side (for a right-handed batter facing -Z).
 *   +Y = up (ground plane at y = 0).
 */

export const PITCH_CONSTANTS = {
  LENGTH: 20.12, // 22 yards between stumps
  HALF_LENGTH: 10.06,
  WIDTH: 3.05, // 10 feet wide
  HALF_WIDTH: 1.525,
  CREASE_DIST: 1.22, // Popping crease 4ft in front of stumps
  STUMP_HEIGHT: 0.711, // 28 inches
  STUMP_WIDTH: 0.2286, // 9 inches total across 3 stumps
  STUMP_RADIUS: 0.019,
  BALL_RADIUS: 0.036, // Regulation cricket ball diameter ~72mm
  BALL_MASS: 0.16, // 160 grams
  GRAVITY: 9.81,
  AIR_DENSITY: 1.225,
  BOUNDARY_RADIUS: 64.0, // Standard stadium boundary rope radius (meters)
  INNER_CIRCLE_RADIUS: 27.43, // 30-yard fielding circle
  STADIUM_RADIUS: 78.0,
  BATTER_STANCE_Z: 8.65,
  BOWLER_RELEASE_Z: -8.85,
  BOWLER_RELEASE_Y: 2.05,
} as const;

export type DeliveryType = 'fast' | 'outswing' | 'inswing' | 'spin' | 'bouncer' | 'yorker'
  | 'slower' | 'offcutter' | 'legcutter' | 'legbreak' | 'googly' | 'topspin' | 'armball' | 'flipper' | 'slider' | 'doosra';

export type ShotTiming = 'early' | 'good' | 'perfect' | 'late' | 'miss';

export type FootworkType = 'front' | 'back';

export type BallOutcomeKind =
  | 'dot'
  | 'run'
  | 'four'
  | 'six'
  | 'bowled'
  | 'caught'
  | 'wide';

export type PlayPhase =
  | 'aiming'       // Bowler picking target & delivery type
  | 'runup'        // Bowler running in to crease
  | 'in_flight'    // Ball moving toward batter
  | 'shot_flight'  // Ball hit by bat or passing stumps, traveling across outfield
  | 'outcome'      // Brief celebration / replay pause before next ball
  | 'innings_break'
  | 'match_over';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface DeliveryPlan {
  field?: string[];
  frontFootOverstep?: boolean;
  type: DeliveryType;
  targetX: number; // Pitch landing X (-1.25 to +1.25)
  targetZ: number; // Pitch landing Z (-2.5 to +8.3)
  speedKph: number; // 80 - 152 kph
  swingForce: number; // Lateral Magnus acceleration factor (-1 to +1)
  spinRpm: number; // Spin rate along Y axis (+off-spin toward leg, -leg-spin)
}

export interface ShotInput {
  shotId?: string;
  aimAngleDeg: number; // -155 (fine leg) to +155 (third man), 0 = straight drive
  loft: boolean; // Lofted shot (hits for 6 potential, higher catch risk)
  footwork: FootworkType;
  swingTimeOffsetSec: number; // Delta from ideal bat contact time (0 = perfect)
  creaseOffsetX?: number; // Horizontal crease shuffle (-0.35 leg to +0.35 off)
}

export interface BallSimState {
  pos: Vec3;
  vel: Vec3;
  spin: Vec3; // Angular velocity (rad/s)
  bounced: boolean;
  bounceCount: number;
  bouncePoint: Vec3 | null;
  hitBat: boolean;
  hitStumps: boolean;
  crossedBoundary: boolean;
  maxHeight: number;
  trail: Vec3[];
}

export interface FielderConfig {
  id: string;
  name: string;
  baseX: number;
  baseZ: number;
  speed: number; // m/s sprint speed
}

export interface FielderRuntime extends FielderConfig {
  x: number;
  z: number;
  facing: number;
  diving: boolean;
}

export interface DeliveryOutcome {
  noBall?: string;
  shortBall?: boolean;
  field?: string[];
  protectedWicket?: 'bowled' | 'caught';
  kind: BallOutcomeKind;
  runs: number;
  isExtra: boolean;
  isWicket: boolean;
  timing: ShotTiming | null;
  distanceMeters: number;
  exitSpeedKph: number;
  shotAngleDeg: number;
  commentary: string;
  fielderName?: string;
  shotName?: string;
  timingOffsetMs?: number;
  deliverySpeedKph?: number;
  deliveryType?: DeliveryType;
}

export interface BallHistoryEntry {
  over: number;
  ballInOver: number;
  outcome: BallOutcomeKind;
  runs: number;
  isWicket: boolean;
  isExtra: boolean;
  label: string; // "0", "1", "2", "4", "6", "W", "Wd"
}

export interface BatterStat {
  playerId: string;
  name: string;
  shortName: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissalText: string;
}

export interface BowlerStat {
  playerId: string;
  name: string;
  shortName: string;
  ballsBowled: number;
  runsConceded: number;
  wickets: number;
}

export interface InningsState {
  battingTeam: 'A' | 'B';
  bowlingTeam: 'A' | 'B';
  battingTeamCode: string;
  bowlingTeamCode: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  maxOvers: number;
  maxWickets: number;
  fours: number;
  sixes: number;
  extras: number;
  wides: number;
  noBalls: number;
  shortBalls: number;
  freeHit: boolean;
  fieldLock?: string[];
  bestShotMeters: number;
  bestShotSpeedKph: number;
  overRuns: number[]; // runs scored in each over index
  ballLog: BallHistoryEntry[];
  currentOverLog: BallHistoryEntry[];
  strikerIndex: number; // Index inside batting team Playing XI
  nonStrikerIndex: number;
  nextBatterIndex: number;
  bowlerIndex: number; // Index inside bowling team bowler list
  batterStats: BatterStat[];
  bowlerStats: BowlerStat[];
}

export interface MatchState {
  mode: 'solo' | 'multiplayer';
  inningsNumber: 1 | 2;
  totalOvers: number;
  maxWickets: number;
  targetRuns: number | null;
  teamAName: string;
  teamBName: string;
  teamACode: string;
  teamBCode: string;
  currentInnings: InningsState;
  firstInningsSummary: InningsState | null;
  winner: 'A' | 'B' | 'tie' | null;
  resultText: string;
}

export interface TrajectoryPoint {
  t: number;
  pos: Vec3;
}
