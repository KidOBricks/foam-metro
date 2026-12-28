import { computeAccuracy, computeRank, type RunSummary } from '../game/scoring';

/**
 * Draws a crisp, collectible 1200x630 Subway Metro Pass Score Ticket
 * onto a canvas for instant preview, PNG download, and Web Share API sharing.
 */
export function renderMetroTicket(
  canvas: HTMLCanvasElement,
  summary: RunSummary,
  playerName: string,
  shareUrl: string
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  const rank = computeRank(summary.score);
  const acc = computeAccuracy(summary);

  ctx.clearRect(0, 0, W, H);

  // Outer deep metro teal backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#092229');
  bg.addColorStop(1, '#113740');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Inner cream subway enamel ticket card with side ticket notches
  const pad = 34;
  const cardX = pad;
  const cardY = pad;
  const cardW = W - pad * 2;
  const cardH = H - pad * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = '#f6f1e4';
  ctx.fill();
  ctx.restore();

  // Ticket punch notches left & right
  ctx.fillStyle = '#0d2c34';
  for (const nx of [cardX, cardX + cardW]) {
    ctx.beginPath();
    ctx.arc(nx, H * 0.62, 24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Top emerald subway header band
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, 114, [28, 28, 0, 0]);
  ctx.fillStyle = '#155e57';
  ctx.fill();
  ctx.restore();

  // Golden thin metro stripe under header
  ctx.fillStyle = '#f5b324';
  ctx.fillRect(cardX, cardY + 114, cardW, 10);

  // Header typography
  ctx.fillStyle = '#f6f1e4';
  ctx.font = '900 54px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('FOAM METRO!', cardX + 42, cardY + 58);

  // Seed pill on top right
  const seedLabel = `SEED · ${summary.seed}`;
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const seedW = ctx.measureText(seedLabel).width + 38;
  ctx.fillStyle = 'rgba(7, 26, 31, 0.45)';
  ctx.beginPath();
  ctx.roundRect(cardX + cardW - seedW - 36, cardY + 34, seedW, 46, 23);
  ctx.fill();
  ctx.fillStyle = '#fef3c7';
  ctx.textAlign = 'center';
  ctx.fillText(seedLabel, cardX + cardW - seedW / 2 - 36, cardY + 58);

  // Main Score Block (left)
  ctx.textAlign = 'left';
  ctx.fillStyle = '#486066';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  const holder = playerName.trim() ? `${playerName.trim().toUpperCase()} · EXPRESS PASS` : 'EXPRESS COMMUTER PASS';
  ctx.fillText(holder, cardX + 44, cardY + 166);

  ctx.fillStyle = '#11252b';
  ctx.font = '900 104px "Outfit", system-ui, sans-serif';
  ctx.fillText(summary.score.toLocaleString(), cardX + 42, cardY + 252);

  ctx.fillStyle = '#e62b2b';
  ctx.font = '800 28px "Outfit", system-ui, sans-serif';
  ctx.fillText('POINTS', cardX + 46, cardY + 318);

  // Circular Rank Stamp (right)
  const stampX = cardX + cardW - 154;
  const stampY = cardY + 242;
  ctx.beginPath();
  ctx.arc(stampX, stampY, 86, 0, Math.PI * 2);
  ctx.fillStyle = rank.color;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#11252b';
  ctx.stroke();

  ctx.fillStyle = '#11252b';
  ctx.font = '900 68px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(rank.grade, stampX, stampY - 6);
  ctx.font = '800 16px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(rank.label, stampX, stampY + 46);

  // Dashed ticket perforation line
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = '#c9bfaa';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cardX + 36, H * 0.62);
  ctx.lineTo(cardX + cardW - 36, H * 0.62);
  ctx.stroke();
  ctx.restore();

  // Bottom Stats Grid
  const stats = [
    { label: 'STATIONS', val: `${summary.stationsReached}` },
    { label: 'RED POPPED', val: `${summary.redPops}` },
    { label: 'ACCURACY', val: `${acc}%` },
    { label: 'BEST STREAK', val: `${summary.bestStreak}` },
    { label: 'FRIENDLY HITS', val: `${summary.friendlyHits}` },
  ];

  const colW = (cardW - 84) / stats.length;
  stats.forEach((s, idx) => {
    const sx = cardX + 44 + idx * colW;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5a7178';
    ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(s.label, sx, H * 0.62 + 52);

    ctx.fillStyle = '#11252b';
    ctx.font = '900 44px "Outfit", system-ui, sans-serif';
    ctx.fillText(s.val, sx, H * 0.62 + 98);
  });

  // Footer URL & Challenge Prompt
  ctx.fillStyle = '#155e57';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  const shortUrl = shareUrl.replace(/^https?:\/\//, '').slice(0, 68);
  ctx.fillText(`CHALLENGE LINK: ${shortUrl}`, cardX + 44, cardY + cardH - 36);
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
