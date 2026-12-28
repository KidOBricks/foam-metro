import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { StationTheme } from './stations';
import { buildStationTextures, type StationTextureSet } from './textures';

export interface PillarAnchor {
  x: number;
  z: number;
  radius: number;
}

export class SubwayStation {
  public readonly group = new THREE.Group();
  public readonly pillars: PillarAnchor[] = [];
  public readonly colliders: THREE.Object3D[] = [];

  private textures: StationTextureSet;
  private wallMat: THREE.MeshStandardMaterial;
  private pillarMat: THREE.MeshStandardMaterial;
  private floorOverlayMat: THREE.MeshStandardMaterial;
  private signMat: THREE.MeshStandardMaterial;
  private posterAMat: THREE.MeshStandardMaterial;
  private posterBMat: THREE.MeshStandardMaterial;
  private trainMat: THREE.MeshStandardMaterial;
  private accentStripMat: THREE.MeshStandardMaterial;
  private hemiLight: THREE.HemisphereLight;
  private pointLights: THREE.PointLight[] = [];
  private expressTrain = new THREE.Group();
  private trainHeadlight: THREE.SpotLight;
  private tunnelRings: THREE.Mesh[] = [];
  private gateLightMat: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, initialTheme: StationTheme) {
    this.textures = buildStationTextures(initialTheme);

    this.wallMat = new THREE.MeshStandardMaterial({
      map: this.textures.wallMap,
      bumpMap: this.textures.wallBump,
      bumpScale: 0.04,
      roughness: 0.34,
      metalness: 0.05,
    });

    this.pillarMat = new THREE.MeshStandardMaterial({
      map: this.textures.pillarMap,
      roughness: 0.32,
      metalness: 0.05,
    });

    this.floorOverlayMat = new THREE.MeshStandardMaterial({
      map: this.textures.floorOverlay,
      transparent: true,
      opacity: 0.56,
      roughness: 0.16,
      metalness: 0.18,
    });

    this.signMat = new THREE.MeshStandardMaterial({
      map: this.textures.stationSign,
      roughness: 0.25,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.textures.stationSign,
      emissiveIntensity: 0.22,
    });

    this.posterAMat = new THREE.MeshStandardMaterial({
      map: this.textures.posterA,
      roughness: 0.3,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.textures.posterA,
      emissiveIntensity: 0.18,
    });

    this.posterBMat = new THREE.MeshStandardMaterial({
      map: this.textures.posterB,
      roughness: 0.3,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.textures.posterB,
      emissiveIntensity: 0.18,
    });

    this.trainMat = new THREE.MeshStandardMaterial({
      map: this.textures.trainLivery,
      roughness: 0.28,
      metalness: 0.52,
    });

    this.accentStripMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialTheme.accentHex),
      roughness: 0.35,
      metalness: 0.15,
    });

    this.gateLightMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 0.4,
      roughness: 0.2,
    });

    // Lighting rig
    this.hemiLight = new THREE.HemisphereLight(
      initialTheme.lightHex,
      initialTheme.ambientHex,
      1.45
    );
    this.group.add(this.hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfff8eb, 0.95);
    dirLight.position.set(4, 9, 6);
    this.group.add(dirLight);

    // 1. Real-time planar reflective platform floor
    const floorGeo = new THREE.PlaneGeometry(17.5, 34);
    const reflector = new Reflector(floorGeo, {
      clipBias: 0.003,
      textureWidth: Math.min(1024, Math.floor(window.innerWidth * 0.75)),
      textureHeight: Math.min(1024, Math.floor(window.innerHeight * 0.75)),
      color: 0x9aaeb2,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(1.2, 0, -9);
    this.group.add(reflector);

    const floorTileOverlay = new THREE.Mesh(floorGeo, this.floorOverlayMat);
    floorTileOverlay.rotation.x = -Math.PI / 2;
    floorTileOverlay.position.set(1.2, 0.006, -9);
    this.group.add(floorTileOverlay);
    this.colliders.push(floorTileOverlay);

    // Yellow tactile platform edge along the left track drop-off
    const safetyMat = new THREE.MeshStandardMaterial({
      map: this.textures.safetyStrip,
      roughness: 0.55,
    });
    const safetyEdge = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.04, 34), safetyMat);
    safetyEdge.position.set(-7.15, 0.02, -9);
    this.group.add(safetyEdge);

    // Track pit on the left (x = -12 to -7.5)
    const pitFloorMat = new THREE.MeshStandardMaterial({ color: 0x11181c, roughness: 0.92 });
    const pitFloor = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 48), pitFloorMat);
    pitFloor.rotation.x = -Math.PI / 2;
    pitFloor.position.set(-10.5, -1.05, -12);
    this.group.add(pitFloor);

    const platformLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.1, 36),
      new THREE.MeshStandardMaterial({ color: 0x262e32, roughness: 0.8 })
    );
    platformLip.position.set(-7.55, -0.55, -9);
    this.group.add(platformLip);

    // Steel subway rails & wooden ties
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x9aa5ad,
      metalness: 0.85,
      roughness: 0.28,
    });
    for (const rx of [-11.3, -9.5]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 48), railMat);
      rail.position.set(rx, -0.92, -12);
      this.group.add(rail);
    }
    const tieMat = new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.9 });
    for (let z = 8; z >= -34; z -= 1.2) {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.24), tieMat);
      tie.position.set(-10.4, -1.01, z);
      this.group.add(tie);
    }

    // 2. Walls (Right main tiled wall, far track wall, back concourse alcove)
    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(36, 5.5), this.wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(9.8, 2.75, -9);
    this.group.add(rightWall);
    this.colliders.push(rightWall);

    const farTrackWall = new THREE.Mesh(new THREE.PlaneGeometry(44, 6.6), this.wallMat);
    farTrackWall.rotation.y = Math.PI / 2;
    farTrackWall.position.set(-13.4, 2.2, -11);
    this.group.add(farTrackWall);

    // Back wall with open archway into deeper station tunnel for atmospheric depth
    const backWallLeft = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.5, 0.5), this.wallMat);
    backWallLeft.position.set(-4.2, 2.75, -21.5);
    this.group.add(backWallLeft);
    this.colliders.push(backWallLeft);

    const backWallRight = new THREE.Mesh(new THREE.BoxGeometry(7.6, 5.5, 0.5), this.wallMat);
    backWallRight.position.set(6.2, 2.75, -21.5);
    this.group.add(backWallRight);
    this.colliders.push(backWallRight);

    const backArchHeader = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.8, 0.6), this.wallMat);
    backArchHeader.position.set(0.9, 4.6, -21.5);
    this.group.add(backArchHeader);

    // Distant receding tunnel frames behind the arch
    const tunnelFrameMat = new THREE.MeshStandardMaterial({
      color: 0x20353b,
      roughness: 0.7,
    });
    for (let i = 0; i < 4; i++) {
      const z = -24.5 - i * 4.5;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(4.6, 4.2, 0.35), tunnelFrameMat);
      frame.position.set(0.9, 2.1, z);
      this.group.add(frame);
      this.tunnelRings.push(frame);
    }

    // Ceiling slab & ribs
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0x263438,
      roughness: 0.85,
    });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(26, 40), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(-1.5, 5.45, -10);
    this.group.add(ceiling);

    // Ceiling cross beams + recessed fluorescent light strips
    const fixtureMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff8e7,
      emissiveIntensity: 1.65,
      roughness: 0.1,
    });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x1d292d, roughness: 0.75 });

    for (const z of [2, -3.5, -9, -14.5, -19.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(23.5, 0.32, 0.45), beamMat);
      beam.position.set(-1.4, 5.28, z);
      this.group.add(beam);

      for (const lx of [-4.2, 1.5, 6.2]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.34), fixtureMat);
        lamp.position.set(lx, 5.38, z + 1.6);
        this.group.add(lamp);
      }
    }

    // Dynamic station point lights (tuned for glossy jelly ghost reflections)
    const lightPositions: [number, number, number][] = [
      [-2.5, 4.6, 0.5],
      [4.0, 4.6, -2.5],
      [-2.0, 4.6, -9.5],
      [4.2, 4.6, -12.5],
      [0.5, 4.6, -18.5],
    ];
    for (const [x, y, z] of lightPositions) {
      const pl = new THREE.PointLight(initialTheme.lightHex, 26, 24, 1.55);
      pl.position.set(x, y, z);
      this.group.add(pl);
      this.pointLights.push(pl);
    }

    // 3. Round Tiled Subway Pillars (strategic peek cover!)
    const pillarCoords: [number, number][] = [
      [-5.3, -4.8],
      [5.4, -4.4],
      [-5.3, -11.2],
      [5.4, -11.0],
      [-5.3, -17.4],
      [5.4, -17.2],
    ];
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x192326, roughness: 0.55 });
    for (const [px, pz] of pillarCoords) {
      const radius = 0.66;
      this.pillars.push({ x: px, z: pz, radius });

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, 5.4, 24),
        this.pillarMat
      );
      shaft.position.set(px, 2.7, pz);
      this.group.add(shaft);
      this.colliders.push(shaft);

      const baseRing = new THREE.Mesh(
        new THREE.CylinderGeometry(radius + 0.08, radius + 0.1, 0.28, 24),
        plinthMat
      );
      baseRing.position.set(px, 0.14, pz);
      this.group.add(baseRing);

      const capRing = new THREE.Mesh(
        new THREE.CylinderGeometry(radius + 0.12, radius + 0.06, 0.24, 24),
        plinthMat
      );
      capRing.position.set(px, 5.26, pz);
      this.group.add(capRing);
    }

    // 4. Hanging Illuminated Station Sign (Hero centerpiece!)
    const signGroup = new THREE.Group();
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.32, 0.14), this.signMat);
    signGroup.add(signBoard);

    const rodMat = new THREE.MeshStandardMaterial({
      color: 0x263238,
      metalness: 0.7,
      roughness: 0.3,
    });
    for (const rx of [-2.2, 2.2]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 10), rodMat);
      rod.position.set(rx, 1.15, 0);
      signGroup.add(rod);
    }
    signGroup.position.set(0.4, 4.1, -6.2);
    this.group.add(signGroup);

    // Secondary sign further down the platform
    const farSign = signBoard.clone();
    farSign.position.set(0.4, 4.1, -15.5);
    this.group.add(farSign);

    // 5. Slatted Wooden Benches
    const woodMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodBench,
      roughness: 0.55,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x1f272b,
      metalness: 0.5,
      roughness: 0.5,
    });
    this.addBench(0.4, -7.8, 0, woodMat, ironMat);
    this.addBench(8.95, -8.0, -Math.PI / 2, woodMat, ironMat);
    this.addBench(8.95, -14.8, -Math.PI / 2, woodMat, ironMat);

    // 6. Illuminated Metro Lightbox Posters on the Right Wall
    this.addPoster(9.72, 2.45, -6.8, this.posterAMat);
    this.addPoster(9.72, 2.45, -13.6, this.posterBMat);

    // 7. Express Depart Gate Sign (lights up green when wave is cleared)
    const gateFrame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.22, 0.25), this.gateLightMat);
    gateFrame.position.set(0.9, 3.62, -21.2);
    this.group.add(gateFrame);

    // 8. Express Subway Train along left track
    this.trainHeadlight = this.buildExpressTrain();
    this.expressTrain.position.set(-10.4, 0.45, -36);
    this.group.add(this.expressTrain);

    scene.add(this.group);
    this.applySceneAtmosphere(scene, initialTheme);
  }

  private addBench(
    x: number,
    z: number,
    rotY: number,
    woodMat: THREE.Material,
    ironMat: THREE.Material
  ): void {
    const bench = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 0.72), woodMat);
    seat.position.y = 0.52;
    bench.add(seat);

    const back = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.56, 0.1), woodMat);
    back.position.set(0, 0.88, -0.32);
    back.rotation.x = -0.12;
    bench.add(back);

    for (const lx of [-1.4, 0, 1.4]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 0.62), ironMat);
      leg.position.set(lx, 0.26, 0);
      bench.add(leg);
    }

    bench.position.set(x, 0, z);
    bench.rotation.y = rotY;
    this.group.add(bench);
    this.colliders.push(seat);
  }

  private addPoster(x: number, y: number, z: number, mat: THREE.Material): void {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 1.95, 3.0),
      new THREE.MeshStandardMaterial({ color: 0x1c2529, metalness: 0.4, roughness: 0.4 })
    );
    frame.position.set(x, y, z);
    this.group.add(frame);

    const art = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.75), mat);
    art.rotation.y = -Math.PI / 2;
    art.position.set(x - 0.08, y, z);
    this.group.add(art);
  }

  private buildExpressTrain(): THREE.SpotLight {
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.9, 26), this.trainMat);
    body.position.y = 0.55;
    this.expressTrain.add(body);

    const roof = new THREE.Mesh(
      new THREE.CylinderGeometry(1.32, 1.35, 26, 12, 1, false, 0, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x8d9aa1, metalness: 0.6, roughness: 0.35 })
    );
    roof.rotation.z = Math.PI / 2;
    roof.rotation.y = Math.PI / 2;
    roof.position.y = 1.98;
    this.expressTrain.add(roof);

    // Front glowing headlights
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff8d1 });
    for (const hx of [-0.75, 0.75]) {
      const hl = new THREE.Mesh(new THREE.CircleGeometry(0.24, 16), lampMat);
      hl.position.set(hx, 0.3, 13.02);
      this.expressTrain.add(hl);
    }

    const spot = new THREE.SpotLight(0xfff5d6, 32, 34, Math.PI / 4, 0.5);
    spot.position.set(0, 0.6, 13.1);
    spot.target.position.set(0, 0.2, 24);
    this.expressTrain.add(spot);
    this.expressTrain.add(spot.target);
    return spot;
  }

  public applySceneAtmosphere(scene: THREE.Scene, theme: StationTheme): void {
    scene.background = new THREE.Color(theme.fogHex);
    scene.fog = new THREE.FogExp2(theme.fogHex, 0.036);
  }

  public updateTheme(scene: THREE.Scene, theme: StationTheme): void {
    const next = buildStationTextures(theme);

    this.wallMat.map = next.wallMap;
    this.wallMat.bumpMap = next.wallBump;
    this.wallMat.needsUpdate = true;

    this.pillarMat.map = next.pillarMap;
    this.pillarMat.needsUpdate = true;

    this.floorOverlayMat.map = next.floorOverlay;
    this.floorOverlayMat.needsUpdate = true;

    this.signMat.map = next.stationSign;
    this.signMat.emissiveMap = next.stationSign;
    this.signMat.needsUpdate = true;

    this.posterAMat.map = next.posterA;
    this.posterAMat.emissiveMap = next.posterA;
    this.posterAMat.needsUpdate = true;

    this.posterBMat.map = next.posterB;
    this.posterBMat.emissiveMap = next.posterB;
    this.posterBMat.needsUpdate = true;

    this.trainMat.map = next.trainLivery;
    this.trainMat.needsUpdate = true;

    this.accentStripMat.color.set(theme.accentHex);

    this.hemiLight.color.setHex(theme.lightHex);
    this.hemiLight.groundColor.setHex(theme.ambientHex);
    for (const pl of this.pointLights) {
      pl.color.setHex(theme.lightHex);
    }

    this.textures.dispose();
    this.textures = next;
    this.applySceneAtmosphere(scene, theme);
  }

  /** Animates the express train gliding along the left track. */
  public setTrainPhase(z: number, gateReady: boolean): void {
    this.expressTrain.position.z = z;
    this.gateLightMat.emissiveIntensity = gateReady ? 1.8 : 0.3;
    this.trainHeadlight.intensity = z > -32 && z < 16 ? 34 : 0;
  }

  public dispose(): void {
    this.textures.dispose();
  }
}
