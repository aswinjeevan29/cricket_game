import {lookupShot} from '../game/tactics';
import { AnimationClip, AnimationMixer, NumberKeyframeTrack, LoopOnce, Group, MathUtils, Quaternion, Vector3 } from 'three';
import type { CricketerRig } from './models';
import type { Vec3 } from '../game/types';

const down = new Vector3(0, -1, 0);
const axis = new Vector3();
const bend = new Vector3();
const elbow = new Vector3();
const inverse = new Quaternion();
const hand = new Vector3();
const blade = new Vector3();
const target = new Vector3();
const { clamp, smoothstep, lerp } = MathUtils;

// Analytic two-link arm in shoulder space. The pole keeps the leading
// elbow clear of the ribcage even as the hands cross the chest.
function reach(shoulder: Group, forearm: Group, end: Vector3, side: number) {
  axis.subVectors(end, shoulder.position);
  const distance = clamp(axis.length(), 0.025, 0.519);
  axis.normalize();
  bend.set(side, -0.7, -0.8);
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  const along = (distance ** 2 + 0.25 ** 2 - 0.27 ** 2) / (2 * distance);
  elbow.copy(axis).multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, 0.25 ** 2 - along ** 2)));
  shoulder.quaternion.setFromUnitVectors(down, elbow.normalize());
  elbow.multiplyScalar(0.25).add(shoulder.position);
  axis.subVectors(end, elbow).normalize().applyQuaternion(inverse.copy(shoulder.quaternion).invert());
  forearm.quaternion.setFromUnitVectors(down, axis);
}

// Two-link leg solve with a fixed ankle target. The hip follows the
// transfer of weight, while the supporting shoe stays down on the strip.
const foot = new Vector3();
const knee = new Vector3();
const up = new Vector3(0,1,0);
const face = new Vector3();
const desired = new Quaternion();
const savedArm=new Quaternion(), savedElbow=new Quaternion();
const wrist = new Vector3();
const shoulder = new Vector3();
const delta = new Vector3();
const gripCorrection = new Vector3();
const ballTarget = new Vector3();
function plant(hip:Group,shin:Group,shoe:Group,side:number,drop:number,dx:number,dz:number,roll:number) {
  const thigh=.45, calf=.396;
  foot.set(side*.22+dx,.066+drop+Math.sin(roll)*.18,dz).sub(hip.position);
  const length=clamp(foot.length(),.07,thigh+calf-.0001);
  axis.copy(foot).normalize();
  bend.set(side*.36,0,1);
  bend.addScaledVector(axis,-bend.dot(axis)).normalize();
  const along=(length*length+thigh*thigh-calf*calf)/(2*length);
  knee.copy(axis).multiplyScalar(along).addScaledVector(bend,Math.sqrt(Math.max(0,thigh*thigh-along*along)));
  hip.quaternion.setFromUnitVectors(down, bend.copy(knee).normalize());
  axis.multiplyScalar(length).sub(knee).normalize().applyQuaternion(inverse.copy(hip.quaternion).invert());
  shin.quaternion.setFromUnitVectors(down,axis);
  shoe.quaternion.multiplyQuaternions(hip.quaternion,shin.quaternion).invert();
  shoe.rotateY(side*.23);
  shoe.rotateX(roll);
}

export function poseBatter(r: CricketerRig, time: number, phase: number, contact: Vec3, aim: number,
                           loft: boolean, front: boolean, shuffle: number, portrait: boolean, shotId?: string) {
  if (!r.batPivot) return;
  const shot=lookupShot(shotId);
  const form=shot?.form ?? (Math.abs(aim)>64 ? (aim<0?'pull':'cut') : 'drive');
  const across=form==='sweep'||form==='reverse';
  const high=form==='cut'||form==='pull';
  const block=form==='block', leave=form==='leave', scoop=form==='scoop';
  const load = smoothstep(phase, -0.19, -0.075);
  const through = smoothstep(phase, 0, block?.09:.185);
  const release = 1 - smoothstep(phase, 0.29, 0.58);
  const drive = load * release;
  const follow = through * release;
  const impact = leave ? 0 : smoothstep(phase, -.095, 0) * (1-through);
  const breath = Math.sin(time * 2.4);
  const yaw=1.97;
  const stride = drive * (leave?-.09:front ? .16 : -.085);
  const shift = drive * (leave?-.16:clamp((contact.x - shuffle)*.61,-.36,.36));
  r.root.position.set(-.35+shuffle+shift,0,9.05-stride);
  r.root.rotation.y = yaw;
  r.body.rotation.set(0,0,0);
  const low=Math.max(0,.4-contact.y);
  const crouch=portrait?.013:.063+drive*(leave?.015:across?.285:scoop?.2:front?.098+.19*low:.045);
  r.body.position.y=-crouch;
  const rotation=block?.16:scoop?.32:form==='reverse'?-.76:high||across?1.23:.78;
  r.spine.rotation.set(portrait?.03:.18+drive*(across?.37:leave?-.24:.135)+breath*.012,
    portrait?.15:.22-.28*drive+follow*(rotation-aim*.003),-drive*(across?.17:.044));
  r.headPivot.rotation.set(-r.spine.rotation.x+.05+breath*.012+impact*.22,
    clamp(.94-r.spine.rotation.y-follow*aim*.009,-1.2,1.2),0);
  const offsetX=shift*Math.cos(yaw)+stride*Math.sin(yaw);
  const offsetZ=shift*Math.sin(yaw)-stride*Math.cos(yaw);
  const step = front ? 1 : -1;
  for(const side of [-1,1]) {
    const lead = side===step;
    const dx = lead ? offsetX*.63 + side*drive*.075 : -offsetX*.72;
    const dz = lead ? offsetZ*.68 : -offsetZ*.68;
    const roll = lead ? .07*drive : (across?.89:.29)*follow;
    plant(side<0?r.leftLegPivot:r.rightLegPivot,side<0?r.leftKneePivot:r.rightKneePivot,
      side<0?r.leftAnkle:r.rightAnkle,side,crouch,dx,dz,roll);
  }
  const bat = r.batPivot;
  // Set the handle and blade first. Both glove positions are then solved
  // from the same handle transform instead of swinging separate arms.
  bat.position.set(-.036,1.095+breath*.009,.379);
  blade.set(-.54+breath*.06,-.78, .125);
  if (portrait) {
    bat.position.set(.02,1.29+breath*.009,.36);
    blade.set(-.55+breath*.035,.84,-.28);
  } else {
    const lift=leave?1.06:high?.74:across?.11:.31;
    blade.lerp(target.set(-.92,lift,.18),drive);
    bat.position.lerp(target.set(-.074,leave?1.48:high?1.36:1.21,.34),drive);
    const finishY=block?-.93:scoop?.75:across?(loft?.45:.08):loft?1.18:.63;
    if(!leave) {
      blade.lerp(target.set(block?.12:.71,finishY,block?.1:-.09-aim/110),follow);
      bat.position.lerp(target.set(block?.09:.29,block?1.04:across?1.21:loft?1.62:1.45,.32),follow);
    }
    if(impact>0) {
      target.set(contact.x,contact.y,contact.z).sub(r.root.position)
        .applyAxisAngle(up,-yaw).sub(r.body.position);
      ballTarget.copy(target);
      // Put the centre of percussion on the incoming ball. The toe reaches
      // a yorker and a horizontal bat meets the pull at shoulder height.
      wrist.set(.025,clamp(target.y+.65,1.01,1.47),.345);
      if(across||high||scoop) {
        wrist.x = form==='reverse'||form==='cut' ? -.22 : .19;
        wrist.y = clamp(target.y+(high?.115:.4),.88,1.55);
        wrist.z = .19;
      }
      axis.subVectors(target,wrist);
      const along=clamp(axis.length(),across?.62:.5,.818);
      axis.normalize();
      wrist.copy(target).addScaledVector(axis,-along);
      bat.position.lerp(wrist,impact);
      blade.lerp(axis,impact);
    }
  }
  // Each hand has a spherical reach envelope centred on its shoulder.
  // Project the rigid handle into their intersection, preserving the
  // distance between gloves. Keep the toe on or above the rolled strip.
  blade.normalize();
  const floor=.035+crouch;
  for(let pass=0;pass<6;pass++) {
    for(const side of [-1,1]) {
      shoulder.copy(side<0?r.leftArmPivot.position:r.rightArmPivot.position)
        .applyQuaternion(r.spine.quaternion).add(r.spine.position);
      delta.copy(bat.position).addScaledVector(blade,side<0?.05:.164).sub(shoulder);
      const distance=delta.length();
      if(distance>.516) bat.position.addScaledVector(delta,(.516-distance)/distance);
    }
    bat.position.y=Math.max(bat.position.y,floor-.84*blade.y);
    if(impact>.92){
      gripCorrection.subVectors(ballTarget,bat.position).normalize();
      blade.lerp(gripCorrection,smoothstep(impact,.92,1)).normalize();
    }
  }
  bat.position.y=Math.max(bat.position.y,floor-.84*blade.y);
  bat.quaternion.setFromUnitVectors(down,blade);
  bat.rotateY(portrait?.64:-.93-aim*.009);
  if(impact>0){
    const az=aim*Math.PI/360;
    face.set(Math.sin(az),loft?.36:.05,-Math.cos(az)).applyAxisAngle(up,-yaw);
    face.applyQuaternion(inverse.copy(bat.quaternion).invert());
    desired.copy(bat.quaternion).multiply(inverse.setFromAxisAngle(up,Math.atan2(face.x,face.z)));
    bat.quaternion.slerp(desired,impact);
  }
  inverse.copy(r.spine.quaternion).invert();
  hand.copy(bat.position).addScaledVector(blade, 0.05).sub(r.spine.position).applyQuaternion(inverse);
  reach(r.leftArmPivot, r.leftElbowPivot, hand, -1);
  hand.copy(bat.position).addScaledVector(blade, 0.164).sub(r.spine.position).applyQuaternion(inverse.copy(r.spine.quaternion).invert());
  reach(r.rightArmPivot, r.rightElbowPivot, hand, 1);
}

// A non-looping right-arm delivery clip. Sampling the clip on the same
// clock as the ball keeps the gather and plant independent of frame rate.
export function bowlingClip(rig: CricketerRig) {
  const times = [0, .11, .25, .39, .53, .67, .77, .86, .96, 1.05];
  function track(node: Group, name: string, values: number[]) {
    node.name = name;
    return new NumberKeyframeTrack(name + '.rotation[x]', times, values);
  }
  const delivery = new AnimationClip('Right arm over', 1.05, [
    track(rig.leftLegPivot, 'LeftHip', [0,.56,0,-.78,.48,-.25,-1.04,-.82,-.32,-.12]),
    track(rig.rightLegPivot, 'RightHip', [0,-.74,.5,-.12,-.71,.57,.23,-.15,.4,.58]),
    track(rig.leftKneePivot, 'LeftKnee', [0,.81,.37,.26,.94,.66,.82,.71,.44,.21]),
    track(rig.rightKneePivot, 'RightKnee', [0,.31,.94,.57,.31,.77,.33,.24,.74,1.04]),
    track(rig.leftArmPivot, 'LeftShoulder', [0,-.74,.42,-.69,-.83,-1.42,-2.08,-2.68,-1.21,-.16]),
    track(rig.rightArmPivot, 'RightShoulder', [0,.43,-.79,.41,-.62,-.86,-.58,.31,1.65,3.13]),
    track(rig.rightElbowPivot, 'RightElbow', [-.32,-1.12,-1.03,-1.04,-1.18,-1.43,-1.1,-.52,-.02,0]),
    track(rig.leftElbowPivot, 'LeftElbow', [-.38,-1.24,-1.06,-1.2,-.88,-.44,-.33,-.12,-.5,-.87]),
  ]);
  const mixer = new AnimationMixer(rig.root);
  const action = mixer.clipAction(delivery).setLoop(LoopOnce,1);
  action.clampWhenFinished = true;
  return {
    play() { action.reset().play(); },
    sample(t: number) { mixer.setTime(Math.min(delivery.duration,t)); },
    reset() { action.stop(); },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(rig.root); },
  };
}

// A common clock keeps the pair on opposite sides of the pitch as they
// run through the crease. Slow the last step before a turn.
export function runBetweenWickets(r: CricketerRig, striker: boolean, elapsed: number, runs: number) {
  const progress = clamp(elapsed / 3.05, 0, runs);
  const leg = Math.min(Math.floor(progress), runs - 1);
  const p = progress - leg;
  const direction = striker !== Boolean(leg % 2) ? -1 : 1;
  const startZ = -direction * 9.05;
  const travel = p - Math.sin(p * 2 * Math.PI) * 0.054;
  const cycle = progress * Math.PI * 11;
  const blend = smoothstep(elapsed,0,0.23);
  const speed = Math.min(1, Math.sin(p * Math.PI) * 4);
  const stride = Math.sin(cycle) * speed;
  const turnaround = smoothstep(p,0.92,1) * (leg < runs-1 ? Math.PI : 0);
  r.root.position.x = lerp(r.root.position.x, striker ? 0.95 : -1.05,blend);
  r.root.position.z = lerp(r.root.position.z,startZ * (1 - 2 * travel),blend);
  r.root.rotation.y = lerp(r.root.rotation.y,(striker ? Math.PI : 0) + leg * Math.PI + turnaround,blend);
  r.body.position.y = Math.abs(stride) * 0.065;
  r.spine.rotation.set(0.17 * speed, stride * 0.22,0);
  r.headPivot.rotation.set(-0.15,0,0);
  r.leftLegPivot.rotation.set(-stride * 0.66,0,-0.05);
  r.rightLegPivot.rotation.set(stride * 0.66,0,0.05);
  r.leftKneePivot.rotation.set(Math.max(0,stride)*.9,0,0);
  r.rightKneePivot.rotation.set(Math.max(0,-stride)*.9,0,0);
  r.leftAnkle.rotation.set(0,0,0);
  r.rightAnkle.rotation.set(0,0,0);
  r.leftArmPivot.rotation.set(0.6 * stride,0,-0.13);
  r.rightArmPivot.rotation.set(-0.3 * stride,0,0.24);
  r.leftElbowPivot.rotation.set(-1.03,0,0);
  r.rightElbowPivot.rotation.set(-0.61,0,0);
  if (r.batPivot) {
    r.rightElbowPivot.localToWorld(hand.set(0,-0.27,0));
    r.batPivot.position.copy(r.body.worldToLocal(hand));
    r.batPivot.rotation.set(1.05 + stride * 0.12,0.3,0.31);
  }
}

// The gather is driven by the same predicted interception as scoring.
// A low ball needs hip and knee flexion. High catches use a ballistic jump.
export function gatherBall(r:CricketerRig, point:Vec3, remaining:number) {
  const blend = 1-smoothstep(remaining,0,.33);
  if(!blend) return;
  const peak=clamp(point.y-1.83,0,.54);
  r.root.position.y = Math.max(0,peak-4.905*remaining**2);
  const drop=blend*clamp((1.06-point.y)*.51,0,.53);
  r.body.position.y=-drop;
  r.spine.rotation.x=drop*1.84;
  r.headPivot.rotation.x=-drop*1.42;
  r.leftAnkle.rotation.set(0,0,0);
  r.rightAnkle.rotation.set(0,0,0);
  for(const side of [-1,1]) {
    const arm=side<0?r.leftArmPivot:r.rightArmPivot;
    const forearm=side<0?r.leftElbowPivot:r.rightElbowPivot;
    const hip=side<0?r.leftLegPivot:r.rightLegPivot;
    const shin=side<0?r.leftKneePivot:r.rightKneePivot;
    const ankle=side<0?r.leftAnkle:r.rightAnkle;
    const flex=Math.acos(clamp(1-drop/.846,0,1));
    hip.rotation.set(-flex,0,side*blend*.15);
    shin.rotation.set(2*flex,0,0);
    ankle.rotation.x=-flex;
    savedArm.copy(arm.quaternion);
    savedElbow.copy(forearm.quaternion);
    hand.set(point.x,point.y,point.z);
    r.spine.worldToLocal(hand);
    hand.x+=side*.052;
    reach(arm,forearm,hand,side);
    arm.quaternion.slerp(savedArm,1-blend);
    forearm.quaternion.slerp(savedElbow,1-blend);
  }
}
