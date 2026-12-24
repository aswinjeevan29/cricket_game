import * as THREE from 'three';

function applyTextureDefaults(
  tex: THREE.CanvasTexture,
  maxAnisotropy: number,
  isColor = true,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = Math.min(8, maxAnisotropy);
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates lush mowed stadium outfield grass with subtle concentric & striped bands
 * plus fine turf blade noise.
 */
export function createOutfieldTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 2048;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#38632c';
  ctx.fillRect(0, 0, size, size);

  // High-contrast alternating stadium mower stripes matching Dream Cricket broadcast turf
  const stripeCount = 22;
  const sw = size / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(134, 163, 72, 0.23)' : 'rgba(15, 52, 19, 0.11)';
    ctx.fillRect(i * sw, 0, sw, size);
  }

  // Subtle concentric cross-mow pattern around pitch square
  const cx = size / 2;
  const cy = size / 2;
  for (let r = 72; r < size * 0.55; r += 40) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = 20;
    ctx.strokeStyle = 'rgba(220, 255, 165, 0.045)';
    ctx.stroke();
  }

  // Rich organic turf blade grain
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 84000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const light = rand() > 0.48;
    ctx.fillStyle = light ? 'rgba(138, 214, 68, 0.16)' : 'rgba(16, 56, 12, 0.18)';
    ctx.fillRect(x, y, 1, 1);
  }

  // Subtle outer stadium shading near rope edge
  const edgeGrad = ctx.createRadialGradient(cx, cy, size * 0.39, cx, cy, size * 0.5);
  edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(1, 'rgba(12, 40, 14, 0.34)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, size, size);

  // Bump map
  const bc = document.createElement('canvas');
  bc.width = 512;
  bc.height = 512;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 12000; i++) {
    const v = Math.floor(96 + rand() * 64);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(rand() * 512, rand() * 512, 2, 2);
  }

  return {
    map: applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true),
    bumpMap: applyTextureDefaults(new THREE.CanvasTexture(bc), maxAnisotropy, false),
  };
}

/**
 * Generates authentic rolled clay 22-yard cricket pitch with crisp painted creases
 * and realistic bowler footmarks near good length.
 */
export function createPitchTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 768;
  const h = 4096;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Base rolled clay turf color (rich warm terracotta-tan matching Dream Cricket broadcast pitch)
  const baseGrad = ctx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0, '#766545');
  baseGrad.addColorStop(0.1, '#98835f');
  baseGrad.addColorStop(0.5, '#bfa77d');
  baseGrad.addColorStop(0.9, '#98835f');
  baseGrad.addColorStop(1, '#766545');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle dried grass tufts and soil grain
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 58000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const shade = rand();
    if (shade < 0.18) {
      ctx.fillStyle = 'rgba(104, 130, 72, 0.22)'; // slight green tinge
    } else if (shade < 0.6) {
      ctx.fillStyle = 'rgba(155, 130, 92, 0.24)';
    } else {
      ctx.fillStyle = 'rgba(244, 232, 198, 0.24)';
    }
    ctx.fillRect(x, y, 1 + rand() * 2, 1 + rand() * 3);
  }

  // Subtle rough patches at good length / bowler footmarks
  const drawRoughPatch = (px: number, py: number, rx: number, ry: number, alpha: number) => {
    const g = ctx.createRadialGradient(px, py, 2, px, py, Math.max(rx, ry));
    g.addColorStop(0, `rgba(116, 94, 62, ${alpha})`);
    g.addColorStop(1, 'rgba(116, 94, 62, 0)');
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawRoughPatch(w * 0.56, h * 0.22, 42, 110, 0.36);
  drawRoughPatch(w * 0.44, h * 0.78, 42, 110, 0.36);
  drawRoughPatch(w * 0.52, h * 0.65, 38, 90, 0.22);
  drawRoughPatch(w * 0.48, h * 0.35, 38, 90, 0.22);

  // Broken tufts and spike scars at both popping creases.
  for(const end of [-1,1]) {
    for(let j=0;j<62;j++) {
      const px=w*(.31+rand()*.4);
      const py=h*(.5+end*(.34+rand()*.077));
      for(let k=0;k<22;k++) {
        ctx.fillStyle = rand()<.8?'rgba(54,36,20,.19)':'rgba(247,213,154,.28)';
        ctx.beginPath();
        ctx.ellipse(px+rand()*22,py+rand()*29,1+rand()*2,1+rand()*5,rand()-.5,0,2*Math.PI);
        ctx.fill();
      }
    }
  }

  // Subtle hairline cracks
  ctx.strokeStyle = 'rgba(110, 90, 62, 0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 40; i++) {
    let x = 60 + rand() * (w - 120);
    let y = rand() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rand() - 0.5) * 28;
      y += 10 + rand() * 35;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Painted white creases at both ends
  // Total pitch plane length = 23.6m, stumps at +/-10.06m
  const worldToV = (wz: number) => ((wz + 11.8) / 23.6) * h;
  const worldToU = (wx: number) => ((wx + 1.525) / 3.05) * w;

  ctx.strokeStyle = '#f8f8f2';
  ctx.fillStyle = '#f8f8f2';
  ctx.lineWidth = 9;

  for (const dir of [-1, 1]) {
    const bowlingZ = dir * 10.06;
    const poppingZ = dir * (10.06 - 1.22);
    const returnEndZ = dir * (10.06 + 1.22);

    const bowlY = worldToV(bowlingZ);
    const popY = worldToV(poppingZ);
    const retY = worldToV(returnEndZ);

    // Bowling crease
    ctx.beginPath();
    ctx.moveTo(worldToU(-1.32), bowlY);
    ctx.lineTo(worldToU(1.32), bowlY);
    ctx.stroke();

    // Popping crease (extends across full pitch)
    ctx.beginPath();
    ctx.moveTo(worldToU(-1.525), popY);
    ctx.lineTo(worldToU(1.525), popY);
    ctx.stroke();

    // Return creases
    for (const side of [-1.32, 1.32]) {
      ctx.beginPath();
      ctx.moveTo(worldToU(side), popY);
      ctx.lineTo(worldToU(side), retY);
      ctx.stroke();
    }
  }

  // Bump map
  const bc = document.createElement('canvas');
  bc.width = 256;
  bc.height = 1024;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 1024);
  for (let i = 0; i < 6000; i++) {
    const v = Math.floor(90 + rand() * 76);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(rand() * 256, rand() * 1024, 2, 3);
  }

  return {
    map: applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true),
    bumpMap: applyTextureDefaults(new THREE.CanvasTexture(bc), maxAnisotropy, false),
  };
}

/**
 * Generates crimson leather cricket ball texture with authentic raised white stitched seam.
 */
export function createCricketBallTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#6e0d12');
  grad.addColorStop(0.5, '#9f141c');
  grad.addColorStop(1, '#6e0d12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle leather dimple texture
  for (let i = 0; i < 3000; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect((i * 73) % w, (i * 37) % h, 2, 2);
  }

  // Prominent cream seam equator
  ctx.fillStyle = '#5a090d';
  ctx.fillRect(0, h / 2 - 14, w, 28);

  const stitchRows = [h / 2 - 9, h / 2 - 3, h / 2 + 3, h / 2 + 9];
  ctx.strokeStyle = '#f4efe1';
  ctx.lineWidth = 2.5;
  for (const sy of stitchRows) {
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Bump map for seam ridge
  const bc = document.createElement('canvas');
  bc.width = w;
  bc.height = h;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#707070';
  bctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#c8c8c8';
  for (const sy of stitchRows) {
    bctx.fillRect(0, sy - 2, w, 4);
  }

  return {
    map: applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true),
    bumpMap: applyTextureDefaults(new THREE.CanvasTexture(bc), maxAnisotropy, false),
  };
}

/**
 * Generates crisp white limited-overs international cricket ball texture with crimson raised seam.
 */
export function createWhiteCricketBallTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#dcdad2');
  grad.addColorStop(0.5, '#f8f7f2');
  grad.addColorStop(1, '#d8d5cc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle leather grain
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.03)' : 'rgba(255,255,255,0.08)';
    ctx.fillRect((i * 73) % w, (i * 37) % h, 2, 2);
  }

  // Prominent crimson seam band & stitching
  ctx.fillStyle = '#991b1f';
  ctx.fillRect(0, h / 2 - 14, w, 28);

  const stitchRows = [h / 2 - 9, h / 2 - 3, h / 2 + 3, h / 2 + 9];
  ctx.strokeStyle = '#f8f6f0';
  ctx.lineWidth = 2.5;
  for (const sy of stitchRows) {
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const bc = document.createElement('canvas');
  bc.width = w;
  bc.height = h;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#707070';
  bctx.fillRect(0, 0, w, h);
  bctx.fillStyle = '#d0d0d0';
  for (const sy of stitchRows) {
    bctx.fillRect(0, sy - 2, w, 4);
  }

  return {
    map: applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true),
    bumpMap: applyTextureDefaults(new THREE.CanvasTexture(bc), maxAnisotropy, false),
  };
}

/**
 * Generates authentic international jersey back CanvasTexture with player surname,
 * jersey number, collar trim, and team stripe accent.
 */
export function createJerseyBackTexture(
  maxAnisotropy: number,
  primaryCss: string,
  secondaryCss: string,
  backName: string,
  jerseyNumber: number,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 320);

  // Subtle modern athletic chevron/stripe near shoulders and hem only (no boxy frame)
  ctx.fillStyle = secondaryCss;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(28, 12, 200, 10);
  ctx.fillRect(54, 294, 148, 8);
  ctx.globalAlpha = 1;

  // Contrast check for light jerseys (e.g., Australia gold)
  const isLight = primaryCss.toLowerCase().startsWith('#d9a') || primaryCss.toLowerCase().startsWith('#f4c');
  const ink = isLight ? '#0b4d31' : '#f8f9fc';
  const stroke = isLight ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.6)';

  // Player surname
  const cleanName = backName.toUpperCase().slice(0, 12);
  ctx.font = 'bold 38px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 5;
  ctx.strokeStyle = stroke;
  ctx.strokeText(cleanName, 128, 92);
  ctx.fillStyle = ink;
  ctx.fillText(cleanName, 128, 92);

  // Large iconic jersey number
  ctx.font = 'bold 136px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 7;
  ctx.strokeStyle = stroke;
  ctx.strokeText(String(jerseyNumber), 128, 204);
  ctx.fillStyle = ink;
  ctx.fillText(String(jerseyNumber), 128, 204);

  return applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true);
}

/**
 * Generates straight-grained English willow bat texture with realistic handle & brand sticker.
 */
export function createWillowTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eddab0';
  ctx.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 20; i++) {
    const x = 10 + i * 12.2 + Math.sin(i) * 2.5;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(176, 134, 78, 0.28)' : 'rgba(150, 112, 62, 0.16)';
    ctx.fillRect(x, 0, 3, 512);
  }
  ctx.fillStyle = '#122940';
  ctx.fillRect(0, 92, 256, 58);
  ctx.fillStyle = '#e0b34b';
  ctx.fillRect(0, 88, 256, 5);
  ctx.fillRect(0, 149, 256, 5);
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f8f7f2';
  ctx.fillText('CREASE PRO', 128, 130);

  return applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true);
}

/**
 * Generates boundary perimeter LED advertising board strip texture.
 */
export function createPerimeterBoardTexture(maxAnisotropy: number, matchupLabel = 'IND vs AUS', event=false): THREE.CanvasTexture {
  const w = 1024;
  const h = 96;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const eventColor = /WICKET|NO BALL/.test(matchupLabel)?'#cf313e':'#008e87';
  const panels = event ? Array.from({length:4},(_,index)=>({
    bg:index%2===0?eventColor:'#0b2038',accent:'#d6f551',text:matchupLabel
  })) : [
    { bg: '#0a3366', accent: '#f47a20', text: matchupLabel },
    { bg: '#0d2e22', accent: '#ccf82a', text: 'NIGHT SERIES' },
    { bg: '#142e46', accent: '#f5f3ec', text: 'CREASE' },
    { bg: '#13283d', accent: '#e5bf69', text: 'ROYAL OVAL' },
  ];
  const pw = w / panels.length;
  panels.forEach((p, idx) => {
    ctx.fillStyle = p.bg;
    ctx.fillRect(idx * pw, 0, pw, h);
    ctx.fillStyle = p.accent;
    ctx.fillRect(idx * pw, h - 10, pw, 10);
    ctx.font = event ? '900 49px sans-serif':'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8f7f2';
    ctx.fillText(p.text, idx * pw + pw / 2, h / 2 - 2,pw-20);
  });

  const tex = applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true, -22, 1);
  tex.offset.x = 1;
  return tex;
}

/**
 * Generates soft radial contact shadow disc texture for grounding actors/props.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(6, 16, 8, 0.58)');
  grad.addColorStop(0.55, 'rgba(6, 16, 8, 0.25)');
  grad.addColorStop(1, 'rgba(6, 16, 8, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dynamic stadium scoreboard CanvasTexture displaying real teams, score, overs, and live players.
 */
export function createScoreboardTexture(maxAnisotropy: number) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const tex = applyTextureDefaults(new THREE.CanvasTexture(c), maxAnisotropy, true);

  const update = (
    teamCode: string,
    vsCode: string,
    runs: number,
    wickets: number,
    overs: string,
    target: number | null,
    strikerLabel = '',
    bowlerLabel = '',
  ) => {
    ctx.fillStyle = '#061426';
    ctx.fillRect(0, 0, 512, 256);

    // Electric cyan diagonal accent header
    ctx.fillStyle = '#009fe8';
    ctx.fillRect(0, 0, 512, 54);

    ctx.strokeStyle = '#00b4ff';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 244);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${teamCode.toUpperCase()}  vs  ${vsCode.toUpperCase()}`, 256, 38);

    ctx.fillStyle = '#f8f9fc';
    ctx.font = 'bold 92px monospace';
    ctx.fillText(`${runs}/${wickets}`, 256, 144);

    ctx.fillStyle = '#38d3ff';
    ctx.font = 'bold 26px monospace';
    const sub = target !== null ? `OV ${overs}  •  TGT ${target}` : `OVERS  ${overs}`;
    ctx.fillText(sub, 256, 188);

    if (strikerLabel || bowlerLabel) {
      ctx.fillStyle = '#dbeafe';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(`${strikerLabel}   |   ${bowlerLabel}`, 256, 228);
    }

    tex.needsUpdate = true;
  };

  update('IND', 'AUS', 0, 0, '0.0', null, 'R. Sharma 0(0)', 'P. Cummins 0-0');
  return { texture: tex, update };
}

/**
 * Generates crisp bright daytime stadium broadcast sky gradient dome texture.
 */
export function createSkyDomeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 1024);
  g.addColorStop(0, '#071332');
  g.addColorStop(0.36, '#274b84');
  g.addColorStop(0.405, '#637eb0');
  g.addColorStop(0.448, '#de9180');
  g.addColorStop(0.48, '#ffcb86');
  g.addColorStop(0.5, '#f6e5c2');
  g.addColorStop(1, '#384126');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2048, 1024);
  let seed = 841;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 75; i++) {
    const x = random() * 2048;
    const y = 315 + random() * 154;
    for (let j = 0; j < 18; j++) {
      ctx.fillStyle = y < 421 ? 'rgba(18,32,68,0.064)' : 'rgba(95,61,96,0.053)';
      ctx.beginPath();
      ctx.ellipse(x + random() * 150, y + random() * 7, 10 + random() * 56, 2 + random() * 7, -0.03, 0, 2*Math.PI);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Subtle transparent athlete facial features overlay (brows, eyes, nose shadow, athletic stubble)
 * designed to sit over skin-tone head spheres for realistic Dream Cricket close-up fidelity.
 */
export function createPlayerFaceTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Subtle athletic beard/jaw stubble shading
  const beardGrad = ctx.createRadialGradient(128, 178, 10, 128, 178, 86);
  beardGrad.addColorStop(0, 'rgba(26, 20, 16, 0.42)');
  beardGrad.addColorStop(0.65, 'rgba(26, 20, 16, 0.24)');
  beardGrad.addColorStop(1, 'rgba(26, 20, 16, 0)');
  ctx.fillStyle = beardGrad;
  ctx.beginPath();
  ctx.ellipse(128, 186, 78, 52, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows
  ctx.fillStyle = 'rgba(24, 18, 14, 0.85)';
  ctx.fillRect(72, 96, 38, 9);
  ctx.fillRect(146, 96, 38, 9);

  // Eyes (whites + dark irises)
  ctx.fillStyle = '#f5f5f2';
  ctx.beginPath();
  ctx.ellipse(92, 118, 13, 8, 0, 0, Math.PI * 2);
  ctx.ellipse(164, 118, 13, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1b1410';
  ctx.beginPath();
  ctx.arc(92, 118, 5.5, 0, Math.PI * 2);
  ctx.arc(164, 118, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // Subtle nose bridge shadow
  ctx.fillStyle = 'rgba(55, 32, 20, 0.22)';
  ctx.beginPath();
  ctx.moveTo(122, 116);
  ctx.lineTo(134, 116);
  ctx.lineTo(138, 152);
  ctx.lineTo(118, 152);
  ctx.closePath();
  ctx.fill();

  // Mouth line
  ctx.strokeStyle = 'rgba(68, 34, 28, 0.65)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(106, 178);
  ctx.quadraticCurveTo(128, 186, 150, 178);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function lampTexture(glow: boolean) {
  const c = document.createElement('canvas');
  c.width = 384; c.height = glow ? 384 : 144;
  const g = c.getContext('2d')!;
  if (glow) {
    const radial = g.createRadialGradient(192,192,0,192,192,192);
    radial.addColorStop(0,'rgba(255,252,227,0.88)');
    radial.addColorStop(0.24,'rgba(255,242,215,0.38)');
    radial.addColorStop(0.51,'rgba(255,226,198,0.09)');
    radial.addColorStop(1,'rgba(173,210,255,0)');
    g.fillStyle = radial; g.fillRect(0,0,384,384);
  } else {
    g.fillStyle='#38485a'; g.fillRect(0,0,384,144);
    g.fillStyle='#ffffec';
    for(let i=0;i<16;i++) for(let j=0;j<6;j++){
      g.beginPath(); g.arc(i*24+12,j*24+12,10,0,Math.PI*2);g.fill();
    }
  }
  return applyTextureDefaults(new THREE.CanvasTexture(c),4);
}
