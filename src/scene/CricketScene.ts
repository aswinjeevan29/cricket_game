import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  checkStumpsCollision,
  classifyCricketShotName,
  computeBatBallImpact,
  createInitialBallState,
  evaluateBallInField,
  getDeliveryLengthLabel,
  isWideDelivery,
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
const TRAIL_POINTS = 56;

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
  private bowler!: CricketerRig;
  private fielders: { cfg: FielderConfig; rig: CricketerRig; x: number; z: number }[] = [];
  private activeBatterRating = { power: 1.05, timingBonus: 0.015 };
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

  private activePlan: DeliveryPlan | null = null;
  private ballSim: BallSimState | null = null;
  private pendingOutcome: DeliveryOutcome | null = null;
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
    this.renderer.toneMappingExposure = 0.87;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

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
    this.scene.fog = new THREE.FogExp2(0xb6dcf8, 0.0019);

    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.25, 420);
    this.camera.position.set(34, 18, 42);
    this.camera.lookAt(0, 2, 0);

    // Mandatory studio/environment reflection map for PBR materials on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.setupLighting();
    this.buildWorld();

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
    const hemi = new THREE.HemisphereLight(0xb0daff, 0x265e14, 0.68);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    // Bright crisp broadcast sunlight key (single shadow caster)
    const sun = new THREE.DirectionalLight(0xfff1cf, 2.05);
    sun.position.set(44, 42, 24);
    if (!this.isSoftwareGl) {
      sun.castShadow = true;
      sun.shadow.mapSize.width = 1024;
      sun.shadow.mapSize.height = 1024;
      sun.shadow.camera.near = 10;
      sun.shadow.camera.far = 160;
      const d = 46;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.03;
    }
    this.scene.add(sun);

    // Cool sky rim light separating jerseys sharply from stadium bowl
    const rim = new THREE.DirectionalLight(0x7cc4ff, 0.72);
    rim.position.set(-34, 26, -42);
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
    this.bowler.root.position.set(0.32, 0, -14.2);
    this.scene.add(this.bowler.root);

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

    // Glossy white limited-overs international cricket ball with raised crimson seam
    const ballTex = createWhiteCricketBallTexture(maxAniso);
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: ballTex.map,
      bumpMap: ballTex.bumpMap,
      bumpScale: 0.008,
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
    });
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.068, 20, 16), ballMat);
    this.ballMesh.castShadow = true;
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
      opacity: 0.72,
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
    this.trailLine.geometry.setDrawRange(0, this.trailCount);
  }

  private resetBatterStance(): void {
    const baseX = -0.46 + this.activeCreaseOffsetX;
    this.batter.root.position.set(baseX, 0, PITCH_CONSTANTS.BATTER_STANCE_Z);
    this.batter.root.rotation.set(0, Math.PI * 0.80, 0);
    this.batter.body.position.y = -0.06;
    this.batter.body.rotation.set(0.18, 0, 0);
    this.batter.leftArmPivot.rotation.set(-0.52, 0, 0.28);
    this.batter.rightArmPivot.rotation.set(-0.62, 0, -0.22);
    this.batter.leftElbowPivot.rotation.set(-0.65, 0, 0);
    this.batter.rightElbowPivot.rotation.set(-0.58, 0, 0);
    if (this.batter.batPivot) {
      this.batter.batPivot.rotation.set(0.32, 0, 0.14);
    }
    this.batter.leftLegPivot.rotation.set(-0.22, 0, -0.06);
    this.batter.rightLegPivot.rotation.set(0.12, 0, 0.06);
    this.batter.leftKneePivot.rotation.set(0.28, 0, 0);
    this.batter.rightKneePivot.rotation.set(0.24, 0, 0);
  }

  private resetFielders(): void {
    this.fielders.forEach((f) => {
      f.x = f.cfg.baseX;
      f.z = f.cfg.baseZ;
      f.rig.root.position.set(f.x, 0, f.z);
      f.rig.root.lookAt(0, 0, PITCH_CONSTANTS.BATTER_STANCE_Z);
      f.rig.leftLegPivot.rotation.set(0, 0, 0);
      f.rig.rightLegPivot.rotation.set(0, 0, 0);
      f.rig.leftArmPivot.rotation.set(0, 0, 0);
      f.rig.rightArmPivot.rotation.set(0, 0, 0);
    });
  }

  // --- Public Control API for React UI ---

  unlockAudio(): void {
    this.audio.unlock();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  setAppMode(mode: 'title' | 'playing' | 'paused' | 'gameover'): void {
    const enteringPlay = this.appMode !== 'playing' && mode === 'playing';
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
      this.camPosTarget.set(0.45, 3.0, -16.2);
      this.camLookTarget.set(0, 0.85, 8.8);
    } else {
      this.camPosTarget.set(-0.35, 2.25, 13.5);
      this.camLookTarget.set(0.04, 0.92, -6.5);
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
    this.activeAimDeg = Math.max(-85, Math.min(85, aimDeg));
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
    this.bowlerTargetX = Math.max(-0.95, Math.min(0.95, x));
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
    }

    // Apply authentic team kits + real player surname & number onto the 3D jerseys!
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
    this.fielders.forEach((f, idx) => {
      const fp = bowlTeam.players[idx % bowlTeam.players.length];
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
    this.activePlan = null;
    this.ballSim = null;
    this.pendingOutcome = null;
    this.interceptFielderId = null;
    this.swingTriggeredThisBall = false;
    this.swingAnimTimer = 0;
    this.celebrationType = 'none';
    this.celebrationTimer = 0;
    this.strikerWicket.reset();
    this.bowlerWicket.reset();
    this.resetBatterStance();
    this.resetFielders();
    this.resetTrail();
    this.bowler.root.position.set(0.32, 0, -14.2);
    this.bowler.root.rotation.set(0, 0, 0);
    this.bowler.leftArmPivot.rotation.set(0, 0, 0);
    this.bowler.rightArmPivot.rotation.set(0, 0, 0);
    this.bowler.leftElbowPivot.rotation.set(-0.25, 0, 0);
    this.bowler.rightElbowPivot.rotation.set(-0.25, 0, 0);
    this.nonStriker.root.position.set(-0.62, 0, -8.5);
    this.ballMesh.position.set(0.32, 1.38, -14.0);
    this.callbacks.onPhaseChange('aiming');
    this.callbacks.onTimingUpdate(0, false);
  }

  /**
   * Starts bowler run-up and launches the given delivery plan.
   */
  startDelivery(plan: DeliveryPlan): void {
    this.activePlan = plan;
    this.deliveryPhase = 'runup';
    this.runupElapsed = 0;
    this.deliveryFlightElapsed = 0;
    this.swingTriggeredThisBall = false;
    this.pendingOutcome = null;
    this.interceptFielderId = null;
    this.resetTrail();

    const pred = predictDeliveryTrajectory(plan);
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

  /**
   * Player swings bat during in_flight phase (or dry practice swing otherwise).
   */
  triggerBatterSwing(): void {
    this.audio.unlock();
    if (this.swingTriggeredThisBall) return;
    this.swingTriggeredThisBall = true;
    this.swingAnimTimer = 0.48;
    this.swingSideAngle = this.activeAimDeg;
    this.swingLoft = this.activeLoft;

    if (this.deliveryPhase !== 'in_flight' || !this.ballSim || !this.activePlan) {
      this.audio.playWhoosh();
      return;
    }

    const rawOffset = this.deliveryFlightElapsed - this.predictedIdealTime;
    const timingOffsetMs = Math.round(rawOffset * 1000);
    // Apply real batter timing rating slightly toward ideal contact
    const adjustedOffset =
      Math.sign(rawOffset) * Math.max(0, Math.abs(rawOffset) - this.activeBatterRating.timingBonus);
    const shot: ShotInput = {
      aimAngleDeg: this.activeAimDeg,
      loft: this.activeLoft,
      footwork: this.activeFootwork,
      swingTimeOffsetSec: adjustedOffset,
      creaseOffsetX: this.activeCreaseOffsetX,
    };
    const shotName = classifyCricketShotName(this.activeAimDeg, this.activeFootwork, this.activeLoft);

    if (this.isMultiplayer && this.callbacks.onBatSwingMultiplayer) {
      this.callbacks.onBatSwingMultiplayer(shot, { ...this.ballSim.pos });
      this.audio.playWhoosh();
      return;
    }

    const impact = computeBatBallImpact(this.ballSim.vel, shot);
    if (impact.timing === 'miss') {
      this.audio.playWhoosh();
      return;
    }

    // Apply real player batting power multiplier
    const powerScale = this.activeBatterRating.power;
    impact.exitVel.x *= powerScale;
    impact.exitVel.y *= Math.min(1.08, powerScale);
    impact.exitVel.z *= powerScale;

    // Sweet spot impact juice!
    this.ballSim.hitBat = true;
    this.ballSim.vel = { ...impact.exitVel };
    this.ballSim.bounceCount = 0;
    this.audio.playBatHit(impact.sweetSpotQuality);

    if (impact.timing === 'perfect') {
      this.hitstopTimer = 0.055;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.48);
      this.spawnParticles(this.ballSim.pos, 18, 0xf8e5a0, 5.5, 0.055, 0.45);
    } else if (impact.timing === 'good') {
      this.hitstopTimer = 0.025;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.24);
      this.spawnParticles(this.ballSim.pos, 9, 0xf5f3ec, 3.8, 0.045, 0.35);
    } else {
      this.spawnParticles(this.ballSim.pos, 6, 0xded4bc, 3.0, 0.04, 0.3);
    }

    const evaluated = evaluateBallInField(
      { ...this.ballSim.pos },
      impact.exitVel,
      impact.timing,
      STANDARD_FIELD,
      shot.aimAngleDeg,
    );
    this.pendingOutcome = {
      ...evaluated.outcome,
      shotName,
      timingOffsetMs,
      deliverySpeedKph: this.activePlan.speedKph,
      deliveryType: this.activePlan.type,
    };
    this.interceptFielderId = evaluated.interceptFielderId;
    this.deliveryPhase = 'shot_flight';
    this.shotFlightElapsed = 0;
    this.callbacks.onPhaseChange('shot_flight');
  }

  /**
   * Called in multiplayer when the server authoritatively resolves a delivery.
   */
  applyAuthoritativeResolution(
    exitVel: Vec3 | null,
    hitOrigin: Vec3 | null,
    outcome: DeliveryOutcome,
    shot: ShotInput | null,
  ): void {
    if (exitVel && hitOrigin) {
      if (!this.ballSim) {
        this.ballSim = {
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
          trail: [{ ...hitOrigin }],
        };
      } else {
        this.ballSim.pos = { ...hitOrigin };
        this.ballSim.vel = { ...exitVel };
        this.ballSim.hitBat = true;
        this.ballSim.bounceCount = 0;
      }
      this.swingAnimTimer = 0.48;
      this.swingSideAngle = shot?.aimAngleDeg ?? 0;
      this.swingLoft = shot?.loft ?? false;
      this.audio.playBatHit(outcome.timing === 'perfect' ? 1 : 0.65);
      this.spawnParticles(hitOrigin, 14, 0xf8e5a0, 5.0, 0.05, 0.4);
      this.pendingOutcome = outcome;
      this.deliveryPhase = 'shot_flight';
      this.shotFlightElapsed = 0;
      this.callbacks.onPhaseChange('shot_flight');
    } else if (outcome.kind === 'bowled') {
      this.strikerWicket.shatter(new THREE.Vector3(0, 1, 22));
      this.audio.playStumpRattle();
      this.audio.playCrowdRoar('wicket');
      this.cameraTrauma = 0.72;
      this.spawnParticles({ x: 0, y: 0.4, z: PITCH_CONSTANTS.HALF_LENGTH }, 22, 0xe6cfa0, 5.5, 0.06, 0.7);
      this.crowdCheer = 1.0;
      this.finishOutcome(outcome, shot);
    } else {
      this.finishOutcome(outcome, shot);
    }
  }

  /**
   * Apply AI batting swing automatically when player is bowling in solo mode.
   */
  applyAiShot(shot: ShotInput): void {
    this.swingTriggeredThisBall = true;
    this.swingAnimTimer = 0.48;
    this.swingSideAngle = shot.aimAngleDeg;
    this.swingLoft = shot.loft;

    if (!this.ballSim) return;
    const impact = computeBatBallImpact(this.ballSim.vel, shot);
    if (impact.timing === 'miss') {
      this.audio.playWhoosh();
      return;
    }

    this.ballSim.hitBat = true;
    this.ballSim.vel = { ...impact.exitVel };
    this.ballSim.bounceCount = 0;
    this.audio.playBatHit(impact.sweetSpotQuality);
    this.spawnParticles(this.ballSim.pos, 10, 0xf8e5a0, 4.0, 0.048, 0.35);

    const evaluated = evaluateBallInField(
      { ...this.ballSim.pos },
      impact.exitVel,
      impact.timing,
      STANDARD_FIELD,
      shot.aimAngleDeg,
    );
    this.pendingOutcome = evaluated.outcome;
    this.interceptFielderId = evaluated.interceptFielderId;
    this.deliveryPhase = 'shot_flight';
    this.shotFlightElapsed = 0;
    this.callbacks.onPhaseChange('shot_flight');
  }

  private finishOutcome(outcome: DeliveryOutcome, shot: ShotInput | null): void {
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
    this.callbacks.onDeliveryResolved(outcome, shot);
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
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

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
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private update(dt: number): void {
    this.elapsedSec += dt;

    // Decay cheer & camera trauma even during hitstop
    this.crowdCheer = Math.max(0, this.crowdCheer - dt * 0.28);
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.9);
    this.stadium.updateCrowdCheer(this.elapsedSec, this.crowdCheer);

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
    this.ballShadow.position.set(this.ballMesh.position.x, 0.032, this.ballMesh.position.z);
    const sScale = Math.max(0.4, 1.1 - this.ballMesh.position.y * 0.08);
    this.ballShadow.scale.set(sScale, sScale, 1);

    this.updateCamera(dt);
  }

  private updatePlaySimulation(dt: number): void {
    if (this.deliveryPhase === 'runup' && this.activePlan) {
      this.runupElapsed += dt;
      const runDur = 1.05;
      const t = Math.min(1, this.runupElapsed / runDur);
      const z = THREE.MathUtils.lerp(-14.6, PITCH_CONSTANTS.BOWLER_RELEASE_Z, t);
      // Authentic gather leap just before crease release
      const gatherHop = t > 0.72 && t < 0.98 ? Math.sin(((t - 0.72) / 0.26) * Math.PI) * 0.28 : 0;
      this.bowler.root.position.set(0.32, gatherHop, z);

      // Authentic run-up stride & windmill bowling arm
      const stride = Math.sin(this.runupElapsed * 18);
      this.bowler.leftLegPivot.rotation.x = stride * 0.72;
      this.bowler.rightLegPivot.rotation.x = -stride * 0.72;
      if (t < 0.68) {
        this.bowler.rightArmPivot.rotation.x = stride * -0.5;
        this.bowler.leftArmPivot.rotation.x = stride * 0.5;
      } else {
        const armP = (t - 0.68) / 0.32;
        this.bowler.rightArmPivot.rotation.x = -Math.PI * 1.52 * armP;
        this.bowler.leftArmPivot.rotation.x = -0.9 * armP;
      }

      // Non-striker backs up gently as bowler loads up
      this.nonStriker.root.position.z = -8.5 + t * 1.15;

      // Ball stays in bowler's hand until release
      this.ballMesh.position.set(0.38, 1.3 + gatherHop + t * 0.72, z + 0.18);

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
      }
      return;
    }

    if (this.deliveryPhase === 'in_flight' && this.ballSim && this.activePlan) {
      // Sub-step physics for exact bounce & stump detection
      const prevBounces = this.ballSim.bounceCount;
      const steps = 3;
      const subDt = dt / steps;
      let bowled = false;

      for (let s = 0; s < steps; s++) {
        const prevPos = { ...this.ballSim.pos };
        stepBallPhysics(this.ballSim, subDt);
        this.deliveryFlightElapsed += subDt;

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
      const prog = Math.max(0, Math.min(1, this.deliveryFlightElapsed / Math.max(0.2, this.predictedIdealTime)));
      const inWindow = Math.abs(this.deliveryFlightElapsed - this.predictedIdealTime) <= 0.13;
      this.callbacks.onTimingUpdate(prog, inWindow);

      if (bowled) {
        this.strikerWicket.shatter(new THREE.Vector3(this.ballSim.vel.x, this.ballSim.vel.y, this.ballSim.vel.z));
        this.audio.playStumpRattle();
        this.cameraTrauma = 0.78;
        this.hitstopTimer = 0.045;
        this.spawnParticles({ x: 0, y: 0.42, z: PITCH_CONSTANTS.HALF_LENGTH }, 24, 0xe6cfa0, 5.8, 0.06, 0.75);
        if (!this.isMultiplayer) {
          this.finishOutcome(
            {
              kind: 'bowled',
              runs: 0,
              isExtra: false,
              isWicket: true,
              timing: 'miss',
              distanceMeters: 0,
              exitSpeedKph: 0,
              shotAngleDeg: 0,
              commentary: 'BOWLED! Timber shattered!',
            },
            null,
          );
        }
        return;
      }

      // Past striker stumps -> keeper collects (dot or wide)
      if (this.ballSim.pos.z > PITCH_CONSTANTS.HALF_LENGTH + 3.8 && !this.isMultiplayer) {
        const isWide = isWideDelivery(this.predictedIdealPos);
        this.finishOutcome(
          isWide
            ? {
                kind: 'wide',
                runs: 1,
                isExtra: true,
                isWicket: false,
                timing: null,
                distanceMeters: 0,
                exitSpeedKph: 0,
                shotAngleDeg: 0,
                commentary: 'Wide ball! Extra run added.',
              }
            : {
                kind: 'dot',
                runs: 0,
                isExtra: false,
                isWicket: false,
                timing: 'miss',
                distanceMeters: 0,
                exitSpeedKph: 0,
                shotAngleDeg: 0,
                commentary: 'Beaten! Safe through to the keeper.',
              },
          null,
        );
      }
      return;
    }

    if (this.deliveryPhase === 'shot_flight' && this.ballSim) {
      this.shotFlightElapsed += dt;
      const prevBounces = this.ballSim.bounceCount;
      stepBallPhysics(this.ballSim, dt);
      if (this.ballSim.bounceCount > prevBounces) {
        this.audio.playPitchBounce(0.45);
        this.spawnParticles(this.ballSim.pos, 6, 0x5c8f47, 2.0, 0.05, 0.45);
      }
      this.syncBallMesh(dt);
      this.pushTrailPoint(this.ballSim.pos);

      // Animate nearest fielder chasing the ball across the outfield
      this.updateFieldersChase(dt);

      const radialDist = Math.hypot(this.ballSim.pos.x, this.ballSim.pos.z);
      const speed = Math.hypot(this.ballSim.vel.x, this.ballSim.vel.z);

      const done =
        radialDist >= PITCH_CONSTANTS.BOUNDARY_RADIUS + 4.5 ||
        (this.shotFlightElapsed > 0.65 && speed < 1.2) ||
        this.shotFlightElapsed > 3.6 ||
        (this.pendingOutcome?.kind === 'caught' && this.shotFlightElapsed > 1.35);

      if (done && this.pendingOutcome) {
        this.finishOutcome(this.pendingOutcome, null);
      }
      return;
    }

    if (this.deliveryPhase === 'outcome') {
      this.outcomeElapsed += dt;
    }
  }

  private syncBallMesh(dt: number): void {
    if (!this.ballSim) return;
    this.ballMesh.position.set(this.ballSim.pos.x, Math.max(0.068, this.ballSim.pos.y), this.ballSim.pos.z);
    // Spin visual seam rotation
    this.ballMesh.rotation.x += (this.ballSim.vel.z * 0.6 + 8) * dt;
    this.ballMesh.rotation.y += (this.ballSim.spin.y * 0.14) * dt;
  }

  private updateFieldersChase(dt: number): void {
    if (!this.ballSim) return;
    const bx = this.ballSim.pos.x;
    const bz = this.ballSim.pos.z;

    let closestIdx = 0;
    let closestD = Infinity;
    this.fielders.forEach((f, i) => {
      const d = Math.hypot(f.x - bx, f.z - bz);
      if (f.cfg.id === this.interceptFielderId || d < closestD) {
        if (f.cfg.id === this.interceptFielderId) {
          closestIdx = i;
          closestD = -1;
        } else if (closestD >= 0) {
          closestIdx = i;
          closestD = d;
        }
      }
    });

    const chaser = this.fielders[closestIdx];
    if (chaser) {
      const dx = bx - chaser.x;
      const dz = bz - chaser.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.8) {
        const step = Math.min(dist, chaser.cfg.speed * dt);
        chaser.x += (dx / dist) * step;
        chaser.z += (dz / dist) * step;
        chaser.rig.root.position.set(chaser.x, 0, chaser.z);
        chaser.rig.root.lookAt(bx, 0, bz);
        const runPhase = Math.sin(this.elapsedSec * 16);
        chaser.rig.leftLegPivot.rotation.x = runPhase * 0.65;
        chaser.rig.rightLegPivot.rotation.x = -runPhase * 0.65;
        chaser.rig.leftArmPivot.rotation.x = -runPhase * 0.55;
        chaser.rig.rightArmPivot.rotation.x = runPhase * 0.55;
      }
    }
  }

  private updateBatterAnimation(dt: number): void {
    if (this.celebrationTimer > 0) {
      this.celebrationTimer = Math.max(0, this.celebrationTimer - dt);
      const cp = Math.sin(this.elapsedSec * 9);
      if (this.celebrationType === 'bat_six' || this.celebrationType === 'bat_four') {
        // Kneeling/triumphant bat-raised celebration inspired by video milestone clip
        this.batter.body.position.y = this.celebrationType === 'bat_six' ? -0.34 : -0.05;
        this.batter.leftKneePivot.rotation.x = this.celebrationType === 'bat_six' ? 1.15 : 0.28;
        this.batter.rightKneePivot.rotation.x = this.celebrationType === 'bat_six' ? 0.95 : 0.24;
        this.batter.rightArmPivot.rotation.set(-2.45 + cp * 0.14, 0, -0.2);
        this.batter.rightElbowPivot.rotation.set(-0.35, 0, 0);
        this.batter.leftArmPivot.rotation.set(-2.15 + cp * 0.18, 0, 0.25);
        this.batter.leftElbowPivot.rotation.set(-0.3, 0, 0);
      } else if (this.celebrationType === 'wicket') {
        // Bowler triumphant leap & raised arms celebration!
        this.bowler.root.position.y = Math.max(0, Math.sin(this.elapsedSec * 12) * 0.22);
        this.bowler.leftArmPivot.rotation.set(-2.55 + cp * 0.2, 0, 0.35);
        this.bowler.rightArmPivot.rotation.set(-2.55 - cp * 0.2, 0, -0.35);
        this.bowler.leftElbowPivot.rotation.set(-0.25, 0, 0);
        this.bowler.rightElbowPivot.rotation.set(-0.25, 0, 0);
      }
      return;
    }

    if (this.swingAnimTimer > 0) {
      this.swingAnimTimer = Math.max(0, this.swingAnimTimer - dt);
      const p = 1 - this.swingAnimTimer / 0.48; // 0..1 swing cycle
      const swingCurve = p < 0.30 ? -Math.sin((p / 0.30) * Math.PI * 0.5) * 0.92 : Math.sin(((p - 0.30) / 0.70) * Math.PI * 0.5) * 1.65;
      const absAim = Math.abs(this.swingSideAngle);
      const isHorizontalShot = absAim > 42; // Pull / Cut / Hook horizontal bat plane
      const strideZ = this.activeFootwork === 'front' ? -0.30 * Math.sin(p * Math.PI) : 0.15 * Math.sin(p * Math.PI);

      this.batter.root.position.z = PITCH_CONSTANTS.BATTER_STANCE_Z + strideZ;
      this.batter.body.position.y = -0.06 - Math.sin(p * Math.PI) * (this.activeFootwork === 'front' ? 0.12 : 0.04);
      this.batter.body.rotation.y = (-this.swingSideAngle * Math.PI) / 290 + swingCurve * 0.52;
      this.batter.body.rotation.x = this.activeFootwork === 'front' ? 0.28 : 0.06;
      this.batter.leftKneePivot.rotation.x = 0.28 + Math.sin(p * Math.PI) * (this.activeFootwork === 'front' ? 0.38 : 0.12);
      this.batter.rightKneePivot.rotation.x = 0.24 + Math.sin(p * Math.PI) * 0.16;

      // Two-handed high follow-through matching Dream Cricket lofted shots!
      this.batter.rightArmPivot.rotation.x = -0.82 - swingCurve * (this.swingLoft ? 1.42 : 0.85);
      this.batter.rightArmPivot.rotation.z = isHorizontalShot ? (this.swingSideAngle < 0 ? 0.58 : -0.58) : -0.18;
      this.batter.rightElbowPivot.rotation.x = -0.45 - Math.max(0, swingCurve) * 0.52;
      this.batter.leftArmPivot.rotation.x = -0.78 - swingCurve * (this.swingLoft ? 1.25 : 0.72);
      this.batter.leftElbowPivot.rotation.x = -0.52 - Math.max(0, swingCurve) * 0.45;

      if (this.batter.batPivot) {
        this.batter.batPivot.rotation.x = 0.25 + swingCurve * (this.swingLoft ? 1.15 : 0.9);
        this.batter.batPivot.rotation.z = isHorizontalShot ? (this.swingSideAngle < 0 ? 0.65 : -0.55) : 0.1;
      }
      if (this.swingAnimTimer === 0) {
        this.resetBatterStance();
      }
    } else if (this.appMode === 'playing' && this.deliveryPhase === 'runup') {
      // Subtle ready backlift trigger as bowler runs in
      const lift = Math.sin(this.elapsedSec * 3.8) * 0.08;
      this.batter.rightArmPivot.rotation.x = -0.78 + lift;
      if (this.batter.batPivot) {
        this.batter.batPivot.rotation.x = 0.45 + lift;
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
      // Sweeping golden-hour stadium orbit for the Title Screen
      const a = this.elapsedSec * 0.14;
      this.camPosTarget.set(Math.sin(a) * 44, 15.5 + Math.sin(a * 0.7) * 2.5, Math.cos(a) * 44);
      this.camLookTarget.set(0, 1.4, 0);
    } else {
      const mode =
        this.cameraPreset === 'auto'
          ? this.deliveryPhase === 'shot_flight'
            ? 'follow'
            : this.playerRole === 'bowling'
            ? 'bowler'
            : 'batter'
          : this.cameraPreset;

      switch (mode) {
        case 'batter':
          this.camPosTarget.set(-0.35, 2.25, 13.5);
          this.camLookTarget.set(0.04, 0.92, -6.5);
          break;
        case 'bowler':
          this.camPosTarget.set(0.45, 3.0, -16.2);
          this.camLookTarget.set(0, 0.85, 8.8);
          break;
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
          const dist = Math.hypot(bp.x, bp.z) || 1;
          const nx = bp.x / dist;
          const nz = bp.z / dist;
          this.camPosTarget.set(bp.x - nx * 16, Math.max(6.5, bp.y * 0.45 + 6.8), bp.z - nz * 16);
          this.camLookTarget.set(bp.x, Math.max(0.5, bp.y * 0.6), bp.z);
          break;
        }
      }
    }

    const k = this.deliveryPhase === 'shot_flight' ? 4.5 : 3.2;
    const alpha = 1 - Math.exp(-k * dt);
    this.camera.position.lerp(this.camPosTarget, alpha);
    this.camLookCurrent.lerp(this.camLookTarget, alpha);

    // Apply decaying trauma * trauma rotational micro-shake
    const shake = this.cameraTrauma * this.cameraTrauma * 0.35;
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
    this.audio.dispose();

    this.scene.traverse((obj) => {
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
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
