import { adjudicate, runsOffBat, winningPenalty, type Prediction } from '../game/umpire';
import { projectedShadows } from './shadows';
import { callDelivery } from '../game/commentary';
import { fieldFromIds, lookupShot } from '../game/tactics';
import * as THREE from 'three';
import { bowlingClip, gatherBall, poseBatter, runBetweenWickets } from './motion';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import {
  PHYSICS_STEP, sprintDistance, struckBall,
  checkStumpsCollision,
  classifyCricketShotName,
  computeBatBallImpact,
  createInitialBallState,
  evaluateBallInField,
  getDeliveryLengthLabel,
  predictDeliveryTrajectory,
  stepBallPhysics,
  type DeliveryLengthLabel,
} from '../game/physics';
import { formatOvers, STANDARD_FIELD } from '../game/rules';
import { getTeam, getTeamBowlers } from '../game/teams';
import {
  BallSimState,
  DeliveryOutcome,
  DeliveryPlan,
  FielderConfig,
  FootworkType,
  MatchState,
  PITCH_CONSTANTS,
  ShotInput,
  Vec3,
} from '../game/types';
import { CricketAudio } from './audio';
import { createContactShadowTexture, createWhiteCricketBallTexture } from './textures';
import { createCricketerRig, createWicketRig, CricketerRig, WicketRig } from './models';
import { buildCricketStadium, StadiumRig } from './stadium';

export type CameraPreset = 'auto' | 'batter' | 'bowler' | 'broadcast' | 'aerial';

export interface SceneCallbacks {
  onDeliveryResolved: (outcome: DeliveryOutcome, shot: ShotInput | null) => void;
  onPhaseChange: (phase: 'aiming' | 'runup' | 'in_flight' | 'shot_flight' | 'outcome') => void;
  onTimingUpdate: (progress01: number, isInWindow: boolean) => void;
  onBallReleased?: (speedKph: number, deliveryType: DeliveryPlan['type'], lengthLabel: DeliveryLengthLabel) => void;
  onBatSwingMultiplayer?: (shot: ShotInput, contactPos: Vec3) => void;
}

interface PooledParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  color: THREE.Color;
}

const MAX_PARTICLES = 120;
const TRAIL_POINTS = 8;

// Pre-allocated scratch helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _dummy = new THREE.Object3D();

export class CricketSceneEngine {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private audio = new CricketAudio();
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = performance.now();
  private elapsedSec = 0;

  private stadium!: StadiumRig;
  private strikerWicket!: WicketRig;
  private bowlerWicket!: WicketRig;
  private batter!: CricketerRig;
  private nonStriker!: CricketerRig;
  private umpire!: CricketerRig;
  private deliveryClip!: ReturnType<typeof bowlingClip>;
  private lastFootstep = 0;
  private bowler!: CricketerRig;
  private fielders: { cfg: FielderConfig; rig: CricketerRig; x: number; z: number }[] = [];
  private activeBatterRating = { power: 1.05, timingBonus: 0.015 };
  private afterRun: MatchState | null = null;
  private lastBoardLabel = '';

  private ballMesh!: THREE.Mesh;
  private ballShadow!: THREE.Mesh;
  private pitchMarker!: THREE.Group;
  private aimArrow!: THREE.Group;
  private trailLine!: THREE.Line;
  private trailPositions = new Float32Array(TRAIL_POINTS * 3);
  private trailCount = 0;

  private particleMesh!: THREE.InstancedMesh;
  private particles: PooledParticle[] = [];
  private particleCursor = 0;

  // Game mode & animation state
  private appMode: 'title' | 'playing' | 'paused' | 'gameover' = 'title';
  private cameraPreset: CameraPreset = 'auto';
  private playerRole: 'batting' | 'bowling' = 'batting';
  private isMultiplayer = false;
  private deliveryPhase: 'aiming' | 'runup' | 'in_flight' | 'shot_flight' | 'outcome' = 'aiming';

  private commentary = true;
  private scoreboard?: MatchState;
  private atRelease?: MatchState;
  private preset?: string;
  private played?: ShotInput;
  private prediction!: Prediction;
  private signal?: 'wide' | 'noBall' | 'out';
  private activePlan: DeliveryPlan | null = null;
  private ballSim: BallSimState | null = null;
  private pendingOutcome: DeliveryOutcome | null = null;
  private queuedShot: ShotInput | null = null;
  private flightEnd = 0;
  private intercept = { x: 0, y: 0, z: 0 };
  private accumulator = 0;
  private contactVelocity = { x: 0, y: 0, z: 0 };
  private quality: 'auto' | 'low' | 'high' = 'auto';
  private frameMean = 0.016;
  private sampleTime = 0;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private predictedIdealTime = 0.56;
  private predictedIdealPos: Vec3 = { x: 0, y: 0.72, z: PITCH_CONSTANTS.BATTER_STANCE_Z };
  private deliveryFlightElapsed = 0;
  private runupElapsed = 0;
  private outcomeElapsed = 0;
  private shotFlightElapsed = 0;
  private interceptFielderId: string | null = null;
  private swingTriggeredThisBall = false;
  private swingAnimTimer = 0;
  private swingSideAngle = 0;
  private swingLoft = false;
  private activeAimDeg = 0;
  private activeFootwork: FootworkType = 'front';
  private activeLoft = false;
  private activeCreaseOffsetX = 0;
  private bowlerTargetX = 0.1;
  private bowlerTargetZ = 4.6;
  private crowdCheer = 0;
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private celebrationType: 'none' | 'bat_four' | 'bat_six' | 'wicket' = 'none';
  private celebrationTimer = 0;

  private camPosTarget = new THREE.Vector3(0, 4.2, 17);
  private camLookTarget = new THREE.Vector3(0, 1.0, -4);
  private camLookCurrent = new THREE.Vector3(0, 1.0, -4);

  private resizeObserver: ResizeObserver | null = null;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleWindowBlurBound: () => void;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;

    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const w = Math.max(320, container.clientWidth || window.innerWidth);
    const h = Math.max(240, container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'cricket-canvas');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8ec8f6);
    this.scene.fog = new THREE.FogExp2(0x9ba4bd, 0.0032);

    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.25, 420);
    this.camera.position.set(34, 18, 42);
    this.camera.lookAt(0, 2, 0);

    this.setupLighting();
    this.buildWorld();
    new HDRLoader().load('/materials/venice_sunset_1k.hdr',env=>{
      if (this.disposed) { env.dispose(); return; }
      env.mapping = THREE.EquirectangularReflectionMapping;
      this.scene.environment = env;
      this.scene.environmentIntensity = .43;
      this.scene.environmentRotation.y = 1.18;

    });
    this.updateCamera(5);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Handle WebGL context loss safely
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());

    // Resize observer
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Keyboard cleanup on focus loss
    this.handleWindowBlurBound = () => {};
    this.handleKeyDownBound = () => {};
    window.addEventListener('blur', this.handleWindowBlurBound);
    window.addEventListener('keydown', this.handleKeyDownBound);

    this.startLoop();
  }

  private setupLighting(): void {
    // Crisp clear sky dome vs lush emerald turf bounce fill (matches Dream Cricket daylight punch)
    const hemi = new THREE.HemisphereLight(0xa6c8ff, 0x77634f, 1.05);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    // Bright crisp broadcast sunlight key (single shadow caster)
    const sun = new THREE.DirectionalLight(0xffd7ac, 2.42);
    sun.position.set(-38, 31, -26);
    if (!this.isSoftwareGl) {
      sun.castShadow = true;
      sun.shadow.mapSize.width = 2048;
      sun.shadow.mapSize.height = 2048;
      sun.shadow.camera.near = 10;
      sun.shadow.camera.far = 160;
      const d = 16;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.012;
    }
    this.scene.add(sun);

    // Cool sky rim light separating jerseys sharply from stadium bowl
    const rim = new THREE.DirectionalLight(0xb5d6ff, 0.82);
    rim.position.set(24, 37, 42);
    this.scene.add(rim);
  }

  private buildWorld(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const shadowTex = createContactShadowTexture();

    this.stadium = buildCricketStadium(maxAniso);
    this.scene.add(this.stadium.group);

    this.strikerWicket = createWicketRig(PITCH_CONSTANTS.HALF_LENGTH, shadowTex);
    this.bowlerWicket = createWicketRig(-PITCH_CONSTANTS.HALF_LENGTH, shadowTex);
    this.scene.add(this.strikerWicket.group, this.bowlerWicket.group);

    // Default India vs Australia international kits on initial mount
    const indTeam = getTeam('IND');
    const ausTeam = getTeam('AUS');

    // Striker Batter (starts as Rohit Sharma #45 in India Blue)
    this.batter = createCricketerRig({
      role: 'batter',
      kitColor: indTeam.primaryColor,
      accentColor: indTeam.secondaryColor,
      trouserColor: indTeam.trouserColor,
      padColor: indTeam.padColor,
      skinTone: indTeam.players[0].skinTone,
      primaryCss: indTeam.primaryCss,
      secondaryCss: indTeam.secondaryCss,
      backName: indTeam.players[0].backName,
      jerseyNumber: indTeam.players[0].jerseyNumber,
      maxAnisotropy: maxAniso,
      shadowTex,
    });
    this.batter.root.position.set(-0.46, 0, PITCH_CONSTANTS.BATTER_STANCE_Z);
    this.batter.root.rotation.y = Math.PI * 0.52;
    this.scene.add(this.batter.root);

    // Non-Striker Batter at bowler's end
    this.nonStriker = createCricketerRig({
      role: 'batter',
      kitColor: indTeam.primaryColor,
      accentColor: indTeam.secondaryColor,
      trouserColor: indTeam.trouserColor,
      padColor: indTeam.padColor,
      skinTone: indTeam.players[1].skinTone,
      primaryCss: indTeam.primaryCss,
      secondaryCss: indTeam.secondaryCss,
      backName: indTeam.players[1].backName,
      jerseyNumber: indTeam.players[1].jerseyNumber,
      maxAnisotropy: maxAniso,
      shadowTex,
    });
    this.nonStriker.root.position.set(-1.05, 0, -8.5);
    this.nonStriker.root.rotation.y = 0;
    this.scene.add(this.nonStriker.root);

    // Field Umpire in crisp white coat & wide-brimmed sun hat behind bowler stumps
    this.umpire = createCricketerRig({
      role: 'umpire',
      kitColor: 0xf4f3ed,
      accentColor: 0x162b40,
      trouserColor: 0x172434,
      skinTone: 0xb9825c,
      maxAnisotropy: maxAniso,
      shadowTex,
    });
    this.umpire.root.position.set(0.0, 0, -11.95);
    this.umpire.root.lookAt(0, 0, PITCH_CONSTANTS.BATTER_STANCE_Z);
    this.scene.add(this.umpire.root);

    // Bowler (starts as Pat Cummins #30 in Australia Gold/Green)
    const ausBowler = getTeamBowlers('AUS')[0];
    this.bowler = createCricketerRig({
      role: 'bowler',
      kitColor: ausTeam.primaryColor,
      accentColor: ausTeam.secondaryColor,
      trouserColor: ausTeam.trouserColor,
      skinTone: ausBowler.skinTone,
      primaryCss: ausTeam.primaryCss,
      secondaryCss: ausTeam.secondaryCss,
      backName: ausBowler.backName,
      jerseyNumber: ausBowler.jerseyNumber,
      maxAnisotropy: maxAniso,
      shadowTex,
    });
    this.bowler.root.position.set(0.65, 0, -14.7);
    this.scene.add(this.bowler.root);
    this.deliveryClip = bowlingClip(this.bowler);

    // Fielders & Wicketkeeper in bowling team's authentic kit
    this.fielders = STANDARD_FIELD.map((cfg, idx) => {
      const p = ausTeam.players[idx % ausTeam.players.length];
      const rig = createCricketerRig({
        role: cfg.id === 'wk' ? 'keeper' : 'fielder',
        kitColor: ausTeam.primaryColor,
        accentColor: ausTeam.secondaryColor,
        trouserColor: ausTeam.trouserColor,
        padColor: ausTeam.padColor,
        skinTone: p.skinTone,
        primaryCss: ausTeam.primaryCss,
        secondaryCss: ausTeam.secondaryCss,
        backName: p.backName,
        jerseyNumber: p.jerseyNumber,
        maxAnisotropy: maxAniso,
        shadowTex,
      });
      rig.root.position.set(cfg.baseX, 0, cfg.baseZ);
      rig.root.lookAt(0, 0, PITCH_CONSTANTS.BATTER_STANCE_Z);
      this.scene.add(rig.root);
      return { cfg, rig, x: cfg.baseX, z: cfg.baseZ };
    });

    this.shadowPass=projectedShadows(this.scene,[this.batter,this.bowler,this.nonStriker,this.umpire,...this.fielders.map(f=>f.rig)],shadowTex);
    // Glossy white limited-overs international cricket ball with raised crimson seam
    const ballTex = createWhiteCricketBallTexture(maxAniso);
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: ballTex.map, emissive:0x403e34,
      bumpMap: ballTex.bumpMap,
      bumpScale: 0.0007,
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
    });
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(PITCH_CONSTANTS.BALL_RADIUS, 32, 24), ballMat);
    this.ballMesh.castShadow = true;
    const seam = new THREE.MeshStandardMaterial({color:0x932b25,roughness:.65});
    for (const offset of [-.003,0,.003]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.sqrt(.036**2-offset**2),.00065,5,64),seam);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = offset;
      this.ballMesh.add(ring);
    }
    this.ballMesh.position.set(0.32, 1.4, -14.2);
    this.scene.add(this.ballMesh);

    // Ball ground shadow dot
    this.ballShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.18, 16),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.65, depthWrite: false }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.ballShadow.position.y = 0.032;
    this.scene.add(this.ballShadow);

    // Pitch landing target marker ring
    this.pitchMarker = new THREE.Group();
    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.34, 28),
      new THREE.MeshBasicMaterial({
        color: 0xf4b942,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    outerRing.rotation.x = -Math.PI / 2;
    const innerDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.09, 20),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    innerDot.rotation.x = -Math.PI / 2;
    this.pitchMarker.add(outerRing, innerDot);
    this.pitchMarker.position.set(0.1, 0.045, 4.6);
    this.scene.add(this.pitchMarker);

    // Batting shot aim direction arrow near the crease
    this.aimArrow = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.PlaneGeometry(0.12, 3.6),
      new THREE.MeshBasicMaterial({
        color: 0xf4d35e,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    shaft.rotation.x = -Math.PI / 2;
    shaft.position.set(0, 0.048, -2.0);
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 0.65, 3),
      new THREE.MeshBasicMaterial({
        color: 0xf4d35e,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    tip.rotation.x = -Math.PI / 2;
    tip.position.set(0, 0.05, -4.05);
    this.aimArrow.add(shaft, tip);
    this.aimArrow.position.set(0, 0, PITCH_CONSTANTS.BATTER_STANCE_Z);
    this.scene.add(this.aimArrow);

    // Ball trajectory ribbon line
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setDrawRange(0, 0);
    const trailMat = new THREE.LineBasicMaterial({
      color: 0xffecd1,
      transparent: true,
      opacity: 0.36,
    });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    this.trailLine.frustumCulled = false;
    this.scene.add(this.trailLine);

    // Pooled instanced particle buffer (pitch dust, grass spray, timber splinters, confetti)
    const partGeo = new THREE.BoxGeometry(1, 1, 1);
    const partMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.05 });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1,
        size: 0.08,
        color: new THREE.Color(0xffffff),
      });
      _dummy.position.set(0, -100, 0);
      _dummy.scale.set(0.001, 0.001, 0.001);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    this.resetBatterStance();
  }

  private spawnParticles(origin: Vec3, count: number, colorHex: number, speed: number, size: number, life = 0.65): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.pos.set(origin.x, origin.y, origin.z);
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.8);
      p.vel.set(Math.cos(a) * spd, speed * (0.55 + Math.random() * 0.85), Math.sin(a) * spd);
      p.age = 0;
      p.maxAge = life * (0.7 + Math.random() * 0.6);
      p.size = size * (0.7 + Math.random() * 0.6);
      p.color.setHex(colorHex);
    }
  }

  private resetTrail(): void {
    this.trailCount = 0;
    this.trailLine.geometry.setDrawRange(0, 0);
  }

  private pushTrailPoint(pos: Vec3): void {
    if (this.reducedMotion) return;
    if (this.trailCount < TRAIL_POINTS) {
      const i = this.trailCount * 3;
      this.trailPositions[i] = pos.x;
      this.trailPositions[i + 1] = pos.y;
      this.trailPositions[i + 2] = pos.z;
      this.trailCount += 1;
    } else {
      this.trailPositions.copyWithin(0, 3);
      const i = (TRAIL_POINTS - 1) * 3;
      this.trailPositions[i] = pos.x;
      this.trailPositions[i + 1] = pos.y;
      this.trailPositions[i + 2] = pos.z;
    }
    const attr = this.trailLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
    // Limit the visible streak in world space at low frame rates.
    let start=this.trailCount-1;
    while(start>0) {
      const i=3*(start-1);
      if (Math.hypot(this.trailPositions[i]-pos.x,this.trailPositions[i+1]-pos.y,this.trailPositions[i+2]-pos.z)>1.6) break;
      start--;
    }
    this.trailLine.geometry.setDrawRange(start,this.trailCount-start);
  }

  private resetBatterStance() {
    poseBatter(this.batter, 0, -1, this.predictedIdealPos, 0, false, true, this.activeCreaseOffsetX, false);
    poseBatter(this.nonStriker, 0, -1, this.predictedIdealPos, 0, false, true, 0, false);
    this.nonStriker.root.position.set(-1.1, 0, -8.6);
    this.nonStriker.root.rotation.y = 0.72;
  }

  private resetFielders(): void {
    this.fielders.forEach((f) => {
      f.x = f.cfg.baseX;
      f.z = f.cfg.baseZ;
      f.rig.root.position.set(f.x, 0, f.z);
      f.rig.root.lookAt(0, 0, PITCH_CONSTANTS.BATTER_STANCE_Z);
      f.rig.body.position.y = 0;
      f.rig.body.rotation.x = 0;
      f.rig.spine.rotation.set(0,0,0);
      f.rig.headPivot.rotation.set(0,0,0);
      f.rig.leftElbowPivot.rotation.set(-.24,0,0);
      f.rig.rightElbowPivot.rotation.set(-.24,0,0);
      f.rig.leftAnkle.rotation.set(0,0,0);
      f.rig.rightAnkle.rotation.set(0,0,0);
      f.rig.leftKneePivot.rotation.x = f.rig.rightKneePivot.rotation.x = 0;
      f.rig.leftLegPivot.rotation.set(0, 0, 0);
      f.rig.rightLegPivot.rotation.set(0, 0, 0);
      f.rig.leftArmPivot.rotation.set(0, 0, 0);
      f.rig.rightArmPivot.rotation.set(0, 0, 0);
    });
  }

  // --- Public Control API for React UI ---

  setShotPreset(id: string | null) { this.preset = lookupShot(id)?.id; }
  setCommentary(enabled: boolean) { this.commentary = enabled; }
  setField(ids?: string[]) {
    if (this.deliveryPhase !== 'aiming') return;
    const cfg = fieldFromIds(ids);
    this.fielders.forEach((f,i) => { f.cfg = cfg[i]; });
    this.resetFielders();
  }

  unlockAudio(): void {
    this.audio.unlock();
  }

  setVolume(value: number) {
    this.audio.setVolume(value);
  }

  setQuality(quality: 'auto' | 'low' | 'high') {
    this.quality = quality;
    const cap = quality === 'low' ? 0.8 : quality === 'high' ? 2 : this.isSoftwareGl ? 0.75 : 1.35;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, cap));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && quality !== 'low';
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  setAppMode(mode: 'title' | 'playing' | 'paused' | 'gameover'): void {
    const enteringPlay = this.appMode !== 'paused' && this.appMode !== 'playing' && mode === 'playing';
    this.appMode = mode;
    if (mode === 'playing') {
      this.lastTimeMs = performance.now();
      if (enteringPlay) {
        this.snapCameraToRole();
      }
    }
  }

  snapCameraToRole(): void {
    if (this.playerRole === 'bowling') {
      this.camPosTarget.set(1.18, 5.2, -22.8);
      this.camLookTarget.set(0, 0.55, 1.6);
    } else {
      this.camPosTarget.set(-0.08, 3.12, 16.65);
      this.camLookTarget.set(0, 0.17, 1.6);
    }
    this.camera.position.copy(this.camPosTarget);
    this.camLookCurrent.copy(this.camLookTarget);
    this.camera.lookAt(this.camLookCurrent);
  }

  setCameraPreset(preset: CameraPreset): void {
    this.cameraPreset = preset;
  }

  setMatchRole(role: 'batting' | 'bowling', isMultiplayer: boolean): void {
    this.playerRole = role;
    this.isMultiplayer = isMultiplayer;
  }

  setBattingControls(aimDeg: number, loft: boolean, footwork: FootworkType, creaseOffsetX = 0): void {
    this.activeAimDeg = Math.max(-155, Math.min(155, aimDeg));
    this.activeLoft = loft;
    this.activeFootwork = footwork;
    this.activeCreaseOffsetX = Math.max(-0.35, Math.min(0.35, creaseOffsetX));
    this.aimArrow.rotation.y = (-this.activeAimDeg * Math.PI) / 180;
    const tip = this.aimArrow.children[1] as THREE.Mesh;
    (tip.material as THREE.MeshBasicMaterial).color.setHex(loft ? 0xf26444 : 0xf4d35e);
    const shaft = this.aimArrow.children[0] as THREE.Mesh;
    (shaft.material as THREE.MeshBasicMaterial).color.setHex(loft ? 0xf26444 : 0xf4d35e);
    if (this.deliveryPhase === 'aiming' || this.deliveryPhase === 'runup') {
      this.batter.root.position.x = -0.46 + this.activeCreaseOffsetX;
    }
  }

  setBowlerTarget(x: number, z: number): void {
    this.bowlerTargetX = Math.max(-1.25, Math.min(1.25, x));
    this.bowlerTargetZ = Math.max(-2.5, Math.min(8.3, z));
    this.pitchMarker.position.set(this.bowlerTargetX, 0.045, this.bowlerTargetZ);
    const lengthLabel = getDeliveryLengthLabel(this.bowlerTargetZ);
    const markerColor =
      lengthLabel === 'Yorker'
        ? 0xef4444
        : lengthLabel === 'Full'
        ? 0xf59e0b
        : lengthLabel === 'Good'
        ? 0x22c55e
        : 0x38bdf8;
    const ring = this.pitchMarker.children[0] as THREE.Mesh;
    (ring.material as THREE.MeshBasicMaterial).color.setHex(markerColor);
  }

  updateScoreboard(match: MatchState): void {
    this.scoreboard = match;
    const inn = match.currentInnings;
    const batTeam = getTeam(inn.battingTeamCode);
    const bowlTeam = getTeam(inn.bowlingTeamCode);
    const strikerStat = inn.batterStats[inn.strikerIndex];
    const bowlerStat = inn.bowlerStats[inn.bowlerIndex];
    const strikerProfile = batTeam.players[inn.strikerIndex % batTeam.players.length];
    const nonStrikerProfile = batTeam.players[inn.nonStrikerIndex % batTeam.players.length];
    const bowlerList = getTeamBowlers(bowlTeam.code);
    const bowlerProfile = bowlerList[inn.bowlerIndex % bowlerList.length];

    this.activeBatterRating = {
      power: strikerProfile.battingPower,
      timingBonus: strikerProfile.timingBonus,
    };

    const strikerLabel = strikerStat ? `${strikerStat.shortName} ${strikerStat.runs}(${strikerStat.balls})` : '';
    const bowlerLabel = bowlerStat ? `${bowlerStat.shortName} ${bowlerStat.wickets}-${bowlerStat.runsConceded}` : '';

    this.stadium.scoreboard.update(
      batTeam.code,
      bowlTeam.code,
      inn.runs,
      inn.wickets,
      formatOvers(inn.legalBalls),
      match.targetRuns,
      strikerLabel,
      bowlerLabel,
    );

    const boardLabel = `${batTeam.code} vs ${bowlTeam.code}`;
    if (boardLabel !== this.lastBoardLabel) {
      this.lastBoardLabel = boardLabel;
      this.stadium.updateMatchupBoards(boardLabel);
      this.stadium.supporters.select(batTeam,bowlTeam);
    }

    // Keep the athletes in their original kits until they have crossed.
    if (this.deliveryPhase === 'outcome' && this.pendingOutcome?.kind === 'run') {
      this.afterRun = match;
      return;
    }
    this.afterRun = null;
    this.batter.applyKit({
      primaryColor: batTeam.primaryColor,
      secondaryColor: batTeam.secondaryColor,
      trouserColor: batTeam.trouserColor,
      padColor: batTeam.padColor,
      skinTone: strikerProfile.skinTone,
      primaryCss: batTeam.primaryCss,
      secondaryCss: batTeam.secondaryCss,
      backName: strikerProfile.backName,
      jerseyNumber: strikerProfile.jerseyNumber,
    });
    this.nonStriker.applyKit({
      primaryColor: batTeam.primaryColor,
      secondaryColor: batTeam.secondaryColor,
      trouserColor: batTeam.trouserColor,
      padColor: batTeam.padColor,
      skinTone: nonStrikerProfile.skinTone,
      primaryCss: batTeam.primaryCss,
      secondaryCss: batTeam.secondaryCss,
      backName: nonStrikerProfile.backName,
      jerseyNumber: nonStrikerProfile.jerseyNumber,
    });
    this.bowler.applyKit({
      primaryColor: bowlTeam.primaryColor,
      secondaryColor: bowlTeam.secondaryColor,
      trouserColor: bowlTeam.trouserColor,
      padColor: bowlTeam.padColor,
      skinTone: bowlerProfile.skinTone,
      primaryCss: bowlTeam.primaryCss,
      secondaryCss: bowlTeam.secondaryCss,
      backName: bowlerProfile.backName,
      jerseyNumber: bowlerProfile.jerseyNumber,
    });
    const available = bowlTeam.players.filter(player => player.id !== bowlerProfile.id);
    const keeper = available.find(player => player.role === 'WK') ?? available[0];
    const xi = [keeper, ...available.filter(player => player !== keeper)];
    this.fielders.forEach((f, idx) => {
      const fp = xi[idx];
      f.rig.applyKit({
        primaryColor: bowlTeam.primaryColor,
        secondaryColor: bowlTeam.secondaryColor,
        trouserColor: bowlTeam.trouserColor,
        padColor: bowlTeam.padColor,
        skinTone: fp.skinTone,
        primaryCss: bowlTeam.primaryCss,
        secondaryCss: bowlTeam.secondaryCss,
        backName: fp.backName,
        jerseyNumber: fp.jerseyNumber,
      });
    });
  }

  prepareNextBall(): void {
    this.deliveryPhase = 'aiming';
    this.stadium.announce(this.scoreboard?.currentInnings.freeHit && this.appMode!=='title'?'FREE HIT':'');
    if (this.afterRun) this.updateScoreboard(this.afterRun);
    this.activePlan = null;
    this.ballSim = null;
    this.played = undefined;
    this.signal = undefined;
    this.pendingOutcome = null;
    this.shotFlightElapsed = 0;
    this.queuedShot = null;
    this.accumulator = 0;
    this.interceptFielderId = null;
    this.swingTriggeredThisBall = false;
    this.swingAnimTimer = 0;
    this.celebrationType = 'none';
    this.celebrationTimer = 0;
    this.umpire.leftElbowPivot.rotation.set(0,0,0);
    this.umpire.rightElbowPivot.rotation.set(0,0,0);
    this.umpire.leftArmPivot.rotation.set(0,0,0);
    this.umpire.rightArmPivot.rotation.set(0,0,0);
    this.deliveryClip.reset();
    this.bowler.leftLegPivot.rotation.x = this.bowler.rightLegPivot.rotation.x = 0;
    this.bowler.leftKneePivot.rotation.x = this.bowler.rightKneePivot.rotation.x = 0;
    this.bowler.spine.rotation.set(0,0,0);
    this.bowler.spine.position.y=.89;
    this.bowler.leftAnkle.rotation.x=this.bowler.rightAnkle.rotation.x=0;
    this.strikerWicket.reset();
    this.bowlerWicket.reset();
    this.resetBatterStance();
    this.resetFielders();
    this.resetTrail();
    this.bowler.root.position.set(0.65, 0, -14.7);
    if (this.playerRole === 'bowling') this.setBowlerTarget(this.bowlerTargetX, this.bowlerTargetZ);
    this.bowler.root.rotation.set(0, 0, 0);
    this.bowler.leftArmPivot.rotation.set(0, 0, 0);
    this.bowler.rightArmPivot.rotation.set(0, 0, 0);
    this.bowler.leftElbowPivot.rotation.set(-0.25, 0, 0);
    this.bowler.rightElbowPivot.rotation.set(-0.25, 0, 0);
    this.nonStriker.root.position.set(-1.32, 0, -8.5);
    this.bowler.rightElbowPivot.localToWorld(this.ballMesh.position.set(0, -0.315, 0.015));
    this.callbacks.onPhaseChange('aiming');
    this.callbacks.onTimingUpdate(0, false);
  }

  /**
   * Starts bowler run-up and launches the given delivery plan.
   */
  startDelivery(plan: DeliveryPlan): void {
    const locked=this.scoreboard?.currentInnings.fieldLock;
    if(locked) plan={...plan,field:locked};
    this.setField(plan.field);
    this.atRelease = this.scoreboard;
    this.played = undefined;
    this.activePlan = plan;
    this.deliveryPhase = 'runup';
    this.runupElapsed = 0;
    this.lastFootstep = 0;
    this.deliveryClip.play();
    this.deliveryFlightElapsed = 0;
    this.swingTriggeredThisBall = false;
    this.pendingOutcome = null;
    this.shotFlightElapsed = 0;
    this.queuedShot = null;
    this.accumulator = 0;
    this.interceptFielderId = null;
    this.resetTrail();

    const pred = this.prediction = predictDeliveryTrajectory(plan);
    this.contactVelocity = pred.contactVelocity;
    this.predictedIdealTime = pred.idealContactTime;
    this.predictedIdealPos = pred.idealContactPos;

    // Broadcast-style color coding by length (Red = Yorker, Amber = Full, Green = Good, Blue = Short)
    const lengthLabel = getDeliveryLengthLabel(plan.targetZ);
    const markerColor =
      lengthLabel === 'Yorker'
        ? 0xef4444
        : lengthLabel === 'Full'
        ? 0xf59e0b
        : lengthLabel === 'Good'
        ? 0x22c55e
        : 0x38bdf8;
    const ring = this.pitchMarker.children[0] as THREE.Mesh;
    (ring.material as THREE.MeshBasicMaterial).color.setHex(markerColor);
    this.pitchMarker.position.set(plan.targetX, 0.045, plan.targetZ);

    this.callbacks.onPhaseChange('runup');
  }

  // Give the downswing 100 ms of lead. Only commit contact when the ball
  // crosses the bat plane, never at an early keypress in mid-pitch.
  triggerBatterSwing(): void {
    this.audio.unlock();
    if (this.deliveryFlightElapsed > this.predictedIdealTime || this.swingTriggeredThisBall || this.deliveryPhase !== 'in_flight') return;
    this.swingTriggeredThisBall = true;
    const delta = this.deliveryFlightElapsed + 0.1 - this.predictedIdealTime;
    this.queuedShot = {
      shotId: this.preset,
      aimAngleDeg: this.activeAimDeg, loft: this.activeLoft, footwork: this.activeFootwork,
      creaseOffsetX: this.activeCreaseOffsetX,
      swingTimeOffsetSec: Math.sign(delta) * Math.max(0, Math.abs(delta) - this.activeBatterRating.timingBonus),
    };
    if (this.preset!=='leave') this.audio.playWhoosh();
  }

  applyAiShot(shot: ShotInput): void {
    this.queuedShot = shot;
    this.activeCreaseOffsetX = shot.creaseOffsetX ?? 0;
    this.swingTriggeredThisBall = true;
  }

  private resolveContact(shot: ShotInput) {
    this.queuedShot = null;
    if (!this.activePlan) return;
    this.swingAnimTimer = 0.58;
    this.played = shot;
    this.swingSideAngle = shot.aimAngleDeg;
    this.swingLoft = shot.loft;
    this.activeFootwork = shot.footwork;
    if (this.isMultiplayer) {
      this.callbacks.onBatSwingMultiplayer?.(shot, this.predictedIdealPos);
      return;
    }
    const impact = computeBatBallImpact(this.contactVelocity, shot, this.predictedIdealPos, this.activeBatterRating.power);
    if (impact.timing === 'miss') return;
    const evaluated = this.beginShot(this.predictedIdealPos, impact.exitVel, impact.timing, shot);
    this.pendingOutcome = adjudicate(this.activePlan,this.prediction,this.atRelease?.currentInnings,{
      ...evaluated.outcome,
      shotName: lookupShot(shot.shotId)?.name ?? classifyCricketShotName(shot.aimAngleDeg, shot.footwork, shot.loft),
      timingOffsetMs: Math.round(shot.swingTimeOffsetSec * 1000),
      deliverySpeedKph: this.activePlan.speedKph,
      deliveryType: this.activePlan.type,
    },shot.creaseOffsetX);
  }

  private beginShot(origin: Vec3, velocity: Vec3, timing: NonNullable<DeliveryOutcome['timing']>, shot: ShotInput) {
    const result = evaluateBallInField(origin, velocity, timing, this.fielders.map(f=>f.cfg), shot.aimAngleDeg);
    // The keeper may already have shuffled to the line of the delivery.
    // Preserve that step as the starting point of the chase animation.
    this.keeperStep=this.fielders[0].rig.root.position.x-this.fielders[0].cfg.baseX;
    this.ballSim = struckBall(origin, velocity);
    this.interceptFielderId = result.interceptFielderId;
    this.intercept = result.finalPos;
    this.flightEnd = result.duration;
    this.shotFlightElapsed = 0;
    this.accumulator = 0;
    this.swingAnimTimer = 0.58;
    this.played = shot;
    this.swingSideAngle = shot.aimAngleDeg;
    this.swingLoft = shot.loft;
    this.audio.playBatHit(timing === 'perfect' ? 1 : 0.62);
    this.cameraTrauma = timing === 'perfect' ? 0.34 : 0.16;
    this.hitstopTimer = timing === 'perfect' ? 0.03 : 0;
    this.spawnParticles(origin, 7, 0xe6d7ac, 2.2, 0.012, 0.19);
    this.resetTrail();
    this.deliveryPhase = 'shot_flight';
    this.callbacks.onPhaseChange('shot_flight');
    return result;
  }

  applyAuthoritativeResolution(exitVel: Vec3 | null, hitOrigin: Vec3 | null, outcome: DeliveryOutcome, shot: ShotInput | null) {
    if (exitVel && hitOrigin && shot) {
      this.beginShot(hitOrigin, exitVel, outcome.timing ?? 'good', shot);
      this.pendingOutcome = outcome;
      return;
    }
    if (outcome.kind === 'bowled' && !this.strikerWicket.shattered) {
      this.strikerWicket.shatter(new THREE.Vector3(0, 1, 22));
      this.audio.playStumpRattle();
    }
    this.finishOutcome(outcome, shot);
  }

  private finishOutcome(outcome: DeliveryOutcome, shot: ShotInput | null): void {
    this.stadium.announce(outcome.noBall?'NO BALL':outcome.kind==='wide'?'WIDE':
      outcome.isWicket?'WICKET':outcome.kind==='six'?'SIX':outcome.kind==='four'?'FOUR':'');
    this.signal = outcome.noBall?'noBall':outcome.kind==='wide'?'wide':outcome.isWicket?'out':undefined;
    if(this.signal && this.signal!=='out') this.crowdCheer=.24;
    this.resetTrail();
    this.deliveryPhase = 'outcome';
    this.outcomeElapsed = 0;
    if (outcome.kind === 'six') {
      this.celebrationType = 'bat_six';
      this.celebrationTimer = 1.9;
      this.audio.playCrowdRoar('boundary');
      this.crowdCheer = 1.0;
      this.spawnParticles(
        { x: this.ballMesh.position.x, y: 1.5, z: this.ballMesh.position.z },
        32,
        0x38d3ff,
        8.2,
        0.16,
        1.15,
      );
    } else if (outcome.kind === 'four') {
      this.celebrationType = 'bat_four';
      this.celebrationTimer = 1.6;
      this.audio.playCrowdRoar('boundary');
      this.crowdCheer = 1.0;
      this.spawnParticles(
        { x: this.ballMesh.position.x, y: 1.5, z: this.ballMesh.position.z },
        28,
        0x52c77b,
        7.5,
        0.16,
        1.1,
      );
    } else if (outcome.isWicket) {
      this.celebrationType = 'wicket';
      this.celebrationTimer = 1.9;
      this.audio.playCrowdRoar('wicket');
      this.crowdCheer = 1.0;
    } else if (outcome.runs >= 2) {
      this.audio.playCrowdRoar('applause');
      this.crowdCheer = 0.45;
    }
    this.callbacks.onPhaseChange('outcome');
    const result = {
      deliveryType: this.activePlan?.type, deliverySpeedKph: this.activePlan?.speedKph,
      shotName: lookupShot((shot ?? this.played)?.shotId)?.name, ...outcome,
    };
    result.commentary = this.commentary ? callDelivery(this.atRelease,result) : '';
    this.callbacks.onDeliveryResolved(result, shot ?? this.played ?? null);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = (now - this.lastTimeMs) / 1000;
      this.lastTimeMs = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.1);
      if (this.quality === 'auto' && !this.isSoftwareGl && !document.hidden) {
        this.frameMean += (dt - this.frameMean) * 0.04;
        this.sampleTime += dt;
        if (this.sampleTime > 2) {
          this.sampleTime = 0;
          const ratio = this.renderer.getPixelRatio();
          const change = this.frameMean > 0.023 ? -0.12 : this.frameMean < 0.0175 ? 0.05 : 0;
          const next = THREE.MathUtils.clamp(ratio + change, 0.72, Math.min(devicePixelRatio, 1.35));
          if (next !== ratio) this.renderer.setPixelRatio(next);
        }
      }

      if (this.appMode !== 'paused') {
        this.update(dt);
      }

      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 32);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 8);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 8);
    }
  }

  private update(dt: number): void {
    this.elapsedSec += dt;

    // Decay cheer & camera trauma even during hitstop
    this.crowdCheer = Math.max(0, this.crowdCheer - dt * 0.28);
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.9);
    this.stadium.updateCrowdCheer(this.reducedMotion ? 0 : this.elapsedSec, this.reducedMotion ? 0 : this.crowdCheer);

    // Hitstop freeze for crisp heavy shot feedback
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.updateCamera(dt);
      return;
    }

    // Update shattered wickets physics
    this.strikerWicket.update(dt);
    this.bowlerWicket.update(dt);

    // Update particle ring buffer
    this.updateParticles(dt);

    // Update active cricket gameplay state
    if (this.appMode === 'playing') {
      this.updatePlaySimulation(dt);
    }

    // Animate bat swing arc
    this.updateBatterAnimation(dt);
    if (this.deliveryPhase !== 'shot_flight' && this.deliveryPhase !== 'outcome') {
      const keeper = this.fielders[0].rig;
      const gather = this.deliveryPhase === 'in_flight'
        ? THREE.MathUtils.smoothstep(this.deliveryFlightElapsed, this.predictedIdealTime - 0.1, this.predictedIdealTime + 0.15) : 0;
      const readLine=this.deliveryPhase==='in_flight'
        ? THREE.MathUtils.smoothstep(this.deliveryFlightElapsed,this.predictedIdealTime*.45,this.predictedIdealTime+.15):0;
      const across=THREE.MathUtils.clamp(this.predictedIdealPos.x-.25,-1.15,1.15);
      keeper.root.position.x=.25+readLine*across;
      keeper.spine.rotation.z=-.18*across*readLine;
      keeper.headPivot.rotation.y=-.22*across*readLine;
      keeper.body.position.y = -0.19 + gather * 0.11;
      keeper.leftAnkle.rotation.x=keeper.rightAnkle.rotation.x=-.66+gather*.19;
      keeper.spine.rotation.x = 0.41 - gather * 0.22;
      keeper.leftLegPivot.rotation.x = keeper.rightLegPivot.rotation.x = -0.66 + gather * 0.19;
      keeper.leftKneePivot.rotation.x = keeper.rightKneePivot.rotation.x = 1.32 - gather * 0.38;
      keeper.leftArmPivot.rotation.set(-0.48 - gather * 0.28,0,0.27);
      keeper.rightArmPivot.rotation.set(-0.48 - gather * 0.28,0,-0.27);
    }

    // Toggle aim indicators based on phase & role
    const showMarker =
      this.appMode === 'playing' &&
      (this.deliveryPhase === 'aiming' || this.deliveryPhase === 'runup' || this.deliveryPhase === 'in_flight');
    this.pitchMarker.visible = showMarker;
    if (showMarker) {
      const pulse = 1 + Math.sin(this.elapsedSec * 7.5) * 0.1;
      this.pitchMarker.scale.set(pulse, 1, pulse);
    }

    this.aimArrow.visible =
      this.appMode === 'playing' &&
      this.playerRole === 'batting' &&
      (this.deliveryPhase === 'aiming' || this.deliveryPhase === 'runup' || this.deliveryPhase === 'in_flight');

    // Sync ball shadow position on ground
    // The keeper is behind the batter camera. Keep the close foreground
    // clear when looking over the striker's shoulder.
    this.fielders[0].rig.root.visible = this.cameraPreset !== 'batter' &&
      !(this.playerRole === 'batting' && this.cameraPreset === 'auto' && this.deliveryPhase !== 'shot_flight');
    this.ballMesh.visible = this.ballShadow.visible = this.appMode !== 'title';
    this.shadowPass(this.renderer.shadowMap.enabled);
    const ball = this.ballMesh;
    const minRadius = ball.position.distanceTo(this.camera.position) * Math.tan(this.camera.fov*Math.PI/360) * 4 / this.renderer.domElement.height;
    ball.scale.setScalar(THREE.MathUtils.clamp(minRadius/PITCH_CONSTANTS.BALL_RADIUS,1,2.7));
    const altitude = Math.max(0,ball.position.y - .055);
    this.ballShadow.position.set(ball.position.x+.24*altitude,0.029,ball.position.z+.16*altitude);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = .72/(1 + altitude*.8);
    const sScale = Math.max(0.4, 1.1 - this.ballMesh.position.y * 0.08);
    this.ballShadow.scale.set(sScale, sScale, 1);

    this.updateCamera(dt);
  }

  private updatePlaySimulation(dt: number): void {
    if (this.deliveryPhase === 'runup' && this.activePlan) {
      this.runupElapsed += dt;
      const runDur = 1.05 + Math.max(0,130 - this.activePlan.speedKph) * 0.005;
      const t = Math.min(1, this.runupElapsed / runDur);
      const z = THREE.MathUtils.lerp(-14.6, PITCH_CONSTANTS.BOWLER_RELEASE_Z, t);
      // Authentic gather leap just before crease release
      const gatherHop = t > 0.72 && t < 0.98 ? Math.sin(((t - 0.72) / 0.26) * Math.PI) * 0.28 : 0;
      this.bowler.root.position.set(0.65 - 0.56 * THREE.MathUtils.smoothstep(t, 0.48, 1), gatherHop, z - 0.10);
      this.deliveryClip.sample(t * 1.05);
      const gather = Math.sin(Math.PI * THREE.MathUtils.smoothstep(t, .6, 1));
      this.bowler.spine.rotation.y = gather * (this.activePlan.speedKph < 100 ? -.64 : -.34);
      this.bowler.headPivot.rotation.y = -this.bowler.spine.rotation.y;
      this.bowler.leftAnkle.rotation.x = -(this.bowler.leftLegPivot.rotation.x + this.bowler.leftKneePivot.rotation.x) * .8;
      this.bowler.rightAnkle.rotation.x = -this.bowler.rightKneePivot.rotation.x * .52;
      const step = t > 0.94 ? 5 : Math.min(4, Math.floor(t / 0.172));
      if (step > this.lastFootstep) {
        this.audio.footstep(z);
        this.lastFootstep = step;
      }

      // Non-striker backs up gently as bowler loads up
      this.nonStriker.root.position.z = -8.5 + t * 1.15;

      // Ball stays in bowler's hand until release
      // Match the release pose to the shared flight origin over the last
      // part of the delivery stride. Keep the pivoting foot grounded.
      const extend=THREE.MathUtils.smoothstep(t,.9,1);
      const lift=extend*(PITCH_CONSTANTS.BOWLER_RELEASE_Y-1.99);
      const advance=extend*(.121+(this.activePlan.frontFootOverstep ? .28 : 0));
      this.bowler.spine.position.y=.89+lift;
      this.bowler.root.position.z+=advance;
      this.bowler.rightElbowPivot.localToWorld(this.ballMesh.position.set(0,-.315,.015));

      if (t >= 1) {
        // Release delivery & broadcast speed gun!
        this.bowler.root.position.y = 0;
        this.ballSim = createInitialBallState(this.activePlan, 0.32);
        this.deliveryPhase = 'in_flight';
        this.deliveryFlightElapsed = 0;
        this.callbacks.onBallReleased?.(
          this.activePlan.speedKph,
          this.activePlan.type,
          getDeliveryLengthLabel(this.activePlan.targetZ),
        );
        this.callbacks.onPhaseChange('in_flight');
        const penalty=winningPenalty(this.activePlan,this.prediction,this.atRelease);
        if(penalty) {
          this.queuedShot=null;
          this.swingTriggeredThisBall=true;
          if(!this.isMultiplayer) this.finishOutcome(penalty,null);
          else if(this.playerRole==='batting') {
            this.callbacks.onBatSwingMultiplayer?.({aimAngleDeg:0,loft:false,footwork:'back',swingTimeOffsetSec:1},this.predictedIdealPos);
          }
        }
      }
      return;
    }

    if (this.deliveryPhase === 'in_flight' && this.ballSim && this.activePlan) {
      // Sub-step physics for exact bounce & stump detection
      const prevBounces = this.ballSim.bounceCount;
      this.accumulator += dt;
      let bowled = false;
      if (this.ballSim.hitStumps || this.ballSim.pos.z > PITCH_CONSTANTS.HALF_LENGTH + 3.8) return;
      while (this.accumulator >= PHYSICS_STEP) {
        this.accumulator -= PHYSICS_STEP;
        const prevPos = { ...this.ballSim.pos };
        stepBallPhysics(this.ballSim, PHYSICS_STEP);
        this.deliveryFlightElapsed += PHYSICS_STEP;
        if (this.queuedShot && this.deliveryFlightElapsed >= this.predictedIdealTime) {
          this.resolveContact(this.queuedShot);
          if (this.ballSim.hitBat) {
            this.syncBallMesh(0);
            return;
          }
        }
        if (checkStumpsCollision(prevPos, this.ballSim.pos) && !this.ballSim.hitBat) {
          bowled = true;
          this.ballSim.hitStumps = true;
          break;
        }
      }

      if (this.ballSim.bounceCount > prevBounces) {
        this.audio.playPitchBounce(0.65);
        this.spawnParticles(this.ballSim.pos, 7, 0xd8c39a, 2.2, 0.045, 0.4);
      }

      this.syncBallMesh(dt);
      this.pushTrailPoint(this.ballSim.pos);

      // Update timing gauge for UI
      const prog = Math.max(0, Math.min(1, 0.82 + (this.deliveryFlightElapsed + 0.1 - this.predictedIdealTime) / 0.7));
      const inWindow = Math.abs(this.deliveryFlightElapsed + 0.1 - this.predictedIdealTime) <= 0.055;
      this.callbacks.onTimingUpdate(prog, inWindow);

      if (bowled) {
        this.strikerWicket.shatter(new THREE.Vector3(this.ballSim.vel.x, this.ballSim.vel.y, this.ballSim.vel.z));
        this.audio.playStumpRattle();
        this.cameraTrauma = 0.78;
        this.hitstopTimer = 0.045;
        this.spawnParticles({ x: 0, y: 0.42, z: PITCH_CONSTANTS.HALF_LENGTH }, 24, 0xe6cfa0, 5.8, 0.06, 0.75);
      }
      const collected = this.ballSim.pos.z > PITCH_CONSTANTS.HALF_LENGTH + 3.8;
      if (bowled || collected) {
        const offset=this.played?.creaseOffsetX ?? (this.playerRole==='batting'?this.activeCreaseOffsetX:0);
        if (!this.isMultiplayer) {
          this.finishOutcome(adjudicate(this.activePlan,this.prediction,this.atRelease?.currentInnings,undefined,offset),null);
        } else if (this.playerRole==='batting' && !this.swingTriggeredThisBall) {
          // Send a deliberate non-contact input so a leave still carries
          // the batter's guard to the same wide check used for a shot.
          this.swingTriggeredThisBall=true;
          this.callbacks.onBatSwingMultiplayer?.({shotId:'leave',aimAngleDeg:0,loft:false,footwork:'back',
            swingTimeOffsetSec:1,creaseOffsetX:offset},this.predictedIdealPos);
        }
      }
      return;
    }

    if (this.deliveryPhase === 'shot_flight' && this.ballSim) {
      this.accumulator += dt;
      const prevBounces = this.ballSim.bounceCount;
      while (this.accumulator >= PHYSICS_STEP && this.shotFlightElapsed < this.flightEnd) {
        this.accumulator -= PHYSICS_STEP;
        this.shotFlightElapsed += PHYSICS_STEP;
        stepBallPhysics(this.ballSim, PHYSICS_STEP);
      }
      if (this.ballSim.bounceCount > prevBounces) {
        this.audio.playPitchBounce(0.45);
        this.spawnParticles(this.ballSim.pos, 6, 0x5c8f47, 2.0, 0.05, 0.45);
      }
      this.syncBallMesh(dt);
      this.pushTrailPoint(this.ballSim.pos);

      // Animate nearest fielder chasing the ball across the outfield
      this.updateFieldersChase();

      if (this.shotFlightElapsed >= this.flightEnd && this.pendingOutcome) {
        this.finishOutcome(this.pendingOutcome, null);
      }
      return;
    }

    if (this.deliveryPhase === 'outcome') {
      this.outcomeElapsed += dt;
      if (this.interceptFielderId && this.intercept.y>1.83) {
        const r=this.fielders.find(f=>f.cfg.id===this.interceptFielderId)?.rig;
        if(r) {
          const lift=Math.min(.54,this.intercept.y-1.83);
          r.root.position.y=Math.max(0,lift-4.905*this.outcomeElapsed**2);
          this.ballMesh.position.y=this.intercept.y-lift+r.root.position.y;
        }
      }
    }
  }

  private syncBallMesh(dt: number): void {
    if (!this.ballSim) return;
    const {pos,spin} = this.ballSim;
    const pitch = Math.abs(pos.x) < 1.53 && Math.abs(pos.z)<11.8;
    this.ballMesh.position.set(pos.x, pos.y + (pitch ? .022 : 0),pos.z);
    const omega = this.spinAxis.set(spin.x,spin.y,spin.z);
    const speed = omega.length();
    if (speed > .001) this.ballMesh.rotateOnWorldAxis(omega.normalize(), speed*dt);
  }
  private shadowPass!: ReturnType<typeof projectedShadows>;
  private spinAxis = new THREE.Vector3();

  private raisePose=new THREE.Quaternion();
  private armAxis=new THREE.Vector3(1,0,0);
  private handPosition=new THREE.Vector3();
  private keeperStep=0;
  private updateFieldersChase(): void {
    if (!this.ballSim) return;
    const target = this.intercept;
    for (const f of this.fielders) {
      const dx = target.x - f.cfg.baseX;
      const dz = target.z - f.cfg.baseZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.01 || (f.cfg.id !== this.interceptFielderId && dist > 25)) continue;
      const path = Math.min(Math.max(0, dist - 0.52), sprintDistance(f.cfg.speed, this.shotFlightElapsed));
      const settle=1-THREE.MathUtils.smoothstep(this.shotFlightElapsed,0,.32);
      f.x = f.cfg.baseX + dx * path / dist + (f.cfg.id==='wk'?this.keeperStep*settle:0);
      f.z = f.cfg.baseZ + dz * path / dist;
      const rig = f.rig;
      rig.root.position.set(f.x, 0, f.z);
      rig.root.lookAt(target.x, 0, target.z);
      const stride = Math.sin(path * 2.45);
      const gather = f.cfg.id === this.interceptFielderId
        ? THREE.MathUtils.smoothstep(this.shotFlightElapsed, this.flightEnd - 0.33, this.flightEnd) : 0;
      rig.leftLegPivot.rotation.x = stride * 0.58 * (1 - gather);
      rig.rightLegPivot.rotation.x = -rig.leftLegPivot.rotation.x;
      rig.leftKneePivot.rotation.x = Math.max(0, stride) * 0.7;
      rig.rightKneePivot.rotation.x = Math.max(0, -stride) * 0.7;
      rig.leftArmPivot.rotation.x = -rig.leftLegPivot.rotation.x;
      rig.rightArmPivot.rotation.x = rig.leftLegPivot.rotation.x;
      rig.body.position.y = Math.abs(stride)*.045;
      rig.spine.rotation.x = .18;
      if(gather) gatherBall(rig,target,this.flightEnd-this.shotFlightElapsed);
    }
  }

  private updateBatterAnimation(dt: number) {
    const title = this.appMode === 'title';
    const time = this.reducedMotion && title ? 0 : this.elapsedSec;
    const preContact = this.queuedShot && this.deliveryPhase === 'in_flight' ? Math.min(0, this.deliveryFlightElapsed - this.predictedIdealTime) : -1;
    const phase = this.swingAnimTimer > 0 ? 0.58 - this.swingAnimTimer : preContact;
    poseBatter(this.batter, time, phase, this.predictedIdealPos, this.queuedShot?.aimAngleDeg ?? this.swingSideAngle,
      this.queuedShot?.loft ?? this.swingLoft, (this.queuedShot?.footwork ?? this.activeFootwork) === 'front',
      title ? 0 : this.activeCreaseOffsetX, title, this.queuedShot?.shotId ?? this.played?.shotId);
    this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);
    if (title) return;
    if (this.deliveryPhase !== 'shot_flight' && this.deliveryPhase !== 'outcome') {
      const ready = this.deliveryPhase === 'in_flight' ? 1 : this.deliveryPhase === 'runup' ? Math.min(1,this.runupElapsed) : 0;
      for (let i=1;i<this.fielders.length;i++) {
        const f = this.fielders[i];
        const r = f.rig;
        const proximity = Math.max(0,1-Math.hypot(f.x,f.z-8.65)/35);
        const flex = .16 + .025*Math.sin(time*2+i*7) + proximity*(.17+.29*ready);
        r.body.position.y = .846*(Math.cos(flex)-1);
        r.spine.rotation.x = flex*.56;
        r.leftLegPivot.rotation.set(-flex,0,-.09);
        r.rightLegPivot.rotation.set(-flex,0,.09);
        r.leftKneePivot.rotation.x = r.rightKneePivot.rotation.x = 2*flex;
        r.leftAnkle.rotation.x = r.rightAnkle.rotation.x = -flex;
        r.leftArmPivot.rotation.set(-flex*.4,0,-.18);
        r.rightArmPivot.rotation.set(-flex*.4,0,.18);
        r.headPivot.rotation.x = -flex*.52;
        r.headPivot.rotation.y = .09*Math.sin(time+i)*(1-ready);
      }
      this.nonStriker.headPivot.rotation.y = -.64+.46*ready;
      this.nonStriker.spine.rotation.x = .14+.01*Math.sin(time*2)+ready*.06;
      this.umpire.headPivot.rotation.x = .045*Math.sin(time*1.9) + .13*ready;
    }
    const runningTime = this.shotFlightElapsed + (this.deliveryPhase === 'outcome' ? this.outcomeElapsed : 0) - 0.4;
    if (runningTime > 0 && this.pendingOutcome?.kind === 'run') {
      runBetweenWickets(this.batter,true,runningTime,runsOffBat(this.pendingOutcome));
      runBetweenWickets(this.nonStriker,false,runningTime,runsOffBat(this.pendingOutcome));
    }
    if (this.deliveryPhase === 'in_flight') {
      const follow = THREE.MathUtils.smoothstep(this.deliveryFlightElapsed, 0, 0.42);
      this.bowler.root.position.z = -8.829 + (this.activePlan?.frontFootOverstep ? .28 : 0) + 1.5 * follow;
      this.bowler.spine.position.y = .89 + (1-follow)*(PITCH_CONSTANTS.BOWLER_RELEASE_Y-1.99);
      this.bowler.rightArmPivot.rotation.x = Math.PI + follow * 3.62;
      this.bowler.leftKneePivot.rotation.x = 0.21 * (1 - follow);
      this.bowler.rightKneePivot.rotation.x = 1.04 * (1 - follow);
      this.bowler.spine.rotation.x = Math.sin(follow * Math.PI) * 0.55;
      this.bowler.leftAnkle.rotation.x=0;
      this.bowler.rightAnkle.rotation.x=-this.bowler.rightKneePivot.rotation.x*.52;
      this.bowler.leftLegPivot.rotation.x = -0.39 * Math.sin(follow * Math.PI);
      this.bowler.rightLegPivot.rotation.x = -this.bowler.leftLegPivot.rotation.x;
    }
    if(this.deliveryPhase==='outcome' && this.pendingOutcome?.kind==='caught' && this.interceptFielderId) {
      const catcher=this.fielders.find(f=>f.cfg.id===this.interceptFielderId)?.rig;
      if(catcher) {
        const blend=THREE.MathUtils.smoothstep(this.outcomeElapsed,.34,.98);
        const previous=THREE.MathUtils.smoothstep(this.outcomeElapsed-dt,.34,.98);
        const t=blend===1?1:(blend-previous)/(1-previous);
        const extend=THREE.MathUtils.smoothstep(this.outcomeElapsed,.73,1.18);
        catcher.body.position.y*=1-t;
        catcher.spine.rotation.x*=1-t;
        catcher.headPivot.rotation.x*=1-t;
        for(const leg of [catcher.leftLegPivot,catcher.rightLegPivot,catcher.leftKneePivot,catcher.rightKneePivot,catcher.leftAnkle,catcher.rightAnkle]) {
          leg.rotation.x*=1-t;
        }
        const angle=-1.35-extend*1.62;
        if(t>0){
          catcher.rightArmPivot.quaternion.slerp(this.raisePose.setFromAxisAngle(this.armAxis,angle),t);
          catcher.rightElbowPivot.quaternion.slerp(this.raisePose.setFromAxisAngle(this.armAxis,-.68+.59*extend),t);
          catcher.leftArmPivot.quaternion.slerp(this.raisePose.setFromAxisAngle(this.armAxis,-1.05+.82*extend),t);
          catcher.leftElbowPivot.quaternion.slerp(this.raisePose.setFromAxisAngle(this.armAxis,-.63),t);
          this.handPosition.set(0,-.31,0);
          catcher.rightElbowPivot.localToWorld(this.handPosition);
          this.ballMesh.position.lerp(this.handPosition,t);
        }
      }
    }
    if(this.signal && this.deliveryPhase==='outcome') {
      const t=this.outcomeElapsed;
      const raised=THREE.MathUtils.smoothstep(t,0,.21);
      const out=this.signal==='out';
      const circle=this.signal==='noBall'?THREE.MathUtils.smoothstep(t,.51,.81):0;
      const phase=(t-.6)*10;
      this.umpire.leftArmPivot.rotation.set(0,0,this.signal==='wide'?-raised*Math.PI/2:0);
      this.umpire.rightArmPivot.rotation.set(-circle*.24*Math.sin(phase),0,
        raised*(out?Math.PI:Math.PI/2)+circle*(Math.PI/2+.24*Math.cos(phase)));
      this.umpire.rightElbowPivot.rotation.x=out?-.12*raised:0;
    }
    if (this.celebrationTimer > 0) {
      this.celebrationTimer -= dt;
      const salute = THREE.MathUtils.smoothstep(this.outcomeElapsed,0,0.32)
        * THREE.MathUtils.smoothstep(this.celebrationTimer,0,0.35);
      if (this.celebrationType === 'wicket') {
        this.bowler.leftArmPivot.rotation.set(-2.64 * salute, 0, -0.33 * salute);
        this.bowler.rightArmPivot.rotation.set(-2.64 * salute, 0, 0.33 * salute);
        this.bowler.root.position.y = Math.max(0, Math.sin(this.outcomeElapsed * 7)) * 0.14 * salute;
      } else {
        if(this.signal) return;
        const six = this.celebrationType === 'bat_six';
        this.umpire.rightArmPivot.rotation.z = (six ? Math.PI : Math.PI / 2) * salute;
        this.umpire.rightArmPivot.rotation.x = six ? 0 : Math.sin(this.outcomeElapsed * 8) * salute;
        this.umpire.leftArmPivot.rotation.z = six ? -Math.PI * salute : 0;
      }
    }
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        _dummy.position.set(0, -100, 0);
        _dummy.scale.set(0.001, 0.001, 0.001);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vel.y -= 9.8 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.03) {
        p.pos.y = 0.03;
        p.vel.y *= -0.35;
      }
      const s = p.size * (1 - p.age / p.maxAge);
      _dummy.position.copy(p.pos);
      _dummy.rotation.set(p.age * 4, p.age * 6, 0);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateCamera(dt: number): void {
    if (this.appMode === 'title') {
      const t = this.reducedMotion ? 8 : this.elapsedSec;
      const tall = this.camera.aspect < 1;
      const arc = 0.12 * Math.sin(t * 0.23) - 0.15 * Math.exp(-t);
      const d = (tall ? 2.65 : 2.43) + 0.68 * Math.exp(-t * 1.5);
      const a = -0.76 + arc;
      this.camPosTarget.set(-0.35 + Math.sin(a) * d, 1.09 + Math.sin(t * 0.3) * 0.06, 9.05 + Math.cos(a) * d);
      const frame = tall ? 0 : this.camera.aspect * d * 0.171;
      this.camLookTarget.set(-0.35 - frame * Math.cos(a), tall ? 0.94 : 1.22, 9.05 + frame * Math.sin(a));
    } else {
      const mode =
        this.cameraPreset === 'auto'
          ? this.deliveryPhase === 'shot_flight' || (this.deliveryPhase === 'outcome' && this.ballSim?.hitBat && this.outcomeElapsed < 0.54)
            ? 'follow'
            : this.playerRole === 'bowling'
            ? 'bowler'
            : 'batter'
          : this.cameraPreset;

      switch (mode) {
        case 'batter':
          this.camPosTarget.set(-0.08, 3.12, 16.65);
          this.camLookTarget.set(0, 0.17, 1.6);
          break;
        case 'bowler': {
          const live = this.deliveryPhase === 'in_flight';
          const push = live && !this.reducedMotion && this.cameraPreset === 'auto'
            ? THREE.MathUtils.smoothstep(this.deliveryFlightElapsed / this.predictedIdealTime, 0, 0.82) : 0;
          this.camPosTarget.set(1.18, 5.2, -22.8 + push * 10);
          this.camLookTarget.set(0, 0.55, 1.6 + push * 6.8);
          break;
        }
        case 'broadcast':
          this.camPosTarget.set(16.5, 9.2, 21.5);
          this.camLookTarget.set(0, 0.9, 1.0);
          break;
        case 'aerial':
          this.camPosTarget.set(0, 56, 36);
          this.camLookTarget.set(0, 0, 0);
          break;
        case 'follow': {
          const bp = this.ballMesh.position;
          if (this.playerRole === 'bowling') {
            // Cut out to the high stand immediately on contact, then pan
            // toward the intercept instead of crossing the pitch at speed.
            this.camPosTarget.set(bp.x * 0.68 + 3, 15 + bp.y * 0.48, bp.z * 0.68 - 25);
            this.camLookTarget.set(bp.x, Math.max(0.38, bp.y), bp.z);
            if (this.shotFlightElapsed === 0) {
              this.camera.position.copy(this.camPosTarget);
              this.camLookCurrent.copy(this.camLookTarget);
            }
            break;
          }
          const dir = _vec3B.set(this.intercept.x, 0, this.intercept.z - PITCH_CONSTANTS.BATTER_STANCE_Z).normalize();
          const boom = Math.min(15, 6 + this.shotFlightElapsed * 6);
          this.camPosTarget.set(bp.x - dir.x * boom + dir.z * 2, 3.1 + Math.min(7, this.shotFlightElapsed * 4) + bp.y * 0.5, bp.z - dir.z * boom - dir.x * 2);
          this.camLookTarget.set(bp.x, Math.max(0.45, bp.y), bp.z);
          break;
        }
      }
    }

    const k = this.deliveryPhase === 'shot_flight' ? 9 : this.deliveryPhase === 'in_flight' ? 7 : 4.5;
    const alpha = 1 - Math.exp(-k * dt);
    this.camera.position.lerp(this.camPosTarget, alpha);
    this.camLookCurrent.lerp(this.camLookTarget, alpha);

    // Apply decaying trauma * trauma rotational micro-shake
    const shake = this.reducedMotion ? 0 : this.cameraTrauma * this.cameraTrauma * 0.35;
    _vec3A.copy(this.camLookCurrent);
    if (shake > 0.001) {
      _vec3A.x += (Math.random() - 0.5) * shake;
      _vec3A.y += (Math.random() - 0.5) * shake;
    }
    _vec3B.copy(this.camera.position);
    this.camera.lookAt(_vec3A);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver?.disconnect();
    window.removeEventListener('blur', this.handleWindowBlurBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    this.deliveryClip.dispose();
    this.audio.dispose();
    this.strikerWicket.dispose();
    this.bowlerWicket.dispose();
    this.scene.environment?.dispose();

    const textures = new Set<THREE.Texture>();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) obj.skeleton.dispose();
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
      if (obj instanceof THREE.Sprite || obj instanceof THREE.Line || obj instanceof THREE.Mesh) {
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const material of materials) {
          for (const prop of Object.values(material)) if (prop instanceof THREE.Texture) textures.add(prop);
        }
        if (!(obj instanceof THREE.Mesh)) {
          obj.geometry.dispose();
          materials.forEach(m => m.dispose());
        }
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => m.dispose());
        } else {
          mat?.dispose();
        }
      }
    });
    textures.forEach(tex => tex.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
