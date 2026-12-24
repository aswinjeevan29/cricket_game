import { buildSupporters } from './supporters';
import { buildGallery } from './crowd';
import { groundScans } from './surfaces';
import * as THREE from 'three';
import { PITCH_CONSTANTS } from '../game/types';
import {
  createOutfieldTexture,
  createPerimeterBoardTexture,
  createPitchTexture,
  createScoreboardTexture,
  createSkyDomeTexture, lampTexture,
} from './textures';

export interface StadiumRig {
  group: THREE.Group;
  supporters: ReturnType<typeof buildSupporters>;
  announce: (label:string)=>void;
  scoreboard: ReturnType<typeof createScoreboardTexture>;
  updateCrowdCheer: (time: number, cheerAmount: number) => void;
  updateMatchupBoards: (label: string) => void;
}

export function buildCricketStadium(maxAnisotropy: number): StadiumRig {
  const group = new THREE.Group();

  // Golden-hour sky dome
  const skyTex = createSkyDomeTexture();
  const skyGeo = new THREE.SphereGeometry(260, 28, 18);
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, toneMapped: false });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  group.add(sky);
  const scan=groundScans(maxAnisotropy);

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
  scan(outfieldMat,false,156,156);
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
  scan(pitchMat,true,3.05,23.6);
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(PITCH_CONSTANTS.WIDTH, 23.6), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0.022;
  pitch.receiveShadow = true;
  group.add(pitch);
  const square = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 24.2),
    new THREE.MeshStandardMaterial({color:0x829f50,roughness:0.96,map:outfieldTex.bumpMap}));
  scan(square.material,false,14.5,24.2);
  square.rotation.x = -Math.PI / 2;
  square.position.y = 0.003;
  square.receiveShadow = true;
  group.add(square);
  for (const side of [-1,1]) {
    const worn = new THREE.Mesh(new THREE.PlaneGeometry(2.85,23.6),new THREE.MeshStandardMaterial({
      color:0xa29864,roughness:1,map:pitchTex.bumpMap,bumpMap:pitchTex.bumpMap,bumpScale:0.018
    }));
    scan(worn.material,false,2.85,23.6);
    worn.rotation.x = -Math.PI/2;
    worn.position.set(3.12 * side,0.005,0);
    worn.receiveShadow = true;
    group.add(worn);
  }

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
  const ropeGeo = new THREE.TorusGeometry(PITCH_CONSTANTS.BOUNDARY_RADIUS, 0.085, 10, 128);
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf4efe0, roughness: 0.52, metalness: 0.02 });
  const rope = new THREE.Mesh(ropeGeo, ropeMat);
  rope.rotation.x = Math.PI / 2;
  rope.position.y = 0.081;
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
  boardMat.addEventListener("dispose",()=>boardTex.dispose());

  // Multi-tier stadium concrete bowl seating (daylight sunlit slate + deep navy risers)
  const tierMatLower = new THREE.MeshStandardMaterial({ color: 0x455868, roughness: 0.82, metalness: 0.04 });
  const tierMatUpper = new THREE.MeshStandardMaterial({ color: 0x334454, roughness: 0.84, metalness: 0.04 });

  const crowdWall = new THREE.MeshBasicMaterial({side:THREE.BackSide, color:0x152237});
  for (let row=0;row<20;row++) {
    const radius=68.8+row*.8;
    const y=1.05+row*.4875;
    const tread=new THREE.Mesh(new THREE.RingGeometry(radius,radius+.8,144), row%2?tierMatLower:tierMatUpper);
    tread.rotation.x=-Math.PI/2;
    tread.position.y=y;
    const h=row===0?1.06:.49;
    const riser=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,h,144,1,true),crowdWall);
    riser.position.y=y-h/2;
    group.add(tread,riser);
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

  const crowd = buildGallery(group);
  const supporters = buildSupporters(group);
  let announced = '';
  let graphic:THREE.CanvasTexture|undefined;
  const announce = (label:string) => {
    if(announced===label) return;
    announced=label;
    graphic?.dispose();
    graphic=label?createPerimeterBoardTexture(maxAnisotropy,label,true):undefined;
    boardMat.map=graphic ?? boardTex;
    boardMat.emissiveMap=graphic ?? null;
    boardMat.emissive.setHex(graphic?0xffffff:0x062038);
    boardMat.needsUpdate=true;
  };
  const updateCrowdCheer = (time:number,amount:number)=>{
    crowd(time,amount);
    supporters.update(time,amount);
    if(graphic) graphic.offset.x=1+(time*.18)%1;
  };

  // Iconic White Sightscreens behind bowler & striker stumps
  const sightMat = new THREE.MeshStandardMaterial({ color: 0x10202d, roughness: 0.72, metalness: 0.04 });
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
  // Cantilevered roof with a continuous fascia and radial steel braces.
  const steel = new THREE.MeshStandardMaterial({ color: 0x425368, metalness:0.54, roughness:0.48, side:THREE.DoubleSide });
  const fascia = new THREE.Mesh(new THREE.CylinderGeometry(75.6,75.6,0.94,128,1,true),steel);
  fascia.position.y = 14.2;
  group.add(fascia);
  const braces = new THREE.InstancedMesh(new THREE.BoxGeometry(0.23,0.34,11), steel, 96);
  for (let i=0;i<96;i++) {
    const a=i/96*Math.PI*2;
    dummy.position.set(80.8*Math.sin(a),13.36,80.8*Math.cos(a));
    dummy.rotation.set(0.095,a,0,'YXZ');
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    braces.setMatrixAt(i,dummy.matrix);
  }
  group.add(braces);
  const fasciaLED = new THREE.Mesh(new THREE.CylinderGeometry(75.42,75.42,0.16,128,1,true),
    new THREE.MeshBasicMaterial({side:THREE.BackSide, color:0x88eafa}));
  fasciaLED.position.y = 13.93;
  group.add(fasciaLED);
  const windows = new THREE.InstancedMesh(new THREE.BoxGeometry(3.1,1.05,0.12),
    new THREE.MeshStandardMaterial({color:0x162b42,metalness:0.52,roughness:0.21}),148);
  for (let i=0;i<148;i++) {
    const a=i/148*Math.PI*2;
    dummy.position.set(84.3*Math.sin(a),10.7,84.3*Math.cos(a));
    dummy.rotation.set(0,a,0);
    dummy.updateMatrix();
    windows.setMatrixAt(i,dummy.matrix);
    windows.setColorAt(i,new THREE.Color(i%5 ? 0x86abcf : 0xffdba8));
  }
  group.add(windows);
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xcbd2cd, roughness: 0.36, metalness: 0.65 });
  const lampHeadMat = new THREE.MeshBasicMaterial({map:lampTexture(false),toneMapped:false});
  const haze = new THREE.SpriteMaterial({map:lampTexture(true), blending:THREE.AdditiveBlending, depthWrite:false, transparent:true});
  const towerAngles = [Math.PI * 0.22, Math.PI * 0.78, -Math.PI * 0.22, -Math.PI * 0.78];
  for (const a of towerAngles) {
    const tg = new THREE.Group();
    const r = PITCH_CONSTANTS.STADIUM_RADIUS + 7.5;
    tg.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    tg.lookAt(0, 0, 0);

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
    const glow = new THREE.Sprite(haze);
    glow.scale.set(32,24,1);
    glow.position.set(0,29.5,2.1);
    tg.add(glow);

    group.add(tg);
  }

  // Iconic Stadium Scoreboard Monolith (angled facing striker view)
  const scoreboard = createScoreboardTexture(maxAnisotropy);
  const sbGroup = new THREE.Group();
  sbGroup.position.set(48, 0, -51);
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

  const updateMatchupBoards = (label: string) => {
    const nextTex = createPerimeterBoardTexture(maxAnisotropy, label);
    boardTex.dispose();
    boardTex = nextTex;
    boardMat.map = graphic ?? boardTex;
    boardMat.needsUpdate = true;
  };

  return {
    group,
    supporters,announce,
    scoreboard,
    updateCrowdCheer,
    updateMatchupBoards,
  };
}
