import { computeAccuracy, computeRank, type RunSummary } from '../game/scoring';

const STATION_DOT_COLORS = ['#155c55', '#c6561d', '#198063', '#8d243a', '#1b5899', '#b37e16'];

/**
 * Draws a collectible 1200x630 Subway Metro Pass Score Ticket with
 * glossy red ghost mascot emblem, colored station route dots, rank stamp,
 * and clean untruncated challenge footer.
 */
export function renderMetroTicket(
  canvas: HTMLCanvasElement,
  summary: RunSummary,
  playerName: string,
  _shareUrl: string
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  const rank = computeRank(summary.score);
  const acc = computeAccuracy(summary);

  ctx.clearRect(0, 0, W, H);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#092229');
  bg.addColorStop(1, '#113740');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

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

  // Ticket side punch notches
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
  ctx.fillStyle = '#155c55';
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#f5b324';
  ctx.fillRect(cardX, cardY + 114, cardW, 10);

  // Cute mini glossy red ghost mascot in header
  const gx = cardX + 74;
  const gy = cardY + 58;
  ctx.fillStyle = '#e8c896';
  ctx.beginPath();
  ctx.moveTo(gx - 14, gy - 18);
  ctx.lineTo(gx - 22, gy - 32);
  ctx.lineTo(gx - 6, gy - 23);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(gx + 14, gy - 18);
  ctx.lineTo(gx + 22, gy - 32);
  ctx.lineTo(gx + 6, gy - 23);
  ctx.fill();

  ctx.fillStyle = '#ef2929';
  ctx.beginPath();
  ctx.arc(gx, gy - 4, 22, Math.PI, 0);
  ctx.lineTo(gx + 24, gy + 22);
  ctx.lineTo(gx - 24, gy + 22);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(gx - 8, gy - 2, 5.5, 6.5, 0, 0, Math.PI * 2);
  ctx.ellipse(gx + 8, gy - 2, 5.5, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#18100c';
  ctx.beginPath();
  ctx.arc(gx - 7, gy - 1, 2.8, 0, Math.PI * 2);
  ctx.arc(gx + 7, gy - 1, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f6f1e4';
  ctx.font = '900 52px "Outfit", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('FOAM METRO!', cardX + 118, cardY + 58);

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

  // Main Score Block
  ctx.textAlign = 'left';
  ctx.fillStyle = '#486066';
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  const holder = playerName.trim()
    ? `${playerName.trim().toUpperCase()} · EXPRESS PASS`
    : 'EXPRESS COMMUTER PASS';
  ctx.fillText(holder, cardX + 44, cardY + 162);

  ctx.fillStyle = '#11252b';
  ctx.font = '900 102px "Outfit", system-ui, sans-serif';
  ctx.fillText(summary.score.toLocaleString(), cardX + 42, cardY + 244);

  // Mini colored station route stops line right below score
  const routeY = cardY + 318;
  const stopsToShow = Math.min(6, Math.max(1, summary.stationsReached));
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cardX + 54, routeY);
  ctx.lineTo(cardX + 54 + 5 * 44, routeY);
  ctx.stroke();

  for (let i = 0; i < 6; i++) {
    const cx = cardX + 54 + i * 44;
    const visited = i < stopsToShow;
    ctx.beginPath();
    ctx.arc(cx, routeY, visited ? 12 : 8, 0, Math.PI * 2);
    ctx.fillStyle = visited ? STATION_DOT_COLORS[i] : '#e2e8f0';
    ctx.fill();
    if (visited) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#e62b2b';
  ctx.font = '800 22px "Outfit", system-ui, sans-serif';
  ctx.fillText(
    `${summary.stationsReached} STOP${summary.stationsReached === 1 ? '' : 'S'} CLEARED`,
    cardX + 308,
    routeY + 1
  );

  // Circular Rank Stamp
  const stampX = cardX + cardW - 154;
  const stampY = cardY + 240;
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

  // Perforation line
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = '#c9bfaa';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cardX + 36, H * 0.62);
  ctx.lineTo(cardX + cardW - 36, H * 0.62);
  ctx.stroke();
  ctx.restore();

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

  // Clean untruncated challenge footer
  ctx.fillStyle = '#155c55';
  ctx.font = '800 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    `BEAT MY RUN AT KIDOBRICKS.GITHUB.IO/FOAM-METRO  ·  SEED ${summary.seed}`,
    cardX + 44,
    cardY + cardH - 36
  );
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
