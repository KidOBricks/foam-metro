import type { GhostKind } from './entities';

export const BASE_ROUND_SECONDS = 60;
export const STATION_CLEAR_BONUS = 200;
export const STATION_TIME_BONUS = 8;
export const FRIENDLY_PENALTY = -100;
export const GOLD_BALLOON_TIME_BONUS = 3;
export const TANK_POP_TIME_BONUS = 5;

export interface RankInfo {
  grade: string;
  label: string;
  color: string;
}

export interface RunSummary {
  score: number;
  stationsReached: number;
  stationNames: string[];
  redHits: number;
  redPops: number;
  friendlyHits: number;
  balloonsPopped: number;
  shotsFired: number;
  bestStreak: number;
  seed: string;
  isDaily: boolean;
  targetScore: number | null;
  challengerName: string | null;
}

export function getComboMultiplier(streak: number): number {
  if (streak >= 10) return 3;
  if (streak >= 6) return 2;
  if (streak >= 3) return 1.5;
  return 1;
}

export function computeGhostHitPoints(
  kind: GhostKind,
  popped: boolean,
  streakBeforeHit: number
): number {
  if (kind === 'friendly') return FRIENDLY_PENALTY;
  const mult = getComboMultiplier(streakBeforeHit + 1);
  const hitBase = kind === 'crimson-dasher' ? 150 : 100;
  let popBonus = 0;
  if (popped) {
    if (kind === 'ruby-tank') popBonus = 900;
    else if (kind === 'crimson-dasher') popBonus = 600;
    else popBonus = 500;
  }
  return Math.round((hitBase + popBonus) * mult);
}

export function computeAccuracy(summary: Pick<RunSummary, 'shotsFired' | 'redHits' | 'balloonsPopped'>): number {
  if (summary.shotsFired <= 0) return 0;
  const goodHits = summary.redHits + summary.balloonsPopped;
  return Math.min(100, Math.round((goodHits / summary.shotsFired) * 100));
}

export function computeRank(score: number): RankInfo {
  if (score >= 12000) return { grade: 'S+', label: 'EXPRESS ACE', color: '#f59e0b' };
  if (score >= 8500) return { grade: 'S', label: 'METRO LEGEND', color: '#fb923c' };
  if (score >= 5500) return { grade: 'A+', label: 'SHARP BLASTER', color: '#10b981' };
  if (score >= 3200) return { grade: 'A', label: 'PLATFORM PRO', color: '#14b8a6' };
  if (score >= 1500) return { grade: 'B', label: 'COMMUTER HERO', color: '#38bdf8' };
  return { grade: 'C', label: 'TICKET ROOKIE', color: '#cbd5e1' };
}

export function buildEmojiReceipt(summary: RunSummary, challengeUrl: string): string {
  const rank = computeRank(summary.score);
  const acc = computeAccuracy(summary);
  const stopsBar = '🚇'.repeat(Math.min(6, summary.stationsReached));
  const popsBar = '🔴'.repeat(Math.min(8, Math.max(1, Math.ceil(summary.redPops / 2))));
  const cleanTag = summary.friendlyHits === 0 ? '✨ 0 Friendly Hits!' : `💚 ${summary.friendlyHits} oops`;
  const lines = [
    `🚇 FOAM METRO! · ${summary.seed}`,
    `🏆 ${summary.score.toLocaleString()} pts (${rank.grade} ${rank.label})`,
    `${stopsBar} ${summary.stationsReached} station${summary.stationsReached === 1 ? '' : 's'} · ${acc}% acc`,
    `${popsBar} ${summary.redPops} popped · 🔥 ${summary.bestStreak} streak · ${cleanTag}`,
    `Can you beat my run? ${challengeUrl}`,
  ];
  return lines.join('\n');
}
