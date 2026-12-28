import { describe, expect, it } from 'vitest';
import {
  buildChallengeUrl,
  getDailySeed,
  parseChallengeParams,
  SeededRng,
} from './rng';
import {
  buildEmojiReceipt,
  computeAccuracy,
  computeGhostHitPoints,
  computeRank,
  FRIENDLY_PENALTY,
  getComboMultiplier,
} from './scoring';
import { getStationForIndex, STATIONS } from './stations';

describe('SeededRng & Challenge Links', () => {
  it('produces identical deterministic sequences for the same seed', () => {
    const a = new SeededRng('SOCK-742');
    const b = new SeededRng('SOCK-742');
    const c = new SeededRng('MINT-999');

    const seqA = Array.from({ length: 12 }, () => a.next());
    const seqB = Array.from({ length: 12 }, () => b.next());
    const seqC = Array.from({ length: 12 }, () => c.next());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
  });

  it('round-trips challenge URLs safely', () => {
    const url = buildChallengeUrl('https://kidobricks.github.io/foam-metro/', {
      seed: 'SOCK-742',
      score: 4850,
      stations: 4,
      playerName: 'Alex<script>',
    });
    const parsed = parseChallengeParams(new URL(url).search);
    expect(parsed).toEqual({
      seed: 'SOCK-742',
      targetScore: 4850,
      targetStations: 4,
      challengerName: 'Alexscript',
      isDaily: false,
    });
  });

  it('formats UTC daily seed deterministically', () => {
    const seed = getDailySeed(new Date('2026-12-28T12:00:00Z'));
    expect(seed).toBe('DAILY-20261228');
  });
});

describe('Scoring, Multipliers & Ranks', () => {
  it('awards +100 on hit, +600 total on 3rd-hit pop at 1x, and -100 on friendly', () => {
    expect(computeGhostHitPoints('red-grump', false, 0)).toBe(100);
    expect(computeGhostHitPoints('red-grump', true, 0)).toBe(600);
    expect(computeGhostHitPoints('friendly', false, 8)).toBe(FRIENDLY_PENALTY);
  });

  it('scales combo multipliers cleanly with streak', () => {
    expect(getComboMultiplier(0)).toBe(1);
    expect(getComboMultiplier(3)).toBe(1.5);
    expect(getComboMultiplier(6)).toBe(2);
    expect(getComboMultiplier(12)).toBe(3);
    expect(computeGhostHitPoints('ruby-tank', true, 9)).toBe(3000);
  });

  it('computes accuracy, ranks, and shareable emoji receipts', () => {
    const summary = {
      score: 6200,
      stationsReached: 4,
      stationNames: ['Left Sock Gardens', 'Tangerine Transfer', 'Mint Condition Central', 'Velvet Platform 9'],
      redHits: 24,
      redPops: 8,
      friendlyHits: 0,
      balloonsPopped: 3,
      shotsFired: 30,
      bestStreak: 9,
      seed: 'SOCK-742',
      isDaily: false,
      targetScore: null,
      challengerName: null,
    };

    expect(computeAccuracy(summary)).toBe(90);
    expect(computeRank(summary.score).grade).toBe('A+');

    const receipt = buildEmojiReceipt(summary, 'https://kidobricks.github.io/foam-metro/?seed=SOCK-742&beat=6200');
    expect(receipt).toContain('FOAM METRO!');
    expect(receipt).toContain('SOCK-742');
    expect(receipt).toContain('6,200');
    expect(receipt).toContain('0 Friendly Hits!');
  });
});

describe('Subway Stations', () => {
  it('starts at Left Sock Gardens and loops cleanly with escalating challenge', () => {
    expect(getStationForIndex(0).name).toBe('Left Sock Gardens');
    const looped = getStationForIndex(STATIONS.length);
    expect(looped.name).toContain('Left Sock Gardens');
    expect(looped.popsRequired).toBeGreaterThan(STATIONS[0].popsRequired);
  });
});
