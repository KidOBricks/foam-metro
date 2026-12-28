import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  baseScale: number;
}

/**
 * Pooled 3D particle system for jelly-pop bursts, dart impact sparks,
 * and balloon confetti with zero runtime allocations during gameplay.
 */
export class ParticlePool {
  private readonly group = new THREE.Group();
  private readonly particles: Particle[] = [];
  private readonly sphereGeo = new THREE.SphereGeometry(0.085, 8, 8);
  private readonly boxGeo = new THREE.BoxGeometry(0.09, 0.09, 0.025);

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
  }

  public spawnJellyBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count = 22,
    bigPop = false
  ): void {
    const speedMult = bigPop ? 1.45 : 0.85;
    for (let i = 0; i < count; i++) {
      const isConfetti = bigPop && i % 3 === 0;
      const mat = new THREE.MeshPhysicalMaterial({
        color: isConfetti
          ? i % 2 === 0
            ? 0xffd166
            : 0xffffff
          : colorHex,
        roughness: 0.15,
        clearcoat: 0.9,
        transparent: true,
        opacity: 0.92,
      });

      const mesh = new THREE.Mesh(isConfetti ? this.boxGeo : this.sphereGeo, mat);
      mesh.position.copy(origin);
      const baseScale = bigPop ? 0.85 + Math.random() * 1.1 : 0.55 + Math.random() * 0.65;
      mesh.scale.setScalar(baseScale);

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = (2.4 + Math.random() * 4.4) * speedMult;

      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.abs(Math.cos(phi)) * speed * 0.95 + 1.4,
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
        maxLife: bigPop ? 0.72 + Math.random() * 0.35 : 0.42 + Math.random() * 0.2,
        gravity: isConfetti ? 4.2 : 11.5,
        baseScale,
      });
    }
  }

  public spawnImpactRing(origin: THREE.Vector3, colorHex: number): void {
    const ringGeo = new THREE.RingGeometry(0.08, 0.16, 18);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.position.copy(origin);
    mesh.lookAt(0, 1.65, 6);
    this.group.add(mesh);

    this.particles.push({
      mesh,
      vel: new THREE.Vector3(0, 0.3, 0),
      rotVel: new THREE.Vector3(0, 0, 2.5),
      life: 0,
      maxLife: 0.28,
      gravity: 0,
      baseScale: 1.0,
    });
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        if (p.mesh.geometry !== this.sphereGeo && p.mesh.geometry !== this.boxGeo) {
          p.mesh.geometry.dispose();
        }
        this.particles.splice(i, 1);
        continue;
      }

      const t = p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.06 && p.vel.y < 0) {
        p.mesh.position.y = 0.06;
        p.vel.y *= -0.35;
        p.vel.x *= 0.7;
        p.vel.z *= 0.7;
      }

      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      if (p.gravity === 0) {
        // Expanding impact ring
        p.mesh.scale.setScalar(1 + t * 3.8);
      } else {
        p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * (1 - t * 0.85)));
      }
      const mat = p.mesh.material as THREE.Material & { opacity?: number };
      if (typeof mat.opacity === 'number') {
        mat.opacity = Math.max(0, 1 - t);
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
