import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Group, Object3D, Vector3 } from 'three';
import type { CricketerRig } from '../scene/models';
import { poseBatter } from '../scene/motion';
import { SHOTS } from './tactics';

// Geometry-free joint hierarchy with the dimensions of the game's rig.
function skeleton() {
  function joint(parent:Object3D,x=0,y=0) {
    const g=new Group();
    g.position.set(x,y,0);
    parent.add(g);
    return g;
  }
  const root=new Group(),body=joint(root),spine=new Bone();
  spine.position.y=.89;
  body.add(spine);
  const leftArmPivot=joint(spine,-.231,.535),rightArmPivot=joint(spine,.231,.535);
  const leftLegPivot=joint(body,-.12,.89),rightLegPivot=joint(body,.12,.89);
  const leftKneePivot=joint(leftLegPivot,0,-.45),rightKneePivot=joint(rightLegPivot,0,-.45);
  return {
    root,body,spine,batPivot:joint(body),headPivot:joint(spine,0,.65),
    leftArmPivot,rightArmPivot,leftLegPivot,rightLegPivot,leftKneePivot,rightKneePivot,
    leftElbowPivot:joint(leftArmPivot,0,-.25),rightElbowPivot:joint(rightArmPivot,0,-.25),
    leftAnkle:joint(leftKneePivot,0,-.396),rightAnkle:joint(rightKneePivot,0,-.396),
  } as CricketerRig;
}

test('both gloves stay on the handle and the blade clears the turf throughout the stroke',()=>{
  const r=skeleton();
  const world=(node:Object3D,y:number)=>node.localToWorld(new Vector3(0,y,0));
  const bat=r.batPivot!;
  for(const s of SHOTS) {
    for(const x of [-.7,0,.7]) for(const height of [s.low,(s.high+s.low)/2,s.high]) {
      const ball={x,y:Math.max(.045,height),z:8.65};
      for(let frame=-24;frame<60;frame+=3){
        poseBatter(r,.3,frame/100,ball,s.angle,s.loft,s.footwork==='front',0,false,s.id);
        assert.ok(world(bat,-.84).y>=.034,s.name);
        assert.ok(world(bat,-.05).distanceTo(world(r.leftElbowPivot,-.27))<.01,s.name);
        assert.ok(world(bat,-.164).distanceTo(world(r.rightElbowPivot,-.27))<.01,s.name);
      }
    }
  }
});
