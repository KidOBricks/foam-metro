import * as THREE from 'three';
import type { StationTheme } from './stations';

export interface StationTextureSet {
  wallMap: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
  pillarMap: THREE.CanvasTexture;
  pillarBump: THREE.CanvasTexture;
  floorOverlay: THREE.CanvasTexture;
  safetyStrip: THREE.CanvasTexture;
  woodBench: THREE.CanvasTexture;
  stationSign: THREE.CanvasTexture;
  adLightboxA: THREE.CanvasTexture;
  adLightboxB: THREE.CanvasTexture;
  vendingFront: THREE.CanvasTexture;
  trainSide: THREE.CanvasTexture;
  trainFront: THREE.CanvasTexture;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function makeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Shared radial contact shadow & soft additive glow halo textures */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 6, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(3, 10, 14, 0.72)');
  g.addColorStop(0.55, 'rgba(3, 10, 14, 0.34)');
  g.addColorStop(1, 'rgba(3, 10, 14, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createSoftHaloTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255, 250, 232, 0.85)');
  g.addColorStop(0.35, 'rgba(255, 240, 200, 0.32)');
  g.addColorStop(1, 'rgba(255, 240, 200, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSubwayWallTextures(theme: StationTheme): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const [bc, bctx] = makeCanvas(W, H);

  ctx.fillStyle = theme.tileGroutHex;
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#282828';
  bctx.fillRect(0, 0, W, H);

  const rows = 18;
  const cols = 8;
  const tileW = W / cols;
  const tileH = H / rows;
  const grout = 2.6;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    const isStripe = r === 4 || r === 5;
    const isTrim = r === 3 || r === 6;
    const isBase = r >= 16;

    for (let col = -1; col <= cols; col++) {
      const x = col * tileW + offset;
      const y = r * tileH;
      const noise = (((r * 19 + col * 37) % 11) - 5) * 0.008;

      let fill = theme.tileBaseHex;
      if (isStripe) fill = theme.accentHex;
      else if (isTrim) fill = theme.accentDarkHex;
      else if (isBase) fill = '#1e272b';

      ctx.fillStyle = fill;
      ctx.fillRect(x + grout * 0.5, y + grout * 0.5, tileW - grout, tileH - grout);

      ctx.fillStyle = `rgba(255,255,255,${isStripe ? 0.16 : Math.max(0.1, 0.25 + noise)})`;
      ctx.fillRect(x + grout, y + grout, tileW - grout * 2, 2.5);
      ctx.fillStyle = `rgba(0,0,0,${isStripe ? 0.22 : 0.11})`;
      ctx.fillRect(x + grout, y + tileH - grout - 2, tileW - grout * 2, 2);

      bctx.fillStyle = '#d8d8d8';
      bctx.fillRect(x + grout, y + grout, tileW - grout * 2, tileH - grout * 2);
      bctx.fillStyle = '#ffffff';
      bctx.fillRect(x + grout + 2, y + grout + 2, tileW - grout * 2 - 4, tileH - grout * 2 - 4);
    }
  }

  const botGrad = ctx.createLinearGradient(0, H * 0.72, 0, H);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(1, 'rgba(0,0,0,0.36)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, H * 0.72, W, H * 0.28);

  const topGrad = ctx.createLinearGradient(0, 0, 0, H * 0.16);
  topGrad.addColorStop(0, 'rgba(0,0,0,0.24)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, W, H * 0.16);

  return {
    map: makeTexture(c, 5, 1, true),
    bump: makeTexture(bc, 5, 1, false),
  };
}

function createPillarTextures(theme: StationTheme): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const W = 512;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const [bc, bctx] = makeCanvas(W, H);

  ctx.fillStyle = theme.tileGroutHex;
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = '#2c2c2c';
  bctx.fillRect(0, 0, W, H);

  const rows = 22;
  const cols = 10;
  const tileW = W / cols;
  const tileH = H / rows;
  const grout = 2.4;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    const isBandTop = r === 4 || r === 5;
    const isBandLow = r === 15 || r === 16;
    const isPlinth = r >= 20;

    for (let col = -1; col <= cols; col++) {
      const x = col * tileW + offset;
      const y = r * tileH;
      let fill = theme.tileBaseHex;
      if (isBandTop || isBandLow) fill = theme.accentHex;
      else if (isPlinth) fill = '#161f22';

      ctx.fillStyle = fill;
      ctx.fillRect(x + grout * 0.5, y + grout * 0.5, tileW - grout, tileH - grout);

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + grout, y + grout, tileW - grout * 2, 2.2);
      ctx.fillStyle = 'rgba(0,0,0,0.11)';
      ctx.fillRect(x + grout, y + tileH - grout - 1.8, tileW - grout * 2, 1.8);

      bctx.fillStyle = '#ececec';
      bctx.fillRect(x + grout, y + grout, tileW - grout * 2, tileH - grout * 2);
    }
  }

  return {
    map: makeTexture(c, 1, 1, true),
    bump: makeTexture(bc, 1, 1, false),
  };
}

/**
 * Glossy wet-slate platform tiles tuned to let ~38% soft reflections of red ghosts,
 * overhead lamps, and warm wall ads shine through crisp opaque grout lines!
 */
function createWetFloorOverlayTexture(theme: StationTheme): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);

  const r = (theme.floorTintHex >> 16) & 255;
  const g = (theme.floorTintHex >> 8) & 255;
  const b = theme.floorTintHex & 255;

  // Crisp opaque dark grout lines
  ctx.fillStyle = `rgba(${Math.max(4, r - 8)}, ${Math.max(4, g - 8)}, ${Math.max(4, b - 8)}, 0.96)`;
  ctx.fillRect(0, 0, S, S);

  const grid = 4;
  const cell = S / grid;
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const seed = (row * 17 + col * 31) % 13;
      const jitter = (seed - 6) * 2;
      // Sweet-spot wet tile alpha: rich dark slate with vibrant juicy ghost & light reflections!
      const tileAlpha = 0.52 + (seed % 4) * 0.035;

      ctx.fillStyle = `rgba(${Math.min(255, r + 14 + jitter)}, ${Math.min(255, g + 16 + jitter)}, ${Math.min(255, b + 18 + jitter)}, ${tileAlpha})`;
      ctx.fillRect(col * cell + 3.5, row * cell + 3.5, cell - 7, cell - 7);

      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(col * cell + 4.5, row * cell + 4.5, cell - 9, cell - 9);
    }
  }

  return makeTexture(c, 6, 10, true);
}

function createSafetyStripTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = '#e5b521';
  ctx.fillRect(0, 0, W, H);

  const cols = 6;
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const cx = (col + 0.5) * (W / cols);
      const cy = (r + 0.5) * (H / rows);
      ctx.beginPath();
      ctx.arc(cx, cy + 2.2, 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(85, 55, 0, 0.36)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd857';
      ctx.fill();
    }
  }

  ctx.fillStyle = '#181e20';
  ctx.fillRect(0, 0, 11, H);
  ctx.fillRect(W - 11, 0, 11, H);

  return makeTexture(c, 1, 22, true);
}

function createWoodBenchTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = '#8f6138';
  ctx.fillRect(0, 0, W, H);

  for (let y = 0; y < H; y += 5) {
    ctx.fillStyle = y % 10 === 0 ? 'rgba(255,222,180,0.08)' : 'rgba(35,18,5,0.12)';
    ctx.fillRect(0, y, W, 2.5);
  }
  for (let s = 1; s < 4; s++) {
    ctx.fillStyle = '#38210f';
    ctx.fillRect(0, s * (H / 4) - 2, W, 4);
  }

  return makeTexture(c, 1, 1, true);
}

export function createStationSignTexture(theme: StationTheme): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = '#162226';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = theme.signBgHex;
  ctx.fillRect(14, 14, W - 28, H - 28);

  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(14, H - 56, W - 28, 42);

  ctx.beginPath();
  ctx.arc(96, 110, 48, 0, Math.PI * 2);
  ctx.fillStyle = theme.accentHex;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(theme.code, 96, 112);

  ctx.fillStyle = theme.signTextHex;
  ctx.font = '800 66px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(theme.name, 168, 110, W - 210);

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(theme.subtitle.toUpperCase(), 168, H - 35);

  const tex = makeTexture(c, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createWarmAdLightboxTexture(
  kicker: string,
  headline: string,
  sub: string,
  accent: string
): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const [c, ctx] = makeCanvas(W, H);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#fff9eb');
  bg.addColorStop(1, '#fae3b4');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.strokeStyle = accent;
  ctx.beginPath();
  ctx.moveTo(36, 245);
  ctx.lineTo(175, 245);
  ctx.lineTo(245, 175);
  ctx.lineTo(476, 175);
  ctx.stroke();

  ctx.strokeStyle = '#e63946';
  ctx.beginPath();
  ctx.moveTo(36, 200);
  ctx.lineTo(205, 200);
  ctx.lineTo(265, 260);
  ctx.lineTo(476, 260);
  ctx.stroke();

  for (const [x, y] of [
    [92, 245],
    [175, 245],
    [245, 175],
    [358, 175],
    [438, 175],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = accent;
    ctx.stroke();
  }

  ctx.fillStyle = accent;
  ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(kicker, 36, 48);

  ctx.fillStyle = '#18262b';
  ctx.font = '900 44px "Outfit", system-ui, sans-serif';
  ctx.fillText(headline, 36, 98);

  ctx.fillStyle = '#4c5f65';
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(sub, 36, 136);

  const tex = makeTexture(c, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createVendingMachineTexture(accent: string): THREE.CanvasTexture {
  const W = 512;
  const H = 768;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = '#15272d';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = accent;
  ctx.fillRect(18, 18, W - 36, 114);
  ctx.fillStyle = '#fff9ec';
  ctx.font = '900 48px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('FOAM-O-MAT', W / 2, 74);
  ctx.fillStyle = '#fde68a';
  ctx.font = '800 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('SHOOT FOR BLASTER MOD!', W / 2, 112);

  ctx.fillStyle = '#0c1c21';
  ctx.fillRect(28, 152, W - 150, 410);
  ctx.strokeStyle = '#436670';
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 152, W - 150, 410);

  const mods = [
    { name: '3× SCATTER', color: '#ff6b21', y: 210 },
    { name: 'MINIGUN', color: '#f5b324', y: 340 },
    { name: 'RICOCHET', color: '#22d3ee', y: 470 },
  ];
  for (const m of mods) {
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.roundRect(52, m.y - 38, 284, 76, 14);
    ctx.fill();
    ctx.fillStyle = '#0f1c20';
    ctx.font = '900 28px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(m.name, 194, m.y + 10);
  }

  ctx.fillStyle = '#243a42';
  ctx.fillRect(W - 108, 152, 84, 410);
  ctx.fillStyle = '#f5b324';
  ctx.beginPath();
  ctx.arc(W - 66, 265, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#142024';
  ctx.font = '900 20px "Outfit", system-ui, sans-serif';
  ctx.fillText('HIT!', W - 66, 272);

  ctx.fillStyle = '#0b1417';
  ctx.beginPath();
  ctx.roundRect(36, 594, W - 72, 128, 16);
  ctx.fill();
  ctx.fillStyle = '#5a7882';
  ctx.font = '700 22px "Outfit", system-ui, sans-serif';
  ctx.fillText('MOD DISPENSER', W / 2, 664);

  const tex = makeTexture(c, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createTrainSideTexture(theme: StationTheme): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  const metal = ctx.createLinearGradient(0, 0, 0, H);
  metal.addColorStop(0, '#cfd8dc');
  metal.addColorStop(0.5, '#eef3f5');
  metal.addColorStop(1, '#93a2aa');
  ctx.fillStyle = metal;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(0, 152, W, 38);
  ctx.fillStyle = '#f5b324';
  ctx.fillRect(0, 190, W, 10);

  for (let i = 0; i < 6; i++) {
    const x = 36 + i * 162;
    const isDoor = i === 1 || i === 4;
    ctx.fillStyle = '#182228';
    ctx.fillRect(x - 4, 44, isDoor ? 116 : 124, isDoor ? 190 : 92);

    const winGrad = ctx.createLinearGradient(x, 52, x, 132);
    winGrad.addColorStop(0, '#fff9df');
    winGrad.addColorStop(1, '#f5d48d');
    ctx.fillStyle = winGrad;
    ctx.fillRect(x + 4, 52, isDoor ? 46 : 110, 76);
    if (isDoor) ctx.fillRect(x + 58, 52, 46, 76);
  }

  return makeTexture(c, 2, 1, true);
}

/** Proper Express Train front cab nose texture (no stretched side windows!) */
function createTrainFrontTexture(theme: StationTheme): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  const metal = ctx.createLinearGradient(0, 0, 0, H);
  metal.addColorStop(0, '#cfd8dc');
  metal.addColorStop(0.5, '#e8eff2');
  metal.addColorStop(1, '#8c9ba3');
  ctx.fillStyle = metal;
  ctx.fillRect(0, 0, W, H);

  // LED route marquee
  ctx.fillStyle = '#0f171a';
  ctx.fillRect(46, 20, 164, 34);
  ctx.fillStyle = '#f5b324';
  ctx.font = '900 22px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('EXPRESS →', 128, 44);

  // Twin dark cab windshields
  ctx.fillStyle = '#16252c';
  ctx.beginPath();
  ctx.roundRect(24, 66, 94, 74, 10);
  ctx.roundRect(138, 66, 94, 74, 10);
  ctx.fill();

  // Accent stripe
  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(0, 156, W, 36);
  ctx.fillStyle = '#f5b324';
  ctx.fillRect(0, 192, W, 10);

  // Twin bright headlights
  for (const hx of [54, 202]) {
    ctx.beginPath();
    ctx.arc(hx, 224, 18, 0, Math.PI * 2);
    ctx.fillStyle = '#fff9d6';
    ctx.fill();
  }

  const tex = makeTexture(c, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

const TEXTURE_CACHE = new Map<string, StationTextureSet>();

export function getOrBuildStationTextures(theme: StationTheme): StationTextureSet {
  const cached = TEXTURE_CACHE.get(theme.id);
  if (cached) return cached;

  const wall = createSubwayWallTextures(theme);
  const pillar = createPillarTextures(theme);
  const floorOverlay = createWetFloorOverlayTexture(theme);
  const safetyStrip = createSafetyStripTexture();
  const woodBench = createWoodBenchTexture();
  const stationSign = createStationSignTexture(theme);
  const adLightboxA = createWarmAdLightboxTexture(
    'METRO SAFETY BULLETIN',
    'HOLD RIGHT-CLICK',
    'MEGA-DART SMASHES UMBRELLAS!',
    theme.accentHex
  );
  const adLightboxB = createWarmAdLightboxTexture(
    'FOAM EXPRESS LINE',
    'POP BALLOONS!',
    'DROP RIDERS FOR 2× STUN BONUS',
    '#d9531e'
  );
  const vendingFront = createVendingMachineTexture(theme.accentHex);
  const trainSide = createTrainSideTexture(theme);
  const trainFront = createTrainFrontTexture(theme);

  const set: StationTextureSet = {
    wallMap: wall.map,
    wallBump: wall.bump,
    pillarMap: pillar.map,
    pillarBump: pillar.bump,
    floorOverlay,
    safetyStrip,
    woodBench,
    stationSign,
    adLightboxA,
    adLightboxB,
    vendingFront,
    trainSide,
    trainFront,
    dispose() {
      // Cached sets remain resident for 0ms station transitions
    },
  };
  TEXTURE_CACHE.set(theme.id, set);
  return set;
}
