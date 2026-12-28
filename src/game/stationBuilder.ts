import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { StationTheme } from './stations';
import {
  createContactShadowTexture,
  createSoftHaloTexture,
  getOrBuildStationTextures,
  type StationTextureSet,
} from './textures';

export interface PillarAnchor {
  x: number;
  z: number;
  radius: number;
}

export interface PropHitMeta {
  entityType: 'prop';
  propKind: 'sign' | 'vending';
}

export class SubwayStation {
  public readonly group = new THREE.Group();
  public readonly pillars: PillarAnchor[] = [];
  public readonly colliders: THREE.Object3D[] = [];
  public readonly interactiveProps: THREE.Object3D[] = [];
  public readonly reflector: Reflector;

  private textures: StationTextureSet;
  private wallMat: THREE.MeshStandardMaterial;
  private pillarMat: THREE.MeshStandardMaterial;
  private floorOverlayMat: THREE.MeshStandardMaterial;
  private signMat: THREE.MeshStandardMaterial;
  private adAMat: THREE.MeshStandardMaterial;
  private adBMat: THREE.MeshStandardMaterial;
  private vendingMat: THREE.MeshStandardMaterial;
  private vendingButtonMat: THREE.MeshStandardMaterial;
  private trainSideMat: THREE.MeshStandardMaterial;
  private trainFrontMat: THREE.MeshStandardMaterial;
  private hemiLight: THREE.HemisphereLight;
  private warmAdLight: THREE.PointLight;
  private backFillLight: THREE.PointLight;
  private expressTrain = new THREE.Group();
  private trainHeadlight: THREE.SpotLight;
  private signPivot = new THREE.Group();
  private signAngle = 0;
  private signVel = 0;
  private gateLightMat: THREE.MeshStandardMaterial;
  private vendingReady = true;
  private vendingHalo: THREE.Sprite;

  constructor(
    scene: THREE.Scene,
    initialTheme: StationTheme,
    onBeforeReflect?: () => void,
    onAfterReflect?: () => void
  ) {
    this.textures = getOrBuildStationTextures(initialTheme);
    const shadowTex = createContactShadowTexture();
    const haloTex = createSoftHaloTexture();

    this.wallMat = new THREE.MeshStandardMaterial({
      map: this.textures.wallMap,
      bumpMap: this.textures.wallBump,
      bumpScale: 0.045,
      roughness: 0.36,
      metalness: 0.05,
    });

    this.pillarMat = new THREE.MeshStandardMaterial({
      map: this.textures.pillarMap,
      bumpMap: this.textures.pillarBump,
      bumpScale: 0.038,
      roughness: 0.32,
      metalness: 0.05,
    });

    this.floorOverlayMat = new THREE.MeshStandardMaterial({
      map: this.textures.floorOverlay,
      transparent: true,
      opacity: 0.72,
      roughness: 0.18,
      metalness: 0.15,
    });

    this.signMat = new THREE.MeshStandardMaterial({
      map: this.textures.stationSign,
      roughness: 0.25,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.textures.stationSign,
      emissiveIntensity: 0.28,
    });

    this.adAMat = new THREE.MeshStandardMaterial({
      map: this.textures.adLightboxA,
      roughness: 0.22,
      emissive: new THREE.Color(initialTheme.warmAdHex),
      emissiveMap: this.textures.adLightboxA,
      emissiveIntensity: 0.75,
    });

    this.adBMat = new THREE.MeshStandardMaterial({
      map: this.textures.adLightboxB,
      roughness: 0.22,
      emissive: new THREE.Color(initialTheme.warmAdHex),
      emissiveMap: this.textures.adLightboxB,
      emissiveIntensity: 0.7,
    });

    this.vendingMat = new THREE.MeshStandardMaterial({
      map: this.textures.vendingFront,
      roughness: 0.26,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.textures.vendingFront,
      emissiveIntensity: 0.38,
    });

    this.vendingButtonMat = new THREE.MeshStandardMaterial({
      color: 0xf5b324,
      emissive: 0xf5b324,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    this.trainSideMat = new THREE.MeshStandardMaterial({
      map: this.textures.trainSide,
      roughness: 0.26,
      metalness: 0.54,
    });

    this.trainFrontMat = new THREE.MeshStandardMaterial({
      map: this.textures.trainFront,
      emissive: new THREE.Color(0xfff4c2),
      emissiveMap: this.textures.trainFront,
      emissiveIntensity: 0.35,
      roughness: 0.26,
      metalness: 0.45,
    });

    this.gateLightMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 0.5,
      roughness: 0.2,
    });

    // Lean 4-light high-contrast cinema rig (cool station depth + warm golden ad wash!)
    this.hemiLight = new THREE.HemisphereLight(
      initialTheme.lightHex,
      initialTheme.ambientHex,
      0.72
    );
    this.group.add(this.hemiLight);

    const keyDir = new THREE.DirectionalLight(0xfff2dc, 0.92);
    keyDir.position.set(5, 9.5, 5.5);
    this.group.add(keyDir);

    this.warmAdLight = new THREE.PointLight(initialTheme.warmAdHex, 36, 20, 1.45);
    this.warmAdLight.position.set(7.6, 2.35, -6.5);
    this.group.add(this.warmAdLight);

    this.backFillLight = new THREE.PointLight(initialTheme.lightHex, 20, 24, 1.5);
    this.backFillLight.position.set(0.2, 4.3, -15.5);
    this.group.add(this.backFillLight);

    // 1. Softened Glossy Reflective Wet Floor (hides FPS blaster during mirror pass!)
    const floorGeo = new THREE.PlaneGeometry(17.6, 36);
    this.reflector = new Reflector(floorGeo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: initialTheme.floorReflectHex,
    });
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.set(1.2, 0, -9);

    const origBeforeRender = this.reflector.onBeforeRender;
    this.reflector.onBeforeRender = (renderer, scn, cam, geo, mat, grp) => {
      onBeforeReflect?.();
      origBeforeRender.call(this.reflector, renderer, scn, cam, geo, mat, grp);
      onAfterReflect?.();
    };
    this.group.add(this.reflector);

    const floorTileOverlay = new THREE.Mesh(floorGeo, this.floorOverlayMat);
    floorTileOverlay.rotation.x = -Math.PI / 2;
    floorTileOverlay.position.set(1.2, 0.005, -9);
    this.group.add(floorTileOverlay);
    this.colliders.push(floorTileOverlay);

    // Contact shadow helper
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const addContactShadow = (x: number, z: number, sx: number, sz: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), shadowMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.009, z);
      this.group.add(m);
    };

    // Yellow safety strip & left track pit
    const safetyMat = new THREE.MeshStandardMaterial({
      map: this.textures.safetyStrip,
      roughness: 0.52,
    });
    const safetyEdge = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.036, 36), safetyMat);
    safetyEdge.position.set(-7.15, 0.018, -9);
    this.group.add(safetyEdge);

    const pitFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(6.5, 52),
      new THREE.MeshStandardMaterial({ color: 0x0b1215, roughness: 0.94 })
    );
    pitFloor.rotation.x = -Math.PI / 2;
    pitFloor.position.set(-10.5, -1.05, -12);
    this.group.add(pitFloor);

    const platformLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 1.1, 38),
      new THREE.MeshStandardMaterial({ color: 0x20282c, roughness: 0.82 })
    );
    platformLip.position.set(-7.55, -0.55, -9);
    this.group.add(platformLip);

    const railMat = new THREE.MeshStandardMaterial({
      color: 0xa4b0b8,
      metalness: 0.88,
      roughness: 0.25,
    });
    for (const rx of [-11.3, -9.5]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 52), railMat);
      rail.position.set(rx, -0.92, -12);
      this.group.add(rail);
    }
    const tieMat = new THREE.MeshStandardMaterial({ color: 0x35271c, roughness: 0.9 });
    for (let z = 8; z >= -36; z -= 1.2) {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.24), tieMat);
      tie.position.set(-10.4, -1.01, z);
      this.group.add(tie);
    }

    // 2. Enclosed Subway Walls + Rear Concourse Wall + Enclosed Tiled Stairwell Alcove
    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(38, 5.6), this.wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(9.8, 2.8, -9);
    this.group.add(rightWall);
    this.colliders.push(rightWall);

    const farTrackWall = new THREE.Mesh(new THREE.PlaneGeometry(46, 6.8), this.wallMat);
    farTrackWall.rotation.y = Math.PI / 2;
    farTrackWall.position.set(-13.4, 2.2, -11);
    this.group.add(farTrackWall);

    // Rear concourse wall behind player so turning around never hits empty fog
    const rearWall = new THREE.Mesh(new THREE.PlaneGeometry(24, 5.6), this.wallMat);
    rearWall.rotation.y = Math.PI;
    rearWall.position.set(-1.5, 2.8, 7.6);
    this.group.add(rearWall);

    // Back wall framing an enclosed tiled ascending staircase
    const backWallLeft = new THREE.Mesh(new THREE.BoxGeometry(7.0, 5.6, 0.5), this.wallMat);
    backWallLeft.position.set(-4.3, 2.8, -21.5);
    this.group.add(backWallLeft);
    this.colliders.push(backWallLeft);

    const backWallRight = new THREE.Mesh(new THREE.BoxGeometry(7.2, 5.6, 0.5), this.wallMat);
    backWallRight.position.set(6.4, 2.8, -21.5);
    this.group.add(backWallRight);
    this.colliders.push(backWallRight);

    const backHeader = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.7, 0.55), this.wallMat);
    backHeader.position.set(1.0, 4.75, -21.5);
    this.group.add(backHeader);

    // Stairwell enclosure side walls + back wall (zero floating void!)
    const stairSideL = new THREE.Mesh(new THREE.PlaneGeometry(7, 5.6), this.wallMat);
    stairSideL.rotation.y = Math.PI / 2;
    stairSideL.position.set(-0.95, 2.8, -25);
    this.group.add(stairSideL);

    const stairSideR = new THREE.Mesh(new THREE.PlaneGeometry(7, 5.6), this.wallMat);
    stairSideR.rotation.y = -Math.PI / 2;
    stairSideR.position.set(2.95, 2.8, -25);
    this.group.add(stairSideR);

    const stairBack = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 5.6), this.wallMat);
    stairBack.position.set(1.0, 2.8, -28.2);
    this.group.add(stairBack);

    const stepMat = new THREE.MeshStandardMaterial({ color: 0x3a484c, roughness: 0.7 });
    const nosingMat = new THREE.MeshStandardMaterial({ color: 0xdcb436, roughness: 0.5 });
    for (let s = 0; s < 10; s++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.28, 0.55), stepMat);
      step.position.set(1.0, 0.14 + s * 0.28, -22.2 - s * 0.52);
      this.group.add(step);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.03, 0.08), nosingMat);
      strip.position.set(1.0, 0.285 + s * 0.28, -21.96 - s * 0.52);
      this.group.add(strip);
    }

    // Ceiling & cross beams + glowing fluorescent light tubes with soft additive glow halos!
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 42),
      new THREE.MeshStandardMaterial({ color: 0x162125, roughness: 0.9 })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(-1.5, 5.5, -10);
    this.group.add(ceiling);

    const fixtureMat = new THREE.MeshBasicMaterial({ color: 0xfffaf0 });
    const haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: 0xfff4d6,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x141e22, roughness: 0.8 });

    for (const z of [2, -3.5, -9, -14.5, -19.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(23.6, 0.34, 0.48), beamMat);
      beam.position.set(-1.4, 5.32, z);
      this.group.add(beam);

      for (const lx of [-4.2, 1.4, 6.2]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.32), fixtureMat);
        lamp.position.set(lx, 5.42, z + 1.65);
        this.group.add(lamp);

        const halo = new THREE.Sprite(haloMat);
        halo.position.set(lx, 5.28, z + 1.65);
        halo.scale.set(3.2, 1.2, 1);
        this.group.add(halo);
      }
    }

    // 3. Round Tiled Subway Pillars + Ground Contact AO Shadows
    const pillarCoords: [number, number][] = [
      [-5.3, -4.8],
      [5.4, -4.4],
      [-5.3, -11.2],
      [5.4, -11.0],
      [-5.3, -17.4],
      [5.4, -17.2],
    ];
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x151e21, roughness: 0.55 });
    for (const [px, pz] of pillarCoords) {
      const radius = 0.66;
      this.pillars.push({ x: px, z: pz, radius });

      const shaft = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, 5.45, 28),
        this.pillarMat
      );
      shaft.position.set(px, 2.72, pz);
      this.group.add(shaft);
      this.colliders.push(shaft);

      const baseRing = new THREE.Mesh(
        new THREE.CylinderGeometry(radius + 0.08, radius + 0.11, 0.3, 24),
        plinthMat
      );
      baseRing.position.set(px, 0.15, pz);
      this.group.add(baseRing);

      const capRing = new THREE.Mesh(
        new THREE.CylinderGeometry(radius + 0.13, radius + 0.06, 0.25, 24),
        plinthMat
      );
      capRing.position.set(px, 5.3, pz);
      this.group.add(capRing);

      addContactShadow(px, pz, 2.3, 2.3);
    }

    // 4. Interactive Swinging Hanging Station Sign + Twin-Rod Far Sign
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0x202b30,
      metalness: 0.72,
      roughness: 0.28,
    });

    this.signPivot.position.set(0.4, 5.4, -6.2);
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.32, 0.14), this.signMat);
    signBoard.position.set(0, -1.28, 0);
    signBoard.userData = { entityType: 'prop', propKind: 'sign' } satisfies PropHitMeta;
    this.signPivot.add(signBoard);
    this.interactiveProps.push(signBoard);
    this.colliders.push(signBoard);

    for (const rx of [-2.2, 2.2]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.25, 10), rodMat);
      rod.position.set(rx, -0.62, 0);
      this.signPivot.add(rod);
    }
    this.group.add(this.signPivot);

    const farSignGroup = new THREE.Group();
    farSignGroup.position.set(0.4, 5.4, -15.5);
    const farSign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.26, 0.14), this.signMat);
    farSign.position.set(0, -1.28, 0);
    farSignGroup.add(farSign);
    for (const rx of [-2.1, 2.1]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 1.25, 8), rodMat);
      rod.position.set(rx, -0.62, 0);
      farSignGroup.add(rod);
    }
    this.group.add(farSignGroup);

    // 5. Slatted Oak Benches + Contact Shadows + Trash Bin
    const woodMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodBench,
      roughness: 0.52,
    });
    const ironMat = new THREE.MeshStandardMaterial({
      color: 0x1a2327,
      metalness: 0.55,
      roughness: 0.45,
    });
    this.addBench(0.4, -7.8, 0, woodMat, ironMat);
    addContactShadow(0.4, -7.8, 4.0, 1.45);

    this.addBench(8.95, -14.2, -Math.PI / 2, woodMat, ironMat);
    addContactShadow(8.95, -14.2, 1.45, 4.0);

    const bin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.28, 0.92, 16),
      new THREE.MeshStandardMaterial({ color: 0x26383e, metalness: 0.45, roughness: 0.45 })
    );
    bin.position.set(8.95, 0.46, -11.4);
    this.group.add(bin);
    this.colliders.push(bin);
    addContactShadow(8.95, -11.4, 1.0, 1.0);

    // 6. Warm Glowing Ad Lightboxes on Right Wall
    this.addLightbox(9.72, 2.45, -10.0, this.adAMat);
    this.addLightbox(9.72, 2.45, -15.4, this.adBMat);

    // 7. Interactive FOAM-O-MAT Vending Machine — prominently visible in front-right view from spawn!
    this.vendingHalo = this.buildVendingMachine(haloTex, addContactShadow);

    // 8. Express Gate Beacon above back alcove
    const gateBeacon = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.2, 0.24), this.gateLightMat);
    gateBeacon.position.set(1.0, 3.85, -21.2);
    this.group.add(gateBeacon);

    // 9. Animated Express Subway Train (proper front cab nose!)
    this.trainHeadlight = this.buildExpressTrain();
    this.expressTrain.position.set(-10.4, 0.45, -36);
    this.group.add(this.expressTrain);

    scene.add(this.group);
    this.applySceneAtmosphere(scene, initialTheme);
  }

  private buildVendingMachine(
    haloTex: THREE.CanvasTexture,
    addContactShadow: (x: number, z: number, sx: number, sz: number) => void
  ): THREE.Sprite {
    const vmGroup = new THREE.Group();
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 2.38, 1.55),
      new THREE.MeshStandardMaterial({ color: 0x182b31, roughness: 0.4, metalness: 0.35 })
    );
    chassis.position.y = 1.19;
    vmGroup.add(chassis);
    this.colliders.push(chassis);

    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 2.26), this.vendingMat);
    face.rotation.y = -Math.PI / 2;
    face.position.set(-0.56, 1.19, 0);
    face.userData = { entityType: 'prop', propKind: 'vending' } satisfies PropHitMeta;
    vmGroup.add(face);
    this.interactiveProps.push(face);

    // Pulsing golden target button
    const btn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.09, 18),
      this.vendingButtonMat
    );
    btn.rotation.z = Math.PI / 2;
    btn.position.set(-0.58, 1.48, 0.45);
    btn.userData = { entityType: 'prop', propKind: 'vending' } satisfies PropHitMeta;
    vmGroup.add(btn);
    this.interactiveProps.push(btn);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTex,
        color: 0xf5b324,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.position.set(-0.68, 1.48, 0.45);
    halo.scale.set(1.2, 1.2, 1);
    vmGroup.add(halo);

    // Positioned cleanly in the open gap between right pillars (100% visible from spawn!)
    vmGroup.position.set(7.05, 0, -8.4);
    vmGroup.rotation.y = -0.48;
    this.group.add(vmGroup);
    addContactShadow(7.05, -8.4, 2.2, 2.4);
    return halo;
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

  private addLightbox(x: number, y: number, z: number, mat: THREE.Material): void {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 2.0, 3.15),
      new THREE.MeshStandardMaterial({ color: 0x192327, metalness: 0.45, roughness: 0.35 })
    );
    frame.position.set(x, y, z);
    this.group.add(frame);

    const art = new THREE.Mesh(new THREE.PlaneGeometry(2.96, 1.8), mat);
    art.rotation.y = -Math.PI / 2;
    art.position.set(x - 0.08, y, z);
    this.group.add(art);
  }

  private buildExpressTrain(): THREE.SpotLight {
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x8a979e,
      metalness: 0.6,
      roughness: 0.35,
    });
    // 6-face material array: sides use trainSideMat, front/back cab use trainFrontMat!
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.9, 26), [
      this.trainSideMat,
      this.trainSideMat,
      roofMat,
      roofMat,
      this.trainFrontMat,
      this.trainFrontMat,
    ]);
    body.position.y = 0.55;
    this.expressTrain.add(body);

    const roof = new THREE.Mesh(
      new THREE.CylinderGeometry(1.32, 1.35, 26, 12, 1, false, 0, Math.PI),
      roofMat
    );
    roof.rotation.z = Math.PI / 2;
    roof.rotation.y = Math.PI / 2;
    roof.position.y = 1.98;
    this.expressTrain.add(roof);

    const spot = new THREE.SpotLight(0xfff5d6, 0, 38, Math.PI / 4, 0.5);
    spot.position.set(0, 0.6, 13.15);
    spot.target.position.set(0, 0.2, 24);
    this.expressTrain.add(spot);
    this.expressTrain.add(spot.target);
    return spot;
  }

  public kickStationSign(strength = 0.6): void {
    this.signVel += strength;
  }

  public setVendingReady(ready: boolean): void {
    this.vendingReady = ready;
    this.vendingButtonMat.color.setHex(ready ? 0xf5b324 : 0x475569);
    this.vendingButtonMat.emissive.setHex(ready ? 0xf5b324 : 0x1e293b);
    this.vendingButtonMat.emissiveIntensity = ready ? 1.5 : 0.2;
    this.vendingHalo.visible = ready;
  }

  public isVendingReady(): boolean {
    return this.vendingReady;
  }

  public updateProps(dt: number, elapsed: number): void {
    const acc = -26 * this.signAngle - 3.2 * this.signVel;
    this.signVel += acc * dt;
    this.signAngle += this.signVel * dt;
    this.signPivot.rotation.x = this.signAngle;

    if (this.vendingReady) {
      const pulse = 1.0 + Math.sin(elapsed * 4.5) * 0.22;
      this.vendingHalo.scale.set(1.15 * pulse, 1.15 * pulse, 1);
    }
  }

  public applySceneAtmosphere(scene: THREE.Scene, theme: StationTheme): void {
    scene.background = new THREE.Color(theme.fogHex);
    scene.fog = new THREE.FogExp2(theme.fogHex, 0.036);
  }

  public updateTheme(scene: THREE.Scene, theme: StationTheme): void {
    const next = getOrBuildStationTextures(theme);

    this.wallMat.map = next.wallMap;
    this.wallMat.bumpMap = next.wallBump;
    this.wallMat.needsUpdate = true;

    this.pillarMat.map = next.pillarMap;
    this.pillarMat.bumpMap = next.pillarBump;
    this.pillarMat.needsUpdate = true;

    this.floorOverlayMat.map = next.floorOverlay;
    this.floorOverlayMat.needsUpdate = true;

    this.signMat.map = next.stationSign;
    this.signMat.emissiveMap = next.stationSign;
    this.signMat.needsUpdate = true;

    this.adAMat.map = next.adLightboxA;
    this.adAMat.emissiveMap = next.adLightboxA;
    this.adAMat.emissive.setHex(theme.warmAdHex);
    this.adAMat.needsUpdate = true;

    this.adBMat.map = next.adLightboxB;
    this.adBMat.emissiveMap = next.adLightboxB;
    this.adBMat.emissive.setHex(theme.warmAdHex);
    this.adBMat.needsUpdate = true;

    this.vendingMat.map = next.vendingFront;
    this.vendingMat.emissiveMap = next.vendingFront;
    this.vendingMat.needsUpdate = true;

    this.trainSideMat.map = next.trainSide;
    this.trainSideMat.needsUpdate = true;

    this.trainFrontMat.map = next.trainFront;
    this.trainFrontMat.emissiveMap = next.trainFront;
    this.trainFrontMat.needsUpdate = true;

    this.hemiLight.color.setHex(theme.lightHex);
    this.hemiLight.groundColor.setHex(theme.ambientHex);
    this.warmAdLight.color.setHex(theme.warmAdHex);
    this.backFillLight.color.setHex(theme.lightHex);

    this.setVendingReady(true);
    this.textures = next;
    this.applySceneAtmosphere(scene, theme);
  }

  public setTrainPhase(z: number, gateReady: boolean, activeLight = false): void {
    this.expressTrain.position.z = z;
    this.gateLightMat.emissiveIntensity = gateReady ? 2.0 : 0.4;
    this.trainHeadlight.intensity = activeLight ? 42 : 0;
  }

  public dispose(): void {
    // Cached textures stay clean
  }
}
