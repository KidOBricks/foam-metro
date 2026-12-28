import * as THREE from 'three';
import { createContactShadowTexture } from './textures';

export type GhostKind =
  | 'red-grump'
  | 'balloon-rider'
  | 'umbrella-blocker'
  | 'crimson-dasher'
  | 'conductor-boss'
  | 'friendly';

export type BalloonKind = 'red-frenzy' | 'gold-time' | 'rider-tether';

export interface TargetHitMeta {
  entityType: 'ghost' | 'balloon' | 'umbrella' | 'splat';
  entityId: string;
}

/**
 * Pinch-free, seam-free sculpted gummy-ghost bell geometry!
 * - Crown starts at r=0.002 (no degenerate pole triangles)
 * - Seam normals at iv=0 and iv=segsV are averaged cleanly (zero vertical shading crease!)
 * - Smooth 5-lobe scalloped hem curving gently inward (zero bottom pole pinch!)
 */
function createSculptedGhostGeometry(): THREE.BufferGeometry {
  const segsU = 28;
  const segsV = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= segsU; iu++) {
    const u = iu / segsU;

    for (let iv = 0; iv <= segsV; iv++) {
      const v = iv / segsV;
      const theta = v * Math.PI * 2;

      let r = 0.002;
      let y = 0.76;

      if (u <= 0.42) {
        const k = u / 0.42;
        const a = Math.max(0.004, k * (Math.PI * 0.5));
        r = 0.56 * Math.sin(a);
        y = 0.2 + 0.56 * Math.cos(a);
      } else if (u <= 0.88) {
        const t = (u - 0.42) / 0.46;
        const smoothT = t * t * (3 - 2 * t);
        const flare = 0.56 + 0.26 * Math.pow(t, 1.3);
        const radialWave = Math.cos(theta * 5) * 0.08 * smoothT;
        const verticalScallop = Math.sin(theta * 5 + 0.4) * 0.115 * smoothT;

        r = flare + radialWave;
        y = 0.2 - 0.85 * t + verticalScallop;
      } else {
        const k = (u - 0.88) / 0.12;
        const rollAngle = k * Math.PI;
        const baseR = 0.82 + Math.cos(theta * 5) * 0.08;
        const baseY = -0.65 + Math.sin(theta * 5 + 0.4) * 0.115;

        r = baseR - 0.07 * (1 - Math.cos(rollAngle));
        y = baseY - 0.03 * Math.sin(rollAngle) + 0.045 * (1 - Math.cos(rollAngle)) * 0.5;
      }

      positions.push(r * Math.cos(theta), y, r * Math.sin(theta));
      uvs.push(v, 1 - u);
    }
  }

  for (let iu = 0; iu < segsU; iu++) {
    for (let iv = 0; iv < segsV; iv++) {
      const a = iu * (segsV + 1) + iv;
      const b = (iu + 1) * (segsV + 1) + iv;
      const c = (iu + 1) * (segsV + 1) + (iv + 1);
      const d = iu * (segsV + 1) + (iv + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld shading normals along the theta=0 / theta=2pi seam to remove any vertical crease!
  const normals = geo.attributes.normal;
  const nA = new THREE.Vector3();
  const nB = new THREE.Vector3();
  for (let iu = 0; iu <= segsU; iu++) {
    const idx0 = iu * (segsV + 1);
    const idxEnd = idx0 + segsV;
    nA.fromBufferAttribute(normals, idx0);
    nB.fromBufferAttribute(normals, idxEnd);
    nA.add(nB).normalize();
    normals.setXYZ(idx0, nA.x, nA.y, nA.z);
    normals.setXYZ(idxEnd, nA.x, nA.y, nA.z);
  }
  normals.needsUpdate = true;
  return geo;
}

/**
 * Custom Fresnel Gummy-Jelly shader hook on MeshPhysicalMaterial:
 * Translucent center so the subway tiles show right through, thickening cleanly
 * into a glossy luminous candy rim — Pixar/NerfWars look at 10x the FPS of transmission!
 */
function createGummyJellyMaterial(colorHex: number, rimHex: number): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.24,
    roughness: 0.06,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.65,
    transparent: true,
    opacity: 0.72,
    side: THREE.FrontSide,
    depthWrite: false,
  });

  const rimColor = new THREE.Color(rimHex);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.fragmentShader =
      `uniform vec3 uRimColor;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.2);
        gl_FragColor.rgb += uRimColor * fresnel * 0.42;
        gl_FragColor.a = clamp(gl_FragColor.a + fresnel * 0.34, 0.56, 0.96);
        #include <dithering_fragment>
        `
      );
  };
  return mat;
}

// Hoisted shared geometries & materials (ZERO GPU leaks across hundreds of spawns!)
const SHARED_GHOST_GEO = createSculptedGhostGeometry();
const SHARED_BALLOON_GEO = (() => {
  const geo = new THREE.SphereGeometry(0.32, 20, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = y * 1.24;
    const taper = y < 0 ? 1 + (y / 0.32) * 0.25 : 1;
    pos.setXYZ(i, x * taper, ny, z * taper);
  }
  geo.computeVertexNormals();
  return geo;
})();

const SHARED_SCLERA_GEO = new THREE.SphereGeometry(0.18, 16, 14);
const SHARED_IRIS_GEO = new THREE.SphereGeometry(0.105, 14, 12);
const SHARED_PUPIL_GEO = new THREE.SphereGeometry(0.068, 10, 10);
const SHARED_GLINT1_GEO = new THREE.SphereGeometry(0.03, 8, 8);
const SHARED_GLINT2_GEO = new THREE.SphereGeometry(0.015, 6, 6);
const SHARED_BROW_GEO = (() => {
  const g = new THREE.CapsuleGeometry(0.038, 0.24, 6, 10);
  g.rotateZ(Math.PI / 2);
  return g;
})();
const SHARED_HORN_GEO = new THREE.ConeGeometry(0.09, 0.3, 12);
const SHARED_ARM_GEO = new THREE.CapsuleGeometry(0.105, 0.16, 6, 12);
const SHARED_MOUTH_GEO = new THREE.TorusGeometry(0.115, 0.032, 8, 18, Math.PI);
const SHARED_VISOR_BAND_GEO = new THREE.TorusGeometry(0.44, 0.052, 10, 24);
const SHARED_VISOR_BRIM_GEO = new THREE.BoxGeometry(0.6, 0.045, 0.26);
const SHARED_CAP_GEO = new THREE.CylinderGeometry(0.46, 0.39, 0.28, 18);
const SHARED_CAP_TRIM_GEO = new THREE.TorusGeometry(0.4, 0.032, 8, 22);
const SHARED_CAP_BADGE_GEO = new THREE.CylinderGeometry(0.12, 0.12, 0.05, 14);
const SHARED_CAP_BRIM_GEO = new THREE.BoxGeometry(0.68, 0.05, 0.32);
const SHARED_BOWLER_DOME_GEO = new THREE.SphereGeometry(0.32, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
const SHARED_BOWLER_BRIM_GEO = new THREE.CylinderGeometry(0.45, 0.45, 0.04, 16);
const SHARED_UMBRELLA_CANOPY_GEO = new THREE.SphereGeometry(0.56, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.48);
const SHARED_UMBRELLA_TIP_GEO = new THREE.ConeGeometry(0.045, 0.16, 8);
const SHARED_STAR_GEO = new THREE.OctahedronGeometry(0.085, 0);
const SHARED_HP_ARC_GEO = new THREE.TorusGeometry(0.52, 0.045, 8, 22, Math.PI);
const SHARED_HP_CUP_GEO = new THREE.CylinderGeometry(0.14, 0.14, 0.09, 14);
const SHARED_ANTENNA_STEM_GEO = new THREE.CylinderGeometry(0.022, 0.032, 0.26, 8);
const SHARED_ANTENNA_BOBBLE_GEO = new THREE.SphereGeometry(0.092, 12, 10);
const SHARED_BALLOON_KNOT_GEO = new THREE.ConeGeometry(0.055, 0.08, 8);
const SHARED_BALLOON_STRING_GEO = new THREE.CylinderGeometry(0.006, 0.006, 1.3, 6);
const SHARED_SHADOW_GEO = (() => {
  const g = new THREE.PlaneGeometry(1.75, 1.75);
  g.rotateX(-Math.PI / 2);
  return g;
})();
const SHARED_SPLAT_GEO = new THREE.SphereGeometry(0.24, 14, 12);

const STUCK_DART_BODY_GEO = (() => {
  const g = new THREE.CylinderGeometry(0.025, 0.025, 0.23, 8);
  g.rotateX(Math.PI / 2);
  return g;
})();
const STUCK_DART_TIP_GEO = (() => {
  const g = new THREE.CylinderGeometry(0.03, 0.025, 0.05, 8);
  g.rotateX(Math.PI / 2);
  return g;
})();

const MAT_SCLERA = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1 });
const MAT_IRIS_HOSTILE = new THREE.MeshStandardMaterial({ color: 0xdd8618, roughness: 0.12 });
const MAT_IRIS_FRIENDLY = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.12 });
const MAT_PUPIL = new THREE.MeshBasicMaterial({ color: 0x120c08 });
const MAT_GLINT = new THREE.MeshBasicMaterial({ color: 0xffffff });
const MAT_BROW = new THREE.MeshStandardMaterial({ color: 0x471b0c, roughness: 0.35 });
const MAT_HORN = new THREE.MeshStandardMaterial({ color: 0xe8c998, roughness: 0.32 });
const MAT_VISOR = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.18, metalness: 0.2 });
const MAT_CAP = new THREE.MeshStandardMaterial({ color: 0x172536, roughness: 0.32 });
const MAT_GOLD = new THREE.MeshStandardMaterial({
  color: 0xf5b324,
  emissive: 0xf5b324,
  emissiveIntensity: 0.32,
  metalness: 0.65,
  roughness: 0.22,
});
const MAT_UMBRELLA = new THREE.MeshStandardMaterial({
  color: 0x1e3a5f,
  roughness: 0.35,
  metalness: 0.15,
  side: THREE.DoubleSide,
});
const MAT_STAR = new THREE.MeshBasicMaterial({ color: 0xfde047 });
const MAT_HP_PAD = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 });
const MAT_BOBBLE = new THREE.MeshStandardMaterial({
  color: 0xfef08a,
  emissive: 0xfde047,
  emissiveIntensity: 0.7,
  roughness: 0.15,
});
const MAT_MOUTH = new THREE.MeshBasicMaterial({ color: 0x3b0b09 });
const MAT_STRING = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 });
const MAT_STUCK_BODY = new THREE.MeshStandardMaterial({ color: 0xff6b21, roughness: 0.52 });
const MAT_STUCK_TIP = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.25 });
const MAT_SHADOW = new THREE.MeshBasicMaterial({
  map: createContactShadowTexture(),
  transparent: true,
  opacity: 0.75,
  depthWrite: false,
});
const MAT_SPLAT_ORB = new THREE.MeshStandardMaterial({
  color: 0xff2a3c,
  emissive: 0xff4020,
  emissiveIntensity: 0.95,
  roughness: 0.1,
});

export class GhostEntity {
  public readonly id: string;
  public readonly kind: GhostKind;
  public readonly isHostile: boolean;
  public readonly group = new THREE.Group();
  public readonly shadowMesh: THREE.Mesh;
  public readonly hitMeshes: THREE.Object3D[] = [];
  public readonly umbrellaMeshes: THREE.Object3D[] = [];

  public hp: number;
  public readonly maxHp: number;
  public readonly baseColorHex: number;
  public alive = true;
  public stunnedTimer = 0;
  public riderBalloonsLeft = 0;
  public umbrellaHp = 0;
  public bossPhase2 = false;
  public lobCooldown: number;

  public anchor = new THREE.Vector3();
  public peekOrigin: THREE.Vector3 | null = null;
  public peekDir = 1;
  public swayAmpX: number;
  public swayAmpZ: number;
  public swaySpeed: number;
  public bobPhase: number;
  public baseY: number;
  private readonly initialBaseY: number;

  private bodyMat: THREE.MeshPhysicalMaterial;
  private innerMat: THREE.MeshBasicMaterial;
  private leftEyeGroup: THREE.Group;
  private rightEyeGroup: THREE.Group;
  private leftPupil: THREE.Mesh;
  private rightPupil: THREE.Mesh;
  private leftBrow: THREE.Mesh | null = null;
  private rightBrow: THREE.Mesh | null = null;
  private mouthMesh: THREE.Mesh;
  private leftArm: THREE.Mesh;
  private rightArm: THREE.Mesh;
  private umbrellaGroup: THREE.Group | null = null;
  private stunStarsGroup: THREE.Group | null = null;
  private stuckDartsGroup = new THREE.Group();
  private hitTimer = 0;
  private duckTimer = 0;
  private blinkTimer = 1.5 + Math.random() * 3.5;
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
    peekOrigin?: THREE.Vector3;
    peekDir?: number;
  }) {
    this.id = opts.id;
    this.kind = opts.kind;
    this.isHostile = opts.kind !== 'friendly';
    this.anchor.copy(opts.position);
    this.baseY = opts.position.y;
    this.initialBaseY = opts.position.y;
    this.swayAmpX = opts.swayAmpX;
    this.swayAmpZ = opts.swayAmpZ;
    this.swaySpeed = opts.swaySpeed;
    this.bobPhase = opts.bobPhase;
    this.peekOrigin = opts.peekOrigin ? opts.peekOrigin.clone() : null;
    this.peekDir = opts.peekDir ?? 1;
    this.lobCooldown = 2.6 + Math.random() * 2.4;

    if (opts.kind === 'conductor-boss') {
      this.maxHp = 6;
      this.targetScale = 1.42;
      this.baseColorHex = 0xd91224;
    } else if (opts.kind === 'crimson-dasher') {
      this.maxHp = 2;
      this.targetScale = 0.92;
      this.baseColorHex = 0xff3b24;
    } else if (opts.kind === 'balloon-rider') {
      this.maxHp = 2;
      this.targetScale = 1.0;
      this.baseColorHex = 0xf42228;
      this.riderBalloonsLeft = 2;
    } else if (opts.kind === 'umbrella-blocker') {
      this.maxHp = 3;
      this.targetScale = 1.06;
      this.baseColorHex = 0xe81c28;
      this.umbrellaHp = 2;
    } else if (opts.kind === 'red-grump') {
      this.maxHp = 3;
      this.targetScale = 1.08;
      this.baseColorHex = 0xf5231e;
    } else {
      this.maxHp = 1;
      this.targetScale = 0.95;
      this.baseColorHex = opts.friendlyColorHex ?? 0x22c55e;
    }
    this.hp = this.maxHp;

    const rimHex = this.isHostile ? 0xff7b4d : 0x86efac;
    this.bodyMat = createGummyJellyMaterial(this.baseColorHex, rimHex);

    const body = new THREE.Mesh(SHARED_GHOST_GEO, this.bodyMat);
    body.renderOrder = 2;
    body.userData = { entityType: 'ghost', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(body);
    this.hitMeshes.push(body);

    // Subtle inner scaled gummy silhouette (unified volume, no detached meatball!)
    this.innerMat = new THREE.MeshBasicMaterial({
      color: this.isHostile ? 0xff6b3d : 0x6ee7b7,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const innerShell = new THREE.Mesh(SHARED_GHOST_GEO, this.innerMat);
    innerShell.scale.setScalar(0.84);
    innerShell.position.y = 0.02;
    innerShell.renderOrder = 1;
    this.group.add(innerShell);

    // Expressive cartoon eyes cleanly proud of the jelly dome
    const irisMat = this.isHostile ? MAT_IRIS_HOSTILE : MAT_IRIS_FRIENDLY;
    const buildEye = (x: number): { rig: THREE.Group; pupil: THREE.Mesh } => {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(x, 0.24, 0.51);

      const sclera = new THREE.Mesh(SHARED_SCLERA_GEO, MAT_SCLERA);
      sclera.scale.set(0.92, 1.14, 0.54);
      eyeGroup.add(sclera);

      const pupil = new THREE.Mesh(SHARED_IRIS_GEO, irisMat);
      pupil.scale.set(1, 1.05, 0.45);
      pupil.position.set(0, -0.01, 0.082);

      const black = new THREE.Mesh(SHARED_PUPIL_GEO, MAT_PUPIL);
      black.position.set(0, 0, 0.046);
      pupil.add(black);

      const glint1 = new THREE.Mesh(SHARED_GLINT1_GEO, MAT_GLINT);
      glint1.position.set(0.034, 0.04, 0.088);
      pupil.add(glint1);

      const glint2 = new THREE.Mesh(SHARED_GLINT2_GEO, MAT_GLINT);
      glint2.position.set(-0.028, -0.028, 0.086);
      pupil.add(glint2);

      eyeGroup.add(pupil);
      this.group.add(eyeGroup);
      return { rig: eyeGroup, pupil };
    };

    const leftEye = buildEye(-0.205);
    const rightEye = buildEye(0.205);
    this.leftEyeGroup = leftEye.rig;
    this.rightEyeGroup = rightEye.rig;
    this.leftPupil = leftEye.pupil;
    this.rightPupil = rightEye.pupil;

    if (this.isHostile) {
      this.leftBrow = new THREE.Mesh(SHARED_BROW_GEO, MAT_BROW);
      this.leftBrow.position.set(-0.21, 0.44, 0.56);
      this.leftBrow.rotation.z = -0.3;
      this.group.add(this.leftBrow);

      this.rightBrow = new THREE.Mesh(SHARED_BROW_GEO, MAT_BROW);
      this.rightBrow.position.set(0.21, 0.44, 0.56);
      this.rightBrow.rotation.z = 0.3;
      this.group.add(this.rightBrow);

      if (opts.kind === 'red-grump' || opts.kind === 'balloon-rider') {
        for (const side of [-1, 1]) {
          const horn = new THREE.Mesh(SHARED_HORN_GEO, MAT_HORN);
          horn.position.set(side * 0.28, 0.74, 0.06);
          horn.rotation.z = -side * 0.34;
          this.group.add(horn);
        }
      } else if (opts.kind === 'crimson-dasher') {
        const band = new THREE.Mesh(SHARED_VISOR_BAND_GEO, MAT_VISOR);
        band.rotation.x = Math.PI / 2 + 0.18;
        band.position.set(0, 0.53, 0.04);
        this.group.add(band);

        const brim = new THREE.Mesh(SHARED_VISOR_BRIM_GEO, MAT_VISOR);
        brim.position.set(0, 0.49, 0.43);
        brim.rotation.x = 0.14;
        this.group.add(brim);
      } else if (opts.kind === 'conductor-boss') {
        const cap = new THREE.Mesh(SHARED_CAP_GEO, MAT_CAP);
        cap.position.set(0, 0.8, 0.02);
        this.group.add(cap);

        const trim = new THREE.Mesh(SHARED_CAP_TRIM_GEO, MAT_GOLD);
        trim.rotation.x = Math.PI / 2;
        trim.position.set(0, 0.69, 0.02);
        this.group.add(trim);

        const badge = new THREE.Mesh(SHARED_CAP_BADGE_GEO, MAT_GOLD);
        badge.rotation.x = Math.PI / 2;
        badge.position.set(0, 0.81, 0.43);
        this.group.add(badge);

        const brim = new THREE.Mesh(SHARED_CAP_BRIM_GEO, MAT_CAP);
        brim.position.set(0, 0.65, 0.43);
        this.group.add(brim);
      } else if (opts.kind === 'umbrella-blocker') {
        const hatDome = new THREE.Mesh(SHARED_BOWLER_DOME_GEO, MAT_CAP);
        hatDome.position.set(0, 0.68, 0);
        this.group.add(hatDome);
        const hatBrim = new THREE.Mesh(SHARED_BOWLER_BRIM_GEO, MAT_CAP);
        hatBrim.position.set(0, 0.68, 0);
        this.group.add(hatBrim);
        this.buildUmbrellaShield();
      }

      this.stunStarsGroup = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const star = new THREE.Mesh(SHARED_STAR_GEO, MAT_STAR);
        star.position.set(Math.cos(a) * 0.5, 0.98, Math.sin(a) * 0.5);
        this.stunStarsGroup.add(star);
      }
      this.stunStarsGroup.visible = false;
      this.group.add(this.stunStarsGroup);
    } else {
      if (this.baseColorHex === 0x14b8a6 || this.baseColorHex === 0x38bdf8) {
        const arc = new THREE.Mesh(SHARED_HP_ARC_GEO, MAT_VISOR);
        arc.position.set(0, 0.25, 0);
        this.group.add(arc);
        for (const side of [-1, 1]) {
          const cup = new THREE.Mesh(SHARED_HP_CUP_GEO, MAT_HP_PAD);
          cup.rotation.z = Math.PI / 2;
          cup.position.set(side * 0.56, 0.24, 0);
          this.group.add(cup);
        }
      } else {
        const stem = new THREE.Mesh(SHARED_ANTENNA_STEM_GEO, this.bodyMat);
        stem.position.set(0, 0.8, 0);
        this.group.add(stem);

        const bobble = new THREE.Mesh(SHARED_ANTENNA_BOBBLE_GEO, MAT_BOBBLE);
        bobble.position.set(0, 0.95, 0);
        this.group.add(bobble);
      }
    }

    // Mouth positioned cleanly OUTSIDE the front jelly surface (z = 0.635)!
    this.mouthMesh = new THREE.Mesh(SHARED_MOUTH_GEO, MAT_MOUTH);
    this.mouthMesh.position.set(0, this.isHostile ? -0.1 : -0.02, 0.635);
    this.mouthMesh.rotation.z = this.isHostile ? 0 : Math.PI;
    this.group.add(this.mouthMesh);

    // Glossy stubby arms
    this.leftArm = new THREE.Mesh(SHARED_ARM_GEO, this.bodyMat);
    this.leftArm.position.set(-0.65, -0.04, 0.12);
    this.leftArm.rotation.z = 0.95;
    this.leftArm.userData = { entityType: 'ghost', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(this.leftArm);
    this.hitMeshes.push(this.leftArm);

    this.rightArm = new THREE.Mesh(SHARED_ARM_GEO, this.bodyMat);
    this.rightArm.position.set(0.65, -0.04, 0.12);
    this.rightArm.rotation.z = -0.95;
    this.rightArm.userData = { entityType: 'ghost', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(this.rightArm);
    this.hitMeshes.push(this.rightArm);

    this.group.add(this.stuckDartsGroup);

    // Grounded soft contact shadow directly beneath this floating ghost!
    this.shadowMesh = new THREE.Mesh(SHARED_SHADOW_GEO, MAT_SHADOW);
    this.shadowMesh.position.set(opts.position.x, 0.011, opts.position.z);

    this.group.position.copy(opts.position);
    this.group.scale.setScalar(0.01);
  }

  private buildUmbrellaShield(): void {
    const umb = new THREE.Group();
    const canopy = new THREE.Mesh(SHARED_UMBRELLA_CANOPY_GEO, MAT_UMBRELLA);
    canopy.rotation.x = Math.PI / 2;
    canopy.userData = { entityType: 'umbrella', entityId: this.id } satisfies TargetHitMeta;
    umb.add(canopy);
    this.umbrellaMeshes.push(canopy);

    const tip = new THREE.Mesh(SHARED_UMBRELLA_TIP_GEO, MAT_GOLD);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 0.62;
    umb.add(tip);

    umb.position.set(0.06, -0.08, 0.68);
    this.umbrellaGroup = umb;
    this.group.add(umb);
  }

  public damageUmbrella(pierce = false): boolean {
    if (!this.umbrellaGroup || this.umbrellaHp <= 0) return true;
    this.umbrellaHp = pierce ? 0 : this.umbrellaHp - 1;
    this.hitTimer = 0.18;
    if (this.umbrellaHp <= 0) {
      this.group.remove(this.umbrellaGroup);
      this.umbrellaGroup = null;
      this.umbrellaMeshes.length = 0;
      return true;
    }
    this.umbrellaGroup.rotation.z += 0.35;
    return false;
  }

  public attachStuckDart(worldPoint: THREE.Vector3): void {
    if (this.stuckDartsGroup.children.length >= 6) return;
    const localPos = this.group.worldToLocal(worldPoint.clone());
    localPos.multiplyScalar(0.95);

    const dart = new THREE.Group();
    const body = new THREE.Mesh(STUCK_DART_BODY_GEO, MAT_STUCK_BODY);
    const tip = new THREE.Mesh(STUCK_DART_TIP_GEO, MAT_STUCK_TIP);
    tip.position.z = -0.12;
    dart.add(body, tip);

    dart.position.copy(localPos);
    dart.lookAt(0, 0.1, 0);
    dart.rotateY(Math.PI);
    this.stuckDartsGroup.add(dart);
  }

  public triggerNearMissDuck(): void {
    if (this.isHostile || this.duckTimer > 0) return;
    this.duckTimer = 0.65;
  }

  /** Balloon #1 drops Balloon Rider halfway with frantic wobble! */
  public dropHalfway(): void {
    this.baseY = Math.max(1.45, this.baseY - 0.65);
    this.hitTimer = 0.25;
  }

  /** Balloon #2 drops Balloon Rider stunned onto the wet floor (2x pop bonus)! */
  public triggerBalloonDropStun(): void {
    this.stunnedTimer = 3.8;
    this.baseY = 0.82;
    this.hitTimer = 0.3;
    if (this.stunStarsGroup) this.stunStarsGroup.visible = true;
  }

  public registerHit(damage = 1): { popped: boolean; enteredPhase2: boolean } {
    this.hitTimer = 0.24;
    if (!this.isHostile) return { popped: false, enteredPhase2: false };
    this.hp = Math.max(0, this.hp - damage);
    let enteredPhase2 = false;
    if (this.kind === 'conductor-boss' && !this.bossPhase2 && this.hp > 0 && this.hp <= 3) {
      this.bossPhase2 = true;
      this.swaySpeed *= 1.65;
      enteredPhase2 = true;
    }
    return { popped: this.hp <= 0, enteredPhase2 };
  }

  public update(dt: number, elapsed: number, cameraPos: THREE.Vector3): void {
    if (this.spawnScale < 1) {
      this.spawnScale = Math.min(1, this.spawnScale + dt * 4.8);
    }

    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) this.blinkTimer = 2.4 + Math.random() * 3.8;
    const eyeScaleY = this.blinkTimer < 0.11 ? 0.12 : 1.0;
    this.leftEyeGroup.scale.y = THREE.MathUtils.lerp(
      this.leftEyeGroup.scale.y,
      eyeScaleY,
      Math.min(1, dt * 28)
    );
    this.rightEyeGroup.scale.y = THREE.MathUtils.lerp(
      this.rightEyeGroup.scale.y,
      eyeScaleY,
      Math.min(1, dt * 28)
    );

    if (this.stunnedTimer > 0) {
      this.stunnedTimer = Math.max(0, this.stunnedTimer - dt);
      if (this.stunStarsGroup) {
        this.stunStarsGroup.visible = this.stunnedTimer > 0;
        this.stunStarsGroup.rotation.y += dt * 5.2;
      }
      if (this.stunnedTimer <= 0) {
        this.baseY = Math.min(1.55, this.initialBaseY);
      }
    }

    const t = elapsed * this.swaySpeed + this.bobPhase;
    let x = this.anchor.x;
    let z = this.anchor.z;
    let y = this.baseY;

    if (this.stunnedTimer > 0) {
      x += Math.sin(elapsed * 8) * 0.08;
      y = 0.8 + Math.abs(Math.sin(elapsed * 5)) * 0.08;
    } else if (this.peekOrigin) {
      // Cleanly pop out from BEHIND the pillar (zero clipping inside stone!)
      const peekWave = Math.max(0, Math.sin(t * 0.78));
      const smoothPeek = Math.pow(peekWave, 0.55);
      x = this.peekOrigin.x + this.peekDir * (0.25 + smoothPeek * 1.25);
      z = this.peekOrigin.z + 0.65 * smoothPeek;
      y = this.baseY + Math.sin(elapsed * 2.5 + this.bobPhase) * 0.14;
    } else {
      x += Math.sin(t) * this.swayAmpX;
      z += Math.cos(t * 0.72) * this.swayAmpZ;
      y += Math.sin(elapsed * 2.5 + this.bobPhase) * 0.17;
    }

    if (this.duckTimer > 0) {
      this.duckTimer = Math.max(0, this.duckTimer - dt);
      y -= Math.sin((this.duckTimer / 0.65) * Math.PI) * 0.42;
    }

    this.group.position.set(x, y, z);

    // Update grounded contact shadow directly beneath ghost
    const heightFactor = THREE.MathUtils.clamp(1.25 - (y - 0.8) * 0.2, 0.55, 1.25);
    this.shadowMesh.position.set(x, 0.011, z);
    this.shadowMesh.scale.setScalar(this.targetScale * this.spawnScale * heightFactor);

    const lookAngle = Math.atan2(cameraPos.x - x, cameraPos.z - z);
    this.group.rotation.y = lookAngle;
    this.group.rotation.z =
      this.stunnedTimer > 0 ? Math.sin(elapsed * 7) * 0.2 : Math.cos(t) * 0.08;

    const eyeBiasX = THREE.MathUtils.clamp((cameraPos.x - x) * 0.015, -0.035, 0.035);
    this.leftPupil.position.x = eyeBiasX;
    this.rightPupil.position.x = eyeBiasX;

    const armWave = Math.sin(elapsed * 5.0 + this.bobPhase) * 0.2;
    if (this.kind === 'balloon-rider' && this.riderBalloonsLeft > 0) {
      this.leftArm.rotation.z = 2.35 + armWave * 0.4;
      this.rightArm.rotation.z = -2.35 - armWave * 0.4;
    } else {
      this.leftArm.rotation.z = 0.95 + armWave;
      this.rightArm.rotation.z = -0.95 - armWave;
    }

    const hitsTaken = this.isHostile ? this.maxHp - this.hp : 0;
    const puffScale = 1 + hitsTaken * 0.072;
    if (this.leftBrow && this.rightBrow) {
      const angerAngle = 0.28 + hitsTaken * 0.08;
      this.leftBrow.rotation.z = -angerAngle;
      this.rightBrow.rotation.z = angerAngle;
    }

    if (this.hitTimer > 0) {
      this.hitTimer = Math.max(0, this.hitTimer - dt);
      const k = this.hitTimer / 0.24;
      const squash = 1 + Math.sin(k * Math.PI * 2) * 0.24 * k;
      const stretch = 1 / Math.sqrt(squash);
      const base = this.targetScale * this.spawnScale * puffScale;
      this.group.scale.set(base * squash, base * stretch, base * squash);
      this.bodyMat.emissive.setHex(0xffe0b2);
      this.bodyMat.emissiveIntensity = 0.28 + k * 0.75;
      this.mouthMesh.scale.set(1.25, 1.45, 1);
    } else {
      const s = this.targetScale * this.spawnScale * puffScale;
      this.group.scale.set(s, s, s);
      this.bodyMat.emissive.setHex(this.bossPhase2 ? 0xff7a1a : this.baseColorHex);
      this.bodyMat.emissiveIntensity = 0.24 + hitsTaken * 0.08;
      this.mouthMesh.scale.set(1, 1, 1);
    }
  }

  public dispose(): void {
    this.bodyMat.dispose();
    this.innerMat.dispose();
  }
}

export class BalloonEntity {
  public readonly id: string;
  public readonly kind: BalloonKind;
  public readonly ownerGhostId: string | null;
  public readonly group = new THREE.Group();
  public readonly hitMesh: THREE.Mesh;
  public readonly colorHex: number;
  public alive = true;

  private anchor = new THREE.Vector3();
  private offsetX: number;
  private phase: number;
  private mat: THREE.MeshPhysicalMaterial;

  constructor(opts: {
    id: string;
    kind: BalloonKind;
    position: THREE.Vector3;
    phase: number;
    ownerGhostId?: string;
    offsetX?: number;
  }) {
    this.id = opts.id;
    this.kind = opts.kind;
    this.ownerGhostId = opts.ownerGhostId ?? null;
    this.offsetX = opts.offsetX ?? 0;
    this.anchor.copy(opts.position);
    this.phase = opts.phase;
    this.colorHex = opts.kind === 'gold-time' ? 0xf5b324 : 0xe52424;

    this.mat = new THREE.MeshPhysicalMaterial({
      color: this.colorHex,
      emissive: this.colorHex,
      emissiveIntensity: opts.kind === 'gold-time' ? 0.55 : 0.16,
      roughness: 0.07,
      metalness: opts.kind === 'gold-time' ? 0.35 : 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.6,
    });

    this.hitMesh = new THREE.Mesh(SHARED_BALLOON_GEO, this.mat);
    this.hitMesh.userData = { entityType: 'balloon', entityId: this.id } satisfies TargetHitMeta;
    this.group.add(this.hitMesh);

    const knot = new THREE.Mesh(SHARED_BALLOON_KNOT_GEO, this.mat);
    knot.position.set(0, -0.4, 0);
    this.group.add(knot);

    const string = new THREE.Mesh(SHARED_BALLOON_STRING_GEO, MAT_STRING);
    string.position.set(0, -1.06, 0);
    this.group.add(string);

    this.group.position.copy(opts.position);
  }

  public update(elapsed: number, ownerPos?: THREE.Vector3): void {
    if (ownerPos) {
      this.group.position.set(
        ownerPos.x + this.offsetX + Math.sin(elapsed * 2.2 + this.phase) * 0.08,
        ownerPos.y + 1.54 + Math.cos(elapsed * 2.5 + this.phase) * 0.06,
        ownerPos.z
      );
      this.group.rotation.z = Math.sin(elapsed * 2.2 + this.phase) * 0.12;
      return;
    }
    this.group.position.x = this.anchor.x + Math.sin(elapsed * 1.45 + this.phase) * 0.22;
    this.group.position.y = this.anchor.y + Math.sin(elapsed * 2.0 + this.phase) * 0.16;
    this.group.rotation.z = Math.cos(elapsed * 1.45 + this.phase) * 0.1;
  }

  public dispose(): void {
    this.mat.dispose();
  }
}

/**
 * Dodgeable & shootable Gummy Splat Orb lobbed by Station 2+ Grumps & Bosses!
 * Dash/Strafe out of its path OR shoot it mid-air for +75 PARRY!
 */
export class SplatOrbEntity {
  public readonly id: string;
  public readonly mesh: THREE.Mesh;
  public readonly vel: THREE.Vector3;
  public alive = true;
  public life = 0;

  constructor(id: string, origin: THREE.Vector3, targetPlayerPos: THREE.Vector3, speed = 8.5) {
    this.id = id;
    this.mesh = new THREE.Mesh(SHARED_SPLAT_GEO, MAT_SPLAT_ORB);
    this.mesh.position.copy(origin);
    this.mesh.userData = { entityType: 'splat', entityId: this.id } satisfies TargetHitMeta;
    this.vel = targetPlayerPos.clone().sub(origin).normalize().multiplyScalar(speed);
  }

  public update(dt: number, elapsed: number): void {
    this.life += dt;
    this.mesh.position.addScaledVector(this.vel, dt);
    const pulse = 1 + Math.sin(elapsed * 18) * 0.14;
    this.mesh.scale.setScalar(pulse);
  }
}
