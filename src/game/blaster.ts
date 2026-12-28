import * as THREE from 'three';

interface FoamDart {
  group: THREE.Group;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  stuck: boolean;
}

/**
 * First-person stylized 3D Foam-Dart Blaster attached to the camera, plus
 * physical flying 3D foam darts with suction tips.
 */
export class FoamBlaster {
  public readonly viewmodel = new THREE.Group();
  private readonly drumGroup = new THREE.Group();
  private readonly muzzlePoint = new THREE.Object3D();
  private readonly muzzleFlash: THREE.Mesh;
  private readonly frenzyAccentMat: THREE.MeshStandardMaterial;

  private readonly dartLayer = new THREE.Group();
  private readonly darts: FoamDart[] = [];
  private readonly dartBodyGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.24, 10);
  private readonly dartTipGeo = new THREE.CylinderGeometry(0.027, 0.024, 0.055, 10);
  private readonly dartBodyMat = new THREE.MeshStandardMaterial({
    color: 0xff6b21,
    roughness: 0.65,
    emissive: 0xff5a12,
    emissiveIntensity: 0.18,
  });
  private readonly dartTipMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.3,
  });

  private recoil = 0;
  private drumTargetAngle = 0;
  private drumAngle = 0;
  private flashTimer = 0;
  private reloadTimer = 0;
  private bobPhase = 0;
  private basePos = new THREE.Vector3(0.32, -0.28, -0.56);

  constructor(camera: THREE.Camera, scene: THREE.Scene) {
    this.dartBodyGeo.rotateX(Math.PI / 2);
    this.dartTipGeo.rotateX(Math.PI / 2);

    // Blaster palette: tactile cobalt-teal chassis + high-vis coral-orange trim + cream grip
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x158ca1,
      roughness: 0.34,
      metalness: 0.14,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1c282e,
      roughness: 0.55,
      metalness: 0.25,
    });
    const orangeMat = new THREE.MeshStandardMaterial({
      color: 0xff6424,
      roughness: 0.32,
      metalness: 0.08,
    });
    const creamMat = new THREE.MeshStandardMaterial({
      color: 0xf1ece0,
      roughness: 0.45,
    });
    this.frenzyAccentMat = new THREE.MeshStandardMaterial({
      color: 0xff8a24,
      emissive: 0xff8a24,
      emissiveIntensity: 0.12,
      roughness: 0.25,
    });

    // Main receiver chassis
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.46), bodyMat);
    receiver.position.set(0, 0, 0);
    this.viewmodel.add(receiver);

    // Top tactical rail + front iron sight
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.025, 0.36), darkMat);
    rail.position.set(0, 0.075, -0.02);
    this.viewmodel.add(rail);

    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.036, 0.028), orangeMat);
    frontSight.position.set(0, 0.095, -0.24);
    this.viewmodel.add(frontSight);

    // Flared orange barrel shroud
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.052, 0.22, 16), orangeMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.018, -0.3);
    this.viewmodel.add(barrel);

    const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.04, 14), darkMat);
    bore.rotation.x = Math.PI / 2;
    bore.position.set(0, 0.018, -0.4);
    this.viewmodel.add(bore);

    // Side glow strips (pulse gold during Foam Frenzy)
    for (const sx of [-0.058, 0.058]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.012, 0.028, 0.28),
        this.frenzyAccentMat
      );
      strip.position.set(sx, 0.025, -0.06);
      this.viewmodel.add(strip);
    }

    // Rotating 8-dart revolver cylinder drum
    const drumCore = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.14, 16), creamMat);
    drumCore.rotation.x = Math.PI / 2;
    this.drumGroup.add(drumCore);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.15, 8), orangeMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(Math.cos(a) * 0.048, Math.sin(a) * 0.048, -0.005);
      this.drumGroup.add(tip);
    }
    this.drumGroup.position.set(0, -0.02, -0.14);
    this.viewmodel.add(this.drumGroup);

    // Under-barrel orange pump grip
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.062, 0.18), orangeMat);
    pump.position.set(0, -0.09, -0.26);
    this.viewmodel.add(pump);

    // Ergonomic handle
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.18, 0.088), creamMat);
    grip.position.set(0, -0.13, 0.11);
    grip.rotation.x = 0.26;
    this.viewmodel.add(grip);

    // Muzzle point & soft puff flash
    this.muzzlePoint.position.set(0, 0.018, -0.44);
    this.viewmodel.add(this.muzzlePoint);

    this.muzzleFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.78,
      })
    );
    this.muzzleFlash.position.copy(this.muzzlePoint.position);
    this.muzzleFlash.visible = false;
    this.viewmodel.add(this.muzzleFlash);

    this.viewmodel.position.copy(this.basePos);
    camera.add(this.viewmodel);
    scene.add(this.dartLayer);
  }

  public setViewportAspect(aspect: number): void {
    // Keep blaster neatly framed on portrait phones as well as widescreen desktops
    if (aspect < 0.85) {
      this.basePos.set(0.18, -0.34, -0.58);
      this.viewmodel.scale.setScalar(0.82);
    } else {
      this.basePos.set(0.32, -0.28, -0.56);
      this.viewmodel.scale.setScalar(1.0);
    }
  }

  public triggerFire(targetWorldPos: THREE.Vector3, frenzy: boolean): void {
    this.recoil = 1.0;
    this.drumTargetAngle += Math.PI / 4;
    this.flashTimer = 0.06;
    this.muzzleFlash.visible = true;

    const start = new THREE.Vector3();
    this.muzzlePoint.getWorldPosition(start);

    const dir = targetWorldPos.clone().sub(start).normalize();
    const dart = new THREE.Group();

    const body = new THREE.Mesh(this.dartBodyGeo, this.dartBodyMat);
    const tip = new THREE.Mesh(this.dartTipGeo, this.dartTipMat);
    tip.position.z = 0.13;
    dart.add(body, tip);

    dart.position.copy(start);
    dart.lookAt(targetWorldPos);

    const speed = frenzy ? 52 : 42;
    this.dartLayer.add(dart);
    this.darts.push({
      group: dart,
      vel: dir.multiplyScalar(speed),
      life: 0,
      maxLife: 1.4,
      stuck: false,
    });
  }

  public triggerReload(): void {
    this.reloadTimer = 0.45;
  }

  public update(dt: number, moving: boolean, frenzy: boolean): void {
    // Recoil spring decay
    this.recoil = Math.max(0, this.recoil - dt * 7.5);
    this.drumAngle = THREE.MathUtils.lerp(this.drumAngle, this.drumTargetAngle, Math.min(1, dt * 18));
    this.drumGroup.rotation.z = this.drumAngle;

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.muzzleFlash.scale.setScalar(0.8 + (this.flashTimer / 0.06) * 0.7);
      if (this.flashTimer <= 0) this.muzzleFlash.visible = false;
    }

    // Idle & walk bob
    this.bobPhase += dt * (moving ? 9.5 : 2.1);
    const bobX = Math.cos(this.bobPhase) * (moving ? 0.018 : 0.005);
    const bobY = Math.abs(Math.sin(this.bobPhase)) * (moving ? 0.016 : 0.004);

    // Reload dip
    let reloadRotX = 0;
    let reloadDrop = 0;
    if (this.reloadTimer > 0) {
      this.reloadTimer = Math.max(0, this.reloadTimer - dt);
      const p = Math.sin((this.reloadTimer / 0.45) * Math.PI);
      reloadRotX = -0.65 * p;
      reloadDrop = -0.09 * p;
      this.drumGroup.rotation.z += dt * 16;
    }

    this.viewmodel.position.set(
      this.basePos.x + bobX,
      this.basePos.y - bobY + reloadDrop + this.recoil * 0.02,
      this.basePos.z + this.recoil * 0.09
    );
    this.viewmodel.rotation.set(this.recoil * 0.18 + reloadRotX, -0.06, -this.recoil * 0.05);

    // Frenzy glow pulse
    if (frenzy) {
      this.frenzyAccentMat.color.setHex(0xfacc15);
      this.frenzyAccentMat.emissive.setHex(0xfacc15);
      this.frenzyAccentMat.emissiveIntensity = 0.85;
    } else {
      this.frenzyAccentMat.color.setHex(0xff8a24);
      this.frenzyAccentMat.emissive.setHex(0xff8a24);
      this.frenzyAccentMat.emissiveIntensity = 0.14;
    }

    // Update flying ballistic foam darts
    for (let i = this.darts.length - 1; i >= 0; i--) {
      const d = this.darts[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        this.dartLayer.remove(d.group);
        this.darts.splice(i, 1);
        continue;
      }
      if (!d.stuck) {
        d.vel.y -= 9.2 * dt; // Soft foam dart arc
        d.group.position.addScaledVector(d.vel, dt);
        const ahead = d.group.position.clone().add(d.vel);
        d.group.lookAt(ahead);

        if (d.group.position.y <= 0.08) {
          d.group.position.y = 0.08;
          d.vel.multiplyScalar(0.35);
          d.vel.y = Math.abs(d.vel.y) * 0.4;
          if (d.vel.lengthSq() < 1.5) d.stuck = true;
        }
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
