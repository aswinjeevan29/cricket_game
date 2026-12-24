import * as THREE from 'three';

// Sections are measured from the ground. Elliptical rings let the fabric
// flare over the hips, taper at the waist and round off around the neck.
const sections = [
  [0.805,0.213,0.148], [0.845,0.221,0.153], [0.896,0.222,0.152],
  [0.932,0.216,0.146], [0.98,0.21,0.144], [1.025,0.218,0.146],
  [1.08,0.201,0.135], [1.17,0.205,0.14], [1.27,0.224,0.157],
  [1.36,0.246,0.162], [1.435,0.263,0.146], [1.472,0.245,0.128],
  [1.508,0.149,0.099], [1.522,0.078,0.078],
];

export function tailoredShirt(body: THREE.Group, spine: THREE.Bone, cloth: THREE.Material,
                             lettering: THREE.Material, accent: THREE.Material) {
  const waist = new THREE.Bone();
  waist.name = 'Waist';
  spine.name = 'Spine';
  body.add(waist);
  body.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([waist, spine]);
  function surface(start: number, span: number, offset: number, material: THREE.Material,
                   count: number, printed = false) {
    const pos: number[] = [], uv: number[] = [], triangles: number[] = [];
    const weights: number[] = [], indices: number[] = [];
    sections.forEach(([y, width, depth], row) => {
      for (let col = 0; col <= count; col++) {
        const u = col / count;
        const a = start + span * u;
        const sin = Math.sin(a);
        const fold = (0.002 + 0.005 * Math.exp(-((y-1.02)**2)/0.018)) * Math.sin(14*a + y*12);
        pos.push((width+offset+fold)*sin, y+0.006*Math.cos(a*4+y*14),
          (depth+offset+fold)*Math.cos(a));
        uv.push(u, printed ? THREE.MathUtils.clamp((y-0.91)/0.56,0,1) : (y-0.805)/0.717);
        const blend = THREE.MathUtils.smoothstep(y,0.85,1.24);
        weights.push(1-blend,blend,0,0);
        indices.push(0,1,0,0);
        if (row && col) {
          const i = row*(count+1)+col;
          triangles.push(i-count-2,i-count-1,i, i-count-2,i,i-1);
        }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setIndex(triangles);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices,4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights,4));
    geo.computeVertexNormals();
    const mesh = new THREE.SkinnedMesh(geo,material);
    mesh.castShadow = !printed;
    mesh.receiveShadow = true;
    mesh.bind(skeleton, body.matrixWorld);
    body.add(mesh);
  }
  surface(0,2*Math.PI,0,cloth,64);
  surface(0.7*Math.PI,0.6*Math.PI,0.004,lettering,32,true);
  for (const side of [-1,1]) {
    surface(Math.PI + side*1.26 - 0.05,0.08,0.002,accent,3);
    surface(Math.PI + side*1.405,0.029,0.002,accent,2);
  }
}

// Small-scale weave and fabric tension lines, shared by the match kit.
export function shirtTexture() {
  const c = document.createElement('canvas');
  c.width=1024;
  c.height=512;
  const ctx=c.getContext('2d')!;
  const pixels=ctx.createImageData(1024,512);
  for(let i=0;i<pixels.data.length;i+=4) {
    const x=(i/4)%1024, y=Math.floor(i/4096);
    const chevron=Math.abs(x-512)*0.29+y;
    const value=223+Math.sin(x*2.1+y*0.1)*6 + (Math.floor(chevron/23)%2)*14 + Math.random()*11;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;
    pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const texture=new THREE.CanvasTexture(c);
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}
