/**
 * Six handcrafted underground subway stations with warm-vs-cool cinema lighting,
 * glossy wet-slate reflection tints, and escalating arcade mechanics.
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
  floorReflectHex: number;
  floorTintHex: number;
  lightHex: number;
  warmAdHex: number;
  ambientHex: number;
  signBgHex: string;
  signTextHex: string;
  popsRequired: number;
  maxHostiles: number;
  maxFriendlies: number;
  speedMultiplier: number;
  dasherChance: number;
  balloonRiderChance: number;
  umbrellaChance: number;
  splatLobRate: number;
  hasBoss: boolean;
}

export const STATIONS: readonly StationTheme[] = [
  {
    id: 'left-sock-gardens',
    code: 'L1',
    name: 'Left Sock Gardens',
    subtitle: 'Local Express · Platform A',
    accentHex: '#155c55',
    accentDarkHex: '#0a3632',
    tileBaseHex: '#eae3d2',
    tileGroutHex: '#aba18c',
    fogHex: 0x0a232a,
    floorReflectHex: 0x8ea8ad,
    floorTintHex: 0x102024,
    lightHex: 0xdff4f8,
    warmAdHex: 0xffd18c,
    ambientHex: 0x183c44,
    signBgHex: '#f4efe2',
    signTextHex: '#13272b',
    popsRequired: 5,
    maxHostiles: 3,
    maxFriendlies: 2,
    speedMultiplier: 1.0,
    dasherChance: 0.0,
    balloonRiderChance: 0.28,
    umbrellaChance: 0.0,
    splatLobRate: 0.0,
    hasBoss: false,
  },
  {
    id: 'tangerine-transfer',
    code: 'T2',
    name: 'Tangerine Transfer',
    subtitle: 'Crosstown Hub · Lower Level',
    accentHex: '#c6561d',
    accentDarkHex: '#7c320d',
    tileBaseHex: '#efe2ce',
    tileGroutHex: '#b39e86',
    fogHex: 0x1e1412,
    floorReflectHex: 0xa0887a,
    floorTintHex: 0x1e1613,
    lightHex: 0xffeeda,
    warmAdHex: 0xffb970,
    ambientHex: 0x452b20,
    signBgHex: '#faf2e6',
    signTextHex: '#281710',
    popsRequired: 6,
    maxHostiles: 4,
    maxFriendlies: 3,
    speedMultiplier: 1.12,
    dasherChance: 0.25,
    balloonRiderChance: 0.25,
    umbrellaChance: 0.24,
    splatLobRate: 0.14,
    hasBoss: false,
  },
  {
    id: 'mint-condition-central',
    code: 'M3',
    name: 'Mint Condition Central',
    subtitle: 'Midtown Loop · Boss Express',
    accentHex: '#198063',
    accentDarkHex: '#0e4f3c',
    tileBaseHex: '#e6efe9',
    tileGroutHex: '#9ab0a4',
    fogHex: 0x0a221d,
    floorReflectHex: 0x82a398,
    floorTintHex: 0x0f1f1c,
    lightHex: 0xeafff6,
    warmAdHex: 0xffe09c,
    ambientHex: 0x1c453c,
    signBgHex: '#f1faf6',
    signTextHex: '#0e2821',
    popsRequired: 6,
    maxHostiles: 4,
    maxFriendlies: 3,
    speedMultiplier: 1.2,
    dasherChance: 0.28,
    balloonRiderChance: 0.22,
    umbrellaChance: 0.25,
    splatLobRate: 0.18,
    hasBoss: true,
  },
  {
    id: 'velvet-platform-9',
    code: 'V4',
    name: 'Velvet Platform 9',
    subtitle: 'Heritage Line · South Track',
    accentHex: '#8d243a',
    accentDarkHex: '#541220',
    tileBaseHex: '#ede3da',
    tileGroutHex: '#ae998f',
    fogHex: 0x1e0f17,
    floorReflectHex: 0x9c7b88,
    floorTintHex: 0x1c1218,
    lightHex: 0xffe8de,
    warmAdHex: 0xffc48e,
    ambientHex: 0x42212e,
    signBgHex: '#f8efe9',
    signTextHex: '#2b1017',
    popsRequired: 7,
    maxHostiles: 5,
    maxFriendlies: 3,
    speedMultiplier: 1.3,
    dasherChance: 0.34,
    balloonRiderChance: 0.24,
    umbrellaChance: 0.28,
    splatLobRate: 0.22,
    hasBoss: false,
  },
  {
    id: 'cobalt-concourse',
    code: 'C5',
    name: 'Cobalt Concourse',
    subtitle: 'Harbor Tunnel · Deep Track',
    accentHex: '#1b5899',
    accentDarkHex: '#0f345d',
    tileBaseHex: '#e3ebf1',
    tileGroutHex: '#96a9b9',
    fogHex: 0x09182b,
    floorReflectHex: 0x7d99b5,
    floorTintHex: 0x0e1a28,
    lightHex: 0xe6f3ff,
    warmAdHex: 0xffd494,
    ambientHex: 0x1a3552,
    signBgHex: '#f0f6fc',
    signTextHex: '#0d1e33',
    popsRequired: 7,
    maxHostiles: 5,
    maxFriendlies: 4,
    speedMultiplier: 1.4,
    dasherChance: 0.36,
    balloonRiderChance: 0.24,
    umbrellaChance: 0.3,
    splatLobRate: 0.26,
    hasBoss: false,
  },
  {
    id: 'golden-express-terminal',
    code: 'G6',
    name: 'Golden Express Terminal',
    subtitle: 'Grand Arcade · Final Boss Stop',
    accentHex: '#b37e16',
    accentDarkHex: '#694709',
    tileBaseHex: '#f2ead6',
    tileGroutHex: '#b6a17c',
    fogHex: 0x18140d,
    floorReflectHex: 0xa69472,
    floorTintHex: 0x1c1810,
    lightHex: 0xfff3d1,
    warmAdHex: 0xffd982,
    ambientHex: 0x453a24,
    signBgHex: '#fbf6e8',
    signTextHex: '#261e0c',
    popsRequired: 8,
    maxHostiles: 6,
    maxFriendlies: 4,
    speedMultiplier: 1.5,
    dasherChance: 0.4,
    balloonRiderChance: 0.24,
    umbrellaChance: 0.3,
    splatLobRate: 0.3,
    hasBoss: true,
  },
];

export function getStationForIndex(index: number): StationTheme {
  const base = STATIONS[index % STATIONS.length];
  const loop = Math.floor(index / STATIONS.length);
  if (loop === 0) return base;
  return {
    ...base,
    name: `${base.name} ${'II'.repeat(Math.min(2, loop))}${loop > 2 ? `+${loop - 2}` : ''}`,
    popsRequired: base.popsRequired + loop * 2,
    speedMultiplier: base.speedMultiplier + loop * 0.18,
    maxHostiles: Math.min(7, base.maxHostiles + loop),
    splatLobRate: Math.min(0.45, base.splatLobRate + loop * 0.08),
    hasBoss: base.hasBoss || loop % 2 === 1,
  };
}
