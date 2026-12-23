import * as THREE from 'three';
import { PITCH_CONSTANTS } from '../game/types';
import {
  createOutfieldTexture,
  createPerimeterBoardTexture,
  createPitchTexture,
  createScoreboardTexture,
  createSkyDomeTexture,
} from './textures';

export interface StadiumRig {
  group: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBasePositions: Float32Array;
  crowdPhases: Float32Array;
  scoreboard: ReturnType<typeof createScoreboardTexture>;
  updateCrowdCheer: (time: number, cheerAmount: number) => void;
  updateMatchupBoards: (label: string) => void;
}

export function buildCricketStadium(maxAnisotropy: number): StadiumRig {
  const group = new THREE.Group();

  // Golden-hour sky dome
  const skyTex = createSkyDomeTexture();
  const skyGeo = new THREE.SphereGeometry(260, 28, 18);
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
  group.add(new THREE.Mesh(skyGeo, skyMat));

  // Extended surrounding park apron so stadium never floats in a void
  const apron = new THREE.Mesh(
    new THREE.CircleGeometry(240, 48),
    new THREE.MeshStandardMaterial({ color: 0x225a17, roughness: 0.94, metalness: 0.0 }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.06;
  apron.receiveShadow = true;
  group.add(apron);

  // Main mowed outfield grass oval
  const outfieldTex = createOutfieldTexture(maxAnisotropy);
  const outfieldMat = new THREE.MeshStandardMaterial({
    map: outfieldTex.map,
    bumpMap: outfieldTex.bumpMap,
    bumpScale: 0.04,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.0,
  });
  const outfield = new THREE.Mesh(
    new THREE.CircleGeometry(PITCH_CONSTANTS.STADIUM_RADIUS, 72),
    outfieldMat,
  );
  outfield.rotation.x = -Math.PI / 2;
  outfield.receiveShadow = true;
  group.add(outfield);

  // Rolled clay 22-yard cricket pitch (slightly elevated to avoid Z-fighting)
  const pitchTex = createPitchTexture(maxAnisotropy);
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex.map,
    bumpMap: pitchTex.bumpMap,
    bumpScale: 0.03,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(PITCH_CONSTANTS.WIDTH, 23.6), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0.022;
  pitch.receiveShadow = true;
  group.add(pitch);

  // Subtle 30-yard fielding circle painted dashed line
  const dashCount = 48;
  const dashGeo = new THREE.PlaneGeometry(1.4, 0.16);
  const dashMat = new THREE.MeshBasicMaterial({
    color: 0xf4f5ef,
    transparent: true,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const circleMesh = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < dashCount; i++) {
    const a = (i / dashCount) * Math.PI * 2;
    dummy.position.set(
      Math.cos(a) * PITCH_CONSTANTS.INNER_CIRCLE_RADIUS,
      0.03,
      Math.sin(a) * PITCH_CONSTANTS.INNER_CIRCLE_RADIUS,
    );
    dummy.rotation.set(-Math.PI / 2, 0, -a + Math.PI / 2);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    circleMesh.setMatrixAt(i, dummy.matrix);
  }
  circleMesh.instanceMatrix.needsUpdate = true;
  group.add(circleMesh);

  // Padded boundary rope ring
  const ropeGeo = new THREE.TorusGeometry(PITCH_CONSTANTS.BOUNDARY_RADIUS, 0.24, 10, 96);
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf4efe0, roughness: 0.52, metalness: 0.02 });
  const rope = new THREE.Mesh(ropeGeo, ropeMat);
  rope.rotation.x = Math.PI / 2;
  rope.position.y = 0.18;
  rope.castShadow = true;
  rope.receiveShadow = true;
  group.add(rope);

  // Perimeter LED sponsor boards
  let boardTex = createPerimeterBoardTexture(maxAnisotropy, 'IND vs AUS');
  const boardMat = new THREE.MeshStandardMaterial({
    map: boardTex,
    color: 0xffffff,
    emissive: 0x062038,
    emissiveIntensity: 0.25,
    roughness: 0.32,
    metalness: 0.14,
    side: THREE.BackSide,
  });
  const boardWall = new THREE.Mesh(
    new THREE.CylinderGeometry(PITCH_CONSTANTS.BOUNDARY_RADIUS + 4.2, PITCH_CONSTANTS.BOUNDARY_RADIUS + 4.2, 1.35, 72, 1, true),
    boardMat,
  );
  boardWall.position.y = 0.67;
  group.add(boardWall);

  // Multi-tier stadium concrete bowl seating (daylight sunlit slate + deep navy risers)
  const tierMatLower = new THREE.MeshStandardMaterial({ color: 0x455868, roughness: 0.82, metalness: 0.04 });
  const tierMatUpper = new THREE.MeshStandardMaterial({ color: 0x334454, roughness: 0.84, metalness: 0.04 });

  for (let t = 0; t < 5; t++) {
    const rInner = PITCH_CONSTANTS.BOUNDARY_RADIUS + 4.8 + t * 3.2;
    const rOuter = rInner + 3.4;
    const yBase = 1.05 + t * 1.95;
    const tierGeo = new THREE.RingGeometry(rInner, rOuter, 72);
    const tier = new THREE.Mesh(tierGeo, t % 2 === 0 ? tierMatLower : tierMatUpper);
    tier.rotation.x = -Math.PI / 2;
    tier.position.y = yBase;
    tier.receiveShadow = true;
    group.add(tier);

    // Riser wall
    const riserGeo = new THREE.CylinderGeometry(rInner, rInner, 2.0, 72, 1, true);
    const riserMat = new THREE.MeshStandardMaterial({
      color: t === 0 || t === 3 ? 0x0b3a66 : 0x243b52,
      roughness: 0.72,
      metalness: 0.08,
      side: THREE.BackSide,
    });
    const riser = new THREE.Mesh(riserGeo, riserMat);
    riser.position.y = yBase - 0.98;
    group.add(riser);
  }

  // Low perimeter gallery parapet wall (leaves crisp daytime sky wide open above stands)
  const outerFacade = new THREE.Mesh(
    new THREE.CylinderGeometry(PITCH_CONSTANTS.STADIUM_RADIUS + 7.5, PITCH_CONSTANTS.STADIUM_RADIUS + 7.5, 11.4, 64, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x10283f, roughness: 0.72, metalness: 0.14, side: THREE.BackSide }),
  );
  outerFacade.position.y = 5.7;
  group.add(outerFacade);

  // Elegant cantilevered stadium fascia roof ring
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xf0f1ec,
    roughness: 0.44,
    metalness: 0.22,
    side: THREE.DoubleSide,
  });
  const roof = new THREE.Mesh(
    new THREE.RingGeometry(PITCH_CONSTANTS.BOUNDARY_RADIUS + 11.5, PITCH_CONSTANTS.STADIUM_RADIUS + 8.5, 64),
    roofMat,
  );
  roof.rotation.x = Math.PI / 2;
  roof.position.y = 14.2;
  group.add(roof);

  // Roof support structural trusses around perimeter
  const strutGeo = new THREE.CylinderGeometry(0.28, 0.34, 14.3, 8);
  const strutMat = new THREE.MeshStandardMaterial({ color: 0xd8dcd6, roughness: 0.38, metalness: 0.62 });
  const strutCount = 20;
  const struts = new THREE.InstancedMesh(strutGeo, strutMat, strutCount);
  for (let i = 0; i < strutCount; i++) {
    const a = (i / strutCount) * Math.PI * 2;
    dummy.position.set(
      Math.cos(a) * (PITCH_CONSTANTS.STADIUM_RADIUS + 6.8),
      7.15,
      Math.sin(a) * (PITCH_CONSTANTS.STADIUM_RADIUS + 6.8),
    );
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    struts.setMatrixAt(i, dummy.matrix);
  }
  struts.instanceMatrix.needsUpdate = true;
  group.add(struts);

  // Dense Instanced spectator crowd across all 5 stadium tiers
  const crowdCount = 980;
  const crowdGeo = new THREE.BoxGeometry(0.72, 1.08, 0.52);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.0 });
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdCount);
  const crowdBasePositions = new Float32Array(crowdCount * 3);
  const crowdPhases = new Float32Array(crowdCount);
  const palette = [0x0d5be1, 0x00a8ff, 0xf5f8fc, 0xffd026, 0xe01f2d, 0x0e7c47, 0x1e3f7a, 0xff6b2b, 0x62b6ff];
  const tmpColor = new THREE.Color();

  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < crowdCount; i++) {
    const tier = i % 5;
    const angle = (i / crowdCount) * Math.PI * 2 * 5 + (rand() - 0.5) * 0.04;
    const r = PITCH_CONSTANTS.BOUNDARY_RADIUS + 6.4 + tier * 3.2 + (rand() - 0.5) * 1.1;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const y = 1.62 + tier * 1.95;

    crowdBasePositions[i * 3] = x;
    crowdBasePositions[i * 3 + 1] = y;
    crowdBasePositions[i * 3 + 2] = z;
    crowdPhases[i] = rand() * Math.PI * 2;

    dummy.position.set(x, y, z);
    dummy.rotation.set(0, -angle + Math.PI / 2, 0);
    const sc = 0.88 + rand() * 0.24;
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    crowdMesh.setMatrixAt(i, dummy.matrix);

    tmpColor.setHex(palette[Math.floor(rand() * palette.length)]);
    crowdMesh.setColorAt(i, tmpColor);
  }
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  crowdMesh.frustumCulled = false;
  group.add(crowdMesh);

  // Iconic White Sightscreens behind bowler & striker stumps
  const sightMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f0, roughness: 0.72, metalness: 0.04 });
  const sightFrameMat = new THREE.MeshStandardMaterial({ color: 0x1b2d24, roughness: 0.5, metalness: 0.4 });
  for (const dir of [-1, 1]) {
    const sg = new THREE.Group();
    sg.position.set(0, 0, dir * (PITCH_CONSTANTS.BOUNDARY_RADIUS + 1.8));
    const board = new THREE.Mesh(new THREE.BoxGeometry(11.5, 4.4, 0.35), sightMat);
    board.position.y = 2.5;
    sg.add(board);
    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.8, 0.45), sightFrameMat);
    postL.position.set(-5.8, 2.4, 0);
    const postR = postL.clone();
    postR.position.x = 5.8;
    sg.add(postL, postR);
    group.add(sg);
  }

  // 4 Towering Stadium Floodlight Pylons positioned clearly in skyline
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xcbd2cd, roughness: 0.36, metalness: 0.65 });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: 0xffe8ae,
    emissiveIntensity: 1.65,
    roughness: 0.18,
    metalness: 0.08,
  });
  const towerAngles = [Math.PI * 0.22, Math.PI * 0.78, -Math.PI * 0.22, -Math.PI * 0.78];
  for (const a of towerAngles) {
    const tg = new THREE.Group();
    const r = PITCH_CONSTANTS.STADIUM_RADIUS + 7.5;
    tg.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    tg.lookAt(0, 12, 0);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.2, 29, 10), towerMat);
    pole.position.y = 14.5;
    tg.add(pole);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(11.2, 4.6, 0.85), towerMat);
    frame.position.set(0, 29.5, 0.35);
    frame.rotation.x = 0.24;
    tg.add(frame);

    const bank = new THREE.Mesh(new THREE.BoxGeometry(10.2, 3.8, 0.28), lampHeadMat);
    bank.position.set(0, 29.5, 0.9);
    bank.rotation.x = 0.24;
    tg.add(bank);

    group.add(tg);
  }

  // Iconic Stadium Scoreboard Monolith (angled facing striker view)
  const scoreboard = createScoreboardTexture(maxAnisotropy);
  const sbGroup = new THREE.Group();
  sbGroup.position.set(36, 0, -61);
  sbGroup.lookAt(0, 5, 10);

  const sbStandL = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9, 0.8), sightFrameMat);
  sbStandL.position.set(-5.8, 4.5, 0);
  const sbStandR = sbStandL.clone();
  sbStandR.position.x = 5.8;
  sbGroup.add(sbStandL, sbStandR);

  const sbFrame = new THREE.Mesh(new THREE.BoxGeometry(14.6, 7.6, 0.85), sightFrameMat);
  sbFrame.position.y = 11.2;
  sbGroup.add(sbFrame);

  const sbFace = new THREE.Mesh(
    new THREE.PlaneGeometry(13.6, 6.8),
    new THREE.MeshBasicMaterial({ map: scoreboard.texture }),
  );
  sbFace.position.set(0, 11.2, 0.45);
  sbGroup.add(sbFace);

  group.add(sbGroup);

  const animDummy = new THREE.Object3D();
  const updateCrowdCheer = (time: number, cheerAmount: number) => {
    const hopAmp = 0.08 + cheerAmount * 0.45;
    const freq = 3.2 + cheerAmount * 8.5;
    for (let i = 0; i < crowdCount; i++) {
      const bx = crowdBasePositions[i * 3];
      const by = crowdBasePositions[i * 3 + 1];
      const bz = crowdBasePositions[i * 3 + 2];
      const hop = Math.abs(Math.sin(time * freq + crowdPhases[i])) * hopAmp;
      const angle = Math.atan2(bz, bx);
      animDummy.position.set(bx, by + hop, bz);
      animDummy.rotation.set(0, -angle + Math.PI / 2, 0);
      animDummy.scale.set(1, 1, 1);
      animDummy.updateMatrix();
      crowdMesh.setMatrixAt(i, animDummy.matrix);
    }
    crowdMesh.instanceMatrix.needsUpdate = true;
  };

  const updateMatchupBoards = (label: string) => {
    const nextTex = createPerimeterBoardTexture(maxAnisotropy, label);
    boardTex.dispose();
    boardTex = nextTex;
    boardMat.map = boardTex;
    boardMat.needsUpdate = true;
  };

  return {
    group,
    crowdMesh,
    crowdBasePositions,
    crowdPhases,
    scoreboard,
    updateCrowdCheer,
    updateMatchupBoards,
  };
}
