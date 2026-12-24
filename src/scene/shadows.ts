import * as THREE from 'three';
import type { CricketerRig } from './models';

// Project articulated body segments along the key light. Outside the central
// shadow frustum this also grounds players without a second shadow camera.
export function projectedShadows(scene:THREE.Scene, players:CricketerRig[], map:THREE.Texture) {
  const mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),
    new THREE.MeshBasicMaterial({map, color:0x0c1623,transparent:true,opacity:.37,depthWrite:false,side:THREE.DoubleSide}),
    players.length*13);
  mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  const a=new THREE.Vector3(), b=new THREE.Vector3(), m=new THREE.Matrix4();
  function project(point:THREE.Vector3) {
    point.x+=point.y*38/31;
    point.z+=point.y*26/31;
  }
  function segment(start:THREE.Object3D, end:THREE.Object3D, width:number, endY=0,startY=0) {
    a.set(0,startY,0).applyMatrix4(start.matrixWorld);
    b.set(0,endY,0).applyMatrix4(end.matrixWorld);
    project(a); project(b);
    const x=(a.x+b.x)/2,z=(a.z+b.z)/2;
    const dist=Math.max(.001,Math.hypot(a.x-b.x,a.z-b.z));
    const ux=(a.x-b.x)/dist,uz=(a.z-b.z)/dist;
    const len=dist*1.24+width*.64;
    m.set(ux*len,0-uz*width,0,x, 0,0,1,.026, uz*len,ux*width,0,z, 0,0,0,1);
    mesh.setMatrixAt(mesh.count++,m);
  }
  return (central:boolean) => {
    mesh.count=0;
    for(const p of players) {
      if (!p.root.visible || (central && p.root.position.length()<14)) continue;
      p.root.updateMatrixWorld();
      segment(p.spine,p.headPivot,.69,-.05);
      segment(p.headPivot,p.headPivot,.49,.19,-.03);
      segment(p.leftLegPivot,p.leftKneePivot,.34);
      segment(p.leftKneePivot,p.leftAnkle,.31);
      segment(p.rightLegPivot,p.rightKneePivot,.34);
      segment(p.rightKneePivot,p.rightAnkle,.31);
      segment(p.leftArmPivot,p.leftElbowPivot,.28);
      segment(p.leftElbowPivot,p.leftElbowPivot,.2,-.28);
      segment(p.rightArmPivot,p.rightElbowPivot,.28);
      segment(p.rightElbowPivot,p.rightElbowPivot,.2,-.28);
      if(p.batPivot) segment(p.batPivot,p.batPivot,.19,-.84,-.22);
    }
    mesh.instanceMatrix.needsUpdate=true;
  };
}
