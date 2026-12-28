import * as THREE from 'three';
import { SoundEngine } from './audio';
import { FoamBlaster } from './blaster';
import { BalloonEntity, GhostEntity, type GhostKind, type TargetHitMeta } from './entities';
import { ParticlePool } from './particles';
import { generateRunSeed, getDailySeed, SeededRng, type ChallengeInfo } from './rng';
import {
  BASE_ROUND_SECONDS,
  computeGhostHitPoints,
  FRIENDLY_PENALTY,
  getComboMultiplier,
  GOLD_BALLOON_TIME_BONUS,
  STATION_CLEAR_BONUS,
  STATION_TIME_BONUS,
  TANK_POP_TIME_BONUS,
  type RunSummary,
} from './scoring';
import { getStationForIndex, type StationTheme } from './stations';
import { SubwayStation } from './stationBuilder';

export type GameState = 'title' | 'playing' | 'transition' | 'paused' | 'gameover';

export interface HudSnapshot {
  state: GameState;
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
  seed: string;
  isDaily: boolean;
  pointerLocked: boolean;
  targetScore: number | null;
  challengerName: string | null;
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
  onHitMarker(tone: 'hit' | 'pop' | 'penalty' | 'balloon'): void;
  onBanner(title: string, subtitle: string, accent?: string): void;
  onGameOver(summary: RunSummary): void;
}

const FRIENDLY_COLORS = [0x22c55e, 0x14b8a6, 0x38bdf8, 0xfacc15] as const;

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
  private rng = new SeededRng('SOCK-101');
  private seed = generateRunSeed();
  private isDaily = false;
  private challenge: ChallengeInfo | null = null;

  // Player camera & movement
  private yaw = 0;
  private pitch = 0;
  private readonly playerPos = new THREE.Vector3(0, 1.66, 2.2);
  private readonly keys = new Set<string>();
  private virtualMove = { x: 0, y: 0 };
  private sensitivity = 0.0022;
  private pointerLocked = false;
  private mouseNdc = new THREE.Vector2(0, 0);
  private draggingLook = false;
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
  private redHits = 0;
  private redPops = 0;
  private friendlyHits = 0;
  private balloonsPopped = 0;
  private shotsFired = 0;
  private streak = 0;
  private bestStreak = 0;
  private frenzyLeft = 0;

  // Weapon state
  private readonly maxAmmo = 12;
  private ammo = 12;
  private fireCooldown = 0;
  private reloadTimeLeft = 0;
  private holdingFire = false;

  // Entities
  private entitiesGroup = new THREE.Group();
  private ghosts: GhostEntity[] = [];
  private balloons: BalloonEntity[] = [];
  private entityCounter = 0;
  private spawnTimer = 0;
  private balloonTimer = 0;

  // Station transition state
  private transitionTimer = 0;
  private readonly transitionDuration = 1.9;
  private transitionSwapped = false;

  // Loop timing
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

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.26;
    this.renderer.domElement.className = 'game-canvas';
    this.renderer.domElement.setAttribute('aria-label', 'Foam Metro 3D subway arena');
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.08, 90);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.station = new SubwayStation(this.scene, this.currentTheme);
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
    this.virtualMove.x = THREE.MathUtils.clamp(x, -1, 1);
    this.virtualMove.y = THREE.MathUtils.clamp(y, -1, 1);
  }

  public setTouchFire(firing: boolean): void {
    this.holdingFire = firing;
    if (firing && this.state === 'playing') {
      this.audio.unlock();
      this.tryShoot(null);
    }
  }

  public triggerManualReload(): void {
    if (this.state !== 'playing') return;
    if (this.reloadTimeLeft > 0 || this.ammo >= this.maxAmmo) return;
    this.startReload();
  }

  /** Starts a fresh run (Quick Play, Daily Commute, or Rematch on same seed). */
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
      // Keep existing seed & challenge
    } else {
      this.seed = generateRunSeed();
      this.isDaily = false;
      this.challenge = null;
    }

    this.rng = new SeededRng(this.seed);
    this.score = 0;
    this.timeLeft = BASE_ROUND_SECONDS;
    this.lastWholeSecond = BASE_ROUND_SECONDS;
    this.stationIndex = 0;
    this.currentTheme = getStationForIndex(0);
    this.visitedStations = [this.currentTheme.name];
    this.popsInStation = 0;
    this.redHits = 0;
    this.redPops = 0;
    this.friendlyHits = 0;
    this.balloonsPopped = 0;
    this.shotsFired = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.frenzyLeft = 0;
    this.ammo = this.maxAmmo;
    this.reloadTimeLeft = 0;
    this.fireCooldown = 0;
    this.holdingFire = false;
    this.transitionTimer = 0;
    this.transitionSwapped = false;

    this.playerPos.set(0, 1.66, 2.2);
    this.yaw = 0;
    this.pitch = -0.02;
    this.camera.position.copy(this.playerPos);
    this.blaster.viewmodel.visible = true;
    this.blaster.clearDarts();
    this.particles.clear();

    this.station.updateTheme(this.scene, this.currentTheme);
    this.station.setTrainPhase(-36, false);
    this.clearEntities();
    this.populateInitialWave();

    this.state = 'playing';
    this.callbacks.onBanner(this.currentTheme.name, `Pop ${this.currentTheme.popsRequired} red ghosts to board the Express!`, this.currentTheme.accentHex);
    this.audio.playStationChime();
    this.requestPointerLockSafe();
    this.emitHud();
  }

  public pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.holdingFire = false;
    this.keys.clear();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.lastTime = performance.now();
    this.requestPointerLockSafe();
    this.emitHud();
  }

  public returnToTitle(): void {
    this.state = 'title';
    this.holdingFire = false;
    this.keys.clear();
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.currentTheme = getStationForIndex(0);
    this.station.updateTheme(this.scene, this.currentTheme);
    this.station.setTrainPhase(-36, false);
    this.blaster.clearDarts();
    this.particles.clear();
    this.setupTitleDiorama();
    this.emitHud();
  }

  private requestPointerLockSafe(): void {
    // Only request pointer lock on fine-pointer desktop devices
    if (!window.matchMedia('(pointer: fine)').matches) return;
    try {
      const promise = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          // Graceful fallback: cursor aiming works seamlessly even without pointer lock
        });
      }
    } catch {
      // Ignored in restricted environments
    }
  }

  /** Hero diorama matching the charm of Left Sock Gardens on desktop & mobile */
  private setupTitleDiorama(): void {
    this.clearEntities();
    this.blaster.viewmodel.visible = false;

    // Hero red jelly ghost foreground-right
    const heroRed = new GhostEntity({
      id: 'diorama-red-1',
      kind: 'red-grump',
      position: new THREE.Vector3(2.35, 1.48, -3.4),
      swayAmpX: 0.25,
      swayAmpZ: 0.14,
      swaySpeed: 1.15,
      bobPhase: 0.4,
    });
    this.addGhost(heroRed);

    // Friendly green commuter peeking from behind middle pillar
    const peekGreen = new GhostEntity({
      id: 'diorama-green-1',
      kind: 'friendly',
      position: new THREE.Vector3(0.45, 1.55, -8.8),
      friendlyColorHex: 0x22c55e,
      swayAmpX: 0.45,
      swayAmpZ: 0.1,
      swaySpeed: 0.9,
      bobPhase: 2.1,
    });
    this.addGhost(peekGreen);

    // Second friendly commuter further down station
    const backTeal = new GhostEntity({
      id: 'diorama-teal-1',
      kind: 'friendly',
      position: new THREE.Vector3(4.1, 1.5, -10.5),
      friendlyColorHex: 0x14b8a6,
      swayAmpX: 0.3,
      swayAmpZ: 0.12,
      swaySpeed: 0.8,
      bobPhase: 4.0,
    });
    this.addGhost(backTeal);

    // Iconic floating balloons above the hero red ghost
    const bCoords: [number, number, number, 'red-frenzy' | 'gold-time'][] = [
      [1.25, 3.35, -3.8, 'red-frenzy'],
      [3.35, 3.1, -4.1, 'red-frenzy'],
      [2.55, 3.55, -5.0, 'gold-time'],
      [0.15, 2.95, -5.8, 'red-frenzy'],
    ];
    bCoords.forEach(([x, y, z, kind], idx) => {
      const b = new BalloonEntity(`diorama-b-${idx}`, kind, new THREE.Vector3(x, y, z), idx * 1.4);
      this.balloons.push(b);
      this.entitiesGroup.add(b.group);
    });
  }

  private clearEntities(): void {
    for (const g of this.ghosts) {
      this.entitiesGroup.remove(g.group);
      g.dispose();
    }
    this.ghosts.length = 0;

    for (const b of this.balloons) {
      this.entitiesGroup.remove(b.group);
      b.dispose();
    }
    this.balloons.length = 0;
  }

  private addGhost(g: GhostEntity): void {
    this.ghosts.push(g);
    this.entitiesGroup.add(g.group);
  }

  private populateInitialWave(): void {
    for (let i = 0; i < this.currentTheme.maxHostiles; i++) {
      this.spawnGhost(true);
    }
    for (let i = 0; i < this.currentTheme.maxFriendlies; i++) {
      this.spawnGhost(false);
    }
    // Two starter balloons
    this.spawnBalloon('red-frenzy');
    this.spawnBalloon('gold-time');
  }

  private spawnGhost(hostile: boolean): void {
    let kind: GhostKind = 'friendly';
    if (hostile) {
      const roll = this.rng.next();
      if (roll < this.currentTheme.tankChance) {
        kind = 'ruby-tank';
      } else if (roll < this.currentTheme.tankChance + this.currentTheme.dasherChance) {
        kind = 'crimson-dasher';
      } else {
        kind = 'red-grump';
      }
    }

    // Choose non-overlapping platform coordinates in view
    let pos = new THREE.Vector3(0, 1.55, -8);
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = this.rng.range(-5.2, 6.8);
      const z = this.rng.range(-16.5, -4.2);
      const y = this.rng.range(1.35, 2.35);
      const candidate = new THREE.Vector3(x, y, z);

      const nearPillar = this.station.pillars.some(
        (p) => Math.hypot(p.x - x, p.z - z) < p.radius + 1.05
      );
      const nearGhost = this.ghosts.some((g) => g.anchor.distanceTo(candidate) < 2.2);
      if (!nearPillar && !nearGhost) {
        pos = candidate;
        break;
      }
    }

    const isDasher = kind === 'crimson-dasher';
    const isTank = kind === 'ruby-tank';
    const speedMult = this.currentTheme.speedMultiplier;

    const ghost = new GhostEntity({
      id: `g-${++this.entityCounter}`,
      kind,
      position: pos,
      friendlyColorHex: this.rng.pick(FRIENDLY_COLORS),
      swayAmpX: isDasher ? this.rng.range(1.6, 2.5) : isTank ? 0.65 : this.rng.range(0.75, 1.45),
      swayAmpZ: isDasher ? 0.7 : this.rng.range(0.25, 0.6),
      swaySpeed: (isDasher ? 2.1 : isTank ? 0.75 : this.rng.range(0.95, 1.55)) * speedMult,
      bobPhase: this.rng.range(0, Math.PI * 2),
    });

    this.addGhost(ghost);
  }

  private spawnBalloon(forceKind?: 'red-frenzy' | 'gold-time'): void {
    const kind = forceKind ?? (this.rng.next() < 0.34 ? 'gold-time' : 'red-frenzy');
    const pos = new THREE.Vector3(
      this.rng.range(-4.8, 6.2),
      this.rng.range(2.85, 3.85),
      this.rng.range(-14.5, -4.5)
    );
    const balloon = new BalloonEntity(
      `b-${++this.entityCounter}`,
      kind,
      pos,
      this.rng.range(0, Math.PI * 2)
    );
    this.balloons.push(balloon);
    this.entitiesGroup.add(balloon.group);
  }

  private startReload(): void {
    this.reloadTimeLeft = 0.45;
    this.blaster.triggerReload();
    this.audio.playReload();
    this.emitHud();
  }

  /**
   * Fires a foam dart from the center crosshair (Pointer Lock / touch FIRE)
   * or at a specific NDC point (direct click / tap-to-shoot).
   */
  public tryShoot(ndcOverride: THREE.Vector2 | null): void {
    if (this.state !== 'playing') return;
    if (this.fireCooldown > 0 || this.reloadTimeLeft > 0) return;

    const isFrenzy = this.frenzyLeft > 0;
    if (!isFrenzy && this.ammo <= 0) {
      this.startReload();
      return;
    }

    this.shotsFired++;
    if (!isFrenzy) {
      this.ammo--;
    }
    this.fireCooldown = isFrenzy ? 0.11 : 0.19;
    this.audio.playShot(isFrenzy);

    const aimNdc = ndcOverride ?? new THREE.Vector2(0, 0);
    this.raycaster.setFromCamera(aimNdc, this.camera);

    // Gather targetable meshes
    const targets: THREE.Object3D[] = [];
    for (const g of this.ghosts) {
      if (g.alive) targets.push(...g.hitMeshes);
    }
    for (const b of this.balloons) {
      if (b.alive) targets.push(b.hitMesh);
    }

    const entityHits = this.raycaster.intersectObjects(targets, false);
    const wallHits = this.raycaster.intersectObjects(this.station.colliders, false);
    const wallDist = wallHits.length > 0 ? wallHits[0].distance : Infinity;

    let hitEntity = entityHits.find((h) => h.distance < wallDist + 0.2);

    // Friendly magnetic aim-assist cone for mobile / fast arcade feel
    if (!hitEntity) {
      hitEntity = this.findConeAssistHit(aimNdc, wallDist);
    }

    const dartTargetPoint =
      hitEntity?.point.clone() ??
      wallHits[0]?.point.clone() ??
      this.raycaster.ray.at(26, new THREE.Vector3());

    this.blaster.triggerFire(dartTargetPoint, isFrenzy);

    if (hitEntity) {
      const meta = hitEntity.object.userData as TargetHitMeta | undefined;
      if (meta?.entityType === 'ghost') {
        this.handleGhostHit(meta.entityId, hitEntity.point);
      } else if (meta?.entityType === 'balloon') {
        this.handleBalloonHit(meta.entityId, hitEntity.point);
      }
    } else if (wallHits.length > 0) {
      this.particles.spawnImpactRing(wallHits[0].point, 0xff8a24);
    }

    if (!isFrenzy && this.ammo <= 0) {
      this.startReload();
    }
    this.emitHud();
  }

  private findConeAssistHit(
    aimNdc: THREE.Vector2,
    wallDist: number
  ): { object: THREE.Object3D; point: THREE.Vector3; distance: number } | undefined {
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const assistRadius = isCoarse ? 0.085 : 0.032;
    let best: { object: THREE.Object3D; point: THREE.Vector3; distance: number; screenDist: number } | undefined;

    const proj = new THREE.Vector3();
    for (const g of this.ghosts) {
      if (!g.alive || !g.isHostile) continue; // Never magnetize onto friendlies!
      const center = g.group.position.clone().add(new THREE.Vector3(0, 0.05, 0));
      const dist = center.distanceTo(this.camera.position);
      if (dist > wallDist) continue;
      proj.copy(center).project(this.camera);
      if (proj.z > 1) continue;
      const sd = Math.hypot(proj.x - aimNdc.x, proj.y - aimNdc.y);
      if (sd <= assistRadius && (!best || sd < best.screenDist)) {
        best = { object: g.hitMeshes[0], point: center, distance: dist, screenDist: sd };
      }
    }
    return best;
  }

  private handleGhostHit(entityId: string, worldPoint: THREE.Vector3): void {
    const idx = this.ghosts.findIndex((g) => g.id === entityId);
    if (idx === -1) return;
    const ghost = this.ghosts[idx];

    const screen = this.projectToScreen(worldPoint);

    if (!ghost.isHostile) {
      // Friendly fire penalty!
      ghost.registerHit();
      this.friendlyHits++;
      this.streak = 0;
      this.score = Math.max(0, this.score + FRIENDLY_PENALTY);
      this.audio.playFriendlyHit();
      this.particles.spawnImpactRing(worldPoint, 0x22c55e);
      this.callbacks.onHitMarker('penalty');
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y,
        text: '-100 OOPS!',
        tone: 'penalty',
      });
      return;
    }

    const { popped } = ghost.registerHit();
    const pts = computeGhostHitPoints(ghost.kind, popped, this.streak);
    this.redHits++;
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.score += pts;

    // Trigger Foam Frenzy every 5 consecutive hits!
    if (this.streak > 0 && this.streak % 5 === 0) {
      this.frenzyLeft = 6.0;
      this.ammo = this.maxAmmo;
      this.reloadTimeLeft = 0;
      this.audio.playFrenzyStart();
      this.callbacks.onBanner('FOAM FRENZY!', 'Rapid fire + unlimited darts for 6s', '#f59e0b');
    }

    if (popped) {
      this.redPops++;
      this.popsInStation++;
      ghost.alive = false;
      this.entitiesGroup.remove(ghost.group);
      ghost.dispose();
      this.ghosts.splice(idx, 1);

      const isTank = ghost.kind === 'ruby-tank';
      this.audio.playGhostPop(isTank);
      this.particles.spawnJellyBurst(worldPoint, ghost.baseColorHex, isTank ? 36 : 26, true);
      this.callbacks.onHitMarker('pop');
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y,
        text: isTank ? `MEGA POP! +${pts} · +${TANK_POP_TIME_BONUS}s` : `POP! +${pts}`,
        tone: 'pop',
      });

      if (isTank) {
        this.timeLeft = Math.min(99, this.timeLeft + TANK_POP_TIME_BONUS);
      }

      if (this.popsInStation >= this.currentTheme.popsRequired) {
        this.beginStationTransition();
      }
    } else {
      this.audio.playGhostHit(ghost.maxHp - ghost.hp);
      this.particles.spawnJellyBurst(worldPoint, ghost.baseColorHex, 10, false);
      this.particles.spawnImpactRing(worldPoint, 0xffd166);
      this.callbacks.onHitMarker('hit');
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y,
        text: `+${pts}`,
        tone: 'hit',
      });
    }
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
    const pts = isGold ? 250 : 150;
    this.score += pts;
    this.audio.playBalloonPop(isGold);
    this.particles.spawnJellyBurst(worldPoint, balloon.colorHex, 20, true);
    this.callbacks.onHitMarker('balloon');

    const screen = this.projectToScreen(worldPoint);
    if (isGold) {
      this.timeLeft = Math.min(99, this.timeLeft + GOLD_BALLOON_TIME_BONUS);
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y,
        text: `+${pts} · +${GOLD_BALLOON_TIME_BONUS}s`,
        tone: 'bonus',
      });
    } else {
      this.frenzyLeft = Math.max(this.frenzyLeft, 4.0);
      this.ammo = this.maxAmmo;
      this.callbacks.onScorePopup({
        x: screen.x,
        y: screen.y,
        text: `+${pts} · FRENZY!`,
        tone: 'frenzy',
      });
    }
  }

  private beginStationTransition(): void {
    this.state = 'transition';
    this.transitionTimer = 0;
    this.transitionSwapped = false;
    this.holdingFire = false;
    this.score += STATION_CLEAR_BONUS;
    this.timeLeft = Math.min(99, this.timeLeft + STATION_TIME_BONUS);

    const nextTheme = getStationForIndex(this.stationIndex + 1);
    this.audio.playStationChime();
    this.callbacks.onBanner(
      `NEXT STOP: ${nextTheme.name.toUpperCase()}`,
      `+${STATION_CLEAR_BONUS} Station Bonus · +${STATION_TIME_BONUS}s Clock`,
      nextTheme.accentHex
    );
    this.emitHud();
  }

  private finishRun(): void {
    this.state = 'gameover';
    this.holdingFire = false;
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
      bestStreak: this.bestStreak,
      seed: this.seed,
      isDaily: this.isDaily,
      targetScore: this.challenge?.targetScore ?? null,
      challengerName: this.challenge?.challengerName ?? null,
    };

    const beatTarget =
      summary.targetScore !== null ? summary.score > summary.targetScore : summary.score >= 2500;
    this.audio.playGameOver(beatTarget);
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

  private updatePlayerMovement(dt: number): boolean {
    const moveZ =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) -
      this.virtualMove.y;
    const moveX =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
      this.virtualMove.x;

    if (Math.abs(moveX) < 0.01 && Math.abs(moveZ) < 0.01) return false;

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const dir = new THREE.Vector3()
      .addScaledVector(forward, moveZ)
      .addScaledVector(right, moveX);
    if (dir.lengthSq() > 1) dir.normalize();

    const speed = 4.9;
    const nextX = THREE.MathUtils.clamp(this.playerPos.x + dir.x * speed * dt, -5.8, 7.6);
    const nextZ = THREE.MathUtils.clamp(this.playerPos.z + dir.z * speed * dt, -4.5, 4.0);

    // Keep clear of tiled pillars
    const blocked = this.station.pillars.some(
      (p) => Math.hypot(p.x - nextX, p.z - nextZ) < p.radius + 0.65
    );
    if (!blocked) {
      this.playerPos.x = nextX;
      this.playerPos.z = nextZ;
    }
    return true;
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsed += dt;

    if (this.state === 'title' || this.state === 'gameover') {
      // Gentle living diorama camera framing (shifts slightly for portrait mobile!)
      const aspect = this.camera.aspect;
      const sway = this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.45) * 0.25;
      if (aspect < 0.85) {
        this.camera.position.set(1.85 + sway * 0.5, 1.48, 2.35);
        this.camera.lookAt(1.85, 0.55, -4.5);
      } else {
        this.camera.position.set(-0.45 + sway, 1.72, 2.25);
        this.camera.lookAt(1.05, 1.92, -5.8);
      }
      for (const g of this.ghosts) g.update(dt, this.elapsed, this.camera.position);
      for (const b of this.balloons) b.update(this.elapsed);
      this.particles.update(dt);
    } else if (this.state === 'playing') {
      // Countdown clock
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      const wholeSec = Math.ceil(this.timeLeft);
      if (wholeSec !== this.lastWholeSecond && wholeSec > 0 && wholeSec <= 5) {
        this.audio.playCountdownTick(wholeSec <= 2);
      }
      this.lastWholeSecond = wholeSec;
      if (this.timeLeft <= 0) {
        this.finishRun();
      }

      // Frenzy & weapon timers
      if (this.frenzyLeft > 0) this.frenzyLeft = Math.max(0, this.frenzyLeft - dt);
      if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
      if (this.reloadTimeLeft > 0) {
        this.reloadTimeLeft -= dt;
        if (this.reloadTimeLeft <= 0) {
          this.reloadTimeLeft = 0;
          this.ammo = this.maxAmmo;
          this.emitHud();
        }
      }

      if (this.holdingFire && this.fireCooldown <= 0 && this.reloadTimeLeft <= 0) {
        this.tryShoot(this.pointerLocked ? null : this.mouseNdc);
      }

      // Movement & camera look
      const moving = this.updatePlayerMovement(dt);
      this.camera.position.copy(this.playerPos);
      this.camera.rotation.set(this.pitch, this.yaw, 0);

      // Keep station populated with fresh waves
      this.spawnTimer += dt;
      if (this.spawnTimer >= 0.85) {
        this.spawnTimer = 0;
        const hostileCount = this.ghosts.filter((g) => g.isHostile).length;
        const friendlyCount = this.ghosts.filter((g) => !g.isHostile).length;
        if (hostileCount < this.currentTheme.maxHostiles) this.spawnGhost(true);
        if (friendlyCount < this.currentTheme.maxFriendlies) this.spawnGhost(false);
      }

      this.balloonTimer += dt;
      if (this.balloonTimer >= 4.2) {
        this.balloonTimer = 0;
        if (this.balloons.length < 3) this.spawnBalloon();
      }

      for (const g of this.ghosts) g.update(dt, this.elapsed, this.camera.position);
      for (const b of this.balloons) b.update(this.elapsed);
      this.blaster.update(dt, moving, this.frenzyLeft > 0);
      this.particles.update(dt);

      // Throttled HUD updates (smooth timer bar)
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
    } else if (this.state === 'transition') {
      this.transitionTimer += dt;
      const p = Math.min(1, this.transitionTimer / this.transitionDuration);

      // Express subway train slides smoothly into the station & departs
      const trainZ = THREE.MathUtils.lerp(-36, 20, p);
      this.station.setTrainPhase(trainZ, true);

      // Gentle express rush sensation (disabled when reduced motion is preferred)
      if (!this.reducedMotion) {
        const rush = Math.sin(p * Math.PI);
        this.camera.fov = 62 + rush * 12;
        this.camera.updateProjectionMatrix();
        this.camera.position.set(
          this.playerPos.x,
          this.playerPos.y + Math.sin(p * Math.PI * 6) * 0.03 * rush,
          this.playerPos.z - rush * 2.2
        );
      }

      if (p >= 0.5 && !this.transitionSwapped) {
        this.transitionSwapped = true;
        this.stationIndex++;
        this.currentTheme = getStationForIndex(this.stationIndex);
        this.visitedStations.push(this.currentTheme.name);
        this.popsInStation = 0;
        this.ammo = this.maxAmmo;
        this.station.updateTheme(this.scene, this.currentTheme);
        this.clearEntities();
        this.populateInitialWave();
        this.emitHud();
      }

      if (p >= 1) {
        this.camera.fov = this.camera.aspect < 0.85 ? 74 : 62;
        this.camera.updateProjectionMatrix();
        this.station.setTrainPhase(-36, false);
        this.state = 'playing';
        this.emitHud();
      }

      for (const g of this.ghosts) g.update(dt, this.elapsed, this.camera.position);
      for (const b of this.balloons) b.update(this.elapsed);
      this.blaster.update(dt, false, this.frenzyLeft > 0);
      this.particles.update(dt);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private emitHud(): void {
    this.callbacks.onHudUpdate({
      state: this.state,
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
      seed: this.seed,
      isDaily: this.isDaily,
      pointerLocked: this.pointerLocked,
      targetScore: this.challenge?.targetScore ?? null,
      challengerName: this.challenge?.challengerName ?? null,
    });
  }

  private handleResize = (): void => {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.85 ? 74 : 62;
    this.camera.updateProjectionMatrix();
    this.blaster.setViewportAspect(aspect);
    this.renderer.setSize(w, h, false);
  };

  private handlePointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (wasLocked && !this.pointerLocked && this.state === 'playing') {
      // Do not force-pause if player simply exited lock; keep cursor aim working seamlessly
      this.holdingFire = false;
    }
    this.emitHud();
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.state !== 'playing') return;
    if (this.pointerLocked) {
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch - e.movementY * this.sensitivity,
        -0.55,
        0.58
      );
      this.yaw = THREE.MathUtils.clamp(this.yaw, -1.15, 1.15);
    } else {
      // Non-locked cursor aim fallback: smoothly steer camera toward pointer + exact raycast
      const rect = this.renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      this.mouseNdc.set(nx, ny);
      this.yaw = THREE.MathUtils.lerp(this.yaw, -nx * 0.42, 0.14);
      this.pitch = THREE.MathUtils.lerp(this.pitch, ny * 0.24, 0.14);
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.state !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;

    this.audio.unlock();
    if (e.button === 2) {
      e.preventDefault();
      this.triggerManualReload();
      return;
    }
    if (e.button !== 0) return;

    if (!this.pointerLocked) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.mouseNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -(((e.clientY - rect.top) / rect.height) * 2 - 1)
      );
      this.tryShoot(this.mouseNdc);
      this.requestPointerLockSafe();
    } else {
      this.holdingFire = true;
      this.tryShoot(null);
    }
  };

  private handleMouseUp = (): void => {
    this.holdingFire = false;
  };

  private handleTouchStart = (e: TouchEvent): void => {
    if (this.state !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;
    const t = e.changedTouches[0];
    if (!t) return;
    this.audio.unlock();
    this.draggingLook = true;
    this.touchMovedDist = 0;
    this.lastTouchPos = { x: t.clientX, y: t.clientY };
  };

  private handleTouchMove = (e: TouchEvent): void => {
    if (!this.draggingLook || this.state !== 'playing') return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - this.lastTouchPos.x;
    const dy = t.clientY - this.lastTouchPos.y;
    this.touchMovedDist += Math.hypot(dx, dy);
    this.lastTouchPos = { x: t.clientX, y: t.clientY };

    this.yaw = THREE.MathUtils.clamp(this.yaw - dx * this.sensitivity * 1.65, -1.15, 1.15);
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * this.sensitivity * 1.45, -0.52, 0.52);
  };

  private handleTouchEnd = (e: TouchEvent): void => {
    if (!this.draggingLook) return;
    this.draggingLook = false;
    const t = e.changedTouches[0];
    // Quick tap directly shoots at tapped spot on screen!
    if (t && this.touchMovedDist < 14 && this.state === 'playing') {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((t.clientX - rect.left) / rect.width) * 2 - 1,
        -(((t.clientY - rect.top) / rect.height) * 2 - 1)
      );
      this.tryShoot(ndc);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    // Do not hijack keys while typing player name in an input
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    this.keys.add(e.code);

    if (e.code === 'Space' && this.state === 'playing') {
      e.preventDefault();
      this.tryShoot(this.pointerLocked ? null : this.mouseNdc);
    } else if (e.code === 'KeyR' && this.state === 'playing') {
      this.triggerManualReload();
    } else if ((e.code === 'KeyP' || e.code === 'Escape') && this.state === 'playing') {
      this.pause();
    } else if (e.code === 'KeyM') {
      this.audio.toggleMute();
      this.emitHud();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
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
