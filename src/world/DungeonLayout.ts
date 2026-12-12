import * as THREE from 'three';
import { createAdScreenTexture, ProceduralTexturePack } from '../textures/proceduralTextures';
import { i18n } from '../i18n/translations';
import { SecretRarity } from '../inventory/PlayerRpgSystem';
import { GeometryBatcher } from './GeometryBatcher';

export const SECRET_RARITY_HEX: Record<SecretRarity, number> = {
  white: 0xf8fafc,
  green: 0x22c55e,
  blue: 0x38bdf8,
  purple: 0xa855f7,
  gold: 0xfbbf24,
};

export function rollSecretPortalRarity(): SecretRarity {
  const r = Math.random();
  if (r < 0.5) return 'white'; // 50%
  if (r < 0.7) return 'green'; // 20%
  if (r < 0.8) return 'blue'; // 10%
  if (r < 0.95) return 'purple'; // 15%
  return 'gold'; // 5%
}

export interface WalkableCircle {
  kind: 'circle';
  id: string;
  cx: number;
  cz: number;
  radius: number;
  ceilingHeight: number;
}

export interface WalkableRect {
  kind: 'rect';
  id: string;
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  ceilingHeight: number;
}

export interface WalkablePoly {
  kind: 'poly';
  id: string;
  points: [number, number][];
  ceilingHeight: number;
}

export interface CorridorSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
}

export interface ObstacleCircle {
  cx: number;
  cz: number;
  radius: number;
}

export interface ScreenHandle {
  mesh: THREE.Mesh;
  vertical: boolean;
}

export interface FloatingCrystalRef {
  group: THREE.Group;
  baseY: number;
  phase: number;
  zoneIdx: number;
  rings?: THREE.Mesh[];
}

interface VirtualPointLight {
  pos: THREE.Vector3;
  color: number;
  intensity: number;
  distance: number;
  decay: number;
  zoneIdx: number;
}

export interface VasePlacement {
  position: THREE.Vector3;
  large: boolean;
}

export interface CandlestickPlacement {
  position: THREE.Vector3;
  tall: boolean;
}

export const ROOM_CENTERS = {
  room1: new THREE.Vector3(0, 0, 32),
  room2: new THREE.Vector3(0, 0, 0),
  room4: new THREE.Vector3(29, 0, 34),
  room5: new THREE.Vector3(63, 0, 62),
  room6: new THREE.Vector3(84, 0, 6),
  room7: new THREE.Vector3(102, 0, -39),
};

export const PORTAL_COMPLEX_POS = new THREE.Vector3(96.5, 0, -44.5);

export class DungeonComplex {
  public readonly group = new THREE.Group();
  public readonly walkableCircles: WalkableCircle[] = [];
  public readonly walkableRects: WalkableRect[] = [];
  public readonly walkablePolys: WalkablePoly[] = [];
  public readonly corridorSegments: CorridorSegment[] = [];
  public readonly obstacles: ObstacleCircle[] = [];

  public readonly vasePlacements: VasePlacement[] = [];
  public readonly candlestickPlacements: CandlestickPlacement[] = [];
  public readonly screens: ScreenHandle[] = [];
  public readonly animatedCrystals: FloatingCrystalRef[] = [];
  public readonly spawnPlatforms: { x: number; z: number; halfSize: number; height: number }[] = [];
  public portalVortexMesh!: THREE.Mesh;
  public dustPoints!: THREE.Points;
  private spawnDustPoints!: THREE.Points;
  private spawnDustMeta: {
    cx: number;
    cz: number;
    baseAngle: number;
    radialDist: number;
    speed: number;
    phase: number;
  }[] = [];
  private spawnLightShaders: THREE.ShaderMaterial[] = [];

  private secretBeamPos = new THREE.Vector3(-9.4, 0, -9.4);
  private secretBeamGroup = new THREE.Group();
  private secretBeamActive = false;
  private secretBeamRemaining = 0;
  private secretBeamRarity: SecretRarity = 'white';
  private secretBeamShaders: THREE.ShaderMaterial[] = [];
  private secretBeamRingMat!: THREE.MeshBasicMaterial;
  private secretBeamLight!: THREE.PointLight;
  private secretBeamDustPoints!: THREE.Points;
  private secretBeamDustMeta: {
    baseAngle: number;
    radialDist: number;
    speed: number;
    phase: number;
  }[] = [];

  private room1HistoryBeamPos = new THREE.Vector3(7.6, 0, 28.5);
  private room1HistoryBeamGroup = new THREE.Group();
  private room1HistoryBeamActive = false;
  private room1HistoryBeamShaders: THREE.ShaderMaterial[] = [];
  private room1HistoryBeamLight!: THREE.PointLight;
  private room1HistoryBeamDustPoints!: THREE.Points;
  private room1HistoryBeamDustMeta: {
    baseAngle: number;
    radialDist: number;
    speed: number;
    phase: number;
  }[] = [];

  public currentZoneIdx = 0;
  private lastZoneVisibilityIdx = -1;
  private zoneGroups: THREE.Group[] = [];
  private activeBuildZone = 0;
  private batcher = new GeometryBatcher();
  private batchedMeshes: THREE.Mesh[] = [];
  private virtualLights: VirtualPointLight[] = [];
  private lightPool: THREE.PointLight[] = [];
  private lightTopDistances = new Float64Array(8);
  private lightTopIndices = new Int32Array(8);
  private portalWorldPos = new THREE.Vector3();

  private adTexHorizontal: THREE.CanvasTexture;
  private adTexVertical: THREE.CanvasTexture;
  private materials: {
    whiteMarble: THREE.MeshStandardMaterial;
    darkMarble: THREE.MeshStandardMaterial;
    floorMat: THREE.MeshStandardMaterial;
    ceilingMat: THREE.MeshStandardMaterial;
    gold: THREE.MeshStandardMaterial;
    energyBlue: THREE.MeshStandardMaterial;
    energyPurple: THREE.MeshStandardMaterial;
    magicStone: THREE.MeshStandardMaterial;
    banner: THREE.MeshStandardMaterial;
    blueCrystalCore: THREE.MeshStandardMaterial;
    purpleCrystalCore: THREE.MeshStandardMaterial;
    columnPillar: THREE.MeshStandardMaterial;
    corridorColumnPillar: THREE.MeshStandardMaterial;
    corridorFloor: THREE.MeshStandardMaterial;
    corridorWall: THREE.MeshStandardMaterial;
    rectWall: THREE.MeshStandardMaterial;
    spawnPodiumTop: THREE.MeshStandardMaterial;
  };
  private textures: ProceduralTexturePack;

  constructor(textures: ProceduralTexturePack) {
    this.textures = textures;
    this.group.name = 'StartingComplex';

    this.adTexHorizontal = createAdScreenTexture(i18n.lang.adText, false);
    this.adTexVertical = createAdScreenTexture(i18n.lang.adText, true);

    this.materials = {
      whiteMarble: new THREE.MeshStandardMaterial({
        map: textures.corridorWallTex,
        roughness: 0.3,
        metalness: 0.12,
      }),
      darkMarble: new THREE.MeshStandardMaterial({
        map: textures.darkMarble,
        roughness: 0.28,
        metalness: 0.16,
      }),
      floorMat: new THREE.MeshStandardMaterial({
        map: textures.hallFloorTex,
        roughness: 0.24,
        metalness: 0.28,
      }),
      ceilingMat: new THREE.MeshStandardMaterial({
        map: textures.darkMarble,
        color: 0x202a42,
        roughness: 0.45,
        metalness: 0.2,
        side: THREE.DoubleSide,
      }),
      gold: new THREE.MeshStandardMaterial({
        map: textures.goldTex,
        color: 0xffffff,
        roughness: 0.28,
        metalness: 0.78,
      }),
      energyBlue: new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 2.2,
        roughness: 0.15,
        metalness: 0.1,
      }),
      energyPurple: new THREE.MeshStandardMaterial({
        color: 0xa855f7,
        emissive: 0x9333ea,
        emissiveIntensity: 1.9,
        roughness: 0.18,
        metalness: 0.1,
      }),
      magicStone: new THREE.MeshStandardMaterial({
        map: textures.magicStone,
        roughness: 0.5,
        metalness: 0.15,
      }),
      banner: new THREE.MeshStandardMaterial({
        map: textures.bannerTex,
        roughness: 0.65,
        metalness: 0.1,
        side: THREE.DoubleSide,
      }),
      blueCrystalCore: new THREE.MeshStandardMaterial({
        map: textures.blueCrystalTex,
        emissiveMap: textures.blueCrystalTex,
        emissive: new THREE.Color(0x38bdf8),
        emissiveIntensity: 1.35,
        roughness: 0.12,
        metalness: 0.22,
      }),
      purpleCrystalCore: new THREE.MeshStandardMaterial({
        map: textures.purpleCrystalTex,
        emissiveMap: textures.purpleCrystalTex,
        emissive: new THREE.Color(0xa855f7),
        emissiveIntensity: 1.4,
        roughness: 0.15,
        metalness: 0.2,
      }),
      columnPillar: new THREE.MeshStandardMaterial({
        map: textures.columnTex,
        emissiveMap: textures.columnTex,
        emissive: new THREE.Color(0x2856a8),
        emissiveIntensity: 0.28,
        roughness: 0.26,
        metalness: 0.28,
      }),
      corridorColumnPillar: new THREE.MeshStandardMaterial({
        map: textures.corridorColumnTex,
        emissiveMap: textures.corridorColumnTex,
        emissive: new THREE.Color(0x2563eb),
        emissiveIntensity: 0.25,
        roughness: 0.24,
        metalness: 0.3,
      }),
      corridorFloor: new THREE.MeshStandardMaterial({
        map: textures.corridorFloorTex,
        roughness: 0.24,
        metalness: 0.24,
        side: THREE.DoubleSide,
      }),
      corridorWall: new THREE.MeshStandardMaterial({
        map: textures.corridorWallTex,
        roughness: 0.25,
        metalness: 0.24,
      }),
      rectWall: new THREE.MeshStandardMaterial({
        map: textures.rectWallTex,
        emissiveMap: textures.rectWallTex,
        emissive: new THREE.Color(0x1e3a78),
        emissiveIntensity: 0.22,
        roughness: 0.28,
        metalness: 0.22,
      }),
      spawnPodiumTop: new THREE.MeshStandardMaterial({
        map: textures.spawnPodiumTopTex,
        emissiveMap: textures.spawnPodiumTopTex,
        emissive: new THREE.Color(0x2563eb),
        emissiveIntensity: 0.36,
        roughness: 0.22,
        metalness: 0.34,
      }),
    };

    textures.bindMaterialTex(this.materials.whiteMarble, 'corridorWallTex', ['map']);
    textures.bindMaterialTex(this.materials.floorMat, 'hallFloorTex', ['map']);
    textures.bindMaterialTex(this.materials.gold, 'goldTex', ['map']);
    textures.bindMaterialTex(this.materials.blueCrystalCore, 'blueCrystalTex', ['map', 'emissiveMap']);
    textures.bindMaterialTex(this.materials.purpleCrystalCore, 'purpleCrystalTex', ['map', 'emissiveMap']);
    textures.bindMaterialTex(this.materials.columnPillar, 'columnTex', ['map', 'emissiveMap']);
    textures.bindMaterialTex(this.materials.corridorColumnPillar, 'corridorColumnTex', ['map', 'emissiveMap']);
    textures.bindMaterialTex(this.materials.corridorFloor, 'corridorFloorTex', ['map']);
    textures.bindMaterialTex(this.materials.corridorWall, 'corridorWallTex', ['map']);
    textures.bindMaterialTex(this.materials.rectWall, 'rectWallTex', ['map', 'emissiveMap']);
    textures.bindMaterialTex(this.materials.spawnPodiumTop, 'spawnPodiumTopTex', ['map', 'emissiveMap']);

    for (let z = 0; z < 11; z++) {
      const zg = new THREE.Group();
      zg.name = `DungeonZone_${z}`;
      this.zoneGroups.push(zg);
      this.group.add(zg);
    }

    for (let i = 0; i < 8; i++) {
      const light = new THREE.PointLight(0x38bdf8, 0, 34, 1.2);
      this.lightPool.push(light);
      this.group.add(light);
    }

    this.buildAllRoomsAndCorridors();
    this.batchedMeshes = this.batcher.flushInto(
      (prefix) => this.zoneGroups[Number(prefix)] ?? this.group,
      true,
    );
    this.buildDustParticles();
    this.applyZoneVisibility(0);
    this.updateLightPool(ROOM_CENTERS.room1);
  }

  private addStaticMesh(mesh: THREE.Mesh) {
    if (!this.batcher.addMesh(mesh, String(this.activeBuildZone))) {
      this.zoneGroups[this.activeBuildZone].add(mesh);
    }
  }

  private addStaticObject(obj: THREE.Object3D) {
    this.batcher.addObjectMeshes(
      obj,
      String(this.activeBuildZone),
      this.zoneGroups[this.activeBuildZone],
    );
  }

  private addVirtualLight(
    x: number,
    y: number,
    z: number,
    color: number,
    intensity: number,
    distance: number,
    decay: number,
  ) {
    this.virtualLights.push({
      pos: new THREE.Vector3(x, y, z),
      color,
      intensity,
      distance,
      decay,
      zoneIdx: this.activeBuildZone,
    });
  }

  public refreshLanguage() {
    this.adTexHorizontal.dispose();
    this.adTexVertical.dispose();
    this.adTexHorizontal = createAdScreenTexture(i18n.lang.adText, false);
    this.adTexVertical = createAdScreenTexture(i18n.lang.adText, true);
    for (const s of this.screens) {
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.map = s.vertical ? this.adTexVertical : this.adTexHorizontal;
      mat.needsUpdate = true;
    }
  }

  private buildAllRoomsAndCorridors() {
    const H_CORR = 6.2;
    const CORR_HALF_W = 2.6;

    // ---------------------------------------------------------
    // 1. ROOM 1: Spawn Chamber (Circle at (0, 32), R = 11)
    // Doorway to Corridor 1->2 at North (-PI/2)
    // ---------------------------------------------------------
    this.activeBuildZone = 0;
    const r1: WalkableCircle = { kind: 'circle', id: 'room1', cx: 0, cz: 32, radius: 11, ceilingHeight: 10.5 };
    this.walkableCircles.push(r1);
    const r1DoorAngles = this.buildCircularRoom(r1, [-Math.PI / 2], CORR_HALF_W);
    this.buildRoom1Features(r1);
    this.addFourScreensToCircle(r1, [-Math.PI / 2]);
    this.addFourCandlesticksInHall(r1.cx, r1.cz, 7.5, false);

    // ---------------------------------------------------------
    // CORRIDOR 1->2: Straight North from Room 1 North edge to Room 2 South wall
    // ---------------------------------------------------------
    this.activeBuildZone = 1;
    const r1NorthZ = r1.cz - Math.sqrt(r1.radius * r1.radius - CORR_HALF_W * CORR_HALF_W);
    this.buildStraightCorridor(
      [new THREE.Vector2(0, r1NorthZ), new THREE.Vector2(0, 12.5)],
      CORR_HALF_W,
      H_CORR,
      true,
    );

    // ---------------------------------------------------------
    // 2. ROOM 2: Language Selection (25m x 25m Square at (0, 0))
    // Doors: South (z = 12.5, x in [-2.6, 2.6]), East (x = 12.5, z in [-2.6, 2.6])
    // ---------------------------------------------------------
    this.activeBuildZone = 2;
    const r2: WalkableRect = { kind: 'rect', id: 'room2', cx: 0, cz: 0, halfW: 12.5, halfD: 12.5, ceilingHeight: 11.5 };
    this.walkableRects.push(r2);
    this.buildRectRoom(r2, {
      south: [{ center: 0, halfW: CORR_HALF_W }],
      east: [{ center: 0, halfW: CORR_HALF_W }],
    });
    this.buildChandelier(r2.cx, r2.ceilingHeight - 1.4, r2.cz, 0x38bdf8, 42);
    this.addFourScreensToRect(r2);
    this.addFourCandlesticksInHall(r2.cx, r2.cz, 9.2, false);
    this.buildRoom2SecretBeam(r2);

    // ---------------------------------------------------------
    // 3. CORRIDOR 3: S-Curved Turning Corridor (Room 2 East -> Room 4 North)
    // ---------------------------------------------------------
    this.activeBuildZone = 3;
    const r4: WalkableCircle = { kind: 'circle', id: 'room4', cx: 29, cz: 34, radius: 13.5, ceilingHeight: 12.0 };
    const r4NorthZ = r4.cz - Math.sqrt(r4.radius * r4.radius - CORR_HALF_W * CORR_HALF_W);

    const corr3Points = this.sampleCubicBezier(
      new THREE.Vector2(12.5, 0),
      new THREE.Vector2(24.5, 0),
      new THREE.Vector2(29, 8.5),
      new THREE.Vector2(29, r4NorthZ),
      20,
    );
    this.buildSplineCorridor(corr3Points, CORR_HALF_W, H_CORR, true);

    // ---------------------------------------------------------
    // 4. ROOM 4: Mirror Workshop / Customization (Circle at (29, 34), R = 13.5)
    // Doors: North (-PI/2), South (+PI/2)
    // ---------------------------------------------------------
    this.activeBuildZone = 4;
    this.walkableCircles.push(r4);
    this.buildCircularRoom(r4, [-Math.PI / 2, Math.PI / 2], CORR_HALF_W);
    this.buildChandelier(r4.cx, r4.ceilingHeight - 1.5, r4.cz, 0x60a5fa, 48);
    this.addRoom4AlternatingBillboards(r4);
    this.addFourCandlesticksInHall(r4.cx, r4.cz, 8.4, false);

    // ---------------------------------------------------------
    // CORRIDOR 4->5: L-Shaped Corridor (Room 4 South -> Room 5 West)
    // ---------------------------------------------------------
    this.activeBuildZone = 5;
    const r4SouthZ = r4.cz + Math.sqrt(r4.radius * r4.radius - CORR_HALF_W * CORR_HALF_W);
    const r5: WalkableRect = { kind: 'rect', id: 'room5', cx: 63, cz: 62, halfW: 14, halfD: 14, ceilingHeight: 12.5 };
    this.buildRoundedLCorridor(
      new THREE.Vector2(29, r4SouthZ),
      new THREE.Vector2(29, 62),
      new THREE.Vector2(49, 62),
      CORR_HALF_W,
      H_CORR,
    );

    // ---------------------------------------------------------
    // 5. ROOM 5: Forge of the First Core (28m x 28m Square at (63, 62))
    // Doors: West (x = 49, z = 62), North (z = 48, x = 63)
    // ---------------------------------------------------------
    this.activeBuildZone = 6;
    this.walkableRects.push(r5);
    this.buildRectRoom(r5, {
      west: [{ center: 62, halfW: CORR_HALF_W }],
      north: [{ center: 63, halfW: CORR_HALF_W }],
    });
    this.buildChandelier(r5.cx, r5.ceilingHeight - 1.5, r5.cz, 0x38bdf8, 52);
    this.buildRoom5ForgeCore(r5);
    this.addFourScreensToRect(r5);
    this.addFourCandlesticksInHall(r5.cx, r5.cz, 10.6, true); // Include tall candlesticks!

    // ---------------------------------------------------------
    // 6. ROOM 6: Trial Courtyard / Battle Hall (Irregular Polygon matching 77688868888.png)
    // ---------------------------------------------------------
    const r6Poly: [number, number][] = [
      [48, -10],
      [48, 22],
      [80, 22],
      [108, 30],
      [122, 4],
      [102, -18],
      [82, -10],
    ];
    const r6: WalkablePoly = { kind: 'poly', id: 'room6', points: r6Poly, ceilingHeight: 13.5 };
    this.walkablePolys.push(r6);

    // Corridor 5->6: S-curved from (63, 48) going North to (73, 22)
    this.activeBuildZone = 7;
    const corr56Points = this.sampleCubicBezier(
      new THREE.Vector2(63, 48),
      new THREE.Vector2(63, 35),
      new THREE.Vector2(73, 35),
      new THREE.Vector2(73, 22),
      18,
    );
    this.buildSplineCorridor(corr56Points, CORR_HALF_W, H_CORR, true);

    this.activeBuildZone = 8;
    this.buildPolyRoom(r6, [
      { edgeIndex: 1, centerPos: new THREE.Vector2(73, 22), halfWidth: CORR_HALF_W },
      { edgeIndex: 4, centerPos: new THREE.Vector2(112, -7), halfWidth: CORR_HALF_W },
    ]);
    this.buildChandelier(64, r6.ceilingHeight - 1.6, 6, 0x38bdf8, 55);
    this.buildChandelier(100, r6.ceilingHeight - 1.6, 6, 0x60a5fa, 55);
    this.buildRoom6Decor();
    this.addFourScreensToPolyRoom6();
    this.addFourCandlesticksInHall(88, 6, 12.5, true); // Tall candlesticks available for slime combat!

    // ---------------------------------------------------------
    // CORRIDOR 6->7 & ROOM 7: Portal Gate
    // ---------------------------------------------------------
    this.activeBuildZone = 9;
    const edgeVec = new THREE.Vector2(102 - 122, -18 - 4);
    const outNormal = new THREE.Vector2(-edgeVec.y, edgeVec.x).normalize();
    const door6Start = new THREE.Vector2(112, -7);
    const corner67 = door6Start.clone().addScaledVector(outNormal, 14);
    const nwDir = new THREE.Vector2(outNormal.y, -outNormal.x).normalize();
    const r7Radius = 12.5;
    const r7Dist = 14 + Math.sqrt(r7Radius * r7Radius - CORR_HALF_W * CORR_HALF_W);
    const r7Center = corner67.clone().addScaledVector(nwDir, r7Dist);
    const r7DoorWorld = corner67.clone().addScaledVector(nwDir, 14);

    this.buildRoundedLCorridor(
      door6Start,
      corner67,
      r7DoorWorld,
      CORR_HALF_W,
      H_CORR,
    );

    this.activeBuildZone = 10;
    const r7: WalkableCircle = {
      kind: 'circle',
      id: 'room7',
      cx: r7Center.x,
      cz: r7Center.y,
      radius: r7Radius,
      ceilingHeight: 12.5,
    };
    this.walkableCircles.push(r7);
    const r7EntryAngle = Math.atan2(r7DoorWorld.y - r7.cz, r7DoorWorld.x - r7.cx);
    this.buildCircularRoom(r7, [r7EntryAngle], CORR_HALF_W);
    this.buildChandelier(r7.cx, r7.ceilingHeight - 1.5, r7.cz, 0x38bdf8, 52);
    this.buildRoom7Portal(r7, r7EntryAngle + Math.PI);
    this.addFourScreensToCircle(r7, [r7EntryAngle, r7EntryAngle + Math.PI]);
    this.addFourCandlesticksInHall(r7.cx, r7.cz, 8.5, false);

    // Silence unused var warning
    void r1DoorAngles;
  }

  // =========================================================================
  // CIRCULAR ROOM BUILDER (Exact vertex-matched doorway arcs = ZERO gaps)
  // =========================================================================
  private buildCircularRoom(
    room: WalkableCircle,
    doorAngles: number[],
    doorHalfW: number,
  ): number[] {
    const { cx, cz, radius, ceilingHeight } = room;
    const halfAngle = Math.asin(Math.min(0.95, doorHalfW / radius));

    // Floor & ceiling discs
    const floorGeo = new THREE.CircleGeometry(radius + 0.5, 48);
    floorGeo.rotateX(-Math.PI / 2);
    this.applyFloorTileUVs(floorGeo, cx, cz, 3.0);
    const floor = new THREE.Mesh(floorGeo, this.materials.floorMat);
    floor.position.set(cx, 0, cz);
    floor.receiveShadow = true;
    this.addStaticMesh(floor);

    // Glowing concentric floor inlay rings
    for (const ringR of [radius * 0.42, radius * 0.72]) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(ringR - 0.1, ringR + 0.1, 48),
        this.materials.energyBlue,
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(cx, 0.015, cz);
      this.addStaticMesh(ring);
    }

    const ceiling = new THREE.Mesh(
      new THREE.CircleGeometry(radius + 0.6, 48),
      this.materials.ceilingMat,
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(cx, ceilingHeight, cz);
    this.addStaticMesh(ceiling);

    // Ceiling dome ring ribs
    const domeRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.68, 0.22, 10, 48),
      this.materials.gold,
    );
    domeRing.rotation.x = Math.PI / 2;
    domeRing.position.set(cx, ceilingHeight - 0.1, cz);
    this.addStaticMesh(domeRing);

    // Sort doorway intervals [start, end] in [0, 2*PI)
    const normalized = doorAngles
      .map((a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2))
      .sort((a, b) => a - b);

    // Build wall arcs between doorways
    const intervals: [number, number][] = [];
    if (normalized.length === 0) {
      intervals.push([0, Math.PI * 2]);
    } else {
      for (let i = 0; i < normalized.length; i++) {
        const curEnd = normalized[i] + halfAngle;
        const nextStart =
          i + 1 < normalized.length
            ? normalized[i + 1] - halfAngle
            : normalized[0] + Math.PI * 2 - halfAngle;
        if (nextStart > curEnd + 0.01) {
          intervals.push([curEnd, nextStart]);
        }
      }
    }

    for (const [startA, endA] of intervals) {
      const span = endA - startA;
      const steps = Math.max(8, Math.ceil((span * radius) / 2.2));
      for (let i = 0; i < steps; i++) {
        const a0 = startA + (span * i) / steps;
        const a1 = startA + (span * (i + 1)) / steps;
        const x0 = cx + Math.cos(a0) * radius;
        const z0 = cz + Math.sin(a0) * radius;
        const x1 = cx + Math.cos(a1) * radius;
        const z1 = cz + Math.sin(a1) * radius;
        this.buildWallSegment(
          x0,
          z0,
          x1,
          z1,
          ceilingHeight,
          i % 2 === 0,
          undefined,
          i % 2 === 0 ? 3.0 : 1.5,
        );
      }

      // Place ornate columns & banners along larger wall arcs
      const numCols = Math.max(2, Math.floor((span * radius) / 6.5));
      for (let c = 1; c < numCols; c++) {
        const ca = startA + (span * c) / numCols;
        const px = cx + Math.cos(ca) * (radius - 0.55);
        const pz = cz + Math.sin(ca) * (radius - 0.55);
        this.buildOrnateColumn(px, pz, ceilingHeight, c % 2 === 0);
        if (c % 2 === 1) {
          const bx = cx + Math.cos(ca) * (radius - 0.2);
          const bz = cz + Math.sin(ca) * (radius - 0.2);
          this.buildWallBanner(bx, 5.8, bz, -ca - Math.PI / 2);
        }
      }
    }

    // Build doorway arches & upper spandrel walls above every doorway so there are zero holes above corridor height!
    for (const a of normalized) {
      const xL = cx + Math.cos(a - halfAngle) * radius;
      const zL = cz + Math.sin(a - halfAngle) * radius;
      const xR = cx + Math.cos(a + halfAngle) * radius;
      const zR = cz + Math.sin(a + halfAngle) * radius;
      this.buildDoorwayFrame(xL, zL, xR, zR, 6.2, ceilingHeight);
    }

    return normalized;
  }

  // =========================================================================
  // RECTANGULAR ROOM BUILDER
  // =========================================================================
  private buildRectRoom(
    room: WalkableRect,
    doors: {
      north?: { center: number; halfW: number }[];
      south?: { center: number; halfW: number }[];
      east?: { center: number; halfW: number }[];
      west?: { center: number; halfW: number }[];
    },
  ) {
    const { cx, cz, halfW, halfD, ceilingHeight } = room;
    const minX = cx - halfW;
    const maxX = cx + halfW;
    const minZ = cz - halfD;
    const maxZ = cz + halfD;

    const floorGeo = new THREE.PlaneGeometry(halfW * 2 + 0.6, halfD * 2 + 0.6);
    floorGeo.rotateX(-Math.PI / 2);
    this.applyFloorTileUVs(floorGeo, cx, cz, 3.0);
    const floor = new THREE.Mesh(floorGeo, this.materials.floorMat);
    floor.position.set(cx, 0, cz);
    floor.receiveShadow = true;
    this.addStaticMesh(floor);

    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(halfW * 2 + 0.8, halfD * 2 + 0.8),
      this.materials.ceilingMat,
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(cx, ceilingHeight, cz);
    this.addStaticMesh(ceiling);

    // North wall (z = minZ, x from minX to maxX)
    this.buildSegmentedLineWall(minX, minZ, maxX, minZ, ceilingHeight, doors.north ?? [], 'x');
    // South wall (z = maxZ, x from maxX to minX)
    this.buildSegmentedLineWall(maxX, maxZ, minX, maxZ, ceilingHeight, doors.south ?? [], 'x');
    // East wall (x = maxX, z from minZ to maxZ)
    this.buildSegmentedLineWall(maxX, minZ, maxX, maxZ, ceilingHeight, doors.east ?? [], 'z');
    // West wall (x = minX, z from maxZ to minZ)
    this.buildSegmentedLineWall(minX, maxZ, minX, minZ, ceilingHeight, doors.west ?? [], 'z');

    // Corner ornate columns
    const corners: [number, number][] = [
      [minX + 0.7, minZ + 0.7],
      [maxX - 0.7, minZ + 0.7],
      [maxX - 0.7, maxZ - 0.7],
      [minX + 0.7, maxZ - 0.7],
    ];
    corners.forEach(([px, pz], idx) => {
      this.buildOrnateColumn(px, pz, ceilingHeight, idx % 2 === 0);
    });
  }

  private buildSegmentedLineWall(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    height: number,
    doors: { center: number; halfW: number }[],
    axis: 'x' | 'z',
  ) {
    const startVal = axis === 'x' ? x0 : z0;
    const endVal = axis === 'x' ? x1 : z1;
    const dir = Math.sign(endVal - startVal) || 1;
    const sorted = [...doors].sort((a, b) => (a.center - b.center) * dir);

    let cursor = startVal;
    for (const d of sorted) {
      const doorStart = d.center - d.halfW * dir;
      const doorEnd = d.center + d.halfW * dir;
      if ((doorStart - cursor) * dir > 0.05) {
        const ax = axis === 'x' ? cursor : x0;
        const az = axis === 'z' ? cursor : z0;
        const bx = axis === 'x' ? doorStart : x0;
        const bz = axis === 'z' ? doorStart : z0;
        this.buildStraightWallSpan(ax, az, bx, bz, height, true);
      }
      const dx0 = axis === 'x' ? doorStart : x0;
      const dz0 = axis === 'z' ? doorStart : z0;
      const dx1 = axis === 'x' ? doorEnd : x0;
      const dz1 = axis === 'z' ? doorEnd : z0;
      this.buildDoorwayFrame(dx0, dz0, dx1, dz1, 6.2, height);
      cursor = doorEnd;
    }

    if ((endVal - cursor) * dir > 0.05) {
      const ax = axis === 'x' ? cursor : x0;
      const az = axis === 'z' ? cursor : z0;
      this.buildStraightWallSpan(ax, az, x1, z1, height, true);
    }
  }

  // =========================================================================
  // POLYGONAL ROOM BUILDER (Room 6)
  // =========================================================================
  private buildPolyRoom(
    room: WalkablePoly,
    doors: { edgeIndex: number; centerPos: THREE.Vector2; halfWidth: number }[],
  ) {
    const pts = room.points;
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], -pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i][0], -pts[i][1]);
    }
    shape.closePath();

    const floorGeo = new THREE.ShapeGeometry(shape);
    floorGeo.rotateX(-Math.PI / 2);
    const ceilGeo = floorGeo.clone();
    this.applyFloorTileUVs(floorGeo, 0, 0, 3.0);
    const floor = new THREE.Mesh(floorGeo, this.materials.floorMat);
    floor.receiveShadow = true;
    this.addStaticMesh(floor);

    const ceiling = new THREE.Mesh(ceilGeo, this.materials.ceilingMat);
    ceiling.position.y = room.ceilingHeight;
    this.addStaticMesh(ceiling);

    for (let i = 0; i < pts.length; i++) {
      const a = new THREE.Vector2(pts[i][0], pts[i][1]);
      const b = new THREE.Vector2(pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1]);
      const edgeDoors = doors.filter((d) => d.edgeIndex === i);

      if (edgeDoors.length === 0) {
        this.buildStraightWallSpan(a.x, a.y, b.x, b.y, room.ceilingHeight);
      } else {
        const d = edgeDoors[0];
        const edgeDir = b.clone().sub(a).normalize();
        const jambA = d.centerPos.clone().addScaledVector(edgeDir, -d.halfWidth);
        const jambB = d.centerPos.clone().addScaledVector(edgeDir, d.halfWidth);
        this.buildStraightWallSpan(a.x, a.y, jambA.x, jambA.y, room.ceilingHeight);
        this.buildDoorwayFrame(jambA.x, jambA.y, jambB.x, jambB.y, 6.2, room.ceilingHeight);
        this.buildStraightWallSpan(jambB.x, jambB.y, b.x, b.y, room.ceilingHeight);
      }

      // Corner column
      const prev = new THREE.Vector2(
        pts[(i - 1 + pts.length) % pts.length][0],
        pts[(i - 1 + pts.length) % pts.length][1],
      );
      const inward = prev
        .sub(a)
        .normalize()
        .add(b.clone().sub(a).normalize())
        .normalize();
      this.buildOrnateColumn(a.x + inward.x * 0.9, a.y + inward.y * 0.9, room.ceilingHeight, i % 2 === 0);
    }
  }

  // =========================================================================
  // SEAMLESS CURVED & STRAIGHT CORRIDOR BUILDERS + VASES
  // =========================================================================
  private sampleCubicBezier(
    p0: THREE.Vector2,
    p1: THREE.Vector2,
    p2: THREE.Vector2,
    p3: THREE.Vector2,
    segments: number,
  ): THREE.Vector2[] {
    const curve = new THREE.CubicBezierCurve(p0, p1, p2, p3);
    return curve.getPoints(segments);
  }

  private buildStraightCorridor(
    pts: THREE.Vector2[],
    halfW: number,
    height: number,
    placeVases: boolean,
  ) {
    this.buildSplineCorridor(pts, halfW, height, placeVases);
  }

  private buildRoundedLCorridor(
    start: THREE.Vector2,
    corner: THREE.Vector2,
    end: THREE.Vector2,
    halfW: number,
    height: number,
  ) {
    const dirIn = corner.clone().sub(start);
    const lenIn = dirIn.length();
    dirIn.normalize();
    const dirOut = end.clone().sub(corner);
    const lenOut = dirOut.length();
    dirOut.normalize();

    const fillet = Math.min(4.2, lenIn * 0.45, lenOut * 0.45);
    const pA = corner.clone().addScaledVector(dirIn, -fillet);
    const pB = corner.clone().addScaledVector(dirOut, fillet);
    const arcPts = new THREE.QuadraticBezierCurve(pA, corner, pB).getPoints(10);

    const fullPts = [start, ...arcPts, end];
    this.buildSplineCorridor(fullPts, halfW, height, true);
  }

  private buildSplineCorridor(
    pts: THREE.Vector2[],
    halfW: number,
    height: number,
    placeVases: boolean,
  ) {
    const leftPts: THREE.Vector2[] = [];
    const rightPts: THREE.Vector2[] = [];

    for (let i = 0; i < pts.length; i++) {
      let tangent: THREE.Vector2;
      if (i === 0) {
        tangent = pts[1].clone().sub(pts[0]).normalize();
      } else if (i === pts.length - 1) {
        tangent = pts[i].clone().sub(pts[i - 1]).normalize();
      } else {
        tangent = pts[i + 1].clone().sub(pts[i - 1]).normalize();
      }
      // Left normal (-tz, tx) in 2D (x, z)
      const normal = new THREE.Vector2(-tangent.y, tangent.x);
      leftPts.push(pts[i].clone().addScaledVector(normal, halfW));
      rightPts.push(pts[i].clone().addScaledVector(normal, -halfW));
    }

    let leftDist = 0;
    let rightDist = 0;

    for (let i = 0; i < pts.length - 1; i++) {
      this.corridorSegments.push({
        ax: pts[i].x,
        az: pts[i].y,
        bx: pts[i + 1].x,
        bz: pts[i + 1].y,
        halfWidth: halfW,
      });

      // Floor quad (+Y upward normal, seamless world-space UV tiling)
      this.buildQuad(
        new THREE.Vector3(rightPts[i].x, 0.006, rightPts[i].y),
        new THREE.Vector3(leftPts[i].x, 0.006, leftPts[i].y),
        new THREE.Vector3(leftPts[i + 1].x, 0.006, leftPts[i + 1].y),
        new THREE.Vector3(rightPts[i + 1].x, 0.006, rightPts[i + 1].y),
        this.materials.corridorFloor,
        0.22,
      );

      // Ceiling quad (-Y downward normal into corridor)
      this.buildQuad(
        new THREE.Vector3(leftPts[i].x, height, leftPts[i].y),
        new THREE.Vector3(rightPts[i].x, height, rightPts[i].y),
        new THREE.Vector3(rightPts[i + 1].x, height, rightPts[i + 1].y),
        new THREE.Vector3(leftPts[i + 1].x, height, leftPts[i + 1].y),
        this.materials.ceilingMat,
        0.25,
      );

      // Left & right corridor walls — all textured uniformly with corridorWall
      const segLenL = leftPts[i].distanceTo(leftPts[i + 1]);
      const segLenR = rightPts[i].distanceTo(rightPts[i + 1]);
      this.buildWallSegment(
        leftPts[i].x,
        leftPts[i].y,
        leftPts[i + 1].x,
        leftPts[i + 1].y,
        height,
        false,
        this.materials.corridorWall,
        height / 2,
        leftDist,
      );
      this.buildWallSegment(
        rightPts[i].x,
        rightPts[i].y,
        rightPts[i + 1].x,
        rightPts[i + 1].y,
        height,
        false,
        this.materials.corridorWall,
        height / 2,
        rightDist,
      );
      leftDist += segLenL;
      rightDist += segLenR;

      // Arch rib & bright light every ~3 segments
      if (i % 3 === 1) {
        const mid = pts[i].clone().lerp(pts[i + 1], 0.5);
        const dir = pts[i + 1].clone().sub(pts[i]).normalize();
        const yaw = Math.atan2(dir.x, dir.y);
        this.buildCorridorArchRib(mid.x, mid.y, yaw, halfW, height);
      }
    }

    // Add pooled corridor lights along the curve so VR visibility stays bright at minimal shader cost
    const lightStep = Math.max(1, Math.floor(pts.length / 3));
    for (let i = 1; i < pts.length - 1; i += lightStep) {
      const p = pts[i];
      this.addVirtualLight(p.x, height - 0.9, p.y, 0x7dd3fc, 22, 18, 1.4);
    }

    // Place 4 Vases in this corridor: 2 flanking the entrance, 2 flanking the exit!
    if (placeVases && pts.length >= 2) {
      const startIdx = Math.min(1, pts.length - 1);
      const endIdx = Math.max(0, pts.length - 2);
      const inset = halfW - 0.72;

      const addFlank = (idx: number, largeLeft: boolean) => {
        const t =
          idx === 0
            ? pts[1].clone().sub(pts[0]).normalize()
            : pts[idx].clone().sub(pts[idx - 1]).normalize();
        const n = new THREE.Vector2(-t.y, t.x);
        const pL = pts[idx].clone().addScaledVector(n, inset);
        const pR = pts[idx].clone().addScaledVector(n, -inset);
        this.vasePlacements.push({ position: new THREE.Vector3(pL.x, 0, pL.y), large: largeLeft });
        this.vasePlacements.push({ position: new THREE.Vector3(pR.x, 0, pR.y), large: !largeLeft });
      };
      addFlank(startIdx, true);
      addFlank(endIdx, false);
    }
  }

  // =========================================================================
  // WALL, ARCH, COLUMN & PROP GEOMETRY HELPERS
  // =========================================================================
  private applyFloorTileUVs(
    geo: THREE.BufferGeometry,
    offsetX = 0,
    offsetZ = 0,
    tileSize = 3.0,
  ) {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const wx = offsetX + pos.getX(i);
      const wz = offsetZ + pos.getZ(i);
      uv.setXY(i, wx / tileSize, wz / tileSize);
    }
    uv.needsUpdate = true;
  }

  private createTiledBoxGeometry(
    w: number,
    h: number,
    d: number,
    tileMeters = 1.5,
    uOffset = 0,
  ): THREE.BoxGeometry {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = norm.getZ(i);
      let uScale: number;
      let vScale: number;
      let uVal = uv.getX(i);
      if (nx > 0.5) {
        uScale = d / tileMeters;
        vScale = h / tileMeters;
        uVal *= uScale;
      } else if (ny > 0.5) {
        uScale = w / tileMeters;
        vScale = d / tileMeters;
        uVal *= uScale;
      } else {
        uScale = w / tileMeters;
        vScale = h / tileMeters;
        if (nz >= 0) {
          uVal = uVal * uScale + uOffset / tileMeters;
        } else {
          uVal = (uVal - 1) * uScale - uOffset / tileMeters;
        }
      }
      uv.setXY(i, uVal, uv.getY(i) * vScale);
    }
    uv.needsUpdate = true;
    return geo;
  }

  /**
   * Builds ONE single continuous wall box, ONE bottom plinth box, and ONE top cornice box
   * along any straight wall span, with 1.5m x 1.5m x 1.5m UV tiling.
   */
  private buildStraightWallSpan(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    height: number,
    useRectWallTex = false,
  ) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.02) return;

    const wallThick = 0.45;
    const yaw = -Math.atan2(dz, dx);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;

    // Rectangular halls use the full-height big square texture (tileMeters = height)
    const wallTileMeters = useRectWallTex ? height : 3.0;
    const wallMat = useRectWallTex ? this.materials.rectWall : this.materials.whiteMarble;

    const wall = new THREE.Mesh(
      this.createTiledBoxGeometry(len + 0.08, height, wallThick, wallTileMeters),
      wallMat,
    );
    wall.position.set(mx, height / 2, mz);
    wall.rotation.y = yaw;
    wall.receiveShadow = true;
    this.addStaticMesh(wall);

    const plinth = new THREE.Mesh(
      this.createTiledBoxGeometry(len + 0.1, 0.42, wallThick + 0.16, 1.5),
      this.materials.gold,
    );
    plinth.position.set(mx, 0.21, mz);
    plinth.rotation.y = yaw;
    this.addStaticMesh(plinth);

    const cornice = new THREE.Mesh(
      this.createTiledBoxGeometry(len + 0.1, 0.36, wallThick + 0.18, 1.5),
      this.materials.gold,
    );
    cornice.position.set(mx, height - 0.18, mz);
    cornice.rotation.y = yaw;
    this.addStaticMesh(cornice);

    // Optional spaced thin glowing vertical accents on non-textured polygonal walls
    if (!useRectWallTex) {
      const stripCount = Math.floor(len / 5.5);
      if (stripCount > 0) {
        const stripGeo = new THREE.BoxGeometry(0.1, height - 1.2, wallThick + 0.08);
        for (let i = 1; i <= stripCount; i++) {
          const t = i / (stripCount + 1);
          const strip = new THREE.Mesh(stripGeo, this.materials.energyBlue);
          strip.position.set(THREE.MathUtils.lerp(x0, x1, t), height / 2, THREE.MathUtils.lerp(z0, z1, t));
          strip.rotation.y = yaw;
          this.addStaticMesh(strip);
        }
      }
    }
  }

  private buildWallSegment(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    height: number,
    accentLightStrip: boolean,
    materialOverride?: THREE.MeshStandardMaterial,
    tileMeters = 1.5,
    uOffset = 0,
  ) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.02) return;

    const wallThick = 0.45;
    const wallMat = materialOverride ?? (accentLightStrip ? this.materials.whiteMarble : this.materials.darkMarble);
    const wall = new THREE.Mesh(
      this.createTiledBoxGeometry(len + 0.08, height, wallThick, tileMeters, uOffset),
      wallMat,
    );
    wall.position.set((x0 + x1) / 2, height / 2, (z0 + z1) / 2);
    wall.rotation.y = -Math.atan2(dz, dx);
    wall.receiveShadow = true;
    this.addStaticMesh(wall);

    // Base gold/dark-marble plinth + top cornice with 1.5m x 1.5m x 1.5m UV tiling
    const plinth = new THREE.Mesh(
      this.createTiledBoxGeometry(len + 0.1, 0.42, wallThick + 0.16, 1.5),
      this.materials.gold,
    );
    plinth.position.set(wall.position.x, 0.21, wall.position.z);
    plinth.rotation.y = wall.rotation.y;
    this.addStaticMesh(plinth);

    const cornice = new THREE.Mesh(
      this.createTiledBoxGeometry(len + 0.1, 0.36, wallThick + 0.18, 1.5),
      this.materials.gold,
    );
    cornice.position.set(wall.position.x, height - 0.18, wall.position.z);
    cornice.rotation.y = wall.rotation.y;
    this.addStaticMesh(cornice);

    if (accentLightStrip && len > 1.0) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, height - 1.2, wallThick + 0.08),
        this.materials.energyBlue,
      );
      strip.position.set(wall.position.x, height / 2, wall.position.z);
      strip.rotation.y = wall.rotation.y;
      this.addStaticMesh(strip);
    }
  }

  private buildDoorwayFrame(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    doorHeight: number,
    wallHeight: number,
  ) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const width = Math.hypot(dx, dz);
    const angle = -Math.atan2(dz, dx);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;

    // Upper spandrel wall above the doorway so there is ZERO hole above corridor ceiling
    const spandrelH = Math.max(0.4, wallHeight - doorHeight);
    const spandrel = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.4, spandrelH, 0.55),
      this.materials.whiteMarble,
    );
    spandrel.position.set(mx, doorHeight + spandrelH / 2, mz);
    spandrel.rotation.y = angle;
    this.addStaticMesh(spandrel);

    // Ornate doorway pilasters + glowing blue arch lintel
    const frameGroup = new THREE.Group();
    frameGroup.position.set(mx, 0, mz);
    frameGroup.rotation.y = angle;

    const jambL = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, doorHeight, 0.72),
      this.materials.whiteMarble,
    );
    jambL.position.set(-width / 2, doorHeight / 2, 0);
    const jambR = jambL.clone();
    jambR.position.x = width / 2;

    const stripL = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, doorHeight - 0.3, 0.76),
      this.materials.energyBlue,
    );
    stripL.position.set(-width / 2 + 0.15, doorHeight / 2, 0);
    const stripR = stripL.clone();
    stripR.position.x = width / 2 - 0.15;

    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.7, 0.55, 0.78),
      this.materials.gold,
    );
    lintel.position.set(0, doorHeight - 0.1, 0);

    const keystone = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32, 0),
      this.materials.energyBlue,
    );
    keystone.scale.set(0.7, 1.35, 0.5);
    keystone.position.set(0, doorHeight - 0.05, 0);

    frameGroup.add(jambL, jambR, stripL, stripR, lintel, keystone);
    this.addStaticObject(frameGroup);
  }

  private buildCorridorArchRib(x: number, z: number, yaw: number, halfW: number, height: number) {
    const rib = new THREE.Group();
    rib.position.set(x, 0, z);
    rib.rotation.y = yaw;

    // +5 cm wider corridor edge columns (0.408 -> 0.458, 0.456 -> 0.506), same height (height - 1.4)
    const pillarW = 0.34 * 1.2 + 0.05;
    const pillarH = height - 1.4;
    const pillarD = 0.38 * 1.2 + 0.05;
    const pillarGeo = this.createTriplanarBoxGeometry(pillarW, pillarH, pillarD, 1.5);

    const pillarL = new THREE.Mesh(pillarGeo, this.materials.corridorColumnPillar);
    pillarL.position.set(-halfW + 0.14, pillarH / 2, 0);
    const pillarR = pillarL.clone();
    pillarR.position.x = halfW - 0.14;

    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(halfW - 0.14, 0.18, 8, 20, Math.PI),
      this.materials.gold,
    );
    arch.position.set(0, height - 1.8, 0);

    const glowArch = new THREE.Mesh(
      new THREE.TorusGeometry(halfW - 0.25, 0.05, 6, 20, Math.PI),
      this.materials.energyBlue,
    );
    glowArch.position.set(0, height - 1.8, 0);

    rib.add(pillarL, pillarR, arch, glowArch);
    this.addStaticObject(rib);
  }

  private createTriplanarBoxGeometry(
    w: number,
    h: number,
    d: number,
    tileSize: number,
  ): THREE.BoxGeometry {
    const geo = new THREE.BoxGeometry(w, h, d);
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      if (nx > 0.5) {
        uv.setXY(i, 0.5 + z / tileSize, (y + h * 0.5) / tileSize);
      } else if (ny > 0.5) {
        uv.setXY(i, 0.5 + x / tileSize, 0.5 + z / tileSize);
      } else {
        uv.setXY(i, 0.5 + x / tileSize, (y + h * 0.5) / tileSize);
      }
    }
    uv.needsUpdate = true;
    return geo;
  }

  private buildOrnateColumn(x: number, z: number, height: number, hasEnergyCore: boolean) {
    const col = new THREE.Group();
    col.position.set(x, 0, z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.65, 12), this.materials.darkMarble);
    base.position.y = 0.325;
    const baseGold = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.14, 12), this.materials.gold);
    baseGold.position.y = 0.68;

    const shaftH = height - 1.6;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.36, shaftH, 16),
      this.materials.columnPillar,
    );
    shaft.position.y = 0.72 + shaftH / 2;

    const capital = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.36, 0.7, 12), this.materials.gold);
    capital.position.y = height - 0.55;

    col.add(base, baseGold, shaft, capital);

    if (hasEnergyCore) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.04, 8, 24), this.materials.energyBlue);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = height * 0.5;
      col.add(ring);

      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, shaftH * 0.85, 8), this.materials.energyBlue);
      core.position.set(0, 0.72 + shaftH / 2, 0);
      col.add(core);
    }

    this.addStaticObject(col);
  }

  private buildWallBanner(x: number, y: number, z: number, rotY: number) {
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.7), this.materials.banner);
    banner.position.set(x, y, z);
    banner.rotation.y = rotY;
    this.addStaticMesh(banner);
  }

  private buildChandelier(x: number, y: number, z: number, colorHex: number, lightIntensity: number) {
    const ch = new THREE.Group();
    ch.position.set(x, y, z);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.08, 10, 36), this.materials.gold);
    outerRing.rotation.x = Math.PI / 2;
    const glowRing1 = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.055, 8, 36), this.materials.energyBlue);
    glowRing1.rotation.x = Math.PI / 2;
    const glowRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.045, 8, 28), this.materials.energyBlue);
    glowRing2.rotation.x = Math.PI / 2;
    glowRing2.position.y = -0.35;

    const crystal = this.createElongatedCrystalMesh(0.42, 1.35, this.materials.blueCrystalCore);
    crystal.position.y = -0.85;

    ch.add(outerRing, glowRing1, glowRing2, crystal);
    this.zoneGroups[this.activeBuildZone].add(ch);
    this.addVirtualLight(x, y - 1.2, z, colorHex, lightIntensity, 34, 1.15);
    this.animatedCrystals.push({
      group: ch,
      baseY: y,
      phase: Math.random() * 6.28,
      zoneIdx: this.activeBuildZone,
    });
  }

  // =========================================================================
  // ELONGATED FACETED CRYSTAL GEOMETRY (matching 445.jpg!)
  // =========================================================================
  public createElongatedCrystalMesh(
    radius: number,
    height: number,
    material: THREE.Material,
  ): THREE.Mesh {
    // Upper pyramid: 32% of height; lower elongated spike: 68% of height
    const topY = height * 0.5;
    const midY = height * 0.18;
    const botY = -height * 0.5;
    const sides = 6;

    const positions: number[] = [];
    const uvs: number[] = [];

    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;
      const u0 = i / sides;
      const u1 = (i + 1) / sides;
      const uMid = (u0 + u1) * 0.5;

      // Upper facet triangle
      positions.push(0, topY, 0, x1, midY, z1, x0, midY, z0);
      uvs.push(0.5, 0.96, 0.82, 0.62, 0.18, 0.62);

      // Lower elongated facet triangle
      positions.push(0, botY, 0, x0, midY, z0, x1, midY, z1);
      uvs.push(0.5, 0.04, 0.18, 0.62, 0.82, 0.62);
      void uMid;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }

  // =========================================================================
  // ROOM-SPECIFIC HERO STRUCTURES
  // =========================================================================
  private createSpawnBeamShader(intensity: number): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: intensity },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          float ndotv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
          float edgeFade = pow(ndotv, 1.45);
          float baseFade = smoothstep(0.0, 0.045, vUv.y);
          float topFade = smoothstep(1.0, 0.91, vUv.y);
          float heightGrad = mix(1.0, 0.28, pow(vUv.y, 0.62));
          float streaks = 0.72 + 0.28 * sin(vUv.x * 37.699 + uTime * 0.45);
          float riseWave = 0.85 + 0.15 * sin(vUv.y * 14.0 - uTime * 1.6);

          vec3 skyCyan = vec3(0.26, 0.76, 1.0);
          vec3 warmGold = vec3(1.0, 0.84, 0.42);
          float goldMix = 0.28 + 0.32 * (1.0 - vUv.y) + 0.2 * sin(vUv.x * 18.849 - uTime * 0.7);
          vec3 col = mix(skyCyan, warmGold, clamp(goldMix, 0.0, 0.75));

          float alpha = edgeFade * baseFade * topFade * heightGrad * streaks * riseWave * uIntensity;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.spawnLightShaders.push(mat);
    return mat;
  }

  private createColoredBeamShader(intensity: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: intensity },
        uColor: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          float ndotv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
          float edgeFade = pow(ndotv, 1.35);
          float baseFade = smoothstep(0.0, 0.04, vUv.y);
          float topFade = smoothstep(1.0, 0.90, vUv.y);
          float heightGrad = mix(1.0, 0.34, pow(vUv.y, 0.58));
          float streaks = 0.72 + 0.28 * sin(vUv.x * 31.416 + uTime * 0.65);
          float riseWave = 0.85 + 0.15 * sin(vUv.y * 16.0 - uTime * 2.1);
          vec3 col = mix(uColor, vec3(1.0), 0.16 * (1.0 - vUv.y));
          float alpha = edgeFade * baseFade * topFade * heightGrad * streaks * riseWave * uIntensity;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
  }

  private buildRoom2SecretBeam(room: WalkableRect) {
    const beamHeight = room.ceilingHeight;
    this.secretBeamGroup.position.copy(this.secretBeamPos);
    this.secretBeamGroup.visible = false;
    this.secretBeamGroup.xb = { pointerEvents: 'none' };

    const outerMat = this.createColoredBeamShader(0.32);
    const innerMat = this.createColoredBeamShader(0.48);
    this.secretBeamShaders.push(outerMat, innerMat);

    const outerCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.88, beamHeight, 28, 1, true),
      outerMat,
    );
    outerCyl.position.y = beamHeight * 0.5;

    const innerCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.44, beamHeight, 24, 1, true),
      innerMat,
    );
    innerCyl.position.y = beamHeight * 0.5;

    this.secretBeamRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const floorRing = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.96, 36), this.secretBeamRingMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.03;

    const ceilingHalo = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.85, 32), this.secretBeamRingMat);
    ceilingHalo.rotation.x = Math.PI / 2;
    ceilingHalo.position.y = beamHeight - 0.06;

    this.secretBeamLight = new THREE.PointLight(0xffffff, 0, 15, 1.3);
    this.secretBeamLight.position.set(0, 2.2, 0);

    const pCount = 72;
    const pPositions = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const baseAngle = Math.random() * Math.PI * 2;
      const radialDist = 0.12 + Math.sqrt(Math.random()) * 0.64;
      const y = 0.15 + Math.random() * (beamHeight - 0.35);
      pPositions[i * 3] = Math.cos(baseAngle) * radialDist;
      pPositions[i * 3 + 1] = y;
      pPositions[i * 3 + 2] = Math.sin(baseAngle) * radialDist;
      this.secretBeamDustMeta.push({
        baseAngle,
        radialDist,
        speed: 0.65 + Math.random() * 0.7,
        phase: Math.random() * Math.PI * 2,
      });
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.1,
      map: this.textures.dustParticle,
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.secretBeamDustPoints = new THREE.Points(dustGeo, dustMat);

    this.secretBeamGroup.add(
      outerCyl,
      innerCyl,
      floorRing,
      ceilingHalo,
      this.secretBeamLight,
      this.secretBeamDustPoints,
    );
    this.zoneGroups[2].add(this.secretBeamGroup);
  }

  public static readonly SECRET_BEAM_LIFETIME_SEC = 600; // 10 minutes

  public activateSecretBeam(rarity: SecretRarity) {
    this.secretBeamRarity = rarity;
    this.secretBeamActive = true;
    this.secretBeamRemaining = DungeonComplex.SECRET_BEAM_LIFETIME_SEC;
    const hex = SECRET_RARITY_HEX[rarity];
    for (const mat of this.secretBeamShaders) {
      mat.uniforms.uColor.value.setHex(hex);
    }
    this.secretBeamRingMat.color.setHex(hex);
    this.secretBeamLight.color.setHex(hex);
    this.secretBeamLight.intensity = 22;
    (this.secretBeamDustPoints.material as THREE.PointsMaterial).color.setHex(hex);
    this.secretBeamGroup.visible = true;
  }

  public clearSecretBeam() {
    this.secretBeamActive = false;
    this.secretBeamRemaining = 0;
    this.secretBeamLight.intensity = 0;
    this.secretBeamGroup.visible = false;
  }

  public tickSecretBeamTimer(dt: number) {
    if (!this.secretBeamActive) return;
    this.secretBeamRemaining = Math.max(0, this.secretBeamRemaining - dt);
    if (this.secretBeamRemaining <= 0) {
      this.clearSecretBeam();
    }
  }

  public getSecretBeamRemaining(): number {
    return this.secretBeamActive ? this.secretBeamRemaining : 0;
  }

  public isSecretBeamActive(): boolean {
    return this.secretBeamActive;
  }

  public getSecretBeamRarity(): SecretRarity {
    return this.secretBeamRarity;
  }

  public getSecretBeamPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.secretBeamPos);
  }

  private buildRoom1HistoryBeam(room: WalkableCircle) {
    const beamHeight = room.ceilingHeight;
    this.room1HistoryBeamGroup.position.copy(this.room1HistoryBeamPos);
    this.room1HistoryBeamGroup.visible = false;
    this.room1HistoryBeamGroup.xb = { pointerEvents: 'none' };

    const outerMat = this.createColoredBeamShader(0.36);
    const innerMat = this.createColoredBeamShader(0.54);
    outerMat.uniforms.uColor.value.setHex(0xffffff);
    innerMat.uniforms.uColor.value.setHex(0xffffff);
    this.room1HistoryBeamShaders.push(outerMat, innerMat);

    const outerCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.88, beamHeight, 28, 1, true),
      outerMat,
    );
    outerCyl.position.y = beamHeight * 0.5;

    const innerCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.44, beamHeight, 24, 1, true),
      innerMat,
    );
    innerCyl.position.y = beamHeight * 0.5;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const floorRing = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.96, 36), ringMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.03;

    const ceilingHalo = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.85, 32), ringMat);
    ceilingHalo.rotation.x = Math.PI / 2;
    ceilingHalo.position.y = beamHeight - 0.06;

    this.room1HistoryBeamLight = new THREE.PointLight(0xffffff, 0, 15, 1.3);
    this.room1HistoryBeamLight.position.set(0, 2.2, 0);

    const pCount = 68;
    const pPositions = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const baseAngle = Math.random() * Math.PI * 2;
      const radialDist = 0.12 + Math.sqrt(Math.random()) * 0.64;
      const y = 0.15 + Math.random() * (beamHeight - 0.35);
      pPositions[i * 3] = Math.cos(baseAngle) * radialDist;
      pPositions[i * 3 + 1] = y;
      pPositions[i * 3 + 2] = Math.sin(baseAngle) * radialDist;
      this.room1HistoryBeamDustMeta.push({
        baseAngle,
        radialDist,
        speed: 0.62 + Math.random() * 0.68,
        phase: Math.random() * Math.PI * 2,
      });
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.1,
      map: this.textures.dustParticle,
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.room1HistoryBeamDustPoints = new THREE.Points(dustGeo, dustMat);

    this.room1HistoryBeamGroup.add(
      outerCyl,
      innerCyl,
      floorRing,
      ceilingHalo,
      this.room1HistoryBeamLight,
      this.room1HistoryBeamDustPoints,
    );
    this.zoneGroups[0].add(this.room1HistoryBeamGroup);
  }

  public activateRoom1HistoryBeam() {
    this.room1HistoryBeamActive = true;
    this.room1HistoryBeamLight.intensity = 24;
    this.room1HistoryBeamGroup.visible = true;
  }

  public clearRoom1HistoryBeam() {
    this.room1HistoryBeamActive = false;
    this.room1HistoryBeamLight.intensity = 0;
    this.room1HistoryBeamGroup.visible = false;
  }

  public isRoom1HistoryBeamActive(): boolean {
    return this.room1HistoryBeamActive;
  }

  public getRoom1HistoryBeamPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.room1HistoryBeamPos);
  }

  private buildRoom1Features(room: WalkableCircle) {
    this.buildChandelier(room.cx, room.ceilingHeight - 1.4, room.cz, 0x38bdf8, 45);
    this.buildRoom1HistoryBeam(room);

    // 6 Square Spawn Podiums (1.5m x 1.5m, 0.20m height), spaced ~1m apart in a 3x2 grid
    const size = 1.5;
    const height = 0.2;
    const centerStep = 2.5; // 1.5m platform + 1.0m gap
    const colsX = [room.cx - centerStep, room.cx, room.cx + centerStep];
    const rowsZ = [room.cz - 0.75, room.cz + 1.75];

    const beamHeight = room.ceilingHeight - height;
    const outerBeamGeo = new THREE.CylinderGeometry(0.56, 0.68, beamHeight, 28, 1, true);
    const innerBeamGeo = new THREE.CylinderGeometry(0.26, 0.4, beamHeight, 24, 1, true);
    const outerBeamMat = this.createSpawnBeamShader(0.24);
    const innerBeamMat = this.createSpawnBeamShader(0.32);

    const topCapMaterials: THREE.Material[] = [
      this.materials.gold,
      this.materials.gold,
      this.materials.spawnPodiumTop,
      this.materials.darkMarble,
      this.materials.gold,
      this.materials.gold,
    ];

    const plinthGeo = new THREE.BoxGeometry(size + 0.08, 0.12, size + 0.08);
    const collarGeo = new THREE.BoxGeometry(size + 0.03, 0.06, size + 0.03);
    const topGeo = new THREE.BoxGeometry(size, 0.02, size);

    for (const pz of rowsZ) {
      for (const px of colsX) {
        this.spawnPlatforms.push({ x: px, z: pz, halfSize: size * 0.5 + 0.02, height });

        const plinth = new THREE.Mesh(plinthGeo, this.materials.darkMarble);
        plinth.position.y = 0.06;
        plinth.receiveShadow = true;

        const collar = new THREE.Mesh(collarGeo, this.materials.gold);
        collar.position.y = 0.15;
        collar.receiveShadow = true;

        const topCap = new THREE.Mesh(topGeo, topCapMaterials);
        topCap.position.y = 0.19; // top surface sits cleanly at y = 0.20m
        topCap.receiveShadow = true;

        const outerBeam = new THREE.Mesh(outerBeamGeo, outerBeamMat);
        outerBeam.position.y = height + beamHeight * 0.5;
        outerBeam.xb = { pointerEvents: 'none' };

        const innerBeam = new THREE.Mesh(innerBeamGeo, innerBeamMat);
        innerBeam.position.y = height + beamHeight * 0.5;
        innerBeam.xb = { pointerEvents: 'none' };

        const podiumStatic = new THREE.Group();
        podiumStatic.position.set(px, 0, pz);
        podiumStatic.add(plinth, collar);
        this.addStaticObject(podiumStatic);

        const podiumDynamic = new THREE.Group();
        podiumDynamic.position.set(px, 0, pz);
        podiumDynamic.add(topCap, outerBeam, innerBeam);
        this.zoneGroups[this.activeBuildZone].add(podiumDynamic);
      }
    }

    // Warm golden ambient glow over the 6 spawn columns
    this.addVirtualLight(room.cx, 2.4, room.cz + 0.5, 0xfde68a, 14, 16, 1.3);

    // Fine golden dust drifting inside each of the 6 vertical light beams up to the ceiling
    const dustPerPlatform = 65;
    const totalDust = this.spawnPlatforms.length * dustPerPlatform;
    const dustPositions = new Float32Array(totalDust * 3);
    this.spawnDustMeta = [];

    for (let pIdx = 0; pIdx < this.spawnPlatforms.length; pIdx++) {
      const plat = this.spawnPlatforms[pIdx];
      for (let j = 0; j < dustPerPlatform; j++) {
        const idx = pIdx * dustPerPlatform + j;
        const baseAngle = Math.random() * Math.PI * 2;
        const radialDist = Math.sqrt(Math.random()) * 0.54;
        const y = height + 0.08 + Math.random() * (beamHeight - 0.25);
        dustPositions[idx * 3] = plat.x + Math.cos(baseAngle) * radialDist;
        dustPositions[idx * 3 + 1] = y;
        dustPositions[idx * 3 + 2] = plat.z + Math.sin(baseAngle) * radialDist;
        this.spawnDustMeta.push({
          cx: plat.x,
          cz: plat.z,
          baseAngle,
          radialDist,
          speed: 0.28 + Math.random() * 0.34,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.08,
      map: this.textures.goldenDustParticle,
      color: 0xffe484,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.spawnDustPoints = new THREE.Points(dustGeo, dustMat);
    this.spawnDustPoints.xb = { pointerEvents: 'none' };
    this.zoneGroups[this.activeBuildZone].add(this.spawnDustPoints);
  }

  public static readonly ROOM5_PLATFORM_RADIUS = 4.0; // 8m diameter walkable ritual platform
  public static readonly ROOM5_PLATFORM_HEIGHT = 0.1;

  private buildRoom5ForgeCore(room: WalkableRect) {
    // Center of Forge: Open 8m-diameter circular ritual platform (walkable, no center podium or crystal).
    // Note: Ceiling chandelier remains at ceilingHeight - 1.5 strictly as decorative lighting.
    const r = DungeonComplex.ROOM5_PLATFORM_RADIUS;
    const h = DungeonComplex.ROOM5_PLATFORM_HEIGHT;

    const platGroup = new THREE.Group();
    platGroup.position.set(room.cx, 0, room.cz);

    const outerStep = new THREE.Mesh(
      new THREE.CylinderGeometry(r + 0.18, r + 0.34, h * 0.55, 48),
      this.materials.darkMarble,
    );
    outerStep.position.y = h * 0.275;
    outerStep.receiveShadow = true;

    const goldRim = new THREE.Mesh(
      new THREE.TorusGeometry(r + 0.04, 0.055, 10, 48),
      this.materials.gold,
    );
    goldRim.rotation.x = Math.PI / 2;
    goldRim.position.y = h + 0.01;

    const topDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, h, 48),
      this.materials.spawnPodiumTop,
    );
    topDisc.position.y = h * 0.5;
    topDisc.receiveShadow = true;

    const innerGlowRing = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.18, r - 0.05, 48),
      this.materials.energyBlue,
    );
    innerGlowRing.rotation.x = -Math.PI / 2;
    innerGlowRing.position.y = h + 0.008;

    const centerSealRing = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.32, 40),
      this.materials.energyBlue,
    );
    centerSealRing.rotation.x = -Math.PI / 2;
    centerSealRing.position.y = h + 0.008;

    platGroup.add(outerStep, goldRim, topDisc, innerGlowRing, centerSealRing);
    this.addStaticObject(platGroup);
    this.addVirtualLight(room.cx, 2.2, room.cz, 0x38bdf8, 22, 24, 1.25);

    // Purple crystal clusters on stone pedestals in the corners of Room 5
    const offsets: [number, number][] = [
      [-10.5, -10.5],
      [10.5, -10.5],
      [-10.5, 10.5],
      [10.5, 10.5],
    ];
    for (const [ox, oz] of offsets) {
      this.buildCrystalClusterPedestal(room.cx + ox, room.cz + oz, true);
    }
  }

  private buildRoom6Decor() {
    // Purple and blue crystal light outcrops near the corners of the Slime Trial Courtyard
    this.buildCrystalClusterPedestal(52, -6, true);
    this.buildCrystalClusterPedestal(52, 18, false);
    this.buildCrystalClusterPedestal(105, 25, true);
    this.buildCrystalClusterPedestal(98, -13, false);
  }

  private buildRoom7Portal(room: WalkableCircle, portalAngle: number) {
    const px = room.cx + Math.cos(portalAngle) * (room.radius - 2.6);
    const pz = room.cz + Math.sin(portalAngle) * (room.radius - 2.6);

    const portalGroup = new THREE.Group();
    portalGroup.position.set(px, 0, pz);
    portalGroup.lookAt(room.cx, 0, room.cz);

    // Ornate Portal Frame (marble + gold + glowing crystal)
    const archW = 4.6;
    const archH = 5.4;
    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.75, archH, 0.9), this.materials.whiteMarble);
    postL.position.set(-archW / 2, archH / 2, 0);
    const postR = postL.clone();
    postR.position.x = archW / 2;

    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(archW + 1.2, 0.85, 1.0), this.materials.whiteMarble);
    topBeam.position.set(0, archH + 0.3, 0);

    const goldRing = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.14, 12, 40), this.materials.gold);
    goldRing.position.set(0, 2.75, 0);

    const step = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 0.25, 24), this.materials.darkMarble);
    step.position.set(0, 0.125, 0.2);

    // Animated swirling vortex shader inside portal
    const vortexMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          float a = atan(p.y, p.x);
          float swirl = sin(a * 5.0 - r * 10.0 + uTime * 3.5) * 0.5 + 0.5;
          float pulse = sin(r * 12.0 - uTime * 4.5) * 0.5 + 0.5;
          vec3 c1 = vec3(0.05, 0.35, 0.95);
          vec3 c2 = vec3(0.42, 0.88, 1.0);
          vec3 col = mix(c1, c2, swirl * 0.65 + pulse * 0.35);
          float edge = smoothstep(1.0, 0.72, r);
          float coreGlow = smoothstep(0.65, 0.0, r) * 0.6;
          gl_FragColor = vec4(col + coreGlow, edge * 0.92);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.portalVortexMesh = new THREE.Mesh(new THREE.CircleGeometry(1.98, 40), vortexMat);
    this.portalVortexMesh.position.set(0, 2.75, 0.05);

    portalGroup.add(postL, postR, topBeam, goldRing, step);
    this.addStaticObject(portalGroup);

    const portalDynamicGroup = new THREE.Group();
    portalDynamicGroup.position.set(px, 0, pz);
    portalDynamicGroup.lookAt(room.cx, 0, room.cz);
    portalDynamicGroup.add(this.portalVortexMesh);
    portalDynamicGroup.updateMatrixWorld(true);
    this.portalVortexMesh.getWorldPosition(this.portalWorldPos);
    const lightWorld = new THREE.Vector3(0, 2.8, 1.4).applyMatrix4(portalDynamicGroup.matrixWorld);
    this.addVirtualLight(lightWorld.x, lightWorld.y, lightWorld.z, 0x38bdf8, 36, 22, 1.2);

    this.zoneGroups[this.activeBuildZone].add(portalDynamicGroup);
  }

  public createOrnatePedestal(radius: number, height: number): THREE.Group {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.05, radius * 1.15, height * 0.3, 12),
      this.materials.darkMarble,
    );
    base.position.y = height * 0.15;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.85, radius * 0.95, height * 0.5, 12),
      this.materials.whiteMarble,
    );
    body.position.y = height * 0.55;
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 0.9, height * 0.2, 12),
      this.materials.gold,
    );
    top.position.y = height * 0.9;
    const torusTube = Math.max(0.012, Math.min(0.035, radius * 0.14));
    const glow = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.92, torusTube, 8, 28),
      this.materials.energyBlue,
    );
    glow.rotation.x = Math.PI / 2;
    glow.position.y = height * 0.82;
    g.add(base, body, top, glow);
    return g;
  }

  private buildCrystalClusterPedestal(x: number, z: number, purple: boolean) {
    const ped = this.createOrnatePedestal(0.7, 0.85);
    ped.position.set(x, 0, z);
    const mat = purple ? this.materials.purpleCrystalCore : this.materials.blueCrystalCore;

    const mainC = this.createElongatedCrystalMesh(0.24, 0.85, mat);
    mainC.position.y = 1.28;
    const side1 = this.createElongatedCrystalMesh(0.14, 0.5, mat);
    side1.position.set(0.22, 1.08, 0.1);
    side1.rotation.z = -0.35;
    const side2 = this.createElongatedCrystalMesh(0.12, 0.45, mat);
    side2.position.set(-0.2, 1.06, -0.12);
    side2.rotation.z = 0.38;

    ped.add(mainC, side1, side2);
    this.addStaticObject(ped);
    this.addVirtualLight(x, 1.5, z, purple ? 0xc084fc : 0x38bdf8, 12, 12, 1.4);
  }

  // =========================================================================
  // 4 WALL SCREENS PER HALL (2 horizontal 3.0m, 2 vertical 1.5m, 2m off floor)
  // =========================================================================
  private addScreen(x: number, z: number, rotY: number, vertical: boolean) {
    const w = vertical ? 1.5 : 3.0;
    const h = vertical ? 2.4 : 1.7;
    const centerY = 2.0 + h * 0.5; // Bottom edge at 2.0m above floor!

    const holder = new THREE.Group();
    holder.position.set(x, centerY, z);
    holder.rotation.y = rotY;

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.22, h + 0.22, 0.12),
      this.materials.gold,
    );
    const backing = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.14),
      this.materials.darkMarble,
    );
    holder.add(frame, backing);
    this.addStaticObject(holder);

    const screenHolder = new THREE.Group();
    screenHolder.position.set(x, centerY, z);
    screenHolder.rotation.y = rotY;
    const screenMat = new THREE.MeshBasicMaterial({
      map: vertical ? this.adTexVertical : this.adTexHorizontal,
    });
    const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMat);
    screenMesh.position.z = 0.08;
    screenHolder.add(screenMesh);
    this.zoneGroups[this.activeBuildZone].add(screenHolder);
    this.screens.push({ mesh: screenMesh, vertical });
  }

  private addFourScreensToCircle(room: WalkableCircle, avoidAngles: number[]) {
    const candidates = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, -3 * Math.PI / 4, -Math.PI / 2, -Math.PI / 4];
    const valid: number[] = [];
    for (const a of candidates) {
      const tooClose = avoidAngles.some((av) => {
        const diff = Math.atan2(Math.sin(a - av), Math.cos(a - av));
        return Math.abs(diff) < 0.52;
      });
      if (!tooClose) valid.push(a);
      if (valid.length === 4) break;
    }
    valid.forEach((a, i) => {
      const r = room.radius - 0.35;
      const x = room.cx + Math.cos(a) * r;
      const z = room.cz + Math.sin(a) * r;
      const rotY = Math.atan2(room.cx - x, room.cz - z);
      this.addScreen(x, z, rotY, i >= 2); // 2 horizontal (0,1), 2 vertical (2,3)
    });
  }

  /**
   * Places 3 ornate standing advertising billboards at 0, 135, 225 deg in Room 4,
   * alternating with 3 full-height mirrors at 45, 180, 315 deg between the 8 consoles.
   */
  private addRoom4AlternatingBillboards(room: WalkableCircle) {
    const adAngles = [0, (3 * Math.PI) / 4, (5 * Math.PI) / 4];
    const r = 12.15;
    const w = 2.4;
    const h = 1.55;
    const centerY = 1.75;

    for (const a of adAngles) {
      const x = room.cx + Math.cos(a) * r;
      const z = room.cz + Math.sin(a) * r;
      const rotY = Math.atan2(room.cx - x, room.cz - z);

      const holder = new THREE.Group();
      holder.position.set(x, 0, z);
      holder.rotation.y = rotY;

      // Marble & gold floor plinth + twin columns supporting the billboard
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.16, 0.52), this.materials.darkMarble);
      plinth.position.y = 0.08;
      const postL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.45, 0.22), this.materials.whiteMarble);
      postL.position.set(-w * 0.5 - 0.08, 1.38, 0);
      const postR = postL.clone();
      postR.position.x = w * 0.5 + 0.08;

      const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, h + 0.24, 0.12), this.materials.gold);
      frame.position.y = centerY;
      const backing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.14), this.materials.darkMarble);
      backing.position.y = centerY;

      const screenMat = new THREE.MeshBasicMaterial({ map: this.adTexHorizontal });
      const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), screenMat);
      screenMesh.position.set(0, centerY, 0.08);

      holder.add(plinth, postL, postR, frame, backing);
      this.addStaticObject(holder);

      const screenHolder = new THREE.Group();
      screenHolder.position.set(x, 0, z);
      screenHolder.rotation.y = rotY;
      screenHolder.add(screenMesh);
      this.zoneGroups[this.activeBuildZone].add(screenHolder);
      this.screens.push({ mesh: screenMesh, vertical: false });
      this.obstacles.push({ cx: x, cz: z, radius: 0.72 });
    }
  }

  private addFourScreensToRect(room: WalkableRect) {
    // Place 2 horizontal & 2 vertical away from center doorways
    const off = room.halfW * 0.52;
    this.addScreen(room.cx - off, room.cz - room.halfD + 0.35, 0, false); // North-Left (H)
    this.addScreen(room.cx + off, room.cz + room.halfD - 0.35, Math.PI, false); // South-Right (H)
    this.addScreen(room.cx - room.halfW + 0.35, room.cz - off, Math.PI / 2, true); // West-North (V)
    this.addScreen(room.cx + room.halfW - 0.35, room.cz + off, -Math.PI / 2, true); // East-South (V)
  }

  private addFourScreensToPolyRoom6() {
    this.addScreen(48.35, 6, Math.PI / 2, false); // West wall (H)
    this.addScreen(64, -9.65, 0, false); // North-West wall (H)
    this.addScreen(58, 21.65, Math.PI, true); // South-West wall (V)
    this.addScreen(114.5, 16.5, -Math.PI * 0.65, true); // SE diagonal wall (V)
  }

  private addFourCandlesticksInHall(cx: number, cz: number, offset: number, includeTall: boolean) {
    const dirs: [number, number][] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    dirs.forEach(([dx, dz], idx) => {
      this.candlestickPlacements.push({
        position: new THREE.Vector3(cx + dx * offset * 0.72, 0, cz + dz * offset * 0.72),
        tall: includeTall && idx % 2 === 0,
      });
    });
  }

  // =========================================================================
  // FLOATING LUMINESCENT DUST PARTICLES
  // =========================================================================
  private buildDustParticles() {
    const count = 450;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = -14 + Math.random() * 145;
      positions[i * 3 + 1] = 0.4 + Math.random() * 9.5;
      positions[i * 3 + 2] = -55 + Math.random() * 135;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.14,
      map: this.textures.dustParticle,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.xb = { pointerEvents: 'none' };
    this.group.add(this.dustPoints);
  }

  private getZoneIndexAt(x: number, z: number): number {
    if (this.dist2(x, z, ROOM_CENTERS.room1) < 12.2) return 0;
    if (z >= 12.5 && z <= 22.5 && Math.abs(x) < 6.0) return 1;
    if (Math.abs(x) <= 13.0 && Math.abs(z) <= 13.0) return 2;
    if (z >= -2.5 && z <= 22.0 && x > 12.0 && x < 34.0) return 3;
    if (this.dist2(x, z, ROOM_CENTERS.room4) < 14.5) return 4;
    if (z >= 46.0 && x >= 24.0 && x <= 50.0) return 5;
    if (Math.abs(x - 63) <= 14.8 && Math.abs(z - 62) <= 14.8) return 6;
    if (z >= 21.0 && z <= 49.0 && x >= 58.0 && x <= 80.0) return 7;
    if (this.walkablePolys[0] && this.pointInPolyWithMargin(x, z, this.walkablePolys[0].points, -1.2)) {
      return 8;
    }
    const r7 = this.walkableCircles[2];
    if (r7 && Math.hypot(x - r7.cx, z - r7.cz) <= r7.radius + 1.2) return 10;
    return 9;
  }

  private applyZoneVisibility(zoneIdx: number) {
    if (this.lastZoneVisibilityIdx === zoneIdx) return;
    this.lastZoneVisibilityIdx = zoneIdx;
    for (let i = 0; i < this.zoneGroups.length; i++) {
      this.zoneGroups[i].visible = Math.abs(i - zoneIdx) <= 2;
    }
  }

  private updateLightPool(playerXZ: THREE.Vector3) {
    const poolCount = this.lightPool.length;
    const dists = this.lightTopDistances;
    const indices = this.lightTopIndices;
    dists.fill(Infinity);
    indices.fill(-1);

    const px = playerXZ.x;
    const pz = playerXZ.z;

    for (let i = 0; i < this.virtualLights.length; i++) {
      const vl = this.virtualLights[i];
      if (Math.abs(vl.zoneIdx - this.currentZoneIdx) > 2) continue;
      const dx = vl.pos.x - px;
      const dz = vl.pos.z - pz;
      const dSq = dx * dx + dz * dz;

      // Insert into sorted top-8 closest active lights
      if (dSq < dists[poolCount - 1]) {
        let k = poolCount - 1;
        while (k > 0 && dSq < dists[k - 1]) {
          dists[k] = dists[k - 1];
          indices[k] = indices[k - 1];
          k--;
        }
        dists[k] = dSq;
        indices[k] = i;
      }
    }

    for (let k = 0; k < poolCount; k++) {
      const poolLight = this.lightPool[k];
      const idx = indices[k];
      if (idx >= 0) {
        const vl = this.virtualLights[idx];
        poolLight.position.copy(vl.pos);
        poolLight.color.setHex(vl.color);
        poolLight.distance = vl.distance;
        poolLight.decay = vl.decay;
        const d = Math.sqrt(dists[k]);
        const fade = d > 24 ? THREE.MathUtils.clamp(1 - (d - 24) / 10, 0, 1) : 1;
        poolLight.intensity = vl.intensity * fade;
      } else {
        poolLight.intensity = 0;
      }
    }
  }

  // =========================================================================
  // UPDATE ANIMATIONS (Chandeliers, Core Crystal, Portal Vortex, Dust, Light Pool)
  // =========================================================================
  public update(elapsed: number, dt: number, playerXZ?: THREE.Vector3) {
    this.tickSecretBeamTimer(dt);

    if (playerXZ) {
      this.currentZoneIdx = this.getZoneIndexAt(playerXZ.x, playerXZ.z);
      this.applyZoneVisibility(this.currentZoneIdx);
      this.updateLightPool(playerXZ);
    }

    for (const c of this.animatedCrystals) {
      if (Math.abs(c.zoneIdx - this.currentZoneIdx) > 2) continue;
      c.group.position.y = c.baseY + Math.sin(elapsed * 1.4 + c.phase) * 0.14;
      c.group.rotation.y += dt * 0.45;
      if (c.rings) {
        c.rings[0].rotation.x += dt * 0.7;
        c.rings[1].rotation.y += dt * 0.9;
        c.rings[2].rotation.z += dt * 0.55;
      }
    }

    if (this.portalVortexMesh && this.currentZoneIdx >= 8) {
      const mat = this.portalVortexMesh.material as THREE.ShaderMaterial;
      mat.uniforms.uTime.value = elapsed;
    }

    if (this.dustPoints) {
      const pos = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const stepY = dt * 0.14;
      for (let i = 1; i < arr.length; i += 3) {
        let y = arr[i] + stepY;
        if (y > 9.8) y = 0.4;
        arr[i] = y;
      }
      pos.needsUpdate = true;
    }

    if (this.currentZoneIdx <= 2) {
      for (const mat of this.spawnLightShaders) {
        mat.uniforms.uTime.value = elapsed;
      }

      if (this.spawnDustPoints) {
        const pos = this.spawnDustPoints.geometry.attributes.position as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < pos.count; i++) {
          const meta = this.spawnDustMeta[i];
          const baseIdx = i * 3;
          let y = arr[baseIdx + 1] + meta.speed * dt;
          if (y > 10.35) y = 0.25;
          const angle = meta.baseAngle + elapsed * 0.45 + meta.phase;
          const r = meta.radialDist + Math.sin(elapsed * 1.4 + meta.phase) * 0.05;
          arr[baseIdx] = meta.cx + Math.cos(angle) * r;
          arr[baseIdx + 1] = y;
          arr[baseIdx + 2] = meta.cz + Math.sin(angle) * r;
        }
        pos.needsUpdate = true;
      }

      if (this.secretBeamActive) {
        for (const mat of this.secretBeamShaders) {
          mat.uniforms.uTime.value = elapsed;
        }
        const expirePulse =
          this.secretBeamRemaining < 15 ? 0.55 + Math.sin(elapsed * 10) * 0.45 : 1;
        this.secretBeamLight.intensity = (20 + Math.sin(elapsed * 3.6) * 4) * expirePulse;
        const bPos = this.secretBeamDustPoints.geometry.attributes.position as THREE.BufferAttribute;
        const bArr = bPos.array as Float32Array;
        for (let i = 0; i < bPos.count; i++) {
          const meta = this.secretBeamDustMeta[i];
          const baseIdx = i * 3;
          let y = bArr[baseIdx + 1] + meta.speed * dt;
          if (y > 11.2) y = 0.15;
          const angle = meta.baseAngle + elapsed * 0.9 + meta.phase;
          bArr[baseIdx] = Math.cos(angle) * meta.radialDist;
          bArr[baseIdx + 1] = y;
          bArr[baseIdx + 2] = Math.sin(angle) * meta.radialDist;
        }
        bPos.needsUpdate = true;
      }

      if (this.room1HistoryBeamActive) {
        for (const mat of this.room1HistoryBeamShaders) {
          mat.uniforms.uTime.value = elapsed;
        }
        this.room1HistoryBeamLight.intensity = 22 + Math.sin(elapsed * 3.4) * 4;
        const hPos = this.room1HistoryBeamDustPoints.geometry.attributes
          .position as THREE.BufferAttribute;
        const hArr = hPos.array as Float32Array;
        for (let i = 0; i < hPos.count; i++) {
          const meta = this.room1HistoryBeamDustMeta[i];
          const baseIdx = i * 3;
          let y = hArr[baseIdx + 1] + meta.speed * dt;
          if (y > 10.2) y = 0.15;
          const angle = meta.baseAngle + elapsed * 0.9 + meta.phase;
          hArr[baseIdx] = Math.cos(angle) * meta.radialDist;
          hArr[baseIdx + 1] = y;
          hArr[baseIdx + 2] = Math.sin(angle) * meta.radialDist;
        }
        hPos.needsUpdate = true;
      }
    }
  }

  public getRandomSpawnPosition(): THREE.Vector3 {
    if (this.spawnPlatforms.length === 0) {
      return new THREE.Vector3(ROOM_CENTERS.room1.x, 0, ROOM_CENTERS.room1.z + 4.5);
    }
    const plat = this.spawnPlatforms[Math.floor(Math.random() * this.spawnPlatforms.length)];
    return new THREE.Vector3(plat.x, plat.height, plat.z);
  }

  public getFloorHeightAt(x: number, z: number): number {
    for (const plat of this.spawnPlatforms) {
      if (Math.abs(x - plat.x) <= plat.halfSize && Math.abs(z - plat.z) <= plat.halfSize) {
        return plat.height;
      }
    }
    const r5dx = x - ROOM_CENTERS.room5.x;
    const r5dz = z - ROOM_CENTERS.room5.z;
    if (r5dx * r5dx + r5dz * r5dz <= DungeonComplex.ROOM5_PLATFORM_RADIUS * DungeonComplex.ROOM5_PLATFORM_RADIUS) {
      return DungeonComplex.ROOM5_PLATFORM_HEIGHT;
    }
    return 0;
  }

  // =========================================================================
  // 2D FLOORPLAN COLLISION & LOCATION DETECTION
  // =========================================================================
  public isPointWalkable(x: number, z: number, margin: number): boolean {
    for (const c of this.walkableCircles) {
      const dist = Math.hypot(x - c.cx, z - c.cz);
      if (dist <= c.radius - margin) return true;
    }
    for (const r of this.walkableRects) {
      if (
        Math.abs(x - r.cx) <= r.halfW - margin &&
        Math.abs(z - r.cz) <= r.halfD - margin
      ) {
        return true;
      }
    }
    for (const poly of this.walkablePolys) {
      if (this.pointInPolyWithMargin(x, z, poly.points, margin)) return true;
    }
    for (const seg of this.corridorSegments) {
      if (this.distPointToSegment(x, z, seg.ax, seg.az, seg.bx, seg.bz) <= seg.halfWidth - margin) {
        return true;
      }
    }
    return false;
  }

  public resolvePlayerMovement(
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    playerRadius = 0.48,
  ): { x: number; z: number } {
    let rx = nextX;
    let rz = nextZ;

    // Try full move, then axis-separated slide if hitting boundary
    if (!this.isPointWalkable(rx, rz, playerRadius)) {
      if (this.isPointWalkable(rx, prevZ, playerRadius)) {
        rz = prevZ;
      } else if (this.isPointWalkable(prevX, rz, playerRadius)) {
        rx = prevX;
      } else {
        rx = prevX;
        rz = prevZ;
      }
    }

    // Push out of solid central pedestals
    for (const obs of this.obstacles) {
      const dx = rx - obs.cx;
      const dz = rz - obs.cz;
      const d = Math.hypot(dx, dz);
      const minD = obs.radius + playerRadius;
      if (d < minD && d > 0.0001) {
        rx = obs.cx + (dx / d) * minD;
        rz = obs.cz + (dz / d) * minD;
      }
    }

    return { x: rx, z: rz };
  }

  public isPointInRoom6(x: number, z: number, margin = 1.6): boolean {
    const r6 = this.walkablePolys[0];
    if (!r6) return false;
    if (!this.pointInPolyWithMargin(x, z, r6.points, margin)) return false;
    for (const obs of this.obstacles) {
      if (Math.hypot(x - obs.cx, z - obs.cz) < obs.radius + margin * 0.65) {
        return false;
      }
    }
    // Keep clear of Room 6 entry/exit doorways and NW bench/training corner
    if (Math.hypot(x - 73, z - 22) < 3.4) return false;
    if (Math.hypot(x - 112, z + 7) < 3.4) return false;
    if (Math.hypot(x - 50.3, z - 6) < 2.4) return false;
    return true;
  }

  public getLocationTitle(x: number, z: number): string {
    const loc = i18n.lang.locations;
    if (this.dist2(x, z, ROOM_CENTERS.room1) < 11.2) return loc.room1;
    if (Math.abs(x) <= 12.6 && Math.abs(z) <= 12.6) return loc.room2;
    if (this.dist2(x, z, ROOM_CENTERS.room4) < 13.7) return loc.room4;
    if (Math.abs(x - 63) <= 14.2 && Math.abs(z - 62) <= 14.2) return loc.room5;
    if (this.pointInPolyWithMargin(x, z, this.walkablePolys[0].points, -0.3)) return loc.room6;
    const r7 = this.walkableCircles[2];
    if (r7 && Math.hypot(x - r7.cx, z - r7.cz) <= r7.radius + 0.3) return loc.room7;
    if (z < 20 && x > 12 && x < 34) return loc.corridor3;
    if (z > 46 && x < 50) return loc.corridor45;
    if (z > 20 && z < 49 && x >= 58) return loc.corridor56;
    return loc.corridor67;
  }

  public getRoom7Center(): THREE.Vector3 {
    const r7 = this.walkableCircles[2];
    return new THREE.Vector3(r7.cx, 0, r7.cz);
  }

  public getPortalWorldPosition(): THREE.Vector3 {
    return this.portalWorldPos.clone();
  }

  private dist2(x: number, z: number, v: THREE.Vector3): number {
    return Math.hypot(x - v.x, z - v.z);
  }

  private distPointToSegment(
    px: number,
    pz: number,
    ax: number,
    az: number,
    bx: number,
    bz: number,
  ): number {
    const vx = bx - ax;
    const vz = bz - az;
    const wx = px - ax;
    const wz = pz - az;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
    const t = THREE.MathUtils.clamp((wx * vx + wz * vz) / lenSq, 0, 1);
    const cx = ax + t * vx;
    const cz = az + t * vz;
    return Math.hypot(px - cx, pz - cz);
  }

  private pointInPolyWithMargin(
    px: number,
    pz: number,
    poly: [number, number][],
    margin: number,
  ): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0];
      const zi = poly[i][1];
      const xj = poly[j][0];
      const zj = poly[j][1];
      const intersect =
        zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    if (!inside) return false;
    if (margin <= 0) return true;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (this.distPointToSegment(px, pz, a[0], a[1], b[0], b[1]) < margin) {
        return false;
      }
    }
    return true;
  }

  private buildQuad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    mat: THREE.Material,
    worldUVScale = 0,
  ) {
    const pos = new Float32Array([
      a.x, a.y, a.z,
      b.x, b.y, b.z,
      c.x, c.y, c.z,
      a.x, a.y, a.z,
      c.x, c.y, c.z,
      d.x, d.y, d.z,
    ]);
    const uvs =
      worldUVScale > 0
        ? new Float32Array([
            a.x * worldUVScale, a.z * worldUVScale,
            b.x * worldUVScale, b.z * worldUVScale,
            c.x * worldUVScale, c.z * worldUVScale,
            a.x * worldUVScale, a.z * worldUVScale,
            c.x * worldUVScale, c.z * worldUVScale,
            d.x * worldUVScale, d.z * worldUVScale,
          ])
        : new Float32Array([
            0, 0, 1, 0, 1, 1,
            0, 0, 1, 1, 0, 1,
          ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.addStaticMesh(mesh);
  }

  public dispose() {
    this.adTexHorizontal.dispose();
    this.adTexVertical.dispose();
    for (const m of this.batchedMeshes) {
      m.geometry.dispose();
    }
    this.batchedMeshes.length = 0;
    for (const mat of Object.values(this.materials)) {
      mat.dispose();
    }
    for (const mat of this.spawnLightShaders) {
      mat.dispose();
    }
    for (const s of this.screens) {
      s.mesh.geometry.dispose();
      (s.mesh.material as THREE.Material).dispose();
    }
    if (this.dustPoints) {
      this.dustPoints.geometry.dispose();
      (this.dustPoints.material as THREE.Material).dispose();
    }
    if (this.spawnDustPoints) {
      this.spawnDustPoints.geometry.dispose();
      (this.spawnDustPoints.material as THREE.Material).dispose();
    }
    if (this.portalVortexMesh) {
      this.portalVortexMesh.geometry.dispose();
      (this.portalVortexMesh.material as THREE.Material).dispose();
    }
    for (const mat of this.secretBeamShaders) {
      mat.dispose();
    }
    this.secretBeamRingMat?.dispose();
    if (this.secretBeamDustPoints) {
      this.secretBeamDustPoints.geometry.dispose();
      (this.secretBeamDustPoints.material as THREE.Material).dispose();
    }
    this.secretBeamGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).geometry.dispose();
      }
    });
    for (const mat of this.room1HistoryBeamShaders) {
      mat.dispose();
    }
    if (this.room1HistoryBeamDustPoints) {
      this.room1HistoryBeamDustPoints.geometry.dispose();
      (this.room1HistoryBeamDustPoints.material as THREE.Material).dispose();
    }
    this.room1HistoryBeamGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).geometry.dispose();
        const m = (child as THREE.Mesh).material;
        if (m instanceof THREE.MeshBasicMaterial) m.dispose();
      }
    });
  }
}
