import * as THREE from 'three';

export type GhostKind = 'red-grump' | 'crimson-dasher' | 'ruby-tank' | 'friendly';
export type BalloonKind = 'red-frenzy' | 'gold-time';

export interface TargetHitMeta {
  entityType: 'ghost' | 'balloon';
  entityId: string;
}

/**
 * Builds a smooth, glossy wavy-skirt jelly ghost geometry matching the iconic
 * gummy subway ghost silhouette.
 */
function createGhostBodyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.62, 28, 22);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // Elongate downward into a cute skirt and flare out at the hem
    if (v.y < 0) {
      const t = Math.min(1, -v.y / 0.62); // 0 at waist -> 1 at hem
      const angle = Math.atan2(v.z, v.x);
      const flare = 1 + t * 0.34;
      const scallop = Math.sin(angle * 6) * 0.11 * t * t;
      v.x *= flare;
      v.z *= flare;
      v.y = v.y * 1.38 + scallop;
    } else {
      // Slightly tall rounded gumdrop dome
      v.y *= 1.12;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  return geo;
}

const SHARED_GHOST_GEO = createGhostBodyGeometry();
const SHARED_BALLOON_GEO = (() => {
  const geo = new THREE.SphereGeometry(0.32, 20, 18);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = y * 1.22;
    const taper = y < 0 ? 1 + (y / 0.32) * 0.24 : 1;
    pos.setXYZ(i, x * taper, ny, z * taper);
  }
  geo.computeVertexNormals();
  return geo;
})();

export class GhostEntity {
  public readonly id: string;
  public readonly kind: GhostKind;
  public readonly isHostile: boolean;
  public readonly group = new THREE.Group();
  public readonly hitMeshes: THREE.Object3D[] = [];

  public hp: number;
  public readonly maxHp: number;
  public readonly baseColorHex: number;
  public alive = true;

  // Motion parameters
  public anchor = new THREE.Vector3();
  public swayAmpX: number;
  public swayAmpZ: number;
  public swaySpeed: number;
  public bobPhase: number;
  public baseY: number;

  // Visual animation state
  private bodyMat: THREE.MeshPhysicalMaterial;
  private innerCoreMat: THREE.MeshBasicMaterial;
  private leftPupil: THREE.Mesh;
  private rightPupil: THREE.Mesh;
  private mouthMesh: THREE.Mesh;
  private leftArm: THREE.Mesh;
  private rightArm: THREE.Mesh;
  private hpPips: THREE.Mesh[] = [];
  private hitTimer = 0;
  private spawnScale = 0.01;
  private readonly targetScale: number;

  constructor(opts: {
    id: string;
    kind: GhostKind;
    position: THREE.Vector3;
    friendlyColorHex?: number;
    swayAmpX: number;
    swayAmpZ: number;
    swaySpeed: number;
    bobPhase: number;
  }) {
    this.id = opts.id;
    this.kind = opts.kind;
    this.isHostile = opts.kind !== 'friendly';
    this.anchor.copy(opts.position);
    this.baseY = opts.position.y;
    this.swayAmpX = opts.swayAmpX;
    this.swayAmpZ = opts.swayAmpZ;
    this.swaySpeed = opts.swaySpeed;
    this.bobPhase = opts.bobPhase;

    if (opts.kind === 'ruby-tank') {
      this.maxHp = 5;
      this.targetScale = 1.28;
      this.baseColorHex = 0xdc1626;
    } else if (opts.kind === 'crimson-dasher') {
      this.maxHp = 2;
      this.targetScale = 0.88;
      this.baseColorHex = 0xff3b2f;
    } else if (opts.kind === 'red-grump') {
      this.maxHp = 3;
      this.targetScale = 1.04;
      this.baseColorHex = 0xf42222;
    } else {
      this.maxHp = 1;
      this.targetScale = 0.92;
      this.baseColorHex = opts.friendlyColorHex ?? 0x22c55e;
    }
    this.hp = this.maxHp;

    // Translucent glossy gummy-jelly material
    this.bodyMat = new THREE.MeshPhysicalMaterial({
      color: this.baseColorHex,
      emissive: this.baseColorHex,
      emissiveIntensity: 0.24,
      roughness: 0.11,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.84,
      side: THREE.FrontSide,
    });

    const body = new THREE.Mesh(SHARED_GHOST_GEO, this.bodyMat);
    body.userData = { entityType: 'ghost', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(body);
    this.hitMeshes.push(body);

    // Soft inner glowing jelly core for gummy depth
    this.innerCoreMat = new THREE.MeshBasicMaterial({
      color: this.isHostile ? 0xff7b63 : 0xa7f3d0,
      transparent: true,
      opacity: 0.36,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 14), this.innerCoreMat);
    core.position.set(0, -0.04, -0.02);
    this.group.add(core);

    // Expressive cartoon eyes
    const scleraMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12 });
    const irisMat = new THREE.MeshStandardMaterial({
      color: this.isHostile ? 0xc87d1a : 0x166534,
      roughness: 0.15,
    });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x140f0c });
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    const buildEye = (x: number) => {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(x, 0.18, 0.51);

      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 14), scleraMat);
      sclera.scale.set(0.92, 1.12, 0.58);
      eyeGroup.add(sclera);

      const pupilRig = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), irisMat);
      pupilRig.scale.set(1, 1.05, 0.45);
      pupilRig.position.set(0, -0.01, 0.075);

      const black = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), pupilMat);
      black.position.set(0, 0, 0.045);
      pupilRig.add(black);

      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), glintMat);
      glint.position.set(0.032, 0.036, 0.088);
      pupilRig.add(glint);

      eyeGroup.add(pupilRig);
      this.group.add(eyeGroup);
      return pupilRig;
    };

    this.leftPupil = buildEye(-0.2);
    this.rightPupil = buildEye(0.2);

    // Eyebrows / Headwear distinguishing archetypes instantly
    if (this.isHostile) {
      const browMat = new THREE.MeshStandardMaterial({ color: 0x451c0d, roughness: 0.4 });
      for (const side of [-1, 1]) {
        const brow = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.065, 0.08), browMat);
        brow.position.set(side * 0.2, 0.37, 0.56);
        brow.rotation.z = side * 0.32;
        this.group.add(brow);
      }

      if (opts.kind === 'red-grump') {
        const hornMat = new THREE.MeshStandardMaterial({ color: 0xe6c491, roughness: 0.35 });
        for (const side of [-1, 1]) {
          const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 12), hornMat);
          horn.position.set(side * 0.3, 0.68, 0.05);
          horn.rotation.z = -side * 0.35;
          this.group.add(horn);
        }
      } else if (opts.kind === 'crimson-dasher') {
        // Sleek sporty white headband + visor
        const visorMat = new THREE.MeshStandardMaterial({
          color: 0xf8fafc,
          roughness: 0.2,
          metalness: 0.25,
        });
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 10, 24), visorMat);
        band.rotation.x = Math.PI / 2 + 0.16;
        band.position.set(0, 0.48, 0.05);
        this.group.add(band);

        const brim = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.28), visorMat);
        brim.position.set(0, 0.45, 0.44);
        brim.rotation.x = 0.15;
        this.group.add(brim);
      } else if (opts.kind === 'ruby-tank') {
        // Golden subway conductor crown/cap
        const capMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35 });
        const goldMat = new THREE.MeshStandardMaterial({
          color: 0xfbbf24,
          metalness: 0.65,
          roughness: 0.25,
        });
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.38, 0.26, 18), capMat);
        cap.position.set(0, 0.72, 0.02);
        this.group.add(cap);

        const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 16), goldMat);
        badge.rotation.x = Math.PI / 2;
        badge.position.set(0, 0.74, 0.42);
        this.group.add(badge);

        const brim = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.32), capMat);
        brim.position.set(0, 0.59, 0.42);
        this.group.add(brim);
      }

      // Floating HP pips above hostile ghosts
      const pipMat = new THREE.MeshBasicMaterial({ color: 0xffe4e6 });
      for (let i = 0; i < this.maxHp; i++) {
        const pip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), pipMat.clone());
        const spacing = 0.15;
        pip.position.set((i - (this.maxHp - 1) / 2) * spacing, 1.02, 0);
        this.group.add(pip);
        this.hpPips.push(pip);
      }
    } else {
      // Friendly commuter: cute bobble antenna + cheerful blush
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.032, 0.26, 8),
        this.bodyMat
      );
      stem.position.set(0, 0.76, 0);
      this.group.add(stem);

      const bobble = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 12, 10),
        new THREE.MeshPhysicalMaterial({
          color: 0xfef08a,
          emissive: 0xfde047,
          emissiveIntensity: 0.35,
          roughness: 0.15,
        })
      );
      bobble.position.set(0, 0.91, 0);
      this.group.add(bobble);
    }

    // Mouth (frown for hostile, happy smile for friendly)
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0x3b0d0c });
    const mouthGeo = new THREE.TorusGeometry(0.11, 0.025, 8, 16, Math.PI);
    this.mouthMesh = new THREE.Mesh(mouthGeo, mouthMat);
    this.mouthMesh.position.set(0, this.isHostile ? -0.14 : -0.06, 0.56);
    this.mouthMesh.rotation.z = this.isHostile ? 0 : Math.PI;
    this.group.add(this.mouthMesh);

    // Stubby glossy arms
    const armGeo = new THREE.CapsuleGeometry(0.1, 0.16, 6, 12);
    this.leftArm = new THREE.Mesh(armGeo, this.bodyMat);
    this.leftArm.position.set(-0.66, -0.08, 0.08);
    this.leftArm.rotation.z = 0.95;
    this.leftArm.userData = { entityType: 'ghost', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(this.leftArm);
    this.hitMeshes.push(this.leftArm);

    this.rightArm = new THREE.Mesh(armGeo, this.bodyMat);
    this.rightArm.position.set(0.66, -0.08, 0.08);
    this.rightArm.rotation.z = -0.95;
    this.rightArm.userData = { entityType: 'ghost', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(this.rightArm);
    this.hitMeshes.push(this.rightArm);

    this.group.position.copy(opts.position);
    this.group.scale.setScalar(0.01);
  }

  public registerHit(): { popped: boolean } {
    this.hitTimer = 0.24;
    if (!this.isHostile) {
      return { popped: false };
    }
    this.hp = Math.max(0, this.hp - 1);
    for (let i = 0; i < this.hpPips.length; i++) {
      this.hpPips[i].visible = i < this.hp;
    }
    return { popped: this.hp <= 0 };
  }

  public update(dt: number, elapsed: number, cameraPos: THREE.Vector3): void {
    // Smooth bouncy pop-in
    if (this.spawnScale < 1) {
      this.spawnScale = Math.min(1, this.spawnScale + dt * 4.5);
    }

    const t = elapsed * this.swaySpeed + this.bobPhase;
    const x = this.anchor.x + Math.sin(t) * this.swayAmpX;
    const z = this.anchor.z + Math.cos(t * 0.7) * this.swayAmpZ;
    const y = this.baseY + Math.sin(elapsed * 2.4 + this.bobPhase) * 0.18;

    this.group.position.set(x, y, z);

    // Face the player gently
    const lookAngle = Math.atan2(cameraPos.x - x, cameraPos.z - z);
    this.group.rotation.y = lookAngle;
    this.group.rotation.z = Math.cos(t) * 0.09;

    // Subtle eye tracking
    const eyeBiasX = THREE.MathUtils.clamp((cameraPos.x - x) * 0.015, -0.035, 0.035);
    this.leftPupil.position.x = eyeBiasX;
    this.rightPupil.position.x = eyeBiasX;

    // Arm wiggle
    const armWave = Math.sin(elapsed * 5.2 + this.bobPhase) * 0.22;
    this.leftArm.rotation.z = 0.95 + armWave;
    this.rightArm.rotation.z = -0.95 - armWave;

    // Squash & stretch hit flash
    if (this.hitTimer > 0) {
      this.hitTimer = Math.max(0, this.hitTimer - dt);
      const k = this.hitTimer / 0.24;
      const squash = 1 + Math.sin(k * Math.PI * 2) * 0.22 * k;
      const stretch = 1 / Math.sqrt(squash);
      this.group.scale.set(
        this.targetScale * this.spawnScale * squash,
        this.targetScale * this.spawnScale * stretch,
        this.targetScale * this.spawnScale * squash
      );
      this.bodyMat.emissive.setHex(0xffffff);
      this.bodyMat.emissiveIntensity = 0.3 + k * 0.7;
      this.mouthMesh.scale.set(1.25, 1.45, 1);
    } else {
      const s = this.targetScale * this.spawnScale;
      this.group.scale.set(s, s, s);
      this.bodyMat.emissive.setHex(this.baseColorHex);
      this.bodyMat.emissiveIntensity = 0.24;
      this.mouthMesh.scale.set(1, 1, 1);
    }
  }

  public dispose(): void {
    this.bodyMat.dispose();
    this.innerCoreMat.dispose();
    for (const pip of this.hpPips) {
      (pip.material as THREE.Material).dispose();
    }
  }
}

export class BalloonEntity {
  public readonly id: string;
  public readonly kind: BalloonKind;
  public readonly group = new THREE.Group();
  public readonly hitMesh: THREE.Mesh;
  public readonly colorHex: number;
  public alive = true;

  private anchor = new THREE.Vector3();
  private phase: number;
  private mat: THREE.MeshPhysicalMaterial;

  constructor(id: string, kind: BalloonKind, position: THREE.Vector3, phase: number) {
    this.id = id;
    this.kind = kind;
    this.anchor.copy(position);
    this.phase = phase;
    this.colorHex = kind === 'gold-time' ? 0xf59e0b : 0xdc2626;

    this.mat = new THREE.MeshPhysicalMaterial({
      color: this.colorHex,
      emissive: this.colorHex,
      emissiveIntensity: kind === 'gold-time' ? 0.35 : 0.14,
      roughness: 0.08,
      metalness: kind === 'gold-time' ? 0.4 : 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });

    this.hitMesh = new THREE.Mesh(SHARED_BALLOON_GEO, this.mat);
    this.hitMesh.userData = { entityType: 'balloon', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(this.hitMesh);

    // Balloon tie knot
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.08, 8), this.mat);
    knot.position.set(0, -0.4, 0);
    this.group.add(knot);

    // Thin white string dangling underneath
    const stringMat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      transparent: true,
      opacity: 0.72,
    });
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.35, 6), stringMat);
    string.position.set(0, -1.08, 0);
    this.group.add(string);

    this.group.position.copy(position);
  }

  public update(elapsed: number): void {
    this.group.position.x = this.anchor.x + Math.sin(elapsed * 1.4 + this.phase) * 0.22;
    this.group.position.y = this.anchor.y + Math.sin(elapsed * 2.0 + this.phase) * 0.16;
    this.group.rotation.z = Math.cos(elapsed * 1.4 + this.phase) * 0.1;
  }

  public dispose(): void {
    this.mat.dispose();
  }
}
