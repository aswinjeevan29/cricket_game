import * as THREE from 'three';
import { PITCH_CONSTANTS } from '../game/types';
import { createJerseyBackTexture, createPlayerFaceTexture, createWillowTexture } from './textures';

export interface WicketRig {
  group: THREE.Group;
  stumps: { mesh: THREE.Mesh; basePos: THREE.Vector3; vel: THREE.Vector3; angVel: THREE.Vector3 }[];
  bails: { mesh: THREE.Mesh; basePos: THREE.Vector3; baseRot: THREE.Euler; vel: THREE.Vector3; angVel: THREE.Vector3 }[];
  stumpMat: THREE.MeshStandardMaterial;
  bailMat: THREE.MeshStandardMaterial;
  shattered: boolean;
  reset: () => void;
  shatter: (impactVel: THREE.Vector3) => void;
  update: (dt: number) => void;
}

export interface CricketerRig {
  root: THREE.Group;
  body: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  batPivot: THREE.Group | null;
  torsoMat: THREE.MeshStandardMaterial;
  jerseyBackMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  trouserMat: THREE.MeshStandardMaterial;
  padMat: THREE.MeshStandardMaterial;
  helmetMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  applyKit: (kit: {
    primaryColor: number;
    secondaryColor: number;
    trouserColor: number;
    padColor: number;
    skinTone: number;
    primaryCss: string;
    secondaryCss: string;
    backName: string;
    jerseyNumber: number;
  }) => void;
}

/**
 * Builds composite 3-stump + 2-bail wooden wicket set with Zing LED glow on impact.
 */
export function createWicketRig(zPos: number, shadowTex: THREE.CanvasTexture): WicketRig {
  const group = new THREE.Group();
  group.position.set(0, 0, zPos);

  // Broadcast-style vibrant crimson LED Zing stumps & dark/white branded caps (matches Dream Cricket video)
  const stumpMat = new THREE.MeshStandardMaterial({
    color: 0xe01f2d,
    roughness: 0.34,
    metalness: 0.14,
    emissive: 0x3a0509,
    emissiveIntensity: 0.25,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0xf8f9fc,
    roughness: 0.32,
    metalness: 0.1,
  });
  const bailMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.25,
    metalness: 0.18,
    emissive: 0x220406,
    emissiveIntensity: 0.2,
  });

  const stumpGeo = new THREE.CylinderGeometry(
    PITCH_CONSTANTS.STUMP_RADIUS * 0.94,
    PITCH_CONSTANTS.STUMP_RADIUS,
    PITCH_CONSTANTS.STUMP_HEIGHT,
    12,
  );
  const capGeo = new THREE.SphereGeometry(PITCH_CONSTANTS.STUMP_RADIUS * 0.92, 10, 8);
  const bandGeo = new THREE.CylinderGeometry(
    PITCH_CONSTANTS.STUMP_RADIUS * 1.05,
    PITCH_CONSTANTS.STUMP_RADIUS * 1.05,
    0.055,
    12,
  );

  const offsets = [-PITCH_CONSTANTS.STUMP_WIDTH / 2 + 0.019, 0, PITCH_CONSTANTS.STUMP_WIDTH / 2 - 0.019];
  const stumps: WicketRig['stumps'] = offsets.map((ox) => {
    const mesh = new THREE.Mesh(stumpGeo, stumpMat);
    mesh.position.set(ox, PITCH_CONSTANTS.STUMP_HEIGHT / 2, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const topCap = new THREE.Mesh(capGeo, bailMat);
    topCap.position.y = PITCH_CONSTANTS.STUMP_HEIGHT / 2;
    mesh.add(topCap);

    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = 0.09;
    mesh.add(band);

    group.add(mesh);
    return {
      mesh,
      basePos: mesh.position.clone(),
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
    };
  });

  const bailGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.104, 10);
  const bailOffsets = [-0.048, 0.048];
  const bails: WicketRig['bails'] = bailOffsets.map((bx) => {
    const mesh = new THREE.Mesh(bailGeo, bailMat);
    mesh.position.set(bx, PITCH_CONSTANTS.STUMP_HEIGHT + 0.019, 0);
    mesh.rotation.z = Math.PI / 2;
    mesh.castShadow = true;
    group.add(mesh);
    return {
      mesh,
      basePos: mesh.position.clone(),
      baseRot: mesh.rotation.clone(),
      vel: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
    };
  });

  // Ground contact shadow + crisp angled sunlight shadow matching Dream Cricket turf lighting
  const sh = new THREE.Mesh(
    new THREE.CircleGeometry(0.4, 16),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.62, depthWrite: false }),
  );
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.014;
  group.add(sh);

  const castOval = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 16),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.44, depthWrite: false }),
  );
  castOval.rotation.x = -Math.PI / 2;
  castOval.scale.set(1.9, 0.55, 1);
  castOval.position.set(-0.62, 0.013, -0.18);
  group.add(castOval);

  const rig: WicketRig = {
    group,
    stumps,
    bails,
    stumpMat,
    bailMat,
    shattered: false,
    reset() {
      rig.shattered = false;
      stumpMat.emissive.setHex(0x000000);
      stumpMat.emissiveIntensity = 0;
      bailMat.emissive.setHex(0x000000);
      bailMat.emissiveIntensity = 0;
      for (const s of stumps) {
        s.mesh.position.copy(s.basePos);
        s.mesh.rotation.set(0, 0, 0);
        s.vel.set(0, 0, 0);
        s.angVel.set(0, 0, 0);
      }
      for (const b of bails) {
        b.mesh.position.copy(b.basePos);
        b.mesh.rotation.copy(b.baseRot);
        b.vel.set(0, 0, 0);
        b.angVel.set(0, 0, 0);
      }
    },
    shatter(impactVel: THREE.Vector3) {
      if (rig.shattered) return;
      rig.shattered = true;
      // Zing LED stumps & bails light up bright red on impact!
      stumpMat.emissive.setHex(0xff2a2a);
      stumpMat.emissiveIntensity = 1.6;
      bailMat.emissive.setHex(0xff3b3b);
      bailMat.emissiveIntensity = 2.4;

      const pushZ = Math.sign(impactVel.z || 1) * Math.max(4.8, Math.min(11.5, Math.abs(impactVel.z) * 0.36));
      stumps.forEach((s, i) => {
        s.vel.set(
          (i - 1) * 2.0 + (Math.random() - 0.5) * 1.4,
          2.4 + Math.random() * 1.8,
          pushZ * (0.62 + Math.random() * 0.5),
        );
        s.angVel.set(8 + Math.random() * 9, (Math.random() - 0.5) * 8, (i - 1) * 7);
      });
      bails.forEach((b, i) => {
        b.vel.set(
          (i === 0 ? -1 : 1) * (2.9 + Math.random() * 1.5),
          5.8 + Math.random() * 2.3,
          pushZ * (0.95 + Math.random() * 0.6),
        );
        b.angVel.set(16 + Math.random() * 10, 12, (i === 0 ? -1 : 1) * 18);
      });
    },
    update(dt: number) {
      if (!rig.shattered) return;
      const g = -11.5;
      for (const s of stumps) {
        s.vel.y += g * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.angVel.x * dt;
        s.mesh.rotation.y += s.angVel.y * dt;
        s.mesh.rotation.z += s.angVel.z * dt;
        if (s.mesh.position.y < 0.04) {
          s.mesh.position.y = 0.04;
          s.vel.y *= -0.32;
          s.vel.x *= 0.62;
          s.vel.z *= 0.62;
          s.angVel.multiplyScalar(0.55);
        }
      }
      for (const b of bails) {
        b.vel.y += g * dt;
        b.mesh.position.addScaledVector(b.vel, dt);
        b.mesh.rotation.x += b.angVel.x * dt;
        b.mesh.rotation.y += b.angVel.y * dt;
        b.mesh.rotation.z += b.angVel.z * dt;
        if (b.mesh.position.y < 0.025) {
          b.mesh.position.y = 0.025;
          b.vel.y *= -0.38;
          b.vel.x *= 0.6;
          b.vel.z *= 0.6;
          b.angVel.multiplyScalar(0.6);
        }
      }
    },
  };

  return rig;
}

/**
 * Builds athletic multi-part cricketer model with jersey back name/number texture,
 * sculpted batting pads, helmet + metallic visor grille, gloves, and willow bat.
 */
export function createCricketerRig(options: {
  role: 'batter' | 'bowler' | 'fielder' | 'keeper' | 'umpire';
  kitColor: number;
  accentColor: number;
  trouserColor?: number;
  padColor?: number;
  skinTone?: number;
  primaryCss?: string;
  secondaryCss?: string;
  backName?: string;
  jerseyNumber?: number;
  maxAnisotropy: number;
  shadowTex: THREE.CanvasTexture;
}): CricketerRig {
  const { role, maxAnisotropy, shadowTex } = options;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const torsoMat = new THREE.MeshStandardMaterial({
    color: options.kitColor,
    roughness: 0.72,
    metalness: 0.04,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: options.accentColor,
    roughness: 0.56,
    metalness: 0.08,
  });
  const trouserMat = new THREE.MeshStandardMaterial({
    color: options.trouserColor ?? options.kitColor,
    roughness: 0.78,
    metalness: 0.02,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: options.skinTone ?? 0xb9825c,
    roughness: 0.62,
    metalness: 0.0,
  });
  const padMat = new THREE.MeshStandardMaterial({
    color: options.padColor ?? 0xf4f1e8,
    roughness: 0.36,
    metalness: 0.06,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: role === 'umpire' ? 0xf6f5ef : options.kitColor,
    roughness: role === 'umpire' ? 0.7 : 0.18,
    metalness: role === 'umpire' ? 0.02 : 0.28,
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.25, metalness: 0.88 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.45, metalness: 0.06 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.48, metalness: 0.04 });

  const jerseyBackMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.02,
    transparent: true,
    depthWrite: false,
  });

  if (role !== 'umpire' && options.backName) {
    jerseyBackMat.map = createJerseyBackTexture(
      maxAnisotropy,
      options.primaryCss ?? '#0b4ea2',
      options.secondaryCss ?? '#f47a20',
      options.backName,
      options.jerseyNumber ?? 18,
    );
  } else {
    jerseyBackMat.color.setHex(options.kitColor);
  }

  // Soft grounding shadow + long crisp diagonal sunlight cast shadow (legible even on software WebGL!)
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 16),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.62, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  root.add(shadow);

  const sunShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.85, 18),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.48, depthWrite: false }),
  );
  sunShadow.rotation.x = -Math.PI / 2;
  sunShadow.rotation.z = 0.35;
  sunShadow.scale.set(1.85, 0.62, 1);
  sunShadow.position.set(-0.78, 0.014, -0.25);
  root.add(sunShadow);

  // Articulated sculpted legs with true knee joints
  const buildLeg = (xOff: number) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(xOff, 0.89, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.088, 0.46, 14), trouserMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    hipPivot.add(thigh);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.45, 0);
    hipPivot.add(kneePivot);

    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.086, 12, 10), trouserMat);
    kneePivot.add(kneeCap);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.064, 0.43, 14), trouserMat);
    shin.position.y = -0.21;
    shin.castShadow = true;
    kneePivot.add(shin);

    // Sculpted ribbed cricket batting pads for batters & wicketkeeper
    if (role === 'batter' || role === 'keeper') {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.088, 0.50, 12, 1, false, -Math.PI * 0.55, Math.PI * 1.1), padMat);
      pad.position.set(0, -0.17, 0.028);
      pad.castShadow = true;
      kneePivot.add(pad);
      const kneeRoll = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.11, 0.105), padMat);
      kneeRoll.position.set(0, 0.02, 0.072);
      kneePivot.add(kneeRoll);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, 0.1), accentMat);
      strap.position.set(0, 0.09, 0.07);
      kneePivot.add(strap);
    }

    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.16, 6, 10), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.415, 0.06);
    shoe.castShadow = true;
    kneePivot.add(shoe);

    const cleatTrim = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.24), accentMat);
    cleatTrim.position.set(0, -0.455, 0.06);
    kneePivot.add(cleatTrim);

    return { hipPivot, kneePivot };
  };

  const leftLeg = buildLeg(-0.12);
  const rightLeg = buildLeg(0.12);
  const leftLegPivot = leftLeg.hipPivot;
  const rightLegPivot = rightLeg.hipPivot;
  const leftKneePivot = leftLeg.kneePivot;
  const rightKneePivot = rightLeg.kneePivot;
  body.add(leftLegPivot, rightLegPivot);

  // Sculpted athletic tapered torso (chest + waist)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.185, 0.57, 16), torsoMat);
  torso.scale.set(1.02, 1.0, 0.62);
  torso.position.y = 1.185;
  torso.castShadow = true;
  body.add(torso);

  // Curved jersey back print shell wrapped directly onto the tapered athletic back (no floating card!)
  if (role !== 'umpire') {
    const backPanel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.249, 0.191, 0.50, 18, 1, true, Math.PI * 0.70, Math.PI * 0.60),
      jerseyBackMat,
    );
    backPanel.scale.set(1.02, 1.0, 0.625);
    backPanel.position.set(0, 1.195, 0);
    body.add(backPanel);
  }

  // Smooth rounded athletic shoulders (no boxy brick!) & crisp collar accent
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.30, 8, 14), torsoMat);
  shoulders.rotation.z = Math.PI / 2;
  shoulders.scale.set(1, 1, 0.72);
  shoulders.position.set(0, 1.435, 0);
  shoulders.castShadow = true;
  body.add(shoulders);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 8, 16), accentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.495, 0.01);
  body.add(collar);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), trouserMat);
  pelvis.scale.set(1.08, 0.62, 0.68);
  pelvis.position.y = 0.895;
  body.add(pelvis);

  // Neck & sculpted athlete Head with realistic face feature overlay
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.066, 0.11, 12), skinMat);
  neck.position.y = 1.54;
  body.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.132, 20, 16), skinMat);
  head.position.y = 1.665;
  head.scale.set(0.95, 1.06, 1.0);
  head.castShadow = true;
  body.add(head);

  // Realistic eyebrows, eyes, nose shadow, and stubble decal
  const faceMat = new THREE.MeshBasicMaterial({
    map: createPlayerFaceTexture(),
    transparent: true,
    depthWrite: false,
  });
  const facePlane = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12, -0.78, 1.56, 0.55, 1.25), faceMat);
  facePlane.rotation.y = Math.PI * 0.5;
  facePlane.position.y = 1.665;
  facePlane.scale.set(0.95, 1.06, 1.0);
  body.add(facePlane);

  if (role === 'batter') {
    // Sculpted glossy international helmet with visor & metallic chin grille
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.156, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.68),
      helmetMat,
    );
    helmet.position.y = 1.68;
    helmet.castShadow = true;
    body.add(helmet);

    const earGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.31, 10), helmetMat);
    earGuard.rotation.z = Math.PI / 2;
    earGuard.position.set(0, 1.615, -0.02);
    body.add(earGuard);

    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.024, 0.17), helmetMat);
    peak.position.set(0, 1.645, 0.145);
    peak.rotation.x = 0.18;
    body.add(peak);

    const grille = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.009, 6, 16, Math.PI), metalMat);
    grille.position.set(0, 1.57, 0.115);
    grille.rotation.x = Math.PI * 0.42;
    body.add(grille);

    const bar2 = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.007, 6, 16, Math.PI), metalMat);
    bar2.position.set(0, 1.60, 0.125);
    bar2.rotation.x = Math.PI * 0.48;
    body.add(bar2);
  } else if (role === 'umpire') {
    // Iconic wide-brim umpire sun hat
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.27, 0.02, 18), helmetMat);
    brim.position.y = 1.71;
    body.add(brim);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.145, 0.13, 14), helmetMat);
    crown.position.y = 1.77;
    body.add(crown);
    const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.146, 0.025, 14), metalMat);
    hatBand.position.y = 1.725;
    body.add(hatBand);
  } else {
    // Team cap
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      accentMat,
    );
    cap.position.y = 1.67;
    body.add(cap);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.018, 0.14), accentMat);
    brim.position.set(0, 1.67, 0.135);
    body.add(brim);
  }

  // Articulated Arms with real Elbow joints
  const buildArm = (xOff: number) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(xOff, 1.425, 0);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.26, 12), torsoMat);
    sleeve.position.y = -0.12;
    sleeve.castShadow = true;
    shoulderPivot.add(sleeve);

    const sleeveBand = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.028, 12), accentMat);
    sleeveBand.position.y = -0.235;
    shoulderPivot.add(sleeveBand);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -0.25, 0);
    shoulderPivot.add(elbowPivot);

    const elbowBall = new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 8), skinMat);
    elbowPivot.add(elbowBall);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.044, 0.25, 12), skinMat);
    forearm.position.y = -0.125;
    forearm.castShadow = true;
    elbowPivot.add(forearm);

    const hand = new THREE.Mesh(
      new THREE.SphereGeometry(role === 'keeper' ? 0.078 : 0.055, 12, 10),
      role === 'batter' || role === 'keeper' ? gloveMat : skinMat,
    );
    hand.scale.set(0.95, 1.15, 0.85);
    hand.position.y = -0.27;
    elbowPivot.add(hand);

    return { shoulderPivot, elbowPivot };
  };

  const leftArm = buildArm(-0.265);
  const rightArm = buildArm(0.265);
  const leftArmPivot = leftArm.shoulderPivot;
  const rightArmPivot = rightArm.shoulderPivot;
  const leftElbowPivot = leftArm.elbowPivot;
  const rightElbowPivot = rightArm.elbowPivot;
  body.add(leftArmPivot, rightArmPivot);

  // Default realistic athletic ready pose for wicketkeeper (deep crouch, gloves together!)
  if (role === 'keeper') {
    body.position.y = -0.28;
    body.rotation.x = 0.42;
    leftLegPivot.rotation.set(-0.62, 0, -0.22);
    rightLegPivot.rotation.set(-0.62, 0, 0.22);
    leftKneePivot.rotation.set(0.92, 0, 0);
    rightKneePivot.rotation.set(0.92, 0, 0);
    leftArmPivot.rotation.set(-0.65, 0, 0.22);
    rightArmPivot.rotation.set(-0.65, 0, -0.22);
    leftElbowPivot.rotation.set(-0.85, 0, 0);
    rightElbowPivot.rotation.set(-0.85, 0, 0);
  } else if (role === 'fielder') {
    // Athletic ready fielding stance
    leftLegPivot.rotation.set(-0.08, 0, -0.10);
    rightLegPivot.rotation.set(-0.08, 0, 0.10);
    leftKneePivot.rotation.set(0.16, 0, 0);
    rightKneePivot.rotation.set(0.16, 0, 0);
    leftElbowPivot.rotation.set(-0.35, 0, 0);
    rightElbowPivot.rotation.set(-0.35, 0, 0);
  }

  // English Willow Cricket Bat for Batter (mounted at right hand/elbow!)
  let batPivot: THREE.Group | null = null;
  if (role === 'batter') {
    batPivot = new THREE.Group();
    batPivot.position.set(0.02, -0.27, 0.06);

    const willowTex = createWillowTexture(maxAnisotropy);
    const bladeMat = new THREE.MeshStandardMaterial({
      map: willowTex,
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.06,
    });
    const gripMat = new THREE.MeshStandardMaterial({ color: options.accentColor, roughness: 0.85, metalness: 0.0 });

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.30, 10), gripMat);
    handle.position.y = -0.12;
    handle.castShadow = true;
    batPivot.add(handle);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.58, 0.048), bladeMat);
    blade.position.y = -0.55;
    blade.castShadow = true;
    batPivot.add(blade);

    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.54, 0.026), bladeMat);
    spine.position.set(0, -0.55, -0.026);
    batPivot.add(spine);

    rightElbowPivot.add(batPivot);
  }

  const applyKit: CricketerRig['applyKit'] = (kit) => {
    torsoMat.color.setHex(kit.primaryColor);
    accentMat.color.setHex(kit.secondaryColor);
    trouserMat.color.setHex(kit.trouserColor);
    padMat.color.setHex(kit.padColor);
    skinMat.color.setHex(kit.skinTone);
    if (role !== 'umpire') {
      helmetMat.color.setHex(kit.primaryColor);
      jerseyBackMat.map?.dispose();
      jerseyBackMat.map = createJerseyBackTexture(
        maxAnisotropy,
        kit.primaryCss,
        kit.secondaryCss,
        kit.backName,
        kit.jerseyNumber,
      );
      jerseyBackMat.needsUpdate = true;
    }
  };

  return {
    root,
    body,
    leftArmPivot,
    rightArmPivot,
    leftElbowPivot,
    rightElbowPivot,
    leftLegPivot,
    rightLegPivot,
    leftKneePivot,
    rightKneePivot,
    batPivot,
    torsoMat,
    jerseyBackMat,
    accentMat,
    trouserMat,
    padMat,
    helmetMat,
    skinMat,
    applyKit,
  };
}
