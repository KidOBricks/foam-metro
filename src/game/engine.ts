import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import { FoamBlaster, type BlasterMod } from './blaster';
import {
  BalloonEntity,
  GhostEntity,
  SplatOrbEntity,
  type GhostKind,
  type TargetHitMeta,
} from './entities';
import { ParticlePool } from './particles';
import { generateRunSeed, getDailySeed, SeededRng, type ChallengeInfo } from './rng';
import {
  BASE_ROUND_SECONDS,
  BOSS_POP_TIME_BONUS,
  computeGhostHitPoints,
  FRIENDLY_PENALTY,
  getComboMultiplier,
  GOLD_BALLOON_TIME_BONUS,
  STATION_CLEAR_BONUS,
  STATION_TIME_BONUS,
  type RunSummary,
} from './scoring';
import { getStationForIndex, type StationTheme } from './stations';
import { SubwayStation, type PropHitMeta } from './stationBuilder';

export type GameState = 'title' | 'tutorial' | 'playing' | 'transition' | 'paused' | 'gameover';
export type ReticleTarget = 'none' | 'hostile' | 'friendly' | 'prop';

export interface TutorialStepInfo {
  step: number;
  total: number;
  title: string;
  hint: string;
}

export interface BossHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  phase2: boolean;
}

export interface HudSnapshot {
  state: GameState;
  stateBeforePause: GameState;
  score: number;
  timeLeft: number;
  stationIndex: number;
  station: StationTheme;
  popsInStation: number;
  popsRequired: number;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  streak: number;
  multiplier: number;
  frenzyLeft: number;
  frenzyCharge: number;
  activeMod: BlasterMod;
  modTimeLeft: number;
  chargeRatio: number;
  dashReady: boolean;
  reticleTarget: ReticleTarget;
  boss: BossHudInfo | null;
  transitionWipe: number;
  seed: string;
  isDaily: boolean;
  pointerLocked: boolean;
  targetScore: number | null;
  challengerName: string | null;
  tutorial: TutorialStepInfo | null;
}

export interface ScorePopupEvent {
  x: number;
  y: number;
  text: string;
  tone: 'hit' | 'pop' | 'penalty' | 'bonus' | 'frenzy';
}

export interface EngineCallbacks {
  onHudUpdate(hud: HudSnapshot): void;
  onScorePopup(popup: ScorePopupEvent): void;
  onHitMarker(tone: 'hit' | 'pop' | 'penalty' | 'balloon' | 'shield'): void;
  onVignette(tone: 'penalty' | 'splat'): void;
  onBanner(title: string, subtitle: string, accent?: string): void;
  onGameOver(summary: RunSummary): void;
}

const FRIENDLY_COLORS = [0x22c55e, 0x14b8a6, 0x38bdf8, 0xfacc15] as const;
const MOD_POOL: readonly BlasterMod[] = ['scatter', 'minigun', 'ricochet'];
const FRENZY_HITS_NEEDED = 8;

export class FoamMetroEngine {
  public readonly audio = new SoundEngine();

  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly station: SubwayStation;
  private readonly blaster: FoamBlaster;
  private readonly particles: ParticlePool;
  private readonly raycaster = new THREE.Raycaster();

  private state: GameState = 'title';
  private stateBeforePause: GameState = 'playing';
  private rng = new SeededRng('SOCK-101');
  private seed = generateRunSeed();
  private isDaily = false;
  private challenge: ChallengeInfo | null = null;

  // Input & camera physics
  private lastInputMode: 'pointerlock' | 'mouse' | 'touch' = 'mouse';
  private yaw = 0;
  private pitch = 0;
  private pitchKick = 0;
  private camRoll = 0;
  private dashFovBoost = 0;
  private readonly playerPos = new THREE.Vector3(0, 1.66, 2.2);
  private readonly playerVel = new THREE.Vector3();
  private readonly keys = new Set<string>();
  private virtualMove = { x: 0, y: 0 };
  private dashCooldown = 0;
  private dashBurstTimer = 0;
  private dashDir = new THREE.Vector3();
  private screenShake = 0;
  private sensitivity = 0.0022;
  private pointerLocked = false;
  private mouseNdc = new THREE.Vector2(0, 0);
  private lookTouchId: number | null = null;
  private lastTouchPos = { x: 0, y: 0 };
  private touchMovedDist = 0;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Gameplay counters
  private score = 0;
  private timeLeft = BASE_ROUND_SECONDS;
  private lastWholeSecond = BASE_ROUND_SECONDS;
  private stationIndex = 0;
  private currentTheme: StationTheme = getStationForIndex(0);
  private visitedStations: string[] = [];
  private popsInStation = 0;
  private bossSpawnedInStation = false;
  private redHits = 0;
  private redPops = 0;
  private friendlyHits = 0;
  private balloonsPopped = 0;
  private shotsFired = 0;
  private shotsConnected = 0;
  private streak = 0;
  private bestStreak = 0;
  private frenzyLeft = 0;
  private frenzyCharge = 0;
  private activeMod: BlasterMod = 'standard';
  private modTimeLeft = 0;
  private reticleTarget: ReticleTarget = 'none';

  // Weapon & Charged Mega-Dart
  private readonly maxAmmo = 12;
  private ammo = 12;
  private fireCooldown = 0;
  private reloadTimeLeft = 0;
  private holdingFire = false;
  private chargingMega = false;
  private chargeRatio = 0;
  private chargeChimePlayed = false;

  // Interactive Tutorial
  private tutorialStep = 0;
  private tutorialAdvancing = false;

  // Entities
  private entitiesGroup = new THREE.Group();
  private ghosts: GhostEntity[] = [];
  private balloons: BalloonEntity[] = [];
  private splatOrbs: SplatOrbEntity[] = [];
  private entityCounter = 0;
  private spawnTimer = 0;
  private balloonTimer = 0;
  private hoverCheckAccum = 0;

  // Express transition
  private transitionTimer = 0;
  private readonly transitionDuration = 2.0;
  private transitionSwapped = false;
  private transitionWipe = 0;

  // Loop
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudEmitAccum = 0;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, challenge: ChallengeInfo | null) {
    this.container = container;
    this.callbacks = callbacks;
    this.challenge = challenge;
    if (challenge) {
      this.seed = challenge.seed;
      this.isDaily = challenge.isDaily;
    }

    const savedSens = Number(localStorage.getItem('foam-metro-sens'));
    if (Number.isFinite(savedSens) && savedSens >= 0.5 && savedSens <= 2.5) {
      this.sensitivity = 0.0022 * savedSens;
    }

    // Crisp native hardware MSAA renderer (NO EffectComposer blurring/killing AA or 0.3 FPS choke!)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.domElement.className = 'game-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Foam Metro 3D subway arena');
    container.appendChild(this.renderer.domElement);

    // Subtle studio PMREM environment for candy-glossy ghost highlights without washing out dark subway walls
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.08, 95);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    let wasGunVisible = false;
    this.station = new SubwayStation(
      this.scene,
      this.currentTheme,
      () => {
        wasGunVisible = this.blaster.viewmodel.visible;
        this.blaster.viewmodel.visible = false;
      },
      () => {
        this.blaster.viewmodel.visible = wasGunVisible;
      }
    );
    this.blaster = new FoamBlaster(this.camera, this.scene);
    this.particles = new ParticlePool(this.scene);
    this.scene.add(this.entitiesGroup);

    this.handleResize();
    this.setupTitleDiorama();
    this.bindEvents();
    this.emitHud();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  public getSensitivityScale(): number {
    return Number((this.sensitivity / 0.0022).toFixed(2));
  }

  public setSensitivityScale(scale: number): void {
    const clamped = Math.min(2.5, Math.max(0.5, scale));
    this.sensitivity = 0.0022 * clamped;
    localStorage.setItem('foam-metro-sens', String(clamped));
  }

  public setVirtualMove(x: number, y: number): void {
    this.lastInputMode = 'touch';
    this.virtualMove.x = THREE.MathUtils.clamp(x, -1, 1);
    this.virtualMove.y = THREE.MathUtils.clamp(y, -1, 1);
  }

  public setTouchFire(firing: boolean): void {
    this.lastInputMode = 'touch';
    this.holdingFire = firing;
    if (firing && (this.state === 'playing' || this.state === 'tutorial')) {
      this.audio.unlock();
      this.tryShoot(null, false);
    }
  }

  public setMegaCharge(holding: boolean, fromTouch = false): void {
    if (fromTouch) this.lastInputMode = 'touch';
    if (this.state !== 'playing' && this.state !== 'tutorial') {
      this.chargingMega = false;
      this.chargeRatio = 0;
      this.audio.updateChargeHum(0);
      return;
    }
    this.audio.unlock();
    if (holding) {
      if (!this.chargingMega) {
        this.chargingMega = true;
        this.chargeChimePlayed = false;
      }
    } else if (this.chargingMega) {
      const ready = this.chargeRatio >= 0.42;
      this.chargingMega = false;
      this.chargeRatio = 0;
      this.chargeChimePlayed = false;
      this.audio.updateChargeHum(0);
      if (ready) {
        const useCenter = this.pointerLocked || this.lastInputMode === 'touch';
        this.tryShoot(useCenter ? null : this.mouseNdc, true);
      }
    }
  }

  public triggerDash(): void {
    if (this.state !== 'playing' && this.state !== 'tutorial') return;
    if (this.dashCooldown > 0) return;

    const moveZ =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) -
      this.virtualMove.y;
    const moveX =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
      this.virtualMove.x;

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    // Only default sideways when standing completely still (never corrupt forward W dash!)
    const dirX = moveX === 0 && moveZ === 0 ? 1 : moveX;
    const dir = new THREE.Vector3().addScaledVector(forward, moveZ).addScaledVector(right, dirX);
    if (dir.lengthSq() > 0.001) dir.normalize();

    this.dashDir.copy(dir);
    this.dashBurstTimer = 0.17;
    this.dashCooldown = 1.2;
    this.dashFovBoost = this.reducedMotion ? 0 : 4.5;
    this.camRoll = this.reducedMotion ? 0 : -dirX * 0.055;
    this.blaster.triggerDashTilt(dirX);
    this.audio.playDash();

    if (this.state === 'tutorial' && this.tutorialStep === 3) {
      this.completeTutorialStep();
    }
    this.emitHud();
  }

  public triggerManualReload(): void {
    if (this.state !== 'playing' && this.state !== 'tutorial') return;
    if (this.reloadTimeLeft > 0 || this.ammo >= this.maxAmmo) return;
    this.startReload();
  }

  public startTutorial(): void {
    this.audio.unlock();
    this.resetCommonRunState();
    this.state = 'tutorial';
    this.stateBeforePause = 'tutorial';
    this.tutorialStep = 0;
    this.tutorialAdvancing = false;
    this.station.updateTheme(this.scene, this.currentTheme);
    this.setupTutorialStage(0);
    this.requestPointerLockSafe();
    this.emitHud();
  }

  private setupTutorialStage(step: number): void {
    this.clearEntities();
    this.tutorialStep = step;
    this.tutorialAdvancing = false;
    this.ammo = this.maxAmmo;
    this.reloadTimeLeft = 0;

    if (step === 0) {
      this.addGhost(
        new GhostEntity({
          id: 'tut-red',
          kind: 'red-grump',
          position: new THREE.Vector3(0.2, 1.56, -5.0),
          swayAmpX: 0.48,
          swayAmpZ: 0.08,
          swaySpeed: 0.85,
          bobPhase: 0,
        })
      );
      this.callbacks.onBanner('BOOTCAMP 1/4: BLAST RED', 'Hit the red ghost 3 times — watch darts stick & pop!', '#e62b2b');
    } else if (step === 1) {
      this.addGhost(
        new GhostEntity({
          id: 'tut-umb',
          kind: 'umbrella-blocker',
          position: new THREE.Vector3(0.15, 1.55, -5.5),
          swayAmpX: 0.35,
          swayAmpZ: 0.08,
          swaySpeed: 0.65,
          bobPhase: 0.4,
        })
      );
      this.callbacks.onBanner('BOOTCAMP 2/4: MEGA-DART', 'Hold Right-Click (or F / MEGA) until gold, then release!', '#f5b324');
    } else if (step === 2) {
      this.station.setVendingReady(true);
      const b = new BalloonEntity({
        id: 'tut-gold',
        kind: 'gold-time',
        position: new THREE.Vector3(0.4, 2.7, -5.2),
        phase: 0,
      });
      this.balloons.push(b);
      this.entitiesGroup.add(b.group);
      this.callbacks.onBanner('BOOTCAMP 3/4: BOOSTS & MODS', 'Pop the Gold Balloon (+3s) or shoot FOAM-O-MAT on the right!', '#14b8a6');
    } else if (step === 3) {
      // Friendly commuter standing in front of a Red Grump -> Dash sideways to flank!
      this.addGhost(
        new GhostEntity({
          id: 'tut-green',
          kind: 'friendly',
          position: new THREE.Vector3(0.0, 1.48, -4.4),
          friendlyColorHex: 0x22c55e,
          swayAmpX: 0.15,
          swayAmpZ: 0.05,
          swaySpeed: 0.7,
          bobPhase: 1,
        })
      );
      this.addGhost(
        new GhostEntity({
          id: 'tut-red-back',
          kind: 'red-grump',
          position: new THREE.Vector3(0.0, 1.65, -7.2),
          swayAmpX: 0.25,
          swayAmpZ: 0.05,
          swaySpeed: 0.7,
          bobPhase: 0,
        })
      );
      this.callbacks.onBanner('BOOTCAMP 4/4: DASH TO FLANK', 'Tap SHIFT (or DASH) to zip sideways past the green commuter!', '#22c55e');
    }
    this.emitHud();
  }

  private completeTutorialStep(): void {
    if (this.tutorialAdvancing) return;
    this.tutorialAdvancing = true;
    if (this.tutorialStep < 3) {
      window.setTimeout(() => {
        if (this.state === 'tutorial') this.setupTutorialStage(this.tutorialStep + 1);
      }, 720);
    } else {
      localStorage.setItem('foam-metro-tut-done', '1');
      this.audio.playStationChime(false);
      this.callbacks.onBanner('BOOTCAMP COMPLETE!', 'Launching your 60-second Express Run…', '#f5b324');
      window.setTimeout(() => {
        if (this.state === 'tutorial') this.startRun('quick');
      }, 1050);
    }
  }

  private resetCommonRunState(): void {
    this.score = 0;
    this.timeLeft = BASE_ROUND_SECONDS;
    this.lastWholeSecond = BASE_ROUND_SECONDS;
    this.stationIndex = 0;
    this.currentTheme = getStationForIndex(0);
    this.visitedStations = [this.currentTheme.name];
    this.popsInStation = 0;
    this.bossSpawnedInStation = false;
    this.redHits = 0;
    this.redPops = 0;
    this.friendlyHits = 0;
    this.balloonsPopped = 0;
    this.shotsFired = 0;
    this.shotsConnected = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.frenzyLeft = 0;
    this.frenzyCharge = 0;
    this.activeMod = 'standard';
    this.modTimeLeft = 0;
    this.ammo = this.maxAmmo;
    this.reloadTimeLeft = 0;
    this.fireCooldown = 0;
    this.holdingFire = false;
    this.chargingMega = false;
    this.chargeRatio = 0;
    this.dashCooldown = 0;
    this.dashBurstTimer = 0;
    this.transitionTimer = 0;
    this.transitionSwapped = false;
    this.transitionWipe = 0;
    this.audio.updateChargeHum(0);

    this.playerPos.set(0, 1.66, 2.2);
    this.playerVel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = -0.02;
    this.pitchKick = 0;
    this.camRoll = 0;
    this.camera.position.copy(this.playerPos);
    this.blaster.viewmodel.visible = true;
    this.blaster.clearDarts();
    this.particles.clear();
    this.station.setTrainPhase(-36, false, false);
  }

  public startRun(mode: 'quick' | 'daily' | 'challenge' | 'rematch'): void {
    this.audio.unlock();

    if (mode === 'daily') {
      this.seed = getDailySeed();
      this.isDaily = true;
      this.challenge = null;
    } else if (mode === 'challenge' && this.challenge) {
      this.seed = this.challenge.seed;
      this.isDaily = this.challenge.isDaily;
    } else if (mode === 'rematch') {
      // Keep seed & challenge
    } else {
      this.seed = generateRunSeed();
      this.isDaily = false;
      this.challenge = null;
    }

    this.rng = new SeededRng(this.seed);
    this.resetCommonRunState();

    this.station.updateTheme(this.scene, this.currentTheme);
    this.clearEntities();
    this.populateInitialWave();

    this.state = 'playing';
    this.stateBeforePause = 'playing';
    this.callbacks.onBanner(
      this.currentTheme.name,
      `Pop ${this.currentTheme.popsRequired} red ghosts to board the Express!`,
      this.currentTheme.accentHex
    );
    this.audio.playStationChime(false);
    this.requestPointerLockSafe();
    this.emitHud();
  }

  public pause(): void {
    if (this.state !== 'playing' && this.state !== 'tutorial') return;
    this.stateBeforePause = this.state;
    this.state = 'paused';
    this.holdingFire = false;
    this.chargingMega = false;
    this.chargeRatio = 0;
    this.audio.updateChargeHum(0);
    this.keys.clear();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public resume(): void {
    if (this.state !== 'paused') return;
    this.state = this.stateBeforePause === 'tutorial' ? 'tutorial' : 'playing';
    this.lastTime = performance.now();
    this.requestPointerLockSafe();
    this.emitHud();
  }

  public returnToTitle(): void {
    this.state = 'title';
    this.holdingFire = false;
    this.chargingMega = false;
    this.chargeRatio = 0;
    this.audio.updateChargeHum(0);
    this.keys.clear();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.currentTheme = getStationForIndex(0);
    this.station.updateTheme(this.scene, this.currentTheme);
    this.station.setTrainPhase(-36, false, false);
    this.blaster.clearDarts();
    this.particles.clear();
    this.setupTitleDiorama();
    this.emitHud();
  }

  private requestPointerLockSafe(): void {
    if (!window.matchMedia('(pointer: fine)').matches) return;
    try {
      const p = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Seamless free-cursor fallback
    }
  }

  /** Hero diorama matching NerfWars!'s iconic close-up glossy red ghost & depth composition */
  private setupTitleDiorama(): void {
    this.clearEntities();
    this.blaster.viewmodel.visible = false;

    const heroRed = new GhostEntity({
      id: 'diorama-red-1',
      kind: 'red-grump',
      position: new THREE.Vector3(1.65, 1.45, -1.75),
      swayAmpX: 0.16,
      swayAmpZ: 0.08,
      swaySpeed: 1.0,
      bobPhase: 0.4,
    });
    this.addGhost(heroRed);

    const peekGreen = new GhostEntity({
      id: 'diorama-green-1',
      kind: 'friendly',
      position: new THREE.Vector3(0.35, 1.48, -7.8),
      friendlyColorHex: 0x22c55e,
      swayAmpX: 0.35,
      swayAmpZ: 0.08,
      swaySpeed: 0.85,
      bobPhase: 2.1,
    });
    this.addGhost(peekGreen);

    const backTeal = new GhostEntity({
      id: 'diorama-teal-1',
      kind: 'friendly',
      position: new THREE.Vector3(3.6, 1.5, -9.8),
      friendlyColorHex: 0x14b8a6,
      swayAmpX: 0.28,
      swayAmpZ: 0.1,
      swaySpeed: 0.75,
      bobPhase: 4.0,
    });
    this.addGhost(backTeal);

    const bCoords: [number, number, number, 'red-frenzy' | 'gold-time'][] = [
      [0.45, 2.95, -2.5, 'red-frenzy'],
      [2.82, 2.88, -2.4, 'red-frenzy'],
      [2.45, 3.28, -3.7, 'gold-time'],
      [-0.45, 2.8, -4.6, 'red-frenzy'],
    ];
    bCoords.forEach(([x, y, z, kind], idx) => {
      const b = new BalloonEntity({
        id: `diorama-b-${idx}`,
        kind,
        position: new THREE.Vector3(x, y, z),
        phase: idx * 1.4,
      });
      this.balloons.push(b);
      this.entitiesGroup.add(b.group);
    });
  }

  private clearEntities(): void {
    for (const g of this.ghosts) {
      this.entitiesGroup.remove(g.group);
      this.entitiesGroup.remove(g.shadowMesh);
      g.dispose();
    }
    this.ghosts.length = 0;

    for (const b of this.balloons) {
      this.entitiesGroup.remove(b.group);
      b.dispose();
    }
    this.balloons.length = 0;

    for (const s of this.splatOrbs) {
      this.entitiesGroup.remove(s.mesh);
    }
    this.splatOrbs.length = 0;
  }

  private addGhost(g: GhostEntity): void {
    this.ghosts.push(g);
    this.entitiesGroup.add(g.group);
    this.entitiesGroup.add(g.shadowMesh);

    if (g.kind === 'balloon-rider') {
      for (const offset of [-0.46, 0.46]) {
        const b = new BalloonEntity({
          id: `rb-${++this.entityCounter}`,
          kind: 'rider-tether',
          position: g.group.position.clone().add(new THREE.Vector3(offset, 1.5, 0)),
          phase: this.rng.range(0, Math.PI * 2),
          ownerGhostId: g.id,
          offsetX: offset,
        });
        this.balloons.push(b);
        this.entitiesGroup.add(b.group);
      }
    }
  }

  private populateInitialWave(): void {
    for (let i = 0; i < this.currentTheme.maxHostiles; i++) {
      this.spawnGhost(true);
    }
    for (let i = 0; i < this.currentTheme.maxFriendlies; i++) {
      this.spawnGhost(false);
    }
    this.spawnBalloon('red-frenzy');
    this.spawnBalloon('gold-time');
  }

  private spawnConductorBoss(): void {
    if (this.bossSpawnedInStation) return;
    this.bossSpawnedInStation = true;
    const boss = new GhostEntity({
      id: `boss-${++this.entityCounter}`,
      kind: 'conductor-boss',
      position: new THREE.Vector3(0.4, 1.75, -8.5),
      swayAmpX: 2.3,
      swayAmpZ: 0.65,
      swaySpeed: 0.95 * this.currentTheme.speedMultiplier,
      bobPhase: 0,
    });
    this.addGhost(boss);
    this.audio.playBossWhistle();
    this.callbacks.onBanner(
      'CONDUCTOR BOSS ARRIVED!',
      'Pop the Conductor to unlock the Express (+1,200 & +7s)!',
      '#dc2626'
    );
    this.emitHud();
  }

  private spawnGhost(hostile: boolean): void {
    let kind: GhostKind = 'friendly';
    if (hostile) {
      const r = this.rng.next();
      const t1 = this.currentTheme.balloonRiderChance;
      const t2 = t1 + this.currentTheme.umbrellaChance;
      const t3 = t2 + this.currentTheme.dasherChance;
      if (r < t1) kind = 'balloon-rider';
      else if (r < t2) kind = 'umbrella-blocker';
      else if (r < t3) kind = 'crimson-dasher';
      else kind = 'red-grump';
    }

    let peekOrigin: THREE.Vector3 | undefined;
    let peekDir = 1;
    let pos = new THREE.Vector3(0, 1.55, -8);

    // Pillar Peekers spawn cleanly BEHIND pillar.z - 0.95 so they pop out without clipping!
    if (kind === 'red-grump' && this.rng.next() < 0.34) {
      const pillar = this.rng.pick(this.station.pillars.slice(0, 4));
      peekDir = pillar.x < 0 ? 1 : -1;
      peekOrigin = new THREE.Vector3(pillar.x, this.rng.range(1.4, 1.95), pillar.z - 0.95);
      pos = peekOrigin.clone().add(new THREE.Vector3(peekDir * 0.9, 0, 0.3));
    } else {
      for (let attempt = 0; attempt < 12; attempt++) {
        const x = this.rng.range(-5.0, 6.2);
        const z = this.rng.range(-15.8, -4.4);
        const y = kind === 'balloon-rider' ? this.rng.range(2.3, 2.75) : this.rng.range(1.38, 2.2);
        const candidate = new THREE.Vector3(x, y, z);

        const nearPillar = this.station.pillars.some(
          (p) => Math.hypot(p.x - x, p.z - z) < p.radius + 1.1
        );
        const nearGhost = this.ghosts.some((g) => g.anchor.distanceTo(candidate) < 2.2);
        if (!nearPillar && !nearGhost) {
          pos = candidate;
          break;
        }
      }
    }

    const isDasher = kind === 'crimson-dasher';
    const speedMult = this.currentTheme.speedMultiplier;

    this.addGhost(
      new GhostEntity({
        id: `g-${++this.entityCounter}`,
        kind,
        position: pos,
        friendlyColorHex: this.rng.pick(FRIENDLY_COLORS),
        swayAmpX: isDasher ? this.rng.range(1.7, 2.5) : this.rng.range(0.75, 1.45),
        swayAmpZ: isDasher ? 0.65 : this.rng.range(0.25, 0.55),
        swaySpeed: (isDasher ? 2.1 : this.rng.range(0.95, 1.48)) * speedMult,
        bobPhase: this.rng.range(0, Math.PI * 2),
        peekOrigin,
        peekDir,
      })
    );
  }

  private spawnBalloon(forceKind?: 'red-frenzy' | 'gold-time'): void {
    const kind = forceKind ?? (this.rng.next() < 0.38 ? 'gold-time' : 'red-frenzy');
    const pos = new THREE.Vector3(
      this.rng.range(-4.8, 5.8),
      this.rng.range(2.75, 3.7),
      this.rng.range(-13.8, -4.6)
    );
    const balloon = new BalloonEntity({
      id: `b-${++this.entityCounter}`,
      kind,
      position: pos,
      phase: this.rng.range(0, Math.PI * 2),
    });
    this.balloons.push(balloon);
    this.entitiesGroup.add(balloon.group);
  }

  private startReload(): void {
    this.reloadTimeLeft = 0.42;
    this.blaster.triggerReload();
    this.audio.playReload();
    this.emitHud();
  }

  private activateBlasterMod(mod: BlasterMod): void {
    this.activeMod = mod;
    this.modTimeLeft = 10.0;
    this.ammo = this.maxAmmo;
    this.reloadTimeLeft = 0;
    const labels: Record<BlasterMod, [string, string]> = {
      standard: ['STANDARD', ''],
      scatter: ['TRIPLE SCATTER!', '3-dart spread blast for 10s'],
      minigun: ['FOAM MINIGUN!', 'Hyper-rapid unlimited darts for 10s'],
      ricochet: ['BOUNCY RICOCHET!', 'Wall shots bounce into red ghosts for 10s'],
    };
    const [t, sub] = labels[mod];
    this.callbacks.onBanner(t, sub, '#f5b324');
  }

  public tryShoot(ndcOverride: THREE.Vector2 | null, isMega = false): void {
    if (this.state !== 'playing' && this.state !== 'tutorial') return;
    if (!isMega && (this.fireCooldown > 0 || this.reloadTimeLeft > 0)) return;

    const unlimited = this.frenzyLeft > 0 || this.activeMod === 'minigun';
    if (!unlimited && !isMega && this.ammo <= 0) {
      this.startReload();
      return;
    }

    this.shotsFired++;
    if (!unlimited && !isMega) this.ammo = Math.max(0, this.ammo - 1);

    this.fireCooldown = isMega
      ? 0.28
      : this.activeMod === 'minigun'
      ? 0.085
      : this.frenzyLeft > 0
      ? 0.115
      : 0.18;

    this.audio.playShot({
      frenzy: this.frenzyLeft > 0,
      isMega,
      mod: this.activeMod,
    });

    if (!this.reducedMotion) {
      this.pitchKick = Math.min(0.06, this.pitchKick + (isMega ? 0.036 : 0.012));
    }

    const baseNdc = ndcOverride ?? new THREE.Vector2(0, 0);
    const offsets =
      !isMega && this.activeMod === 'scatter'
        ? [
            new THREE.Vector2(0, 0),
            new THREE.Vector2(-0.045, 0.012),
            new THREE.Vector2(0.045, 0.012),
          ]
        : [new THREE.Vector2(0, 0)];

    let anyConnected = false;
    for (const off of offsets) {
      if (this.fireSingleRay(baseNdc.clone().add(off), isMega)) {
        anyConnected = true;
      }
    }
    if (anyConnected) this.shotsConnected++;

    if (isMega && !this.reducedMotion) {
      this.screenShake = Math.max(this.screenShake, 0.14);
    }

    if (!unlimited && this.ammo <= 0) this.startReload();
    this.emitHud();
  }

  private fireSingleRay(aimNdc: THREE.Vector2, isMega: boolean): boolean {
    this.raycaster.setFromCamera(aimNdc, this.camera);

    const targets: THREE.Object3D[] = [];
    for (const s of this.splatOrbs) {
      if (s.alive) targets.push(s.mesh);
    }
    for (const g of this.ghosts) {
      if (!g.alive) continue;
      targets.push(...g.umbrellaMeshes, ...g.hitMeshes);
    }
    for (const b of this.balloons) {
      if (b.alive) targets.push(b.hitMesh);
    }
    targets.push(...this.station.interactiveProps);

    const entityHits = this.raycaster.intersectObjects(targets, false);
    const wallHits = this.raycaster.intersectObjects(this.station.colliders, false);
    const wallDist = wallHits.length > 0 ? wallHits[0].distance : Infinity;

    let hit = entityHits.find((h) => h.distance < wallDist + 0.18);

    // Friendly commuter near-miss ducking
    for (const g of this.ghosts) {
      if (!g.alive || g.isHostile) continue;
      const distToRay = this.raycaster.ray.distanceToPoint(g.group.position);
      if (distToRay > 0.62 && distToRay < 1.35) {
        g.triggerNearMissDuck();
        this.audio.playCommuterDuck();
      }
    }

    if (!hit) {
      hit = this.findConeAssistHit(aimNdc, wallDist);
    }

    const dartTarget =
      hit?.point.clone() ??
      wallHits[0]?.point.clone() ??
      this.raycaster.ray.at(28, new THREE.Vector3());

    const travelSec = this.blaster.triggerFire(dartTarget, {
      frenzy: this.frenzyLeft > 0,
      isMega,
    });

    if (hit) {
      const meta = hit.object.userData as TargetHitMeta | PropHitMeta | undefined;
      if (meta?.entityType === 'splat') {
        this.handleSplatParry(meta.entityId, hit.point);
        return true;
      }
      if (meta?.entityType === 'umbrella') {
        this.handleUmbrellaHit(meta.entityId, hit.point, isMega);
        return true;
      }
      if (meta?.entityType === 'ghost') {
        this.handleGhostHit(meta.entityId, hit.point, isMega, travelSec);
        return true;
      }
      if (meta?.entityType === 'balloon') {
        this.handleBalloonHit(meta.entityId, hit.point);
        return true;
      }
      if (meta?.entityType === 'prop') {
        this.handlePropHit(meta.propKind, hit.point);
        return true;
      }
    } else if (wallHits[0]) {
      const hitPt = wallHits[0].point.clone();
      const normal = wallHits[0].face?.normal
        ? wallHits[0].face.normal.clone().transformDirection(wallHits[0].object.matrixWorld)
        : new THREE.Vector3(0, 0, 1);

      // Sync stuck wall dart to exact flight arrival so dart never doubles or passes through!
      window.setTimeout(() => {
        if (this.disposed) return;
        this.audio.playWallThwack();
        this.blaster.stickWallDart(hitPt, normal);
        this.particles.spawnImpactRing(hitPt, isMega ? 0xfacc15 : 0xff8a24, isMega);
      }, Math.min(110, Math.round(travelSec * 1000)));

      if (this.activeMod === 'ricochet') {
        const nearest = this.findNearestHostile(hitPt, 9.5);
        if (nearest) {
          this.handleGhostHit(nearest.id, nearest.group.position.clone(), false, 0.05);
          return true;
        }
      }
    }
    return false;
  }

  private findNearestHostile(origin: THREE.Vector3, maxDist: number): GhostEntity | null {
    let best: GhostEntity | null = null;
    let bestD = maxDist;
    for (const g of this.ghosts) {
      if (!g.alive || !g.isHostile) continue;
      const d = g.group.position.distanceTo(origin);
      if (d < bestD) {
        bestD = d;
        best = g;
      }
    }
    return best;
  }

  /** Aspect-corrected, front-hemisphere aim assist covering Red Ghosts, Balloons & Splat Orbs */
  private findConeAssistHit(
    aimNdc: THREE.Vector2,
    wallDist: number
  ): { object: THREE.Object3D; point: THREE.Vector3; distance: number } | undefined {
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const assistRadius = isCoarse ? 0.09 : 0.038;
    const aspect = this.camera.aspect || 1;
    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);

    let best:
      | { object: THREE.Object3D; point: THREE.Vector3; distance: number; screenDist: number }
      | undefined;

    const proj = new THREE.Vector3();
    const toTarget = new THREE.Vector3();

    const consider = (obj: THREE.Object3D, center: THREE.Vector3, radiusBonus = 1.0) => {
      toTarget.copy(center).sub(this.camera.position);
      if (toTarget.dot(camForward) <= 0.1) return; // Reject behind camera!
      const dist = toTarget.length();
      if (dist > wallDist) return;
      proj.copy(center).project(this.camera);
      if (proj.z > 1) return;
      const dx = (proj.x - aimNdc.x) * aspect;
      const dy = proj.y - aimNdc.y;
      const sd = Math.hypot(dx, dy);
      if (sd <= assistRadius * radiusBonus && (!best || sd < best.screenDist)) {
        best = { object: obj, point: center.clone(), distance: dist, screenDist: sd };
      }
    };

    for (const s of this.splatOrbs) {
      if (s.alive) consider(s.mesh, s.mesh.position, 1.35);
    }
    for (const b of this.balloons) {
      if (b.alive) consider(b.hitMesh, b.group.position, 1.25);
    }
    for (const g of this.ghosts) {
      if (!g.alive || !g.isHostile) continue;
      consider(g.umbrellaMeshes[0] ?? g.hitMeshes[0], g.group.position.clone().add(new THREE.Vector3(0, 0.08, 0)));
    }
    return best;
  }

  private updateReticleHover(): void {
    const useCenter = this.pointerLocked || this.lastInputMode === 'touch';
    const aimNdc = useCenter ? new THREE.Vector2(0, 0) : this.mouseNdc;
    this.raycaster.setFromCamera(aimNdc, this.camera);

    const targets: THREE.Object3D[] = [];
    for (const s of this.splatOrbs) if (s.alive) targets.push(s.mesh);
    for (const g of this.ghosts) if (g.alive) targets.push(...g.umbrellaMeshes, ...g.hitMeshes);
    for (const b of this.balloons) if (b.alive) targets.push(b.hitMesh);
    targets.push(...this.station.interactiveProps);

    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) {
      this.reticleTarget = 'none';
      return;
    }
    const meta = hits[0].object.userData as TargetHitMeta | PropHitMeta | undefined;
    if (!meta) {
      this.reticleTarget = 'none';
    } else if (meta.entityType === 'prop') {
      this.reticleTarget = 'prop';
    } else if (meta.entityType === 'ghost') {
      const g = this.ghosts.find((x) => x.id === meta.entityId);
      this.reticleTarget = g?.isHostile ? 'hostile' : 'friendly';
    } else {
      this.reticleTarget = 'hostile';
    }
  }

  private handleSplatParry(orbId: string, worldPoint: THREE.Vector3): void {
    const idx = this.splatOrbs.findIndex((o) => o.id === orbId);
    if (idx === -1) return;
    const orb = this.splatOrbs[idx];
    orb.alive = false;
    this.entitiesGroup.remove(orb.mesh);
    this.splatOrbs.splice(idx, 1);

    if (this.state === 'playing') this.score += 75;
    this.audio.playParry();
    this.particles.spawnJellyBurst(worldPoint, 0xfacc15, 14, false);
    this.particles.spawnImpactRing(worldPoint, 0xfacc15, false);
    this.callbacks.onHitMarker('balloon');
    const sc = this.projectToScreen(worldPoint);
    this.callbacks.onScorePopup({ x: sc.x, y: sc.y, text: 'PARRY! +75', tone: 'bonus' });
  }

  private handlePropHit(kind: 'sign' | 'vending', worldPoint: THREE.Vector3): void {
    const screen = this.projectToScreen(worldPoint);
    if (kind === 'sign') {
      this.station.kickStationSign(0.65);
      this.audio.playSignClang();
      this.particles.spawnImpactRing(worldPoint, 0x38bdf8, false);
      if (this.state === 'playing') {
        this.score += 25;
        this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: 'CLANG! +25', tone: 'hit' });
      }
    } else if (kind === 'vending') {
      if (!this.station.isVendingReady()) {
        this.audio.playWallThwack();
        return;
      }
      this.station.setVendingReady(false);
      this.audio.playVendingClunk();
      this.particles.spawnJellyBurst(worldPoint, 0xf5b324, 18, true);
      const mod = this.state === 'tutorial' ? 'scatter' : this.rng.pick(MOD_POOL);
      this.activateBlasterMod(mod);
      this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: 'MOD DISPENSED!', tone: 'frenzy' });
      if (this.state === 'tutorial' && this.tutorialStep === 2) {
        this.completeTutorialStep();
      }
    }
  }

  private handleUmbrellaHit(entityId: string, worldPoint: THREE.Vector3, isMega: boolean): void {
    const ghost = this.ghosts.find((g) => g.id === entityId);
    if (!ghost) return;
    const screen = this.projectToScreen(worldPoint);

    const broke = ghost.damageUmbrella(isMega);
    this.audio.playUmbrellaBoing(broke);
    this.particles.spawnImpactRing(worldPoint, isMega ? 0xfacc15 : 0x38bdf8, isMega);
    this.callbacks.onHitMarker('shield');

    if (isMega) {
      if (this.state === 'playing') this.score += 150;
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y - 18,
        text: 'SHIELD SMASH! +150',
        tone: 'frenzy',
      });
      this.handleGhostHit(entityId, worldPoint, true, 0.04);
    } else if (broke) {
      this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: 'UMBRELLA KNOCKED!', tone: 'bonus' });
    } else {
      this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: 'BOING! (Hold RMB)', tone: 'hit' });
    }
  }

  private handleGhostHit(
    entityId: string,
    worldPoint: THREE.Vector3,
    isMega: boolean,
    travelSec: number
  ): void {
    const idx = this.ghosts.findIndex((g) => g.id === entityId);
    if (idx === -1) return;
    const ghost = this.ghosts[idx];
    const screen = this.projectToScreen(worldPoint);

    if (!ghost.isHostile) {
      ghost.registerHit(1);
      ghost.attachStuckDart(worldPoint);
      this.friendlyHits++;
      this.streak = 0;
      this.frenzyCharge = 0;
      this.score = Math.max(0, this.score + FRIENDLY_PENALTY);
      this.audio.playFriendlyHit();
      this.particles.spawnImpactRing(worldPoint, 0xef4444, false);
      this.callbacks.onHitMarker('penalty');
      this.callbacks.onVignette('penalty');
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y,
        text: '-100 SPARE GREEN!',
        tone: 'penalty',
      });
      return;
    }

    const damage = isMega ? 3 : 1;
    const wasStunned = ghost.stunnedTimer > 0;
    const { popped, enteredPhase2 } = ghost.registerHit(damage);
    const pts = computeGhostHitPoints(ghost.kind, popped, this.streak, wasStunned);

    this.redHits++;
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    if (this.state === 'playing') this.score += pts;

    // Balanced Frenzy: only charges outside active Frenzy (fixes infinite Frenzy exploit!)
    if (this.state === 'playing' && this.frenzyLeft <= 0) {
      this.frenzyCharge++;
      if (this.frenzyCharge >= FRENZY_HITS_NEEDED) {
        this.frenzyCharge = 0;
        this.frenzyLeft = 6.0;
        this.ammo = this.maxAmmo;
        this.reloadTimeLeft = 0;
        this.audio.playFrenzyStart();
        this.callbacks.onBanner('FOAM FRENZY!', 'Rapid fire + unlimited darts for 6s!', '#f5b324');
      }
    }

    if (enteredPhase2) {
      this.audio.playBossWhistle();
      this.callbacks.onBanner('CONDUCTOR PHASE 2!', 'Watch out for incoming Gummy Splat orbs!', '#ef4444');
      this.lobSplatFrom(ghost);
    }

    if (popped) {
      this.redPops++;
      const isBoss = ghost.kind === 'conductor-boss';
      if (this.state === 'playing' && !isBoss) this.popsInStation++;
      ghost.alive = false;
      this.entitiesGroup.remove(ghost.group);
      this.entitiesGroup.remove(ghost.shadowMesh);
      ghost.dispose();
      this.ghosts.splice(idx, 1);

      for (let bi = this.balloons.length - 1; bi >= 0; bi--) {
        if (this.balloons[bi].ownerGhostId === entityId) {
          this.entitiesGroup.remove(this.balloons[bi].group);
          this.balloons[bi].dispose();
          this.balloons.splice(bi, 1);
        }
      }

      this.audio.playGhostPop(isBoss);
      this.particles.spawnJellyBurst(worldPoint, ghost.baseColorHex, isBoss ? 36 : 24, true);
      if (isMega) this.particles.spawnImpactRing(worldPoint, 0xfacc15, true);
      if (!this.reducedMotion) this.screenShake = Math.max(this.screenShake, isBoss ? 0.16 : 0.065);
      this.callbacks.onHitMarker('pop');

      const label = isBoss
        ? `BOSS POP! +${pts} · +${BOSS_POP_TIME_BONUS}s`
        : wasStunned
        ? `2× STUN POP! +${pts}`
        : `POP! +${pts}`;
      this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: label, tone: 'pop' });

      if (isBoss && this.state === 'playing') {
        this.timeLeft = Math.min(99, this.timeLeft + BOSS_POP_TIME_BONUS);
        this.beginStationTransition();
        return;
      }

      if (this.state === 'tutorial') {
        if (this.tutorialStep === 0 || this.tutorialStep === 1) {
          this.completeTutorialStep();
        }
      } else if (this.popsInStation >= this.currentTheme.popsRequired) {
        if (this.currentTheme.hasBoss && !this.bossSpawnedInStation) {
          // Spawn un-skippable Conductor Boss finale!
          this.spawnConductorBoss();
        } else if (!this.hasActiveBoss()) {
          this.beginStationTransition();
        }
      }
    } else {
      window.setTimeout(() => {
        if (!this.disposed && ghost.alive) ghost.attachStuckDart(worldPoint);
      }, Math.min(85, Math.round(travelSec * 1000)));
      this.audio.playGhostHit(this.streak);
      this.particles.spawnJellyBurst(worldPoint, ghost.baseColorHex, 9, false);
      this.particles.spawnImpactRing(worldPoint, 0xffd166, false);
      this.callbacks.onHitMarker('hit');
      this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: `+${pts}`, tone: 'hit' });
    }
  }

  private hasActiveBoss(): boolean {
    return this.ghosts.some((g) => g.alive && g.kind === 'conductor-boss');
  }

  private lobSplatFrom(ghost: GhostEntity): void {
    const origin = ghost.group.position.clone().add(new THREE.Vector3(0, 0.15, 0.5));
    const speed = ghost.kind === 'conductor-boss' ? 9.5 : 7.8;
    const orb = new SplatOrbEntity(
      `splat-${++this.entityCounter}`,
      origin,
      this.playerPos.clone().add(new THREE.Vector3(0, -0.1, 0)),
      speed
    );
    this.splatOrbs.push(orb);
    this.entitiesGroup.add(orb.mesh);
  }

  private handleBalloonHit(entityId: string, worldPoint: THREE.Vector3): void {
    const idx = this.balloons.findIndex((b) => b.id === entityId);
    if (idx === -1) return;
    const balloon = this.balloons[idx];
    balloon.alive = false;
    this.entitiesGroup.remove(balloon.group);
    balloon.dispose();
    this.balloons.splice(idx, 1);

    this.balloonsPopped++;
    const isGold = balloon.kind === 'gold-time';
    const isTether = balloon.kind === 'rider-tether';
    const pts = isGold ? 250 : 150;
    if (this.state === 'playing') this.score += pts;
    this.audio.playBalloonPop(isGold);
    this.particles.spawnJellyBurst(worldPoint, balloon.colorHex, 18, true);
    this.callbacks.onHitMarker('balloon');

    const screen = this.projectToScreen(worldPoint);
    if (isTether && balloon.ownerGhostId) {
      const owner = this.ghosts.find((g) => g.id === balloon.ownerGhostId);
      if (owner) {
        owner.riderBalloonsLeft = Math.max(0, owner.riderBalloonsLeft - 1);
        if (owner.riderBalloonsLeft <= 0) {
          owner.triggerBalloonDropStun();
          this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: 'DROPPED! 2× STUN', tone: 'bonus' });
        } else {
          owner.dropHalfway();
          this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: '1 BALLOON LEFT!', tone: 'hit' });
        }
      }
    } else if (isGold) {
      if (this.state === 'playing') {
        this.timeLeft = Math.min(99, this.timeLeft + GOLD_BALLOON_TIME_BONUS);
      }
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y,
        text: `+${pts} · +${GOLD_BALLOON_TIME_BONUS}s`,
        tone: 'bonus',
      });
      if (this.state === 'tutorial' && this.tutorialStep === 2) {
        this.completeTutorialStep();
      }
    } else {
      this.frenzyLeft = Math.max(this.frenzyLeft, 4.5);
      this.ammo = this.maxAmmo;
      this.callbacks.onScorePopup({ x: screen.x, y: screen.y, text: `+${pts} · FRENZY!`, tone: 'frenzy' });
    }
  }

  private beginStationTransition(): void {
    this.state = 'transition';
    this.transitionTimer = 0;
    this.transitionSwapped = false;
    this.holdingFire = false;
    this.chargingMega = false;
    this.chargeRatio = 0;
    this.audio.updateChargeHum(0);
    this.score += STATION_CLEAR_BONUS;
    this.timeLeft = Math.min(99, this.timeLeft + STATION_TIME_BONUS);

    const nextTheme = getStationForIndex(this.stationIndex + 1);
    this.audio.playStationChime(true);
    this.callbacks.onBanner(
      `EXPRESS TO ${nextTheme.name.toUpperCase()}`,
      `+${STATION_CLEAR_BONUS} Station Bonus · +${STATION_TIME_BONUS}s Clock`,
      nextTheme.accentHex
    );
    this.emitHud();
  }

  private finishRun(): void {
    this.state = 'gameover';
    this.holdingFire = false;
    this.chargingMega = false;
    this.chargeRatio = 0;
    this.audio.updateChargeHum(0);
    this.keys.clear();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }

    const summary: RunSummary = {
      score: this.score,
      stationsReached: this.stationIndex + 1,
      stationNames: [...this.visitedStations],
      redHits: this.redHits,
      redPops: this.redPops,
      friendlyHits: this.friendlyHits,
      balloonsPopped: this.balloonsPopped,
      shotsFired: this.shotsFired,
      shotsConnected: this.shotsConnected,
      bestStreak: this.bestStreak,
      seed: this.seed,
      isDaily: this.isDaily,
      targetScore: this.challenge?.targetScore ?? null,
      challengerName: this.challenge?.challengerName ?? null,
    };

    const beat = summary.targetScore !== null ? summary.score > summary.targetScore : summary.score >= 3000;
    this.audio.playGameOver(beat);
    this.emitHud();
    this.callbacks.onGameOver(summary);
  }

  private projectToScreen(worldPos: THREE.Vector3): { x: number; y: number } {
    const v = worldPos.clone().project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((v.x + 1) / 2) * rect.width,
      y: ((-v.y + 1) / 2) * rect.height,
    };
  }

  /** Smooth acceleration + cylindrical pillar sliding (zero Velcro-sticking!) */
  private updatePlayerMovement(dt: number): boolean {
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);

    const desiredVel = new THREE.Vector3();
    if (this.dashBurstTimer > 0) {
      this.dashBurstTimer = Math.max(0, this.dashBurstTimer - dt);
      desiredVel.copy(this.dashDir).multiplyScalar(15.5);
    } else {
      const moveZ =
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) -
        this.virtualMove.y;
      const moveX =
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
        this.virtualMove.x;

      if (Math.abs(moveX) > 0.01 || Math.abs(moveZ) > 0.01) {
        const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
        desiredVel.addScaledVector(forward, moveZ).addScaledVector(right, moveX);
        if (desiredVel.lengthSq() > 1) desiredVel.normalize();
        desiredVel.multiplyScalar(5.5);
      }
    }

    this.playerVel.lerp(desiredVel, Math.min(1, dt * 15));
    if (this.playerVel.lengthSq() < 0.002) return false;

    let nx = THREE.MathUtils.clamp(this.playerPos.x + this.playerVel.x * dt, -5.8, 7.2);
    let nz = THREE.MathUtils.clamp(this.playerPos.z + this.playerVel.z * dt, -4.4, 4.4);

    // Cylindrical push-out around pillars so player slides cleanly past cover!
    for (const p of this.station.pillars) {
      const dx = nx - p.x;
      const dz = nz - p.z;
      const dist = Math.hypot(dx, dz);
      const minDist = p.radius + 0.72;
      if (dist < minDist && dist > 0.0001) {
        nx = p.x + (dx / dist) * minDist;
        nz = p.z + (dz / dist) * minDist;
      }
    }
    this.playerPos.x = THREE.MathUtils.clamp(nx, -5.8, 7.2);
    this.playerPos.z = THREE.MathUtils.clamp(nz, -4.4, 4.4);
    return this.playerVel.lengthSq() > 0.25;
  }

  private getTutorialHudInfo(): TutorialStepInfo | null {
    if (this.state !== 'tutorial') return null;
    const steps: [string, string][] = [
      ['Blast the Red Ghost', 'Click or tap 3 times — watch darts stick & pop!'],
      ['Smash the Umbrella', 'Hold Right-Click (or F / MEGA) until gold, then release!'],
      ['Grab a Boost or Mod', 'Pop the Gold Balloon (+3s) or shoot FOAM-O-MAT on the right!'],
      ['Dash to Flank Green', 'Tap SHIFT (or DASH) to zip sideways past the friendly commuter!'],
    ];
    const [title, hint] = steps[this.tutorialStep] ?? steps[0];
    return { step: this.tutorialStep + 1, total: 4, title, hint };
  }

  private getBossHudInfo(): BossHudInfo | null {
    const boss = this.ghosts.find((g) => g.alive && g.kind === 'conductor-boss');
    if (!boss) return null;
    return {
      name: `${this.currentTheme.name} Conductor`,
      hp: boss.hp,
      maxHp: boss.maxHp,
      phase2: boss.bossPhase2,
    };
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    // 0% GPU burn when paused so pause menu & screenshots stay instant!
    if (this.state === 'paused') return;

    this.elapsed += dt;
    this.station.updateProps(dt, this.elapsed);

    if (this.state === 'title' || this.state === 'gameover') {
      const aspect = this.camera.aspect;
      const sway = this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.42) * 0.16;
      if (aspect < 0.85) {
        this.camera.position.set(1.5 + sway * 0.4, 1.48, 2.0);
        this.camera.lookAt(1.55, 0.72, -3.5);
      } else {
        this.camera.position.set(-0.32 + sway, 1.62, 1.95);
        this.camera.lookAt(0.9, 1.72, -4.8);
      }
      for (const g of this.ghosts) g.update(dt, this.elapsed, this.camera.position);
      for (const b of this.balloons) b.update(this.elapsed);
      this.particles.update(dt);
    } else if (this.state === 'playing' || this.state === 'tutorial') {
      if (this.state === 'playing') {
        this.timeLeft = Math.max(0, this.timeLeft - dt);
        const wholeSec = Math.ceil(this.timeLeft);
        if (wholeSec !== this.lastWholeSecond && wholeSec > 0 && wholeSec <= 5) {
          this.audio.playCountdownTick(wholeSec <= 2);
        }
        this.lastWholeSecond = wholeSec;
        if (this.timeLeft <= 0) this.finishRun();
      }

      if (this.frenzyLeft > 0) this.frenzyLeft = Math.max(0, this.frenzyLeft - dt);
      if (this.modTimeLeft > 0) {
        this.modTimeLeft = Math.max(0, this.modTimeLeft - dt);
        if (this.modTimeLeft <= 0) this.activeMod = 'standard';
      }
      if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
      if (this.reloadTimeLeft > 0) {
        this.reloadTimeLeft -= dt;
        if (this.reloadTimeLeft <= 0) {
          this.reloadTimeLeft = 0;
          this.ammo = this.maxAmmo;
          this.emitHud();
        }
      }

      if (this.chargingMega) {
        this.chargeRatio = Math.min(1, this.chargeRatio + dt * 1.9);
        this.audio.updateChargeHum(this.chargeRatio);
        if (this.chargeRatio >= 0.98 && !this.chargeChimePlayed) {
          this.chargeChimePlayed = true;
          this.audio.playChargeReady();
        }
      }

      if (this.holdingFire && !this.chargingMega && this.fireCooldown <= 0 && this.reloadTimeLeft <= 0) {
        const useCenter = this.pointerLocked || this.lastInputMode === 'touch';
        this.tryShoot(useCenter ? null : this.mouseNdc, false);
      }

      // Frame-rate-independent free-cursor look smoothing (wide +/-1.15 rad yaw reaches FOAM-O-MAT!)
      if (!this.pointerLocked && this.lastInputMode === 'mouse') {
        const targetYaw = -this.mouseNdc.x * 1.1;
        const targetPitch = this.mouseNdc.y * 0.34;
        this.yaw = THREE.MathUtils.lerp(this.yaw, targetYaw, Math.min(1, dt * 8.5));
        this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch, Math.min(1, dt * 8.5));
      }

      const moving = this.updatePlayerMovement(dt);

      // Recoil kick, dash FOV kick, roll & screen shake decay
      this.pitchKick = THREE.MathUtils.lerp(this.pitchKick, 0, Math.min(1, dt * 16));
      this.camRoll = THREE.MathUtils.lerp(this.camRoll, 0, Math.min(1, dt * 10));
      this.dashFovBoost = THREE.MathUtils.lerp(this.dashFovBoost, 0, Math.min(1, dt * 12));
      const baseFov = this.camera.aspect < 0.85 ? 72 : 60;
      if (Math.abs(this.camera.fov - (baseFov + this.dashFovBoost)) > 0.05) {
        this.camera.fov = baseFov + this.dashFovBoost;
        this.camera.updateProjectionMatrix();
      }

      this.screenShake = Math.max(0, this.screenShake - dt * 0.9);
      const sx = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake : 0;
      const sy = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake : 0;
      this.camera.position.set(this.playerPos.x + sx, this.playerPos.y + sy, this.playerPos.z);
      this.camera.rotation.set(this.pitch + this.pitchKick, this.yaw, this.camRoll);

      // Wave spawning & Gummy Splat orb lobs (Station 2+ pressure giving Dash real purpose!)
      if (this.state === 'playing') {
        this.spawnTimer += dt;
        if (this.spawnTimer >= 0.85) {
          this.spawnTimer = 0;
          const hostiles = this.ghosts.filter((g) => g.isHostile && g.kind !== 'conductor-boss').length;
          const friendlies = this.ghosts.filter((g) => !g.isHostile).length;
          if (!this.hasActiveBoss() && hostiles < this.currentTheme.maxHostiles) this.spawnGhost(true);
          if (friendlies < this.currentTheme.maxFriendlies) this.spawnGhost(false);
        }

        this.balloonTimer += dt;
        if (this.balloonTimer >= 4.0) {
          this.balloonTimer = 0;
          const freeBalloons = this.balloons.filter((b) => !b.ownerGhostId).length;
          if (freeBalloons < 3) this.spawnBalloon();
        }

        if (this.currentTheme.splatLobRate > 0 && this.splatOrbs.length < 2) {
          for (const g of this.ghosts) {
            if (!g.alive || !g.isHostile || g.stunnedTimer > 0) continue;
            g.lobCooldown -= dt;
            if (g.lobCooldown <= 0) {
              g.lobCooldown = g.kind === 'conductor-boss' ? 2.4 : 4.2 + Math.random() * 2.5;
              if (g.kind === 'conductor-boss' || Math.random() < this.currentTheme.splatLobRate) {
                this.lobSplatFrom(g);
                break;
              }
            }
          }
        }
      }

      // Update Splat Orbs (player collision check!)
      for (let i = this.splatOrbs.length - 1; i >= 0; i--) {
        const orb = this.splatOrbs[i];
        orb.update(dt, this.elapsed);
        const dist = orb.mesh.position.distanceTo(this.playerPos);
        if (dist < 0.72) {
          orb.alive = false;
          this.entitiesGroup.remove(orb.mesh);
          this.splatOrbs.splice(i, 1);
          this.streak = 0;
          this.frenzyCharge = 0;
          this.audio.playFriendlyHit();
          this.callbacks.onVignette('splat');
          this.callbacks.onBanner('SPLATTED!', 'Dash (Shift) or shoot red splat orbs to Parry!', '#ef4444');
          continue;
        }
        if (orb.life > 3.5 || orb.mesh.position.z > 6) {
          orb.alive = false;
          this.entitiesGroup.remove(orb.mesh);
          this.splatOrbs.splice(i, 1);
        }
      }

      for (const g of this.ghosts) g.update(dt, this.elapsed, this.camera.position);
      for (const b of this.balloons) {
        const owner = b.ownerGhostId ? this.ghosts.find((g) => g.id === b.ownerGhostId) : undefined;
        b.update(this.elapsed, owner?.group.position);
      }

      this.blaster.drawLedScreen(
        this.ammo,
        this.maxAmmo,
        this.activeMod,
        this.chargeRatio,
        this.frenzyLeft > 0
      );
      this.blaster.update(dt, moving, this.frenzyLeft > 0, this.chargeRatio, this.activeMod);
      this.particles.update(dt);

      this.hoverCheckAccum += dt;
      if (this.hoverCheckAccum >= 0.08) {
        this.hoverCheckAccum = 0;
        this.updateReticleHover();
      }

      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.06) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    } else if (this.state === 'transition') {
      this.transitionTimer += dt;
      const p = Math.min(1, this.transitionTimer / this.transitionDuration);

      const trainZ = THREE.MathUtils.lerp(-36, 22, p);
      this.station.setTrainPhase(trainZ, true, true);

      // Smooth warm headlight wipe at p = 0.42..0.58 hides cached station swap with 0ms hitch!
      this.transitionWipe =
        p > 0.4 && p < 0.6 ? Math.sin(((p - 0.4) / 0.2) * Math.PI) : 0;

      if (!this.reducedMotion) {
        const rush = Math.sin(p * Math.PI);
        const baseFov = this.camera.aspect < 0.85 ? 72 : 60;
        this.camera.fov = baseFov + rush * 12;
        this.camera.updateProjectionMatrix();
        this.camera.position.set(
          this.playerPos.x,
          this.playerPos.y + Math.sin(p * Math.PI * 8) * 0.025 * rush,
          this.playerPos.z - rush * 2.1
        );
      }

      if (p >= 0.5 && !this.transitionSwapped) {
        this.transitionSwapped = true;
        this.stationIndex++;
        this.currentTheme = getStationForIndex(this.stationIndex);
        this.visitedStations.push(this.currentTheme.name);
        this.popsInStation = 0;
        this.bossSpawnedInStation = false;
        this.ammo = this.maxAmmo;
        this.station.updateTheme(this.scene, this.currentTheme);
        this.clearEntities();
        this.populateInitialWave();
        this.emitHud();
      }

      if (p >= 1) {
        this.transitionWipe = 0;
        this.camera.fov = this.camera.aspect < 0.85 ? 72 : 60;
        this.camera.updateProjectionMatrix();
        this.station.setTrainPhase(-36, false, false);
        this.state = 'playing';
        this.emitHud();
      } else {
        this.emitHud();
      }

      for (const g of this.ghosts) g.update(dt, this.elapsed, this.camera.position);
      for (const b of this.balloons) {
        const owner = b.ownerGhostId ? this.ghosts.find((g) => g.id === b.ownerGhostId) : undefined;
        b.update(this.elapsed, owner?.group.position);
      }
      this.blaster.update(dt, false, this.frenzyLeft > 0, 0, this.activeMod);
      this.particles.update(dt);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private emitHud(): void {
    this.callbacks.onHudUpdate({
      state: this.state,
      stateBeforePause: this.stateBeforePause,
      score: this.score,
      timeLeft: this.timeLeft,
      stationIndex: this.stationIndex,
      station: this.currentTheme,
      popsInStation: this.popsInStation,
      popsRequired: this.currentTheme.popsRequired,
      ammo: this.ammo,
      maxAmmo: this.maxAmmo,
      reloading: this.reloadTimeLeft > 0,
      streak: this.streak,
      multiplier: getComboMultiplier(this.streak),
      frenzyLeft: this.frenzyLeft,
      frenzyCharge: this.frenzyCharge,
      activeMod: this.activeMod,
      modTimeLeft: this.modTimeLeft,
      chargeRatio: this.chargeRatio,
      dashReady: this.dashCooldown <= 0,
      reticleTarget: this.reticleTarget,
      boss: this.getBossHudInfo(),
      transitionWipe: this.transitionWipe,
      seed: this.seed,
      isDaily: this.isDaily,
      pointerLocked: this.pointerLocked,
      targetScore: this.challenge?.targetScore ?? null,
      challengerName: this.challenge?.challengerName ?? null,
      tutorial: this.getTutorialHudInfo(),
    });
  }

  private handleResize = (): void => {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.85 ? 72 : 60;
    this.camera.updateProjectionMatrix();
    this.blaster.setViewportAspect(aspect);
    this.renderer.setSize(w, h, false);
  };

  private handlePointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (this.pointerLocked) {
      this.lastInputMode = 'pointerlock';
    } else if (wasLocked && (this.state === 'playing' || this.state === 'tutorial')) {
      // Esc exiting Pointer Lock pauses cleanly instead of letting the timer drain!
      this.pause();
    }
    this.emitHud();
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.state !== 'playing' && this.state !== 'tutorial') return;
    if (this.pointerLocked) {
      this.lastInputMode = 'pointerlock';
      this.yaw = THREE.MathUtils.clamp(this.yaw - e.movementX * this.sensitivity, -1.55, 1.55);
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * this.sensitivity, -0.58, 0.58);
    } else {
      this.lastInputMode = 'mouse';
      const rect = this.renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      this.mouseNdc.set(nx, ny);
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.state !== 'playing' && this.state !== 'tutorial') return;
    if (e.target !== this.renderer.domElement) return;
    this.audio.unlock();

    if (e.button === 2) {
      e.preventDefault();
      this.setMegaCharge(true, false);
      return;
    }
    if (e.button !== 0) return;

    this.holdingFire = true;
    if (!this.pointerLocked) {
      this.lastInputMode = 'mouse';
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.mouseNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -(((e.clientY - rect.top) / rect.height) * 2 - 1)
      );
      this.tryShoot(this.mouseNdc, false);
      this.requestPointerLockSafe();
    } else {
      this.tryShoot(null, false);
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) this.setMegaCharge(false, false);
    else this.holdingFire = false;
  };

  private handleTouchStart = (e: TouchEvent): void => {
    if (this.state !== 'playing' && this.state !== 'tutorial') return;
    if (e.target !== this.renderer.domElement) return;
    if (this.lookTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    this.lastInputMode = 'touch';
    this.audio.unlock();
    this.lookTouchId = t.identifier;
    this.touchMovedDist = 0;
    this.lastTouchPos = { x: t.clientX, y: t.clientY };
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (this.lookTouchId === null || (this.state !== 'playing' && this.state !== 'tutorial')) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== this.lookTouchId) continue;
      const dx = t.clientX - this.lastTouchPos.x;
      const dy = t.clientY - this.lastTouchPos.y;
      this.touchMovedDist += Math.hypot(dx, dy);
      this.lastTouchPos = { x: t.clientX, y: t.clientY };

      this.yaw = THREE.MathUtils.clamp(this.yaw - dx * this.sensitivity * 1.8, -1.55, 1.55);
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * this.sensitivity * 1.45, -0.54, 0.54);
    }
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    if (this.lookTouchId === null) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== this.lookTouchId) continue;
      this.lookTouchId = null;
      if (this.touchMovedDist < 14 && (this.state === 'playing' || this.state === 'tutorial')) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((t.clientX - rect.left) / rect.width) * 2 - 1,
          -(((t.clientY - rect.top) / rect.height) * 2 - 1)
        );
        this.tryShoot(ndc, false);
      }
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    this.keys.add(e.code);

    if (this.state === 'tutorial' && (e.code === 'Tab' || e.code === 'Enter')) {
      e.preventDefault();
      this.startRun('quick');
      return;
    }

    if (e.code === 'Space' && (this.state === 'playing' || this.state === 'tutorial')) {
      e.preventDefault();
      const useCenter = this.pointerLocked || this.lastInputMode === 'touch';
      this.tryShoot(useCenter ? null : this.mouseNdc, false);
    } else if (e.code === 'KeyF' && (this.state === 'playing' || this.state === 'tutorial')) {
      this.setMegaCharge(true, false);
    } else if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && (this.state === 'playing' || this.state === 'tutorial')) {
      this.triggerDash();
    } else if (e.code === 'KeyR' && (this.state === 'playing' || this.state === 'tutorial')) {
      this.triggerManualReload();
    } else if ((e.code === 'KeyP' || e.code === 'Escape') && (this.state === 'playing' || this.state === 'tutorial')) {
      this.pause();
    } else if (e.code === 'KeyM') {
      this.audio.toggleMute();
      this.emitHud();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyF') this.setMegaCharge(false, false);
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('touchstart', this.handleTouchStart, { passive: true });
    dom.addEventListener('touchmove', this.handleTouchMove, { passive: true });
    dom.addEventListener('touchend', this.handleTouchEnd, { passive: true });
    dom.addEventListener('touchcancel', this.handleTouchEnd, { passive: true });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.station.dispose();
    this.renderer.dispose();
  }
}
