import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  baseScale: number;
  kind: 'blob' | 'ring' | 'puddle';
}

const SHARED_SPHERE_GEO = new THREE.SphereGeometry(0.088, 8, 8);
const SHARED_CONFETTI_GEO = new THREE.BoxGeometry(0.092, 0.092, 0.022);
const SHARED_PUDDLE_GEO = (() => {
  const g = new THREE.CircleGeometry(0.32, 16);
  g.rotateX(-Math.PI / 2);
  return g;
})();
const SHARED_RING_GEO = new THREE.RingGeometry(0.11, 0.21, 20);

/**
 * Zero-leak pooled 3D particle system using shared geometries and fast glossy
 * materials for jelly bursts, wet floor splat puddles, and Mega-Dart shockwaves.
 */
export class ParticlePool {
  private readonly group = new THREE.Group();
  private readonly particles: Particle[] = [];

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
  }

  public spawnJellyBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count = 20,
    bigPop = false
  ): void {
    const speedMult = bigPop ? 1.5 : 0.88;
    for (let i = 0; i < count; i++) {
      const isConfetti = bigPop && i % 4 === 0;
      const mat = new THREE.MeshStandardMaterial({
        color: isConfetti ? (i % 2 === 0 ? 0xffd166 : 0xffffff) : colorHex,
        emissive: isConfetti ? 0xffd166 : colorHex,
        emissiveIntensity: isConfetti ? 0.4 : 0.22,
        roughness: 0.14,
        metalness: 0.05,
        transparent: true,
        opacity: 0.9,
      });

      const mesh = new THREE.Mesh(
        isConfetti ? SHARED_CONFETTI_GEO : SHARED_SPHERE_GEO,
        mat
      );
      mesh.position.copy(origin);
      const baseScale = bigPop ? 0.78 + Math.random() * 1.1 : 0.55 + Math.random() * 0.55;
      mesh.scale.setScalar(baseScale);

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = (2.6 + Math.random() * 4.6) * speedMult;

      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.abs(Math.cos(phi)) * speed * 0.92 + 1.5,
        Math.sin(phi) * Math.sin(theta) * speed
      );

      this.group.add(mesh);
      this.particles.push({
        mesh,
        vel,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        life: 0,
        maxLife: bigPop ? 0.78 + Math.random() * 0.35 : 0.44 + Math.random() * 0.2,
        gravity: isConfetti ? 4.0 : 12.0,
        baseScale,
        kind: 'blob',
      });
    }

    if (bigPop) {
      this.spawnFloorSplat(origin.x, origin.z, colorHex);
    }

    // Cap particle count to keep 60fps rock-solid
    while (this.particles.length > 140) {
      const oldest = this.particles.shift()!;
      this.group.remove(oldest.mesh);
      (oldest.mesh.material as THREE.Material).dispose();
    }
  }

  public spawnFloorSplat(x: number, z: number, colorHex: number): void {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.22,
      roughness: 0.1,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(SHARED_PUDDLE_GEO, mat);
    const scale = 1.05 + Math.random() * 0.7;
    mesh.position.set(x, 0.015, z);
    mesh.scale.set(scale, 1, scale * (0.82 + Math.random() * 0.36));
    this.group.add(mesh);

    this.particles.push({
      mesh,
      vel: new THREE.Vector3(),
      rotVel: new THREE.Vector3(),
      life: 0,
      maxLife: 4.0,
      gravity: 0,
      baseScale: scale,
      kind: 'puddle',
    });
  }

  public spawnImpactRing(origin: THREE.Vector3, colorHex: number, mega = false): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(SHARED_RING_GEO, mat);
    mesh.position.copy(origin);
    mesh.lookAt(0, 1.65, 6);
    this.group.add(mesh);

    this.particles.push({
      mesh,
      vel: new THREE.Vector3(0, 0.18, 0),
      rotVel: new THREE.Vector3(0, 0, mega ? 4.0 : 2.2),
      life: 0,
      maxLife: mega ? 0.42 : 0.25,
      gravity: 0,
      baseScale: mega ? 1.85 : 0.9,
      kind: 'ring',
    });
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }

      const t = p.life / p.maxLife;
      const mat = p.mesh.material as THREE.Material & { opacity?: number };

      if (p.kind === 'ring') {
        p.mesh.scale.setScalar(p.baseScale * (1 + t * 4.4));
        p.mesh.rotation.z += p.rotVel.z * dt;
        if (typeof mat.opacity === 'number') mat.opacity = Math.max(0, 1 - t);
      } else if (p.kind === 'puddle') {
        if (typeof mat.opacity === 'number') {
          mat.opacity = t > 0.65 ? 0.7 * (1 - (t - 0.65) / 0.35) : 0.7;
        }
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.mesh.position.y < 0.05 && p.vel.y < 0) {
          p.mesh.position.y = 0.05;
          p.vel.y *= -0.32;
          p.vel.x *= 0.65;
          p.vel.z *= 0.65;
        }
        p.mesh.rotation.x += p.rotVel.x * dt;
        p.mesh.rotation.y += p.rotVel.y * dt;
        p.mesh.rotation.z += p.rotVel.z * dt;
        p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * (1 - t * 0.85)));
        if (typeof mat.opacity === 'number') mat.opacity = Math.max(0, 0.9 * (1 - t));
      }
    }
  }

  public clear(): void {
    for (const p of this.particles) {
      this.group.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles.length = 0;
  }
}
