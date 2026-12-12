import * as THREE from 'three';
import { ProceduralTexturePack } from '../textures/proceduralTextures';
import { GeometryBatcher } from './GeometryBatcher';

interface CityBot {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  target: THREE.Vector3;
  speed: number;
  phase: number;
}

export class CityWorld {
  public readonly group = new THREE.Group();
  public readonly islandRadius = 42;
  public readonly returnPortalPos = new THREE.Vector3(0, 0, 14);
  public readonly arrivalPos = new THREE.Vector3(0, 0, 8);

  private centralCrystal!: THREE.Group;
  private returnVortex!: THREE.Mesh;
  private bots: CityBot[] = [];
  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];

  constructor(textures: ProceduralTexturePack) {
    this.group.name = 'EliarCity';
    this.group.visible = false;

    const marbleWhite = new THREE.MeshStandardMaterial({
      map: textures.whiteMarble,
      roughness: 0.35,
      metalness: 0.08,
    });
    const marbleDark = new THREE.MeshStandardMaterial({
      map: textures.darkMarble,
      roughness: 0.3,
      metalness: 0.16,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: textures.goldTex,
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.78,
    });
    textures.bindMaterialTex(goldMat, 'goldTex', ['map']);
    const grassMat = new THREE.MeshStandardMaterial({
      color: 0x3f6e4b,
      roughness: 0.85,
      metalness: 0.02,
    });
    const energyBlue = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.0,
      roughness: 0.15,
    });
    const crystalMat = new THREE.MeshStandardMaterial({
      map: textures.blueCrystalTex,
      emissiveMap: textures.blueCrystalTex,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.4,
      roughness: 0.12,
      metalness: 0.25,
    });
    textures.bindMaterialTex(crystalMat, 'blueCrystalTex', ['map', 'emissiveMap']);

    const skyMat = new THREE.MeshBasicMaterial({
      color: 0x5c8ad6,
      side: THREE.BackSide,
    });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x333b4d, roughness: 0.9 });
    const plazaMat = new THREE.MeshStandardMaterial({
      map: textures.floorTile,
      roughness: 0.24,
      metalness: 0.2,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      roughness: 0.4,
      metalness: 0.25,
    });
    const portalVortexMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });

    this.disposableMats.push(
      marbleWhite,
      marbleDark,
      goldMat,
      grassMat,
      energyBlue,
      crystalMat,
      skyMat,
      rockMat,
      plazaMat,
      roofMat,
      portalVortexMat,
    );

    // Sky dome + floating island rock underside
    const skyGeo = new THREE.SphereGeometry(220, 32, 20);
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.disposableGeos.push(skyGeo);
    this.group.add(sky);

    // Floating Island Base
    const islandTopGeo = new THREE.CylinderGeometry(
      this.islandRadius,
      this.islandRadius * 0.92,
      2.0,
      48,
    );
    const islandTop = new THREE.Mesh(islandTopGeo, grassMat);
    islandTop.position.y = -1.0;
    islandTop.receiveShadow = true;

    const islandUnderGeo = new THREE.ConeGeometry(this.islandRadius * 0.92, 24, 16);
    const islandUnder = new THREE.Mesh(islandUnderGeo, rockMat);
    islandUnder.rotation.x = Math.PI;
    islandUnder.position.y = -14;
    this.disposableGeos.push(islandTopGeo, islandUnderGeo);
    this.group.add(islandTop, islandUnder);

    // Central Circular Plaza (Marble circle + energy rings)
    const plazaGeo = new THREE.CylinderGeometry(16, 16.4, 0.18, 48);
    const plaza = new THREE.Mesh(plazaGeo, plazaMat);
    plaza.position.y = 0.06;
    plaza.receiveShadow = true;
    this.disposableGeos.push(plazaGeo);
    this.group.add(plaza);

    const batcher = new GeometryBatcher();

    for (const r of [6.5, 11.5, 15.6]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.12, r + 0.12, 48), energyBlue);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.16;
      batcher.addMesh(ring, 'city');
    }

    // Central Crystal Spire pedestal
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 1.3, 12), marbleDark);
    ped.position.y = 0.72;
    const pedGold = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.75, 0.2, 12), goldMat);
    pedGold.position.y = 1.4;
    batcher.addMesh(ped, 'city');
    batcher.addMesh(pedGold, 'city');

    this.centralCrystal = new THREE.Group();
    this.centralCrystal.position.set(0, 4.4, 0);
    const mainShardGeo = new THREE.OctahedronGeometry(1.5, 0);
    const mainShard = new THREE.Mesh(mainShardGeo, crystalMat);
    mainShard.scale.set(0.85, 2.4, 0.85);
    const orbitRingGeo = new THREE.TorusGeometry(2.6, 0.08, 10, 40);
    const orbitRing = new THREE.Mesh(orbitRingGeo, goldMat);
    const crystalLight = new THREE.PointLight(0x38bdf8, 60, 45, 1.0);
    this.disposableGeos.push(mainShardGeo, orbitRingGeo);
    this.centralCrystal.add(mainShard, orbitRing, crystalLight);
    this.group.add(this.centralCrystal);

    // City Daylight
    const sun = new THREE.DirectionalLight(0xfff5e0, 2.4);
    sun.position.set(30, 55, 25);
    this.group.add(sun);
    this.group.add(new THREE.HemisphereLight(0xcbe5ff, 0x3b4c63, 1.8));

    // Ornate Houses / Towers around the plaza (merged by material)
    const houseSpots: { x: number; z: number; rotY: number; scale: number }[] = [
      { x: -24, z: -18, rotY: 0.65, scale: 1.15 },
      { x: 24, z: -18, rotY: -0.65, scale: 1.2 },
      { x: -26, z: 10, rotY: 1.35, scale: 1.0 },
      { x: 26, z: 10, rotY: -1.35, scale: 1.05 },
      { x: 0, z: -28, rotY: 0, scale: 1.45 },
    ];
    for (const h of houseSpots) {
      const building = this.createCityHouse(marbleWhite, marbleDark, goldMat, energyBlue, roofMat);
      building.position.set(h.x, 0, h.z);
      building.rotation.y = h.rotY;
      building.scale.setScalar(h.scale);
      batcher.addObjectMeshes(building, 'city', this.group);
    }

    // Perimeter low balustrade around the floating island (merged by material)
    const postGeo = new THREE.BoxGeometry(0.8, 1.4, 0.8);
    const capGeo = new THREE.OctahedronGeometry(0.32, 0);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const px = Math.cos(a) * (this.islandRadius - 1.2);
      const pz = Math.sin(a) * (this.islandRadius - 1.2);
      const post = new THREE.Mesh(postGeo, marbleWhite);
      post.position.set(px, 0.7, pz);
      const cap = new THREE.Mesh(capGeo, energyBlue);
      cap.position.set(px, 1.7, pz);
      batcher.addMesh(post, 'city');
      batcher.addMesh(cap, 'city');
    }

    // Return Portal back to the 7-Hall Complex
    const rp = new THREE.Group();
    rp.position.copy(this.returnPortalPos);
    const rpRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.14, 12, 36), goldMat);
    rpRing.position.y = 2.1;
    rp.updateMatrixWorld(true);
    batcher.addMesh(rpRing, 'city');

    const batched = batcher.flushInto(() => this.group, true);
    for (const m of batched) {
      this.disposableGeos.push(m.geometry);
    }

    const rpVortexGeo = new THREE.CircleGeometry(1.68, 32);
    this.returnVortex = new THREE.Mesh(rpVortexGeo, portalVortexMat);
    this.returnVortex.position.set(this.returnPortalPos.x, 2.1, this.returnPortalPos.z);
    this.disposableGeos.push(rpVortexGeo);
    this.group.add(this.returnVortex);

    // Spawn 12 wandering humanoid bots (shared geometries & shared skin/leg materials)
    this.spawnBots(12);
  }

  private createCityHouse(
    marbleWhite: THREE.Material,
    marbleDark: THREE.Material,
    goldMat: THREE.Material,
    energyBlue: THREE.Material,
    roofMat: THREE.Material,
  ): THREE.Group {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.6, 8.5), marbleDark);
    base.position.y = 0.3;
    const body = new THREE.Mesh(new THREE.BoxGeometry(7.6, 6.2, 7.6), marbleWhite);
    body.position.y = 3.7;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 4.2, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 8.9;

    const spire = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), energyBlue);
    spire.scale.set(0.6, 1.8, 0.6);
    spire.position.y = 11.4;

    const door = new THREE.Mesh(new THREE.BoxGeometry(2.0, 3.0, 0.3), goldMat);
    door.position.set(0, 2.1, 3.85);
    const winGeo = new THREE.BoxGeometry(1.1, 1.8, 0.2);
    const winL = new THREE.Mesh(winGeo, energyBlue);
    winL.position.set(-2.2, 4.2, 3.82);
    const winR = new THREE.Mesh(winGeo, energyBlue);
    winR.position.set(2.2, 4.2, 3.82);

    g.add(base, body, roof, spire, door, winL, winR);
    return g;
  }

  private spawnBots(count: number) {
    const colors = [0x38bdf8, 0xf59e0b, 0x34d399, 0xa855f7, 0xf472b6, 0x60a5fa];
    const coatMats = colors.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }),
    );
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6ccb2, roughness: 0.6 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1e293b });

    const headGeo = new THREE.SphereGeometry(0.2, 16, 12);
    const torsoGeo = new THREE.BoxGeometry(0.46, 0.62, 0.26);
    const armGeo = new THREE.BoxGeometry(0.14, 0.54, 0.14);
    const legGeo = new THREE.BoxGeometry(0.18, 0.72, 0.18);

    this.disposableMats.push(...coatMats, skinMat, legMat);
    this.disposableGeos.push(headGeo, torsoGeo, armGeo, legGeo);

    for (let i = 0; i < count; i++) {
      const botGroup = new THREE.Group();
      const coatMat = coatMats[i % coatMats.length];

      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.65;
      const torso = new THREE.Mesh(torsoGeo, coatMat);
      torso.position.y = 1.12;

      const leftArm = new THREE.Mesh(armGeo, coatMat);
      leftArm.position.set(-0.33, 1.12, 0);
      const rightArm = new THREE.Mesh(armGeo, coatMat);
      rightArm.position.set(0.33, 1.12, 0);

      const leftLeg = new THREE.Mesh(legGeo, legMat);
      leftLeg.position.set(-0.12, 0.38, 0);
      const rightLeg = new THREE.Mesh(legGeo, legMat);
      rightLeg.position.set(0.12, 0.38, 0);

      botGroup.add(head, torso, leftArm, rightArm, leftLeg, rightLeg);

      const angle = (i / count) * Math.PI * 2;
      const r = 7 + Math.random() * 14;
      botGroup.position.set(Math.cos(angle) * r, 0.15, Math.sin(angle) * r);
      this.group.add(botGroup);

      this.bots.push({
        group: botGroup,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        target: this.randomPlazaTarget(),
        speed: 1.5 + Math.random() * 1.1,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private randomPlazaTarget(): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2;
    const r = 4.5 + Math.random() * 17;
    return new THREE.Vector3(Math.cos(a) * r, 0.15, Math.sin(a) * r);
  }

  public resolveCityMovement(x: number, z: number): { x: number; z: number } {
    const maxR = this.islandRadius - 2.4;
    const d = Math.hypot(x, z);
    if (d > maxR) {
      const s = maxR / d;
      return { x: x * s, z: z * s };
    }
    if (d < 3.4 && d > 0.001) {
      const s = 3.4 / d;
      return { x: x * s, z: z * s };
    }
    return { x, z };
  }

  public update(elapsed: number, dt: number) {
    if (!this.group.visible) return;

    this.centralCrystal.rotation.y += dt * 0.55;
    this.centralCrystal.position.y = 4.4 + Math.sin(elapsed * 1.5) * 0.22;
    this.returnVortex.rotation.z += dt * 1.5;

    for (const bot of this.bots) {
      const dx = bot.target.x - bot.group.position.x;
      const dz = bot.target.z - bot.group.position.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.6) {
        bot.target.copy(this.randomPlazaTarget());
      } else {
        const vx = (dx / dist) * bot.speed * dt;
        const vz = (dz / dist) * bot.speed * dt;
        bot.group.position.x += vx;
        bot.group.position.z += vz;

        const targetYaw = Math.atan2(dx, dz);
        bot.group.rotation.y = targetYaw;

        const swing = Math.sin(elapsed * 7 + bot.phase) * 0.45;
        bot.leftLeg.rotation.x = swing;
        bot.rightLeg.rotation.x = -swing;
        bot.leftArm.rotation.x = -swing * 0.7;
        bot.rightArm.rotation.x = swing * 0.7;
      }
    }
  }

  public dispose() {
    for (const g of this.disposableGeos) g.dispose();
    this.disposableGeos.length = 0;
    for (const m of this.disposableMats) m.dispose();
    this.disposableMats.length = 0;
  }
}
