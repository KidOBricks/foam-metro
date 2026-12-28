import * as THREE from 'three';

export type BlasterMod = 'standard' | 'scatter' | 'minigun' | 'ricochet';

interface FoamDart {
  group: THREE.Group;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  stuck: boolean;
  isMega: boolean;
}

/**
 * Sculpted 3D First-Person Foam Blaster with zero-transmission clear drum shroud,
 * live diegetic OLED screen, crossed starburst muzzle flash, and distance-synced
 * dart flight so flying darts never clip through solid walls or duplicate stuck darts.
 */
export class FoamBlaster {
  public readonly viewmodel = new THREE.Group();
  private readonly drumGroup = new THREE.Group();
  private readonly muzzlePoint = new THREE.Object3D();
  private readonly muzzleFlashGroup = new THREE.Group();
  private readonly chargeCoilMat: THREE.MeshStandardMaterial;
  private readonly ledCanvas: HTMLCanvasElement;
  private readonly ledCtx: CanvasRenderingContext2D;
  private readonly ledTex: THREE.CanvasTexture;

  private readonly dartLayer = new THREE.Group();
  private readonly darts: FoamDart[] = [];
  private readonly dartBodyGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.24, 10);
  private readonly dartTipGeo = new THREE.CylinderGeometry(0.028, 0.024, 0.055, 10);
  private readonly dartBodyMat = new THREE.MeshStandardMaterial({
    color: 0xff6b21,
    roughness: 0.52,
    emissive: 0xff5500,
    emissiveIntensity: 0.25,
  });
  private readonly megaBodyMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.22,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.95,
  });
  private readonly dartTipMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.25,
  });

  private recoil = 0;
  private drumTargetAngle = 0;
  private drumAngle = 0;
  private flashTimer = 0;
  private reloadTimer = 0;
  private bobPhase = 0;
  private dashRoll = 0;
  private basePos = new THREE.Vector3(0.28, -0.25, -0.46);
  private lastLedKey = '';

  constructor(camera: THREE.Camera, scene: THREE.Scene) {
    this.dartBodyGeo.rotateX(Math.PI / 2);
    this.dartTipGeo.rotateX(Math.PI / 2);

    const shellTeal = new THREE.MeshPhysicalMaterial({
      color: 0x168ea6,
      roughness: 0.25,
      metalness: 0.08,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const shellOrange = new THREE.MeshPhysicalMaterial({
      color: 0xff6220,
      roughness: 0.26,
      metalness: 0.06,
      clearcoat: 0.72,
    });
    const rubberDark = new THREE.MeshStandardMaterial({
      color: 0x1a262c,
      roughness: 0.65,
      metalness: 0.15,
    });
    const creamGrip = new THREE.MeshStandardMaterial({
      color: 0xf0eadc,
      roughness: 0.42,
    });
    // Zero-transmission crisp acrylic shroud (never triggers expensive transmission pass!)
    const clearAcrylic = new THREE.MeshPhysicalMaterial({
      color: 0xdff7ff,
      roughness: 0.06,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    this.chargeCoilMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.4,
      roughness: 0.2,
    });

    const upperBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.27, 8, 16), shellTeal);
    upperBody.rotation.x = Math.PI / 2;
    upperBody.position.set(0, 0.024, -0.04);
    this.viewmodel.add(upperBody);

    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.064, 0.3), rubberDark);
    lowerBody.position.set(0, -0.024, 0.0);
    this.viewmodel.add(lowerBody);

    const muzzlePts = [
      new THREE.Vector2(0.03, 0),
      new THREE.Vector2(0.044, 0.02),
      new THREE.Vector2(0.04, 0.14),
      new THREE.Vector2(0.052, 0.185),
      new THREE.Vector2(0.045, 0.21),
      new THREE.Vector2(0.032, 0.21),
    ];
    const muzzleGeo = new THREE.LatheGeometry(muzzlePts, 22);
    muzzleGeo.rotateX(-Math.PI / 2);
    const muzzle = new THREE.Mesh(muzzleGeo, shellOrange);
    muzzle.position.set(0, 0.024, -0.18);
    this.viewmodel.add(muzzle);

    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.04, 14), rubberDark);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(0, 0.024, -0.38);
    this.viewmodel.add(bore);

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.22, 6, 8), this.chargeCoilMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(side * 0.054, 0.024, -0.12);
      this.viewmodel.add(rail);
    }

    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.135, 18), clearAcrylic);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(0, -0.022, -0.13);
    this.viewmodel.add(shroud);

    const drumCore = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.12, 16), creamGrip);
    drumCore.rotation.x = Math.PI / 2;
    this.drumGroup.add(drumCore);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.135, 8), shellOrange);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(Math.cos(a) * 0.042, Math.sin(a) * 0.042, -0.005);
      this.drumGroup.add(tip);
    }
    this.drumGroup.position.set(0, -0.022, -0.13);
    this.viewmodel.add(this.drumGroup);

    const pump = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.11, 6, 10), shellOrange);
    pump.rotation.x = Math.PI / 2;
    pump.position.set(0, -0.082, -0.24);
    this.viewmodel.add(pump);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.17, 0.08), creamGrip);
    grip.position.set(0, -0.125, 0.09);
    grip.rotation.x = 0.28;
    this.viewmodel.add(grip);

    // Diegetic OLED screen mounted prominently on the top-rear receiver slope facing player!
    this.ledCanvas = document.createElement('canvas');
    this.ledCanvas.width = 160;
    this.ledCanvas.height = 84;
    this.ledCtx = this.ledCanvas.getContext('2d')!;
    this.ledTex = new THREE.CanvasTexture(this.ledCanvas);
    this.ledTex.colorSpace = THREE.SRGBColorSpace;

    const screenBezel = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.056, 0.022), rubberDark);
    screenBezel.position.set(0, 0.078, -0.02);
    screenBezel.rotation.x = -0.32;
    this.viewmodel.add(screenBezel);

    const screenFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.084, 0.046),
      new THREE.MeshBasicMaterial({ map: this.ledTex })
    );
    screenFace.position.set(0, 0.079, -0.008);
    screenFace.rotation.x = -0.32;
    this.viewmodel.add(screenFace);

    const sightRing = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.004, 8, 16), shellOrange);
    sightRing.position.set(0, 0.09, -0.31);
    this.viewmodel.add(sightRing);

    this.muzzlePoint.position.set(0, 0.024, -0.41);
    this.viewmodel.add(this.muzzlePoint);

    // Crisp crossed 4-point starburst muzzle flash (no cheap solid ball!)
    const starShape = new THREE.Shape();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 === 0 ? 0.11 : 0.032;
      if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    starShape.closePath();
    const starGeo = new THREE.ShapeGeometry(starShape);
    const starMat = new THREE.MeshBasicMaterial({
      color: 0xffe484,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const planeA = new THREE.Mesh(starGeo, starMat);
    const planeB = new THREE.Mesh(starGeo, starMat);
    planeB.rotation.y = Math.PI / 2;
    this.muzzleFlashGroup.add(planeA, planeB);
    this.muzzleFlashGroup.position.copy(this.muzzlePoint.position);
    this.muzzleFlashGroup.visible = false;
    this.viewmodel.add(this.muzzleFlashGroup);

    this.viewmodel.position.copy(this.basePos);
    camera.add(this.viewmodel);
    scene.add(this.dartLayer);
    this.drawLedScreen(12, 12, 'standard', 0, false);
  }

  public drawLedScreen(
    ammo: number,
    maxAmmo: number,
    mod: BlasterMod,
    charge: number,
    frenzy: boolean
  ): void {
    const key = `${ammo}-${mod}-${Math.round(charge * 20)}-${frenzy}`;
    if (key === this.lastLedKey) return;
    this.lastLedKey = key;

    const ctx = this.ledCtx;
    ctx.fillStyle = '#07171c';
    ctx.fillRect(0, 0, 160, 84);

    ctx.fillStyle = frenzy ? '#facc15' : ammo <= 3 ? '#ff595e' : '#5eead4';
    ctx.font = '900 44px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(frenzy ? '∞' : String(ammo).padStart(2, '0'), 12, 34);

    const modText =
      mod === 'scatter'
        ? '3× SCAT'
        : mod === 'minigun'
        ? 'MINIGUN'
        : mod === 'ricochet'
        ? 'BOUNCE'
        : frenzy
        ? 'FRENZY'
        : `/${maxAmmo}`;
    ctx.fillStyle = mod !== 'standard' ? '#f5b324' : '#94a3b8';
    ctx.font = '800 18px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(modText, 148, 34);

    ctx.fillStyle = '#18323a';
    ctx.fillRect(10, 62, 140, 12);
    if (charge > 0.02) {
      ctx.fillStyle = charge >= 0.95 ? '#facc15' : '#38bdf8';
      ctx.fillRect(10, 62, 140 * Math.min(1, charge), 12);
    }

    this.ledTex.needsUpdate = true;
  }

  public setViewportAspect(aspect: number): void {
    if (aspect < 0.85) {
      this.basePos.set(0.15, -0.3, -0.52);
      this.viewmodel.scale.setScalar(0.8);
    } else if (aspect > 1.95) {
      this.basePos.set(0.28, -0.22, -0.52);
      this.viewmodel.scale.setScalar(0.88);
    } else {
      this.basePos.set(0.25, -0.22, -0.52);
      this.viewmodel.scale.setScalar(0.95);
    }
  }

  public triggerDashTilt(dirX: number): void {
    this.dashRoll = -dirX * 0.24;
  }

  /** Fires a flying foam dart synced to exact travel time so it never passes through walls! */
  public triggerFire(
    targetWorldPos: THREE.Vector3,
    opts: { frenzy: boolean; isMega: boolean }
  ): number {
    this.recoil = opts.isMega ? 1.55 : 0.92;
    this.drumTargetAngle += Math.PI / 4;
    this.flashTimer = opts.isMega ? 0.08 : 0.05;
    this.muzzleFlashGroup.visible = true;
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI;

    const start = new THREE.Vector3();
    this.muzzlePoint.getWorldPosition(start);

    const delta = targetWorldPos.clone().sub(start);
    const dist = Math.max(0.5, delta.length());
    const dir = delta.normalize();
    const speed = opts.isMega ? 68 : opts.frenzy ? 58 : 52;
    const travelSec = Math.min(0.45, dist / speed);

    const dart = new THREE.Group();
    const body = new THREE.Mesh(
      this.dartBodyGeo,
      opts.isMega ? this.megaBodyMat : this.dartBodyMat
    );
    const tip = new THREE.Mesh(this.dartTipGeo, this.dartTipMat);
    tip.position.z = 0.13;
    dart.add(body, tip);

    if (opts.isMega) dart.scale.setScalar(1.85);
    dart.position.copy(start);
    dart.lookAt(targetWorldPos);

    this.dartLayer.add(dart);
    this.darts.push({
      group: dart,
      vel: dir.multiplyScalar(speed),
      life: 0,
      maxLife: travelSec,
      stuck: false,
      isMega: opts.isMega,
    });

    while (this.darts.length > 26) {
      const oldest = this.darts.shift()!;
      this.dartLayer.remove(oldest.group);
    }
    return travelSec;
  }

  public stickWallDart(worldPoint: THREE.Vector3, normal: THREE.Vector3): void {
    const dart = new THREE.Group();
    const body = new THREE.Mesh(this.dartBodyGeo, this.dartBodyMat);
    const tip = new THREE.Mesh(this.dartTipGeo, this.dartTipMat);
    tip.position.z = 0.13;
    dart.add(body, tip);

    dart.position.copy(worldPoint).addScaledVector(normal, 0.1);
    dart.lookAt(worldPoint.clone().sub(normal));
    this.dartLayer.add(dart);
    this.darts.push({
      group: dart,
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 5.5,
      stuck: true,
      isMega: false,
    });
  }

  public triggerReload(): void {
    this.reloadTimer = 0.42;
  }

  public update(
    dt: number,
    moving: boolean,
    frenzy: boolean,
    chargeRatio: number,
    mod: BlasterMod
  ): void {
    this.recoil = Math.max(0, this.recoil - dt * 8.2);
    this.dashRoll = THREE.MathUtils.lerp(this.dashRoll, 0, Math.min(1, dt * 10));
    this.drumAngle = THREE.MathUtils.lerp(
      this.drumAngle,
      this.drumTargetAngle,
      Math.min(1, dt * 20)
    );
    this.drumGroup.rotation.z = this.drumAngle;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.muzzleFlashGroup.scale.setScalar(0.75 + (this.flashTimer / 0.08) * 0.9);
      if (this.flashTimer <= 0) this.muzzleFlashGroup.visible = false;
    }

    this.bobPhase += dt * (moving ? 9.6 : 2.0);
    const bobX = Math.cos(this.bobPhase) * (moving ? 0.016 : 0.004);
    const bobY = Math.abs(Math.sin(this.bobPhase)) * (moving ? 0.014 : 0.004);
    const chargeJitter =
      chargeRatio > 0.15 ? (Math.random() - 0.5) * 0.004 * chargeRatio : 0;

    let reloadRotX = 0;
    let reloadDrop = 0;
    if (this.reloadTimer > 0) {
      this.reloadTimer = Math.max(0, this.reloadTimer - dt);
      const p = Math.sin((this.reloadTimer / 0.42) * Math.PI);
      reloadRotX = -0.6 * p;
      reloadDrop = -0.08 * p;
      this.drumGroup.rotation.z += dt * 18;
    }

    this.viewmodel.position.set(
      this.basePos.x + bobX + chargeJitter,
      this.basePos.y - bobY + reloadDrop + this.recoil * 0.017 + chargeJitter,
      this.basePos.z + this.recoil * 0.075
    );
    this.viewmodel.rotation.set(
      this.recoil * 0.16 + reloadRotX,
      -0.06,
      -this.recoil * 0.045 + this.dashRoll
    );

    if (chargeRatio > 0.05) {
      const ready = chargeRatio >= 0.95;
      this.chargeCoilMat.color.setHex(ready ? 0xfacc15 : 0x38bdf8);
      this.chargeCoilMat.emissive.setHex(ready ? 0xfacc15 : 0x38bdf8);
      this.chargeCoilMat.emissiveIntensity = ready ? 2.0 : 0.6 + chargeRatio * 1.2;
    } else if (frenzy || mod !== 'standard') {
      const hex =
        mod === 'scatter' ? 0xff6b21 : mod === 'ricochet' ? 0x22d3ee : 0xfacc15;
      this.chargeCoilMat.color.setHex(hex);
      this.chargeCoilMat.emissive.setHex(hex);
      this.chargeCoilMat.emissiveIntensity = 1.4;
    } else {
      this.chargeCoilMat.color.setHex(0x38bdf8);
      this.chargeCoilMat.emissive.setHex(0x38bdf8);
      this.chargeCoilMat.emissiveIntensity = 0.32;
    }

    for (let i = this.darts.length - 1; i >= 0; i--) {
      const d = this.darts[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        this.dartLayer.remove(d.group);
        this.darts.splice(i, 1);
        continue;
      }
      if (!d.stuck) {
        d.vel.y -= (d.isMega ? 2.5 : 5.5) * dt;
        d.group.position.addScaledVector(d.vel, dt);
        d.group.lookAt(d.group.position.clone().add(d.vel));
      }
    }
  }

  public clearDarts(): void {
    for (const d of this.darts) {
      this.dartLayer.remove(d.group);
    }
    this.darts.length = 0;
  }
}
