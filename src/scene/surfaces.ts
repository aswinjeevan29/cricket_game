import * as THREE from 'three';

// Keep the full-size mowing, footmark and crease maps. Sample the ground
// scans in metres so close-up shots retain fibre and soil detail.
export function groundScans(anisotropy:number) {
  const loader = new THREE.TextureLoader();
  const scan = (name:string, color:boolean) => {
    const tex = loader.load('/materials/'+name+'.jpg',source=>{
      for(const normal of normals.values()) if(normal.source===source.source) normal.needsUpdate=true;
    });
    tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
    tex.anisotropy=Math.min(8,anisotropy);
    if(color) tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  };
  const dirt=scan('brown_mud_dry_diff_1k',true);
  const turf=scan('grass_ground_diff_2k',true);
  const dirtN=scan('brown_mud_dry_nor_gl_1k',false);
  const turfN=scan('grass_ground_nor_gl_1k',false);
  const normals = new Map<string,THREE.Texture>();
  return (material:THREE.MeshStandardMaterial, soil:boolean, width:number, length:number) => {
    const color=soil?dirt:turf;
    const key=[soil,width,length].join('/');
    const tile=soil?2.45:3.35;
    let normal=normals.get(key);
    if(!normal) {
      normal=new THREE.Texture();
      normal.source=(soil?dirtN:turfN).source;
      normal.wrapS=normal.wrapT=THREE.RepeatWrapping;
      normal.anisotropy=Math.min(8,anisotropy);
      if(normal.image) normal.needsUpdate=true;
      normal.repeat.set(width/tile,length/tile);
      normals.set(key,normal);
    }
    material.normalMap=normal;
    material.normalScale.setScalar(soil?.23:.42);
    material.onBeforeCompile=shader=>{
      shader.uniforms.detailMap={value:color};
      shader.fragmentShader='uniform sampler2D detailMap;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        vec3 detail=texture2D(detailMap,vNormalMapUv).rgb;
        float luma=dot(detail,vec3(.25,.64,.11));
        float variation = clamp((luma-${soil?'.21':'.09'})*${soil?'2.1':'3.8'},-.46,.55);
        float chalk = smoothstep(.52,.87,diffuseColor.b);
        diffuseColor.rgb *= 1.+variation*(1.-chalk);
      `);
    };
    material.customProgramCacheKey=()=>soil?'stripScan':'turfScan';
    material.addEventListener('dispose',()=>color.dispose());
  };
}
