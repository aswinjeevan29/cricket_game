import * as THREE from 'three';
import type { TeamDefinition } from '../game/teams';

// Tension falls off towards the fly edge. Both flags in a section share
// the prevailing wind but respond to a different part of the gust.
export function buildSupporters(group:THREE.Group) {
  const clock={value:0}, cheer={value:0};
  const count=56;
  const cloth=new THREE.PlaneGeometry(2.24,1.31,14,6).translate(1.12,1.72,0);
  const colors=[new THREE.Color(),new THREE.Color()];
  const trims=[new THREE.Color(),new THREE.Color()];
  const fabric=new THREE.ShaderMaterial({
    side:THREE.DoubleSide,
    uniforms:{clock,cheer,a:{value:colors[0]},b:{value:colors[1]},c:{value:trims[0]},d:{value:trims[1]}},
    vertexShader:`
      uniform float clock,cheer;
      varying vec2 v;
      varying float light;
      varying float team;
      void main(){
        float seed=instanceMatrix[3].x*.71+instanceMatrix[3].z;
        float phase=clock*4.2+seed;
        vec3 p=position;
        float wave=phase-uv.x*8.0+uv.y*.77;
        float gust=.29+.14*sin(clock*1.72+seed)+cheer*.21;
        p.z+=uv.x*gust*(sin(wave)+.34*sin(1.95*wave));
        p.y-=uv.x*uv.x*(.26-gust*.38*cos(wave));
        p.x-=uv.x*.18*gust;
        v=uv;
        light=.82+.23*cos(wave)+.07*cos(1.95*wave);
        team=instanceColor.r;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform vec3 a,b,c,d;
      varying vec2 v;
      varying float light;
      varying float team;
      void main(){
        vec3 base=mix(a,b,team);
        vec3 accent=mix(c,d,team);
        float diag=v.x-.28*v.y;
        vec3 rgb=mix(base,accent,step(.52,diag)*step(diag,.69));
        rgb=mix(rgb,vec3(.96),step(.43,diag)*step(diag,.48));
        gl_FragColor=vec4(rgb*light,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const flags=new THREE.InstancedMesh(cloth,fabric,count);
  const poles=new THREE.InstancedMesh(new THREE.CylinderGeometry(.024,.028,2.46,6).translate(0,1.23,0),
    new THREE.MeshStandardMaterial({color:0xe4e4d9}),count);
  const dummy=new THREE.Object3D();
  const side=new THREE.Color();
  for(let i=0;i<count;i++){
    const row=[4,12,16,7,13,2,10][i%7];
    const angle=(i+.44+.17*Math.sin(i*83))/count*Math.PI*2;
    const radius=69+row*.8;
    dummy.position.set(radius*Math.sin(angle),1.73+row*.4875,radius*Math.cos(angle));
    dummy.rotation.set(0,angle,.17*Math.sin(i*81),'YXZ');
    dummy.scale.setScalar(.78+.23*Math.sin(i*137)**2);
    dummy.updateMatrix();
    flags.setMatrixAt(i,dummy.matrix);
    flags.setColorAt(i,side.setRGB(Math.floor(i/4)%2,0,0));
    poles.setMatrixAt(i,dummy.matrix);
  }
  group.add(flags,poles);
  // Tensioned shade panels above the boxes, with alternating steel ribs.
  const ribs=new THREE.InstancedMesh(new THREE.BoxGeometry(.11,.12,11.6),
    new THREE.MeshStandardMaterial({color:0xadb9c9,metalness:.44,roughness:.52}),112);
  for(let i=0;i<112;i++){
    const a=i*Math.PI/56;
    dummy.position.set(80.82*Math.sin(a),13.69,80.82*Math.cos(a));
    dummy.rotation.set(-.065,a,0,'YXZ');
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    ribs.setMatrixAt(i,dummy.matrix);
  }
  group.add(ribs);
  const soffit=new THREE.Mesh(new THREE.CylinderGeometry(86,75.5,.7,112,1,true),
    new THREE.MeshStandardMaterial({side:THREE.DoubleSide,color:0x576584,roughness:.53,metalness:.32}));
  soffit.position.y=13.83;
  group.add(soffit);
  const lamps=new THREE.InstancedMesh(new THREE.BoxGeometry(2.15,.082,.14),
    new THREE.MeshBasicMaterial({color:0xffedcf,toneMapped:false}),112);
  for(let i=0;i<112;i++){
    const a=(i+.5)*Math.PI/56;
    dummy.position.set(75.48*Math.sin(a),13.56,75.48*Math.cos(a));
    dummy.rotation.set(0,a,0);
    dummy.updateMatrix();
    lamps.setMatrixAt(i,dummy.matrix);
  }
  group.add(lamps);
  return {
    update(time:number,volume:number){clock.value=time;cheer.value=volume;},
    select(home:TeamDefinition,away:TeamDefinition){
      colors[0].setHex(home.primaryColor);
      colors[1].setHex(away.primaryColor);
      trims[0].setHex(home.secondaryColor);
      trims[1].setHex(away.secondaryColor);
    },
  };
}
