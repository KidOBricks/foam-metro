import type { GhostKind } from './entities';

export const BASE_ROUND_SECONDS = 60;
export const STATION_CLEAR_BONUS = 200;
export const STATION_TIME_BONUS = 8;
export const FRIENDLY_PENALTY = -100;
export const GOLD_BALLOON_TIME_BONUS = 3;
export const BOSS_POP_TIME_BONUS = 7;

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
  shotsConnected: number;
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
  streakBeforeHit: number,
  stunnedBonus = false
): number {
  if (kind === 'friendly') return FRIENDLY_PENALTY;
  const mult = getComboMultiplier(streakBeforeHit + 1) * (stunnedBonus ? 2 : 1);
  const hitBase = kind === 'crimson-dasher' ? 150 : 100;
  let popBonus = 0;
  if (popped) {
    if (kind === 'conductor-boss') popBonus = 1200;
    else if (kind === 'umbrella-blocker') popBonus = 650;
    else if (kind === 'crimson-dasher') popBonus = 600;
    else popBonus = 500;
  }
  return Math.round((hitBase + popBonus) * mult);
}

export function computeAccuracy(
  summary: Pick<RunSummary, 'shotsFired' | 'shotsConnected'>
): number {
  if (summary.shotsFired <= 0) return 0;
  return Math.min(100, Math.round((summary.shotsConnected / summary.shotsFired) * 100));
}

export function computeRank(score: number): RankInfo {
  if (score >= 15000) return { grade: 'S+', label: 'EXPRESS ACE', color: '#f5b324' };
  if (score >= 10000) return { grade: 'S', label: 'METRO LEGEND', color: '#fb923c' };
  if (score >= 6500) return { grade: 'A+', label: 'SHARP BLASTER', color: '#10b981' };
  if (score >= 3800) return { grade: 'A', label: 'PLATFORM PRO', color: '#14b8a6' };
  if (score >= 1800) return { grade: 'B', label: 'COMMUTER HERO', color: '#38bdf8' };
  return { grade: 'C', label: 'TICKET ROOKIE', color: '#cbd5e1' };
}

export function buildEmojiReceipt(summary: RunSummary, challengeUrl: string): string {
  const rank = computeRank(summary.score);
  const acc = computeAccuracy(summary);
  const stopsBar = '🚇'.repeat(Math.min(6, summary.stationsReached));
  const popsBar = '🔴'.repeat(Math.min(8, Math.max(1, Math.ceil(summary.redPops / 2))));
  const cleanTag =
    summary.friendlyHits === 0 ? '✨ 0 Friendly Hits!' : `⚠️ ${summary.friendlyHits} oops`;
  return [
    `🚇 FOAM METRO! · ${summary.seed}`,
    `🏆 ${summary.score.toLocaleString()} pts (${rank.grade} ${rank.label})`,
    `${stopsBar} ${summary.stationsReached} station${summary.stationsReached === 1 ? '' : 's'} · ${acc}% acc`,
    `${popsBar} ${summary.redPops} popped · 🔥 ${summary.bestStreak} streak · ${cleanTag}`,
    `Can you beat my run? ${challengeUrl}`,
  ].join('\n');
}
