/**
 * Deterministic seeded PRNG (Mulberry32) and challenge URL helpers.
 * Guarantees two players using the same seed face identical stations,
 * ghost waves, and balloon spawns.
 */

const SEED_WORDS = [
  'SOCK',
  'MINT',
  'TANG',
  'FOAM',
  'DART',
  'RAIL',
  'GUMM',
  'PEEK',
  'ZING',
  'POPP',
  'EXPR',
  'BUMP',
];

export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class SeededRng {
  private state: number;

  constructor(seed: string | number) {
    this.state = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
    if (this.state === 0) this.state = 0x9e3779b9;
  }

  /** Returns a float in [0, 1). */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }
}

export function generateRunSeed(): string {
  const word = SEED_WORDS[Math.floor(Math.random() * SEED_WORDS.length)];
  const num = 100 + Math.floor(Math.random() * 900);
  return `${word}-${num}`;
}

export function getDailySeed(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `DAILY-${y}${m}${d}`;
}

export interface ChallengeInfo {
  seed: string;
  targetScore: number | null;
  challengerName: string | null;
  targetStations: number | null;
  isDaily: boolean;
}

export function parseChallengeParams(search: string): ChallengeInfo | null {
  const params = new URLSearchParams(search);
  const rawSeed = params.get('seed')?.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
  if (!rawSeed) return null;

  const beatRaw = params.get('beat');
  const targetScore = beatRaw && /^\d+$/.test(beatRaw) ? Math.min(999999, Number(beatRaw)) : null;

  const stopsRaw = params.get('stops');
  const targetStations = stopsRaw && /^\d+$/.test(stopsRaw) ? Math.min(99, Number(stopsRaw)) : null;

  const fromRaw = params.get('from')?.trim().replace(/[<>"]/g, '').slice(0, 18) || null;

  return {
    seed: rawSeed,
    targetScore,
    challengerName: fromRaw,
    targetStations,
    isDaily: rawSeed.startsWith('DAILY-'),
  };
}

export function buildChallengeUrl(
  baseUrl: string,
  opts: { seed: string; score: number; stations: number; playerName?: string }
): string {
  const url = new URL(baseUrl);
  url.search = '';
  url.hash = '';
  url.searchParams.set('seed', opts.seed);
  url.searchParams.set('beat', String(Math.max(0, Math.round(opts.score))));
  url.searchParams.set('stops', String(Math.max(1, Math.round(opts.stations))));
  const cleanName = opts.playerName?.trim().replace(/[<>"]/g, '').slice(0, 18);
  if (cleanName) {
    url.searchParams.set('from', cleanName);
  }
  return url.toString();
}
