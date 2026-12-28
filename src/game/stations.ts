/**
 * Handcrafted subway station themes that cycle & intensify as the player
 * rides the Express between platforms.
 */

export interface StationTheme {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  accentHex: string;
  accentDarkHex: string;
  tileBaseHex: string;
  tileGroutHex: string;
  fogHex: number;
  floorTintHex: number;
  lightHex: number;
  ambientHex: number;
  signBgHex: string;
  signTextHex: string;
  popsRequired: number;
  maxHostiles: number;
  maxFriendlies: number;
  speedMultiplier: number;
  dasherChance: number;
  tankChance: number;
}

export const STATIONS: readonly StationTheme[] = [
  {
    id: 'left-sock-gardens',
    code: 'L1',
    name: 'Left Sock Gardens',
    subtitle: 'Local Express · Platform A',
    accentHex: '#18635c',
    accentDarkHex: '#0d3f3a',
    tileBaseHex: '#ebe5d5',
    tileGroutHex: '#b3aa96',
    fogHex: 0x0d2b32,
    floorTintHex: 0x16292d,
    lightHex: 0xfff5e4,
    ambientHex: 0x7da6ab,
    signBgHex: '#f4f0e4',
    signTextHex: '#152a2e',
    popsRequired: 4,
    maxHostiles: 3,
    maxFriendlies: 2,
    speedMultiplier: 1.0,
    dasherChance: 0.0,
    tankChance: 0.0,
  },
  {
    id: 'tangerine-transfer',
    code: 'T2',
    name: 'Tangerine Transfer',
    subtitle: 'Crosstown Hub · Lower Level',
    accentHex: '#c85a20',
    accentDarkHex: '#7d340d',
    tileBaseHex: '#f0e4d2',
    tileGroutHex: '#b8a58e',
    fogHex: 0x261a16,
    floorTintHex: 0x241d1a,
    lightHex: 0xffe8cc,
    ambientHex: 0xb89680,
    signBgHex: '#faf2e6',
    signTextHex: '#2b1912',
    popsRequired: 5,
    maxHostiles: 4,
    maxFriendlies: 3,
    speedMultiplier: 1.15,
    dasherChance: 0.35,
    tankChance: 0.0,
  },
  {
    id: 'mint-condition-central',
    code: 'M3',
    name: 'Mint Condition Central',
    subtitle: 'Midtown Loop · Concourse B',
    accentHex: '#1e8a6b',
    accentDarkHex: '#105440',
    tileBaseHex: '#e7f0eb',
    tileGroutHex: '#9fb5aa',
    fogHex: 0x0e2c26,
    floorTintHex: 0x132623,
    lightHex: 0xf0fff8,
    ambientHex: 0x82b8aa,
    signBgHex: '#f1faf6',
    signTextHex: '#102b24',
    popsRequired: 6,
    maxHostiles: 4,
    maxFriendlies: 3,
    speedMultiplier: 1.25,
    dasherChance: 0.4,
    tankChance: 0.25,
  },
  {
    id: 'velvet-platform-9',
    code: 'V4',
    name: 'Velvet Platform 9',
    subtitle: 'Heritage Line · South Track',
    accentHex: '#94283e',
    accentDarkHex: '#591423',
    tileBaseHex: '#efe5dc',
    tileGroutHex: '#b4a096',
    fogHex: 0x24121b,
    floorTintHex: 0x241820,
    lightHex: 0xffe6dc,
    ambientHex: 0xb28a94,
    signBgHex: '#f8efe9',
    signTextHex: '#2d1219',
    popsRequired: 6,
    maxHostiles: 5,
    maxFriendlies: 3,
    speedMultiplier: 1.35,
    dasherChance: 0.45,
    tankChance: 0.3,
  },
  {
    id: 'cobalt-concourse',
    code: 'C5',
    name: 'Cobalt Concourse',
    subtitle: 'Harbor Tunnel · Deep Track',
    accentHex: '#1d5fa3',
    accentDarkHex: '#103763',
    tileBaseHex: '#e5ecf2',
    tileGroutHex: '#9eb0bf',
    fogHex: 0x0c1e34,
    floorTintHex: 0x132030,
    lightHex: 0xeaf4ff,
    ambientHex: 0x80a6cc,
    signBgHex: '#f0f6fc',
    signTextHex: '#0f2136',
    popsRequired: 7,
    maxHostiles: 5,
    maxFriendlies: 4,
    speedMultiplier: 1.45,
    dasherChance: 0.5,
    tankChance: 0.35,
  },
  {
    id: 'golden-express-terminal',
    code: 'G6',
    name: 'Golden Express Terminal',
    subtitle: 'Grand Arcade · Final Stop',
    accentHex: '#b88318',
    accentDarkHex: '#6e4c0a',
    tileBaseHex: '#f3ecd8',
    tileGroutHex: '#bda984',
    fogHex: 0x1d1911,
    floorTintHex: 0x211d15,
    lightHex: 0xfff3d1,
    ambientHex: 0xc2b086,
    signBgHex: '#fbf6e8',
    signTextHex: '#29200e',
    popsRequired: 8,
    maxHostiles: 6,
    maxFriendlies: 4,
    speedMultiplier: 1.55,
    dasherChance: 0.5,
    tankChance: 0.4,
  },
];

export function getStationForIndex(index: number): StationTheme {
  const base = STATIONS[index % STATIONS.length];
  const loop = Math.floor(index / STATIONS.length);
  if (loop === 0) return base;
  return {
    ...base,
    name: `${base.name} II${loop > 1 ? `+${loop - 1}` : ''}`,
    popsRequired: base.popsRequired + loop * 2,
    speedMultiplier: base.speedMultiplier + loop * 0.2,
    maxHostiles: Math.min(7, base.maxHostiles + loop),
  };
}
