import * as THREE from 'three';

// One indexed spectator, shared by each seating block. Local +Z faces
// the field. Arm vertices pivot around the shoulder in the vertex shader.
function spectator() {
  const positions:number[] = [], traits:number[] = [], indices:number[] = [];
  function part(region:number, arm:number, rings:number[][], sides=5) {
    const base = positions.length/3;
    rings.forEach(([x,y,z,w,d],j) => {
      for(let i=0;i<sides;i++) {
        const angle=i*2*Math.PI/sides;
        positions.push(x+Math.sin(angle)*w,y,z+Math.cos(angle)*d);
        traits.push(region,arm,.7+.27*Math.cos(angle-.55)+j*.045);
        const a=base+j*sides+i, b=base+j*sides+(i+1)%sides;
        if(j) indices.push(a-sides,b-sides,a,b-sides,b,a);
      }
    });
  }
  part(0,0,[[0,.19,0,.19,.14],[0,.64,.04,.245,.155],[0,.72,.04,.106,.08]]);
  part(1,0,[[0,.68,.08,.075,.08],[0,.83,.08,.12,.117],[0,.92,.08,.085,.09]]);
  part(2,0,[[0,.846,.06,.123,.132],[0,.94,.06,.107,.106],[0,.97,.06,0,0]]);
  for(const side of [-1,1]) {
    part(3,0,[[.1*side,-.21,.31,.07,.07],[.1*side,.24,.28,.093,.102],[.1*side,.31,.015,.1,.114]],4);
    part(0,side,[[.24*side,.435,.105,.065,.059],[.19*side,.64,.049,.085,.087]],4);
    part(1,side,[[.16*side,.255,.31,.045,.05],[.24*side,.45,.1,.061,.055]],4);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('traits',new THREE.Float32BufferAttribute(traits,3));
  geo.setIndex(indices);
  return geo;
}

export function buildGallery(group: THREE.Group) {
  const uniforms={clock:{value:0},cheer:{value:0}};
  const mat = new THREE.ShaderMaterial({
    uniforms, side:THREE.DoubleSide,
    vertexShader:`
      attribute vec3 traits;
      uniform float clock,cheer;
      varying vec3 shade;
      void main(){
        float seed = fract(29.273*instanceMatrix[3].x+13.82*instanceMatrix[3].z);
        float phase = seed*42.0;
        float mood = smoothstep(seed*.42,.84,cheer);
        float wave = sin(clock*(4.0+seed*2.0)+phase);
        vec3 p = position;
        if (traits.y!=0.) {
          vec2 arm = p.yz - vec2(.64,.049);
          float a = -.13 + .16*wave - mood*(2.48+wave*.4);
          p.yz=mat2(cos(a),sin(a),-sin(a),cos(a))*arm+vec2(.64,.049);
          p.x+=traits.y*mood*(.09+.06*wave);
        }
        p.y += smoothstep(-.19,.24,position.y)*mood*(.31+.11*wave);
        p.x += max(p.y,0.)*(.025+.04*mood)*sin(phase+clock*1.9);
        vec3 skin=mix(vec3(.25,.10,.065),vec3(.87,.56,.34),fract(seed*17.18));
        vec3 fabric=instanceColor;
        if(traits.x==1.) fabric=skin;
        if(traits.x==2.) fabric=seed>.7?instanceColor:vec3(.023,.018,.018);
        if(traits.x==3.) fabric=vec3(.026,.046,.071);
        shade=fabric * traits.z * (.46+.38*seed) * (1.-.42*smoothstep(5.,9.,instanceMatrix[3].y)) * (.5+.5*smoothstep(.10,.64,p.y)) + vec3(.013,.018,.03);
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec3 shade;
      void main() {
        gl_FragColor=vec4(shade,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const kits = [0x1258af,0x267fe0,0x77baea,0xd8efff,0xf3bc3d,0xebb249,0x195958,0xb33346,0xa4acb7,0x444759,0x5d81b1];
  let seed = 1453;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  const dummy=new THREE.Object3D(), tint=new THREE.Color();
  const geometry=spectator();
  const blocks=28, rows=20, seats=26;
  for(let b=0;b<blocks;b++){
    const people=new THREE.InstancedMesh(geometry,mat,rows*seats);
    let count=0;
    for(let row=0;row<rows;row++) {
      const radius=69.09+row*.8;
      for(let seat=0;seat<seats;seat++) {
        if(random()<.075 || (row>14 && seat>=10 && seat<16 && b%2===0)) continue;
        const a=(b+(seat+1.5+(row%2)*.34+random()*.13)/(seats+2))/blocks*2*Math.PI;
        dummy.position.set(Math.sin(a)*radius,1.24+row*.4875,Math.cos(a)*radius);
        dummy.rotation.set(.05+random()*.15,a+Math.PI+(random()-.5)*.6,0,'YXZ');
        dummy.scale.set(.87+random()*.24,.88+random()*.23,1);
        dummy.updateMatrix();
        people.setMatrixAt(count,dummy.matrix);
        const kit=random()<.32 ? b%3===0?4:1 : Math.floor(random()*kits.length);
        people.setColorAt(count++,tint.setHex(kits[kit]).multiplyScalar(.7+random()*.55));
      }
    }
    people.count=count;
    group.add(people);
  }
  const railMat=new THREE.MeshStandardMaterial({color:0x8595a3,roughness:.48,metalness:.45});
  for(const row of [0,7,14]) {
    const rail=new THREE.Mesh(new THREE.TorusGeometry(68.6+row*.8,.048,5,144),railMat);
    rail.rotation.x=Math.PI/2;
    rail.position.y=1.52+row*.4875;
    group.add(rail);
  }
  return (time:number,amount:number) => { uniforms.clock.value=time; uniforms.cheer.value=amount; };
}
