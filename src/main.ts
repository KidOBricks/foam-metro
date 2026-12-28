import './styles/main.css';
import { FoamMetroEngine, type HudSnapshot, type ScorePopupEvent } from './game/engine';
import { buildChallengeUrl, parseChallengeParams } from './game/rng';
import {
  buildEmojiReceipt,
  computeAccuracy,
  computeRank,
  type RunSummary,
} from './game/scoring';
import { canvasToBlob, renderMetroTicket } from './ui/shareCard';

// Modern Web Guidance: conditionally polyfill Invoker Commands ONLY when native support is missing
if (!('commandForElement' in HTMLButtonElement.prototype)) {
  void import('invokers-polyfill');
}

function installDialogClosedByFallback(): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const isOutside = (e: PointerEvent, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dialog)) dialog.close();
    });
  }
}

const copyTimers = new WeakMap<HTMLElement, number>();
let lastCopyAnnouncement = '';

function legacyCopy(text: string): boolean {
  const prev = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement('textarea'), { value: text });
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    prev?.focus({ preventScroll: true });
  }
}

function reportCopyStatus(button: HTMLElement, ok: boolean): void {
  const tip = button.nextElementSibling as HTMLElement | null;
  const prevTimer = copyTimers.get(button);
  if (prevTimer) window.clearTimeout(prevTimer);

  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');

  let message = ok ? 'Copied!' : 'Copy failed';
  if (message === lastCopyAnnouncement) message += '\u00A0';
  lastCopyAnnouncement = message;

  if (tip) tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    if (tip) tip.textContent = message;
  });

  const timer = window.setTimeout(() => {
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    if (tip) tip.textContent = '';
  }, 2000);
  copyTimers.set(button, timer);
}

async function handleCopyCommand(button: HTMLElement, target: HTMLElement): Promise<void> {
  const text = target.matches('input, textarea')
    ? (target as HTMLInputElement | HTMLTextAreaElement).value
    : target.innerText.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopyStatus(button, true);
  } catch {
    reportCopyStatus(button, legacyCopy(text));
  }
}

function installCopyCommands(): void {
  if ('CommandEvent' in window) {
    document.addEventListener(
      'command',
      (event: Event) => {
        const ce = event as Event & { command?: string; source?: HTMLElement };
        if (ce.command === '--copy' && ce.source && event.target instanceof HTMLElement) {
          void handleCopyCommand(ce.source, event.target);
        }
      },
      true
    );
  } else {
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented) return;
      const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[command="--copy"]');
      if (!btn) return;
      const targetId = btn.getAttribute('commandfor');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) void handleCopyCommand(btn, target);
    });
  }
}

function getBestScore(): number {
  return Number(localStorage.getItem('foam-metro-best') || '0') || 0;
}

function saveBestScore(score: number): boolean {
  if (score > getBestScore()) {
    localStorage.setItem('foam-metro-best', String(score));
    return true;
  }
  return false;
}

function getDailyKey(): string {
  const now = new Date();
  return `foam-metro-daily-${now.getUTCFullYear()}-${now.getUTCMonth() + 1}-${now.getUTCDate()}`;
}

function getDailyBest(): number {
  return Number(localStorage.getItem(getDailyKey()) || '0') || 0;
}

function saveDailyBest(score: number): void {
  if (score > getDailyBest()) {
    localStorage.setItem(getDailyKey(), String(score));
  }
}

async function requestLandscapeFullscreen(): Promise<void> {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orient && typeof orient.lock === 'function') {
      await orient.lock('landscape');
    }
  } catch {
    // Gracefully ignored if browser disallows programmatic orientation lock
  }
}

installDialogClosedByFallback();
installCopyCommands();

const stage = document.getElementById('stage')!;
const popupLayer = document.getElementById('popup-layer')!;
const transitionWipeEl = document.getElementById('transition-wipe')!;
const damageVignetteEl = document.getElementById('damage-vignette')!;
const stationBanner = document.getElementById('station-banner')!;
const bannerTitle = document.getElementById('banner-title')!;
const bannerSub = document.getElementById('banner-sub')!;

const titleOverlay = document.getElementById('title-overlay')!;
const challengeBanner = document.getElementById('challenge-banner')!;
const challengeText = document.getElementById('challenge-text')!;
const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
const btnTutorial = document.getElementById('btn-tutorial') as HTMLButtonElement;
const btnDaily = document.getElementById('btn-daily') as HTMLButtonElement;
const btnLockLandscape = document.getElementById('btn-lock-landscape') as HTMLButtonElement;
const btnFullscreen = document.getElementById('btn-fullscreen') as HTMLButtonElement;
const bestScoreBadge = document.getElementById('best-score-badge')!;
const dailyBestBadge = document.getElementById('daily-best-badge')!;

const hud = document.getElementById('hud')!;
const hudLineCode = document.getElementById('hud-line-code')!;
const hudStationName = document.getElementById('hud-station-name')!;
const hudWavePips = document.getElementById('hud-wave-pips')!;
const hudWaveLabel = document.getElementById('hud-wave-label')!;
const hudScoreCluster = document.getElementById('hud-score-cluster')!;
const hudScore = document.getElementById('hud-score')!;
const hudCombo = document.getElementById('hud-combo')!;
const hudTimer = document.getElementById('hud-timer')!;
const hudTimerFill = document.getElementById('hud-timer-fill')!;
const hudTargetChip = document.getElementById('hud-target-chip')!;
const tutorialBar = document.getElementById('tutorial-bar')!;
const tutStepTag = document.getElementById('tut-step-tag')!;
const tutTitle = document.getElementById('tut-title')!;
const tutHint = document.getElementById('tut-hint')!;
const btnSkipTutorial = document.getElementById('btn-skip-tutorial') as HTMLButtonElement;

const bossBar = document.getElementById('boss-bar')!;
const bossNameEl = document.getElementById('boss-name')!;
const bossHpLabel = document.getElementById('boss-hp-label')!;
const bossFill = document.getElementById('boss-fill')!;

const hudModBadge = document.getElementById('hud-mod-badge')!;
const hudFrenzyBadge = document.getElementById('hud-frenzy-badge')!;
const hudAmmoText = document.getElementById('hud-ammo-text')!;
const hudDashChip = document.getElementById('hud-dash-chip')!;
const hudAmmoPips = document.getElementById('hud-ammo-pips')!;

const crosshair = document.getElementById('crosshair')!;
const chargeRing = crosshair.querySelector('.charge-ring')!;
const chargeArc = document.getElementById('charge-arc')!;
const hitmarker = document.getElementById('hitmarker')!;

const btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
const iconSoundOn = document.getElementById('icon-sound-on')!;
const iconSoundOff = document.getElementById('icon-sound-off')!;
const btnReload = document.getElementById('btn-reload') as HTMLButtonElement;

const guideDialog = document.getElementById('guide-dialog') as HTMLDialogElement;
const btnGuideBootcamp = document.getElementById('btn-guide-bootcamp') as HTMLButtonElement;

const pauseDialog = document.getElementById('pause-dialog') as HTMLDialogElement;
const btnPauseSkipTut = document.getElementById('btn-pause-skip-tut') as HTMLButtonElement;
const sensSlider = document.getElementById('sens-slider') as HTMLInputElement;
const sensReadout = document.getElementById('sens-readout')!;
const pauseSeedCode = document.getElementById('pause-seed-code')!;
const btnRestartSeed = document.getElementById('btn-restart-seed') as HTMLButtonElement;
const btnQuitTitle = document.getElementById('btn-quit-title') as HTMLButtonElement;

const gameoverDialog = document.getElementById('gameover-dialog') as HTMLDialogElement;
const goKicker = document.getElementById('go-kicker')!;
const goRankPill = document.getElementById('go-rank-pill')!;
const goVerdict = document.getElementById('go-challenge-verdict')!;
const ticketCanvas = document.getElementById('ticket-canvas') as HTMLCanvasElement;
const goScore = document.getElementById('go-score')!;
const goStations = document.getElementById('go-stations')!;
const goPops = document.getElementById('go-pops')!;
const goAccuracy = document.getElementById('go-accuracy')!;
const goStreak = document.getElementById('go-streak')!;
const playerNameInput = document.getElementById('player-name-input') as HTMLInputElement;
const shareUrlField = document.getElementById('share-url-field') as HTMLInputElement;
const emojiReceiptField = document.getElementById('emoji-receipt-field') as HTMLTextAreaElement;
const btnNativeShare = document.getElementById('btn-native-share') as HTMLButtonElement;
const btnDownloadTicket = document.getElementById('btn-download-ticket') as HTMLButtonElement;
const btnPlayAgain = document.getElementById('btn-play-again') as HTMLButtonElement;
const btnRematch = document.getElementById('btn-rematch') as HTMLButtonElement;
const btnGoTitle = document.getElementById('btn-go-title') as HTMLButtonElement;

const touchMovePad = document.getElementById('touch-move-pad')!;
const touchMoveKnob = document.getElementById('touch-move-knob')!;
const btnTouchDash = document.getElementById('btn-touch-dash') as HTMLButtonElement;
const btnTouchMega = document.getElementById('btn-touch-mega') as HTMLButtonElement;
const btnTouchFire = document.getElementById('btn-touch-fire') as HTMLButtonElement;

const incomingChallenge = parseChallengeParams(window.location.search);
if (incomingChallenge) {
  challengeBanner.classList.remove('hidden');
  const who = incomingChallenge.challengerName ?? 'A friend';
  const scorePart =
    incomingChallenge.targetScore !== null
      ? `scored ${incomingChallenge.targetScore.toLocaleString()} pts`
      : 'challenged you';
  const stopPart =
    incomingChallenge.targetStations !== null
      ? ` (${incomingChallenge.targetStations} stops)`
      : '';
  challengeText.textContent = `${who} ${scorePart}${stopPart} on seed ${incomingChallenge.seed}. Can you beat them?`;
  btnPlay.textContent = 'Accept Challenge';
}

playerNameInput.value = localStorage.getItem('foam-metro-name') || '';

let bannerTimer = 0;
let hitmarkerTimer = 0;
let vignetteTimer = 0;
let lastSummary: RunSummary | null = null;
let lastHudState: HudSnapshot['state'] = 'title';
let suppressPauseResume = false;

function refreshTitleBadges(): void {
  const best = getBestScore();
  const daily = getDailyBest();
  bestScoreBadge.textContent = `Best: ${best.toLocaleString()}`;
  dailyBestBadge.textContent = daily > 0 ? `Today: ${daily.toLocaleString()}` : 'Today: —';
}
refreshTitleBadges();

function updateMuteIcon(muted: boolean): void {
  iconSoundOn.classList.toggle('hidden', muted);
  iconSoundOff.classList.toggle('hidden', !muted);
  btnMute.setAttribute('aria-pressed', String(muted));
}

function showBanner(title: string, subtitle: string, accent = '#187a6e'): void {
  bannerTitle.textContent = title;
  bannerSub.textContent = subtitle;
  stationBanner.style.borderTopColor = accent;
  stationBanner.classList.add('visible');
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => {
    stationBanner.classList.remove('visible');
  }, 2400);
}

function flashVignette(): void {
  damageVignetteEl.classList.add('show');
  window.clearTimeout(vignetteTimer);
  vignetteTimer = window.setTimeout(() => {
    damageVignetteEl.classList.remove('show');
  }, 260);
}

function spawnScorePopup(ev: ScorePopupEvent): void {
  const el = document.createElement('div');
  el.className = `score-popup ${ev.tone}`;
  el.textContent = ev.text;
  el.style.left = `${ev.x}px`;
  el.style.top = `${ev.y}px`;
  popupLayer.appendChild(el);
  window.setTimeout(() => el.remove(), 860);
}

function flashHitMarker(tone: 'hit' | 'pop' | 'penalty' | 'balloon' | 'shield'): void {
  hitmarker.className = `hitmarker show ${tone}`;
  window.clearTimeout(hitmarkerTimer);
  hitmarkerTimer = window.setTimeout(() => {
    hitmarker.classList.remove('show');
  }, 150);
}

function renderShareArtifacts(summary: RunSummary): void {
  const playerName = playerNameInput.value.trim();
  const url = buildChallengeUrl(window.location.href, {
    seed: summary.seed,
    score: summary.score,
    stations: summary.stationsReached,
    playerName,
  });
  shareUrlField.value = url;
  emojiReceiptField.value = buildEmojiReceipt(summary, url);
  renderMetroTicket(ticketCanvas, summary, playerName, url);
}

function openGameOver(summary: RunSummary): void {
  lastSummary = summary;
  const isNewBest = saveBestScore(summary.score);
  if (summary.isDaily) saveDailyBest(summary.score);
  refreshTitleBadges();

  const rank = computeRank(summary.score);
  const acc = computeAccuracy(summary);

  goKicker.textContent = isNewBest
    ? 'NEW PERSONAL BEST!'
    : summary.isDaily
    ? 'DAILY COMMUTE COMPLETE'
    : 'SHIFT COMPLETE';
  goRankPill.textContent = rank.grade;
  goRankPill.style.backgroundColor = rank.color;

  goScore.textContent = summary.score.toLocaleString();
  goStations.textContent = String(summary.stationsReached);
  goPops.textContent = String(summary.redPops);
  goAccuracy.textContent = `${acc}%`;
  goStreak.textContent = String(summary.bestStreak);

  if (summary.targetScore !== null) {
    const diff = summary.score - summary.targetScore;
    const who = summary.challengerName ?? 'Your friend';
    goVerdict.classList.remove('hidden', 'won', 'lost');
    if (diff > 0) {
      goVerdict.classList.add('won');
      goVerdict.textContent = `Victory! You beat ${who} by +${diff.toLocaleString()} points on seed ${summary.seed}!`;
    } else if (diff === 0) {
      goVerdict.classList.add('won');
      goVerdict.textContent = `Exact tie with ${who} at ${summary.score.toLocaleString()} pts!`;
    } else {
      goVerdict.classList.add('lost');
      goVerdict.textContent = `${Math.abs(diff).toLocaleString()} pts short of ${who}'s ${summary.targetScore.toLocaleString()}. Try a Rematch on seed ${summary.seed}!`;
    }
  } else {
    goVerdict.classList.add('hidden');
  }

  renderShareArtifacts(summary);
  if (!gameoverDialog.open) gameoverDialog.showModal();
}

const CHARGE_CIRCUMFERENCE = 119.4;

function renderHud(snap: HudSnapshot): void {
  const active = snap.state === 'playing' || snap.state === 'transition' || snap.state === 'tutorial';
  titleOverlay.classList.toggle('hidden', snap.state !== 'title');
  hud.classList.toggle('hidden', !active);
  btnPause.classList.toggle('hidden', snap.state !== 'playing' && snap.state !== 'tutorial');

  transitionWipeEl.style.opacity = String(snap.transitionWipe);

  if (snap.pointerLocked) {
    crosshair.style.left = '50%';
    crosshair.style.top = '50%';
  }

  if (snap.state === 'paused' && !pauseDialog.open) {
    pauseSeedCode.textContent = snap.seed;
    btnPauseSkipTut.classList.toggle('hidden', snap.stateBeforePause !== 'tutorial');
    pauseDialog.showModal();
  }
  lastHudState = snap.state;
  if (!active) return;

  const isTutorial = snap.state === 'tutorial' && snap.tutorial !== null;
  hudScoreCluster.classList.toggle('hidden', isTutorial);
  tutorialBar.classList.toggle('hidden', !isTutorial);
  if (isTutorial && snap.tutorial) {
    tutStepTag.textContent = `BOOTCAMP ${snap.tutorial.step} / ${snap.tutorial.total}`;
    tutTitle.textContent = snap.tutorial.title;
    tutHint.textContent = snap.tutorial.hint;
  }

  // Boss HP bar
  if (snap.boss) {
    bossBar.classList.remove('hidden');
    bossNameEl.textContent = snap.boss.phase2
      ? `${snap.boss.name.toUpperCase()} · PHASE 2!`
      : snap.boss.name.toUpperCase();
    bossHpLabel.textContent = `${snap.boss.hp} / ${snap.boss.maxHp} HP`;
    bossFill.style.width = `${Math.max(0, (snap.boss.hp / snap.boss.maxHp) * 100)}%`;
  } else {
    bossBar.classList.add('hidden');
  }

  // Dynamic crosshair classes
  crosshair.classList.toggle('target-hostile', snap.reticleTarget === 'hostile');
  crosshair.classList.toggle('target-friendly', snap.reticleTarget === 'friendly');
  crosshair.classList.toggle('target-prop', snap.reticleTarget === 'prop');
  crosshair.classList.toggle('mod-scatter', snap.activeMod === 'scatter');

  hudLineCode.textContent = snap.station.code;
  hudLineCode.style.backgroundColor = snap.station.accentHex;
  hudStationName.textContent = snap.station.name;
  hudWaveLabel.textContent = `${snap.popsInStation} / ${snap.popsRequired}`;

  if (hudWavePips.childElementCount !== snap.popsRequired) {
    hudWavePips.innerHTML = '';
    for (let i = 0; i < snap.popsRequired; i++) {
      const pip = document.createElement('span');
      pip.className = 'wave-pip';
      hudWavePips.appendChild(pip);
    }
  }
  for (let i = 0; i < hudWavePips.children.length; i++) {
    hudWavePips.children[i].classList.toggle('filled', i < snap.popsInStation);
  }

  hudScore.textContent = snap.score.toLocaleString();
  if (snap.multiplier > 1) {
    hudCombo.classList.remove('hidden');
    hudCombo.textContent = `${snap.multiplier}x · ${snap.streak}`;
  } else {
    hudCombo.classList.add('hidden');
  }

  hudTimer.textContent = `${snap.timeLeft.toFixed(1)}s`;
  hudTimer.classList.toggle('urgent', snap.timeLeft <= 10);
  const pct = Math.min(100, Math.max(0, (snap.timeLeft / 60) * 100));
  hudTimerFill.style.width = `${pct}%`;
  hudTimerFill.classList.toggle('warn', snap.timeLeft <= 20 && snap.timeLeft > 10);
  hudTimerFill.classList.toggle('urgent', snap.timeLeft <= 10);

  if (snap.targetScore !== null) {
    hudTargetChip.classList.remove('hidden');
    const ahead = snap.score > snap.targetScore;
    hudTargetChip.textContent = ahead
      ? `Beating target (${snap.targetScore.toLocaleString()})!`
      : `Target: ${snap.targetScore.toLocaleString()}`;
  } else {
    hudTargetChip.classList.add('hidden');
  }

  const charging = snap.chargeRatio > 0.04;
  chargeRing.classList.toggle('active', charging);
  chargeArc.style.strokeDashoffset = String(CHARGE_CIRCUMFERENCE * (1 - snap.chargeRatio));
  chargeArc.classList.toggle('ready', snap.chargeRatio >= 0.95);

  const hasMod = snap.activeMod !== 'standard' && snap.modTimeLeft > 0;
  hudModBadge.classList.toggle('hidden', !hasMod);
  if (hasMod) {
    const label =
      snap.activeMod === 'scatter'
        ? '3× SCATTER'
        : snap.activeMod === 'minigun'
        ? 'MINIGUN'
        : 'RICOCHET';
    hudModBadge.textContent = `${label} ${snap.modTimeLeft.toFixed(1)}s`;
  }

  const frenzy = snap.frenzyLeft > 0;
  hudFrenzyBadge.classList.toggle('hidden', !frenzy);
  if (frenzy) {
    hudFrenzyBadge.textContent = `FRENZY ${snap.frenzyLeft.toFixed(1)}s`;
  }

  const unlimited = frenzy || snap.activeMod === 'minigun';
  if (unlimited) {
    hudAmmoText.textContent = 'UNLIMITED DARTS';
  } else if (snap.reloading) {
    hudAmmoText.textContent = 'RELOADING…';
  } else {
    hudAmmoText.textContent = `${snap.ammo} / ${snap.maxAmmo} DARTS`;
  }

  hudDashChip.classList.toggle('cooldown', !snap.dashReady);
  hudDashChip.textContent = snap.dashReady ? 'DASH READY (Shift)' : 'DASH RECHARGING';

  if (hudAmmoPips.childElementCount !== snap.maxAmmo) {
    hudAmmoPips.innerHTML = '';
    for (let i = 0; i < snap.maxAmmo; i++) {
      const p = document.createElement('span');
      p.className = 'ammo-pip';
      hudAmmoPips.appendChild(p);
    }
  }
  for (let i = 0; i < hudAmmoPips.children.length; i++) {
    const pip = hudAmmoPips.children[i];
    pip.classList.toggle('spent', !unlimited && i >= snap.ammo);
    pip.classList.toggle('frenzy', unlimited);
  }
}

const engine = new FoamMetroEngine(
  stage,
  {
    onHudUpdate: renderHud,
    onScorePopup: spawnScorePopup,
    onHitMarker: flashHitMarker,
    onVignette: flashVignette,
    onBanner: showBanner,
    onGameOver: openGameOver,
  },
  incomingChallenge
);

updateMuteIcon(engine.audio.isMuted());
sensSlider.value = String(engine.getSensitivityScale());
sensReadout.textContent = `${engine.getSensitivityScale().toFixed(1)}×`;

window.addEventListener('mousemove', (e) => {
  if (lastHudState !== 'playing' && lastHudState !== 'tutorial') return;
  if (document.pointerLockElement) {
    crosshair.style.left = '50%';
    crosshair.style.top = '50%';
  } else {
    crosshair.style.left = `${e.clientX}px`;
    crosshair.style.top = `${e.clientY}px`;
  }
});

btnPlay.addEventListener('click', () => {
  crosshair.style.left = '50%';
  crosshair.style.top = '50%';
  engine.startRun(incomingChallenge ? 'challenge' : 'quick');
});

btnTutorial.addEventListener('click', () => {
  crosshair.style.left = '50%';
  crosshair.style.top = '50%';
  engine.startTutorial();
});

btnGuideBootcamp.addEventListener('click', () => {
  guideDialog.close();
  crosshair.style.left = '50%';
  crosshair.style.top = '50%';
  engine.startTutorial();
});

btnSkipTutorial.addEventListener('click', () => {
  engine.startRun('quick');
});

btnDaily.addEventListener('click', () => {
  crosshair.style.left = '50%';
  crosshair.style.top = '50%';
  engine.startRun('daily');
});

btnLockLandscape.addEventListener('click', () => {
  void requestLandscapeFullscreen();
});

btnFullscreen.addEventListener('click', () => {
  if (document.fullscreenElement) {
    void document.exitFullscreen?.();
  } else {
    void requestLandscapeFullscreen();
  }
});

btnMute.addEventListener('click', () => {
  updateMuteIcon(engine.audio.toggleMute());
});

btnPause.addEventListener('click', () => {
  engine.pause();
});

btnReload.addEventListener('click', () => {
  engine.triggerManualReload();
});

sensSlider.addEventListener('input', () => {
  const v = Number(sensSlider.value);
  sensReadout.textContent = `${v.toFixed(1)}×`;
  engine.setSensitivityScale(v);
});

pauseDialog.addEventListener('close', () => {
  if (suppressPauseResume) {
    suppressPauseResume = false;
    return;
  }
  if (lastHudState === 'paused') engine.resume();
});

btnPauseSkipTut.addEventListener('click', () => {
  suppressPauseResume = true;
  pauseDialog.close();
  engine.startRun('quick');
});

btnRestartSeed.addEventListener('click', () => {
  suppressPauseResume = true;
  pauseDialog.close();
  engine.startRun('rematch');
});

btnQuitTitle.addEventListener('click', () => {
  suppressPauseResume = true;
  pauseDialog.close();
  engine.returnToTitle();
});

playerNameInput.addEventListener('input', () => {
  localStorage.setItem('foam-metro-name', playerNameInput.value.trim().slice(0, 18));
  if (lastSummary) renderShareArtifacts(lastSummary);
});

btnNativeShare.addEventListener('click', async () => {
  if (!lastSummary) return;
  const shareUrl = shareUrlField.value;
  const text = emojiReceiptField.value;

  if (typeof navigator.share === 'function') {
    try {
      const blob = await canvasToBlob(ticketCanvas);
      const file = blob ? new File([blob], `foam-metro-${lastSummary.seed}.png`, { type: 'image/png' }) : null;
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: 'Foam Metro! Challenge', text, url: shareUrl, files: [file] });
        return;
      }
      await navigator.share({ title: 'Foam Metro! Challenge', text, url: shareUrl });
      return;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
    }
  }
  const copyBtn = document.getElementById('btn-copy-link');
  if (copyBtn) void handleCopyCommand(copyBtn, shareUrlField);
});

btnDownloadTicket.addEventListener('click', async () => {
  if (!lastSummary) return;
  const blob = await canvasToBlob(ticketCanvas);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `foam-metro-${lastSummary.seed}-${lastSummary.score}.png`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});

btnPlayAgain.addEventListener('click', () => {
  gameoverDialog.close();
  engine.startRun('quick');
});

btnRematch.addEventListener('click', () => {
  gameoverDialog.close();
  engine.startRun('rematch');
});

btnGoTitle.addEventListener('click', () => {
  gameoverDialog.close();
  engine.returnToTitle();
});

// Ergonomic Landscape Twin-Thumb Touch Controls
let padTouchId: number | null = null;
const padRadius = 30;

touchMovePad.addEventListener(
  'touchstart',
  (e) => {
    const t = e.changedTouches[0];
    if (!t) return;
    padTouchId = t.identifier;
    updateThumbstick(t);
  },
  { passive: true }
);

touchMovePad.addEventListener(
  'touchmove',
  (e) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === padTouchId) updateThumbstick(t);
    }
  },
  { passive: true }
);

const resetThumbstick = () => {
  padTouchId = null;
  touchMoveKnob.style.transform = 'translate(0px, 0px)';
  engine.setVirtualMove(0, 0);
};

touchMovePad.addEventListener('touchend', resetThumbstick, { passive: true });
touchMovePad.addEventListener('touchcancel', resetThumbstick, { passive: true });

function updateThumbstick(t: Touch): void {
  const rect = touchMovePad.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = t.clientX - cx;
  let dy = t.clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > padRadius) {
    dx = (dx / dist) * padRadius;
    dy = (dy / dist) * padRadius;
  }
  touchMoveKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  engine.setVirtualMove(dx / padRadius, dy / padRadius);
}

btnTouchDash.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    engine.triggerDash();
  },
  { passive: false }
);

btnTouchMega.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    engine.setMegaCharge(true, true);
  },
  { passive: false }
);
btnTouchMega.addEventListener('touchend', () => engine.setMegaCharge(false, true), { passive: true });
btnTouchMega.addEventListener('touchcancel', () => engine.setMegaCharge(false, true), { passive: true });

btnTouchFire.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    engine.setTouchFire(true);
  },
  { passive: false }
);
btnTouchFire.addEventListener('touchend', () => engine.setTouchFire(false), { passive: true });
btnTouchFire.addEventListener('touchcancel', () => engine.setTouchFire(false), { passive: true });
