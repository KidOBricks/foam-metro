import * as THREE from 'three';
import type { StationTheme } from './stations';

export interface StationTextureSet {
  wallMap: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
  pillarMap: THREE.CanvasTexture;
  floorOverlay: THREE.CanvasTexture;
  safetyStrip: THREE.CanvasTexture;
  woodBench: THREE.CanvasTexture;
  stationSign: THREE.CanvasTexture;
  posterA: THREE.CanvasTexture;
  posterB: THREE.CanvasTexture;
  trainLivery: THREE.CanvasTexture;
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
  bctx.fillStyle = '#383838';
  bctx.fillRect(0, 0, W, H);

  const rows = 16;
  const cols = 8;
  const tileW = W / cols;
  const tileH = H / rows;
  const grout = 3;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    const isStripe = r === 3 || r === 4;
    const isTrim = r === 2 || r === 5;
    const isBase = r >= 14;

    for (let col = -1; col <= cols; col++) {
      const x = col * tileW + offset;
      const y = r * tileH;
      const shade = ((r * 17 + col * 31) & 7) - 3;

      let fill = theme.tileBaseHex;
      if (isStripe) fill = theme.accentHex;
      else if (isTrim) fill = theme.accentDarkHex;
      else if (isBase) fill = '#2b3438';

      ctx.fillStyle = fill;
      ctx.fillRect(x + grout * 0.5, y + grout * 0.5, tileW - grout, tileH - grout);

      // Subtle glossy bevel top & left highlight
      ctx.fillStyle = `rgba(255,255,255,${isStripe ? 0.14 : 0.24 + shade * 0.012})`;
      ctx.fillRect(x + grout, y + grout, tileW - grout * 2, 3);
      ctx.fillStyle = `rgba(0,0,0,${isStripe ? 0.16 : 0.08})`;
      ctx.fillRect(x + grout, y + tileH - grout - 2, tileW - grout * 2, 2);

      // Bump height for tile bevel
      bctx.fillStyle = '#e5e5e5';
      bctx.fillRect(x + grout, y + grout, tileW - grout * 2, tileH - grout * 2);
      bctx.fillStyle = '#ffffff';
      bctx.fillRect(x + grout + 2, y + grout + 2, tileW - grout * 2 - 4, tileH - grout * 2 - 4);
    }
  }

  // Subtle floor-level ambient occlusion grime gradient
  const grad = ctx.createLinearGradient(0, H * 0.72, 0, H);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, H * 0.72, W, H * 0.28);

  const map = makeTexture(c, 5, 1, true);
  const bump = makeTexture(bc, 5, 1, false);
  return { map, bump };
}

function createPillarTexture(theme: StationTheme): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = theme.tileGroutHex;
  ctx.fillRect(0, 0, W, H);

  const rows = 20;
  const cols = 10;
  const tileW = W / cols;
  const tileH = H / rows;
  const grout = 2.5;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (tileW * 0.5);
    const isBandTop = r === 3 || r === 4;
    const isBandLow = r === 14 || r === 15;
    const isPlinth = r >= 18;

    for (let col = -1; col <= cols; col++) {
      const x = col * tileW + offset;
      const y = r * tileH;
      let fill = theme.tileBaseHex;
      if (isBandTop || isBandLow) fill = theme.accentHex;
      else if (isPlinth) fill = '#1c2427';

      ctx.fillStyle = fill;
      ctx.fillRect(x + grout * 0.5, y + grout * 0.5, tileW - grout, tileH - grout);

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + grout, y + grout, tileW - grout * 2, 2.5);
      ctx.fillStyle = 'rgba(0,0,0,0.09)';
      ctx.fillRect(x + grout, y + tileH - grout - 2, tileW - grout * 2, 2);
    }
  }

  return makeTexture(c, 1, 1, true);
}

function createFloorOverlayTexture(theme: StationTheme): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);

  // Semi-transparent slate tiles so the planar Reflector shines through cleanly
  const r = (theme.floorTintHex >> 16) & 255;
  const g = (theme.floorTintHex >> 8) & 255;
  const b = theme.floorTintHex & 255;

  ctx.fillStyle = `rgba(${Math.max(4, r - 12)}, ${Math.max(4, g - 12)}, ${Math.max(4, b - 12)}, 0.85)`;
  ctx.fillRect(0, 0, S, S);

  const grid = 4;
  const cell = S / grid;
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      const jitter = ((row * 13 + col * 29) % 9) - 4;
      ctx.fillStyle = `rgba(${Math.min(255, r + 14 + jitter)}, ${Math.min(255, g + 16 + jitter)}, ${Math.min(255, b + 18 + jitter)}, 0.44)`;
      ctx.fillRect(col * cell + 3, row * cell + 3, cell - 6, cell - 6);

      // Subtle glossy diagonal sheen
      const sheen = ctx.createLinearGradient(
        col * cell,
        row * cell,
        (col + 1) * cell,
        (row + 1) * cell
      );
      sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0.0)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.08)');
      ctx.fillStyle = sheen;
      ctx.fillRect(col * cell + 3, row * cell + 3, cell - 6, cell - 6);
    }
  }

  return makeTexture(c, 7, 10, true);
}

function createSafetyStripTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = '#e8b923';
  ctx.fillRect(0, 0, W, H);

  // Raised tactile warning domes
  const cols = 6;
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const cx = (col + 0.5) * (W / cols);
      const cy = (r + 0.5) * (H / rows);
      ctx.beginPath();
      ctx.arc(cx, cy + 2, 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(92, 62, 0, 0.35)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd64d';
      ctx.fill();
    }
  }

  ctx.fillStyle = '#1d2224';
  ctx.fillRect(0, 0, 12, H);
  ctx.fillRect(W - 12, 0, 12, H);

  return makeTexture(c, 1, 22, true);
}

function createWoodBenchTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = '#8b5e36';
  ctx.fillRect(0, 0, W, H);

  for (let y = 0; y < H; y += 6) {
    ctx.fillStyle = y % 12 === 0 ? 'rgba(255,220,175,0.09)' : 'rgba(40,20,5,0.12)';
    ctx.fillRect(0, y, W, 3);
  }
  for (let s = 1; s < 4; s++) {
    ctx.fillStyle = '#3a2310';
    ctx.fillRect(0, s * (H / 4) - 2, W, 4);
  }

  return makeTexture(c, 1, 1, true);
}

export function createStationSignTexture(theme: StationTheme): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  // Dark metallic border
  ctx.fillStyle = '#182428';
  ctx.fillRect(0, 0, W, H);

  // Inner enamel sign face
  ctx.fillStyle = theme.signBgHex;
  ctx.fillRect(14, 14, W - 28, H - 28);

  // Bottom accent stripe
  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(14, H - 56, W - 28, 42);

  // Line circle badge on left
  ctx.beginPath();
  ctx.arc(96, 110, 48, 0, Math.PI * 2);
  ctx.fillStyle = theme.accentHex;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(theme.code, 96, 112);

  // Main station title
  ctx.fillStyle = theme.signTextHex;
  ctx.font = '800 66px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(theme.name, 168, 110, W - 210);

  // Subtle subtitle inside accent bar
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(theme.subtitle.toUpperCase(), 168, H - 35);

  const tex = makeTexture(c, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createMetroPosterTexture(
  title: string,
  subtitle: string,
  accent: string,
  bg: string
): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const [c, ctx] = makeCanvas(W, H);

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Metro map colored route lines
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.strokeStyle = accent;
  ctx.beginPath();
  ctx.moveTo(40, 230);
  ctx.lineTo(170, 230);
  ctx.lineTo(240, 145);
  ctx.lineTo(470, 145);
  ctx.stroke();

  ctx.strokeStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(40, 185);
  ctx.lineTo(210, 185);
  ctx.lineTo(270, 250);
  ctx.lineTo(470, 250);
  ctx.stroke();

  // Station dots
  for (const [x, y] of [
    [90, 230],
    [170, 230],
    [240, 145],
    [355, 145],
    [435, 145],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = accent;
    ctx.stroke();
  }

  ctx.fillStyle = '#132428';
  ctx.font = '800 40px "Outfit", system-ui, sans-serif';
  ctx.fillText(title, 36, 72);
  ctx.fillStyle = '#435a60';
  ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(subtitle, 36, 108);

  const tex = makeTexture(c, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createTrainLiveryTexture(theme: StationTheme): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);

  // Brushed metallic subway car body
  const metal = ctx.createLinearGradient(0, 0, 0, H);
  metal.addColorStop(0, '#cfd8dc');
  metal.addColorStop(0.5, '#eef3f5');
  metal.addColorStop(1, '#98a6ad');
  ctx.fillStyle = metal;
  ctx.fillRect(0, 0, W, H);

  // Station colored livery stripe
  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(0, 152, W, 38);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 190, W, 10);

  // Warm illuminated train windows & doors
  for (let i = 0; i < 6; i++) {
    const x = 36 + i * 162;
    const isDoor = i === 1 || i === 4;
    ctx.fillStyle = '#1b262c';
    ctx.fillRect(x - 4, 44, isDoor ? 116 : 124, isDoor ? 190 : 92);

    const winGrad = ctx.createLinearGradient(x, 52, x, 132);
    winGrad.addColorStop(0, '#fff7d6');
    winGrad.addColorStop(1, '#f3d28f');
    ctx.fillStyle = winGrad;
    ctx.fillRect(x + 4, 52, isDoor ? 46 : 110, 76);
    if (isDoor) {
      ctx.fillRect(x + 58, 52, 46, 76);
    }
  }

  return makeTexture(c, 2, 1, true);
}

export function buildStationTextures(theme: StationTheme): StationTextureSet {
  const wall = createSubwayWallTextures(theme);
  const pillarMap = createPillarTexture(theme);
  const floorOverlay = createFloorOverlayTexture(theme);
  const safetyStrip = createSafetyStripTexture();
  const woodBench = createWoodBenchTexture();
  const stationSign = createStationSignTexture(theme);
  const posterA = createMetroPosterTexture(
    'FOAM EXPRESS',
    'BLAST RED · SPARE COMMUTERS',
    theme.accentHex,
    '#f4efe2'
  );
  const posterB = createMetroPosterTexture(
    'NEXT STOP',
    'POP BALLOONS FOR BOOSTS',
    '#e05a2b',
    '#f6f1e6'
  );
  const trainLivery = createTrainLiveryTexture(theme);

  return {
    wallMap: wall.map,
    wallBump: wall.bump,
    pillarMap,
    floorOverlay,
    safetyStrip,
    woodBench,
    stationSign,
    posterA,
    posterB,
    trainLivery,
    dispose() {
      wall.map.dispose();
      wall.bump.dispose();
      pillarMap.dispose();
      floorOverlay.dispose();
      safetyStrip.dispose();
      woodBench.dispose();
      stationSign.dispose();
      posterA.dispose();
      posterB.dispose();
      trainLivery.dispose();
    },
  };
}
