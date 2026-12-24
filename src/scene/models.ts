import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { tailoredShirt, shirtTexture } from './kit';
import { WicketDynamics } from './WicketDynamics';
import { PITCH_CONSTANTS } from '../game/types';
import { createJerseyBackTexture, createPlayerFaceTexture, createWillowTexture } from './textures';

export interface WicketRig {
  group: THREE.Group;
  stumps: { mesh: THREE.Mesh; basePos: THREE.Vector3; vel: THREE.Vector3; angVel: THREE.Vector3 }[];
  bails: { mesh: THREE.Mesh; basePos: THREE.Vector3; baseRot: THREE.Euler; vel: THREE.Vector3; angVel: THREE.Vector3 }[];
  stumpMat: THREE.MeshStandardMaterial;
  bailMat: THREE.MeshStandardMaterial;
  shattered: boolean;
  dispose: () => void;
  reset: () => void;
  shatter: (impactVel: THREE.Vector3) => void;
  update: (dt: number) => void;
}

export interface CricketerRig {
  root: THREE.Group;
  body: THREE.Group;
  spine: THREE.Bone;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftAnkle: THREE.Group;
  rightAnkle: THREE.Group;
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
  sh.position.y = 0.026;
  group.add(sh);

  const castOval = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 16),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.44, depthWrite: false }),
  );
  castOval.rotation.x = -Math.PI / 2;
  castOval.scale.set(1.9, 0.55, 1);
  castOval.position.set(-0.4, 0.026, -0.18);
  group.add(castOval);

  const dynamics = new WicketDynamics();
  const rig: WicketRig = {
    dispose: () => dynamics.dispose(),
    group,
    stumps,
    bails,
    stumpMat,
    bailMat,
    shattered: false,
    reset() {
      dynamics.reset();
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

      const pushZ = Math.sign(impactVel.z || 1) * Math.max(1.5, Math.min(5, Math.abs(impactVel.z) * 0.135));
      stumps.forEach((s, i) => {
        s.vel.set(
          (i - 1) * 2.0 + (Math.random() - 0.5) * 1.4,
          0.65 + Math.random() * 0.85,
          pushZ * (0.62 + Math.random() * 0.5),
        );
        s.angVel.set(8 + Math.random() * 9, (Math.random() - 0.5) * 8, (i - 1) * 7);
      });
      bails.forEach((b, i) => {
        b.vel.set(
          (i === 0 ? -1 : 1) * (2.9 + Math.random() * 1.5),
          2.8 + Math.random() * 1.8,
          pushZ * (0.95 + Math.random() * 0.6),
        );
        b.angVel.set(16 + Math.random() * 10, 12, (i === 0 ? -1 : 1) * 18);
      });
      dynamics.launch([...stumps, ...bails]);
    },
    update(dt: number) {
      if (!rig.shattered) return;
      if (dynamics.step(dt)) return;
      const g = -PITCH_CONSTANTS.GRAVITY;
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

  // Local ambient occlusion beneath the feet.
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.46, 16),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.62, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.026;
  root.add(shadow);

  // Articulated sculpted legs with true knee joints
  const buildLeg = (xOff: number) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(xOff, 0.89, 0);

    const thigh = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.075,-0.245), new THREE.Vector2(0.091,-0.212),
      new THREE.Vector2(0.098,-0.15), new THREE.Vector2(0.11,-0.04),
      new THREE.Vector2(0.119,0.11), new THREE.Vector2(0.112,0.185),
      new THREE.Vector2(0.097,0.22), new THREE.Vector2(0.04,0.26),
    ],16), trouserMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    hipPivot.add(thigh);

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.45, 0);
    hipPivot.add(kneePivot);

    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.086, 12, 10), trouserMat);
    kneePivot.add(kneeCap);

    const shin = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(.055,-.205),new THREE.Vector2(.068,-.191),
      new THREE.Vector2(.066,-.158),new THREE.Vector2(.075,-.05),
      new THREE.Vector2(.088,.055),new THREE.Vector2(.091,.119),
      new THREE.Vector2(.079,.187),new THREE.Vector2(.074,.212),
    ],14), trouserMat);
    shin.position.y = -0.21;
    shin.castShadow = true;
    kneePivot.add(shin);

    // Sculpted ribbed cricket batting pads for batters & wicketkeeper
    if (role === 'batter' || role === 'keeper') {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.088, 0.50, 12, 1, false, -Math.PI * 0.55, Math.PI * 1.1), padMat);
      pad.position.set(0, -0.146, 0.028);
      pad.castShadow = true;
      kneePivot.add(pad);
      for (let i = -2; i <= 2; i++) {
        const rib = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.33, 0.038, 2, 0.015), padMat);
        rib.position.set(i * 0.036, -0.194, 0.127 - i * i * 0.008);
        kneePivot.add(rib);
      }
      for (const y of [-0.12, -0.3]) {
        const tape = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.033, 14), padMat);
        tape.position.set(0, y, -0.012);
        kneePivot.add(tape);
      }
      const kneeRoll = new THREE.Mesh(new RoundedBoxGeometry(0.195, 0.11, 0.105, 3, 0.036), padMat);
      kneeRoll.position.set(0, 0.02, 0.072);
      kneePivot.add(kneeRoll);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.024, 0.1), accentMat);
      strap.position.set(0, 0.09, 0.07);
      kneePivot.add(strap);
    }

    const ankle = new THREE.Group();
    ankle.position.y = -0.396;
    kneePivot.add(ankle);
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.057, 0.19, 6, 10), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, 0.012, 0.081);
    shoe.castShadow = true;
    ankle.add(shoe);

    const cleatTrim = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.24), accentMat);
    cleatTrim.position.set(0, -0.035, 0.06);
    ankle.add(cleatTrim);

    return { hipPivot, kneePivot, ankle };
  };

  const leftLeg = buildLeg(-0.12);
  const rightLeg = buildLeg(0.12);
  const leftLegPivot = leftLeg.hipPivot;
  const rightLegPivot = rightLeg.hipPivot;
  const leftKneePivot = leftLeg.kneePivot;
  const rightKneePivot = rightLeg.kneePivot;
  body.add(leftLegPivot, rightLegPivot);

  // Sculpted athletic tapered torso (chest + waist)
  const spine = new THREE.Bone();
  spine.position.y = 0.89;
  body.add(spine);
  // The two foreground athletes have a deformable jersey. Use a compact
  // mesh at the fielding distances where fabric folds are subpixel.
  if (role !== 'batter') {
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.195, 0.61, 16), torsoMat);
    torso.scale.z = 0.65;
    torso.position.y = 1.175;
    torso.castShadow = true;
    body.add(torso);
    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.30, 6, 12), torsoMat);
    shoulders.rotation.z = Math.PI/2;
    shoulders.scale.z = 0.82;
    shoulders.position.y = 1.435;
    body.add(shoulders);
    if (role !== 'umpire') {
      const print = new THREE.Mesh(new THREE.CylinderGeometry(0.248,0.2,0.52,16,1,true,Math.PI*0.7,Math.PI*0.6),jerseyBackMat);
      print.scale.z = 0.66;
      print.position.y = 1.19;
      body.add(print);
    }
  }

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 8, 24), accentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.52, 0.01);
  body.add(collar);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), trouserMat);
  pelvis.scale.set(1.15, 0.68, 0.77);
  pelvis.position.y = 0.895;
  body.add(pelvis);

  // Neck & sculpted athlete Head with realistic face feature overlay
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.066, 0.11, 12), skinMat);
  neck.position.y = 1.54;
  body.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.y = 1.54;
  body.add(headPivot);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.13,18,12, 0, Math.PI, 0, 2.5),
    new THREE.MeshStandardMaterial({color:0x211d1b,roughness:0.95}));
  hair.position.set(0,1.663,-0.012);
  hair.rotation.y = Math.PI;
  hair.scale.set(1,1.16,1.01);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.132, 20, 16), skinMat);
  // Taper the jaw and shape the brow, cheekbones and chin in local space.
  const cranium=head.geometry.getAttribute('position');
  for(let i=0;i<cranium.count;i++) {
    const x=cranium.getX(i),y=cranium.getY(i),z=cranium.getZ(i);
    const lower=THREE.MathUtils.smoothstep(-y,.025,.128);
    cranium.setXYZ(i,x*(1-.21*lower),y,z+.037*lower+.006*Math.exp(-((y+.033)**2)/.00034));
  }
  head.geometry.computeVertexNormals();
  head.position.y = 1.665;
  head.scale.set(0.95, 1.06, 1.0);
  head.castShadow = true;
  body.add(head,hair);
  const nose=new THREE.Mesh(new THREE.SphereGeometry(.016,10,8),skinMat);
  nose.scale.set(.89,1.69,1);
  nose.position.set(0,1.641,.131);
  body.add(nose);
  if(role!=='batter') {
    for(const sign of [-1,1]){
      const ear=new THREE.Mesh(new THREE.SphereGeometry(.02,8,6),skinMat);
      ear.scale.set(.72,1.62,1);
      ear.position.set(.122*sign,1.642,.002);
      body.add(ear);
    }
  }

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
      new THREE.SphereGeometry(0.151, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.49),
      helmetMat,
    );
    helmet.position.y = 1.696;
    const nape = new THREE.Mesh(new THREE.CylinderGeometry(0.151, 0.144, 0.131, 32, 1, true, 1.18, Math.PI * 2 - 2.36), helmetMat);
    nape.position.y = 1.638;
    body.add(nape);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.15, 0.013, 36), accentMat);
    band.position.y = 1.703;
    body.add(band);
    for (const sign of [-1, 1]) {
      const guard = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.135, 0.127, 3, 0.015), helmetMat);
      guard.position.set(sign * 0.135, 1.637, 0.015);
      body.add(guard);
      const fastener = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.014, 16), metalMat);
      fastener.rotation.z = Math.PI / 2;
      fastener.position.set(sign * 0.15, 1.637, 0.02);
      body.add(fastener);
      for (let j=0;j<3;j++) {
        const vent = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 6), metalMat);
        vent.scale.set(0.7,0.36,1.55);
        vent.position.set(sign * 0.119,1.776, (j-1)*0.043);
        body.add(vent);
      }
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.15, 8), metalMat);
      rail.rotation.x = -0.95;
      rail.position.set(sign*0.13,1.601,0.092);
      body.add(rail);
    }
    helmet.castShadow = true;
    body.add(helmet);

    const earGuard = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.31, 10), helmetMat);
    earGuard.rotation.z = Math.PI / 2;
    earGuard.position.set(0, 1.615, -0.02);
    body.add(earGuard);

    const peak = new THREE.Mesh(new RoundedBoxGeometry(0.244, 0.016, 0.165, 3, 0.008), helmetMat);
    peak.position.set(0, 1.703, 0.145);
    peak.rotation.x = 0.18;
    body.add(peak);

    const grille = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.005, 6, 16, Math.PI), metalMat);
    grille.position.set(0, 1.57, 0.115);
    grille.rotation.x = Math.PI * 0.42;
    body.add(grille);

    const bar2 = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.005, 6, 16, Math.PI), metalMat);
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
  // Keep the neck and eyes independent of the shoulder turn.
  for (const child of body.children.slice(body.children.indexOf(head))) {
    child.position.y -= headPivot.position.y;
    headPivot.add(child);
  }
  const buildArm = (xOff: number) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(xOff, 1.425, 0);

    const sleeve = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.071,-0.13), new THREE.Vector2(0.076,-0.08),
      new THREE.Vector2(0.084,0.022), new THREE.Vector2(0.093,0.1),
      new THREE.Vector2(0.087,0.149), new THREE.Vector2(0.06,0.184),
      new THREE.Vector2(0.001,0.197),
    ],18), torsoMat);
    sleeve.position.y = -0.12;
    sleeve.castShadow = true;
    shoulderPivot.add(sleeve);

    const sleeveBand = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.018, 12), accentMat);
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
    if (role === 'batter') {
      hand.scale.set(1.22, 1.22, 1.1);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.059, 0.064, 0.065, 16), gloveMat);
      cuff.position.y = -0.205;
      elbowPivot.add(cuff);
      const trim = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.064, 0.016, 16), accentMat);
      trim.position.y = -0.218;
      elbowPivot.add(trim);
      for (let j = 0; j < 4; j++) {
        const finger = new THREE.Mesh(new RoundedBoxGeometry(0.027, 0.083, 0.04, 2, 0.011), gloveMat);
        finger.position.set((j-1.5)*0.029, -0.28, 0.045);
        elbowPivot.add(finger);
      }
    }

    return { shoulderPivot, elbowPivot };
  };

  const leftArm = buildArm(-0.231);
  const rightArm = buildArm(0.231);
  const leftArmPivot = leftArm.shoulderPivot;
  const rightArmPivot = rightArm.shoulderPivot;
  const leftElbowPivot = leftArm.elbowPivot;
  const rightElbowPivot = rightArm.elbowPivot;
  body.add(leftArmPivot, rightArmPivot);

  // Default realistic athletic ready pose for wicketkeeper (deep crouch, gloves together!)
  for (const child of [...body.children]) {
    if (child === pelvis || child === leftLegPivot || child === rightLegPivot || child === spine) continue;
    child.position.y -= spine.position.y;
    spine.add(child);
  }
  if (role === 'batter') {
    torsoMat.map = shirtTexture();
    trouserMat.map = torsoMat.map;
    trouserMat.bumpMap = torsoMat.map;
    trouserMat.bumpScale=.0008;
    padMat.bumpMap=torsoMat.map;
    padMat.bumpScale=.0006;
    torsoMat.bumpMap = torsoMat.map;
    torsoMat.bumpScale = 0.001;
    tailoredShirt(body,spine,torsoMat,jerseyBackMat,accentMat);
  }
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
    const gripMat = accentMat;

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.30, 10), gripMat);
    handle.position.y = -0.12;
    handle.castShadow = true;
    batPivot.add(handle);

    const blade = new THREE.Mesh(willowBlade(), bladeMat);
    blade.castShadow = true;
    blade.receiveShadow = true;
    batPivot.add(blade);
    const tape=new THREE.Mesh(new THREE.CylinderGeometry(.022,.022,.03,18),gloveMat);
    tape.position.y=-.237;
    batPivot.add(tape);
    const ribbed=new THREE.InstancedMesh(new THREE.TorusGeometry(.019,.0016,5,16),gripMat,26);
    const ring=new THREE.Matrix4();
    for(let i=0;i<26;i++) ribbed.setMatrixAt(i,ring.makeRotationX(Math.PI/2).setPosition(0,.022-i*.0095,0));
    batPivot.add(ribbed);
    if (batPivot) body.add(batPivot);
  }

  let lastKit = '';
  const applyKit: CricketerRig['applyKit'] = (kit) => {
    const key = kit.primaryCss + kit.backName + kit.jerseyNumber;
    if (lastKit === key) return;
    lastKit = key;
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
    body, spine, headPivot,
    leftArmPivot,
    rightArmPivot,
    leftElbowPivot,
    rightElbowPivot,
    leftLegPivot,
    rightLegPivot,
    leftKneePivot,
    rightKneePivot,
    leftAnkle: leftLeg.ankle,
    rightAnkle: rightLeg.ankle,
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

// Cross sections from the shoulder to the toe. A flat playing face,
// rolled edges and a cambered back distribute wood behind the sweet spot.
function willowBlade() {
  const pos:number[]=[], uv:number[]=[], idx:number[]=[];
  const sections=[
    [.243,.019,.018],[.27,.047,.023],[.292,.053,.027],
    [.46,.054,.036],[.626,.054,.046],[.76,.054,.039],
    [.822,.053,.025],[.836,.048,.02],[.84,.04,.018],
  ];
  const ring=[[-.92,.021],[-.55,.022],[0,.022],[.55,.022],[.92,.021],
    [1,.015],[1,-.009],[.92,-.014],[.53,-.61],[.12,-.96],
    [0,-1],[-.12,-.96],[-.53,-.61],[-.92,-.014],[-1,-.009],[-1,.015]];
  const n=ring.length;
  sections.forEach(([y,width,depth],j)=>{
    ring.forEach(([x,z],i)=>{
      const back=z<-.1;
      pos.push(x*width,-y,back?z*depth:z);
      uv.push((1+(back?-x:x))/2,1-(y-.243)/.597);
      const a=j*n+i,b=j*n+(i+1)%n;
      if(j) idx.push(a-n,a,b,b,b-n,a-n);
    });
  });
  const last=(sections.length-1)*n;
  for(let i=1;i<n-1;i++) idx.push(0,i,i+1,last,last+i+1,last+i);
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
