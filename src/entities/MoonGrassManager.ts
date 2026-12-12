import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';
import { DungeonComplex } from '../world/DungeonLayout';

const PLANT_COUNT = 15;
const HARVEST_DURATION_SEC = 3.0;
const DISSOLVE_DURATION_SEC = 1.5;
const RESPAWN_DELAY_SEC = 30.0;

type PlantMatKind = 'dirtDark' | 'dirtLight' | 'stem' | 'leaf' | 'orbCyan' | 'orbLime';

interface DissolveMatSet {
  dirtDark: THREE.MeshStandardMaterial;
  dirtLight: THREE.MeshStandardMaterial;
  stem: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  orbCyan: THREE.MeshStandardMaterial;
  orbLime: THREE.MeshStandardMaterial;
}

interface HarvestBurstEffect {
  group: THREE.Group;
  flashSprite: THREE.Sprite;
  flashMat: THREE.SpriteMaterial;
  flashRing: THREE.Mesh;
  flashRingMat: THREE.MeshBasicMaterial;
  points: THREE.Points;
  pointsMat: THREE.ShaderMaterial;
  positions: Float32Array;
  velocities: Float32Array;
  phases: Float32Array;
  lifetimes: Float32Array;
  age: number;
  maxAge: number;
}

export interface MoonGrassPlant {
  id: number;
  root: THREE.Group;
  moundGroup: THREE.Group;
  crown: THREE.Group;
  gatherRing: THREE.Mesh;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  active: boolean;
  respawnTimer: number;
  spawnAnimTimer: number;
  dissolveTimer: number;
  dissolveMats: DissolveMatSet | null;
  harvestProgress: number; // 0..HARVEST_DURATION_SEC
  harvestTickSoundAccum: number;
  beingHarvestedThisFrame: boolean;
  slimeBiteTotal: number; // 0..3 strikes by slimes
  slimeBiteCounts: Map<number, number>; // per-slime strike counts for competition
  slimeHitShake: number; // visual tremble duration when struck by a slime
  swayPhase: number;
  glowSpriteMat: THREE.SpriteMaterial;
}

export class MoonGrassManager {
  public readonly group = new THREE.Group();
  public readonly plants: MoonGrassPlant[] = [];

  private dungeon: DungeonComplex;

  // Shared Geometries & Materials across all 15 plants for optimal VR framerate
  private geoMound: THREE.DodecahedronGeometry;
  private geoPebbleA: THREE.IcosahedronGeometry;
  private geoPebbleB: THREE.DodecahedronGeometry;
  private geoStem: THREE.CylinderGeometry;
  private geoTriLeaf: THREE.ConeGeometry;
  private geoOrb: THREE.SphereGeometry;
  private geoGatherRing: THREE.RingGeometry;

  private matDirtDark: THREE.MeshStandardMaterial;
  private matDirtLight: THREE.MeshStandardMaterial;
  private matStemGreen: THREE.MeshStandardMaterial;
  private matLeafEmerald: THREE.MeshStandardMaterial;
  private matOrbCyan: THREE.MeshStandardMaterial;
  private matOrbLime: THREE.MeshStandardMaterial;
  private matGatherRing: THREE.MeshBasicMaterial;
  private glowTex: THREE.CanvasTexture;

  // Shared floating progress bar sprite (moves cleanly over whichever plant is currently being gathered)
  private progressSprite: THREE.Sprite;
  private progressCanvas: HTMLCanvasElement;
  private progressCtx: CanvasRenderingContext2D;
  private progressTex: THREE.CanvasTexture;
  private lastDrawnPct = -1;
  private lastDrawnLang = '';
  private activeBursts: HarvestBurstEffect[] = [];

  constructor(dungeon: DungeonComplex) {
    this.dungeon = dungeon;
    this.group.name = 'Room6MoonGrassManager';

    this.geoMound = new THREE.DodecahedronGeometry(0.16, 0);
    this.geoPebbleA = new THREE.IcosahedronGeometry(0.048, 0);
    this.geoPebbleB = new THREE.DodecahedronGeometry(0.042, 0);
    this.geoStem = new THREE.CylinderGeometry(0.0085, 0.014, 1.0, 5);
    this.geoTriLeaf = new THREE.ConeGeometry(0.068, 0.115, 3);
    this.geoOrb = new THREE.SphereGeometry(0.036, 10, 8);
    this.geoGatherRing = new THREE.RingGeometry(0.24, 0.30, 28);

    this.matDirtDark = new THREE.MeshStandardMaterial({
      color: 0x4b3222,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    this.matDirtLight = new THREE.MeshStandardMaterial({
      color: 0x67442d,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
    });
    this.matStemGreen = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      emissive: 0x0f7640,
      emissiveIntensity: 0.45,
      roughness: 0.42,
      metalness: 0.05,
    });
    this.matLeafEmerald = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.62,
      roughness: 0.32,
      metalness: 0.12,
      flatShading: true,
    });
    this.matOrbCyan = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x22d3ee,
      emissiveIntensity: 2.1,
      roughness: 0.14,
      metalness: 0.05,
    });
    this.matOrbLime = new THREE.MeshStandardMaterial({
      color: 0x86efac,
      emissive: 0x4ade80,
      emissiveIntensity: 1.95,
      roughness: 0.15,
      metalness: 0.05,
    });
    this.matGatherRing = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.glowTex = this.createRadialGlowTex();

    // Floating 3D harvest progress bar
    this.progressCanvas = document.createElement('canvas');
    this.progressCanvas.width = 420;
    this.progressCanvas.height = 104;
    this.progressCtx = this.progressCanvas.getContext('2d')!;
    this.progressTex = new THREE.CanvasTexture(this.progressCanvas);
    this.progressTex.colorSpace = THREE.SRGBColorSpace;
    this.progressSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.progressTex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.progressSprite.scale.set(0.74, 0.185, 1);
    this.progressSprite.renderOrder = 22;
    this.progressSprite.visible = false;
    this.progressSprite.xb = { pointerEvents: 'none' };
    this.group.add(this.progressSprite);

    // Spawn 15 Moon Grass plants randomly across Room 6
    for (let i = 0; i < PLANT_COUNT; i++) {
      const pos = this.pickRandomRoom6Spot(null);
      const plant = this.buildPlant(i + 1, pos);
      this.plants.push(plant);
      this.group.add(plant.root);
    }
  }

  private createRadialGlowTex(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, 'rgba(134, 239, 172, 0.95)');
    g.addColorStop(0.35, 'rgba(34, 211, 238, 0.45)');
    g.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Picks a random walkable spot strictly inside Room 6, avoiding obstacles, doorways,
   * other active plants (>= 2.8m), and previous spot (>= 2.4m on respawn).
   */
  private pickRandomRoom6Spot(avoidPrevPos: THREE.Vector3 | null): THREE.Vector3 {
    const minDistPrev = avoidPrevPos ? 2.4 : 0;
    let fallback: THREE.Vector3 | null = null;

    for (let attempt = 0; attempt < 220; attempt++) {
      const x = 50.5 + Math.random() * 68.5; // Room 6 polygon X: [48..122]
      const z = -15.5 + Math.random() * 43.0; // Room 6 polygon Z: [-18..30]
      if (!this.dungeon.isPointInRoom6(x, z, 2.0)) continue;

      if (avoidPrevPos && Math.hypot(x - avoidPrevPos.x, z - avoidPrevPos.z) < minDistPrev) {
        continue;
      }

      if (!fallback) {
        fallback = new THREE.Vector3(x, this.dungeon.getFloorHeightAt(x, z), z);
      }

      let tooCloseToOther = false;
      const minSpacing = attempt < 130 ? 3.2 : 2.1;
      for (const other of this.plants) {
        if (!other.active) continue;
        if (Math.hypot(x - other.pos.x, z - other.pos.z) < minSpacing) {
          tooCloseToOther = true;
          break;
        }
      }
      if (tooCloseToOther) continue;

      return new THREE.Vector3(x, this.dungeon.getFloorHeightAt(x, z), z);
    }

    return fallback ?? new THREE.Vector3(84 + (Math.random() - 0.5) * 16, 0, 6 + (Math.random() - 0.5) * 14);
  }

  /**
   * Picks a random walkable destination inside Room 6 for wandering slimes,
   * preferring points at least 8m away from their current location.
   */
  public pickRandomWanderSpot(fromPos?: THREE.Vector3): THREE.Vector3 {
    let fallback: THREE.Vector3 | null = null;
    for (let attempt = 0; attempt < 90; attempt++) {
      const x = 50.5 + Math.random() * 68.5;
      const z = -15.5 + Math.random() * 43.0;
      if (!this.dungeon.isPointInRoom6(x, z, 1.85)) continue;
      const candidate = new THREE.Vector3(x, this.dungeon.getFloorHeightAt(x, z), z);
      if (!fallback) fallback = candidate;
      if (!fromPos || Math.hypot(x - fromPos.x, z - fromPos.z) >= 8.0) {
        return candidate;
      }
    }
    return fallback ?? new THREE.Vector3(84 + (Math.random() - 0.5) * 18, 0, 6 + (Math.random() - 0.5) * 14);
  }

  private buildPlant(id: number, pos: THREE.Vector3): MoonGrassPlant {
    const root = new THREE.Group();
    root.name = `MoonGrass_${id}`;
    root.position.copy(pos);
    root.rotation.y = Math.random() * Math.PI * 2;
    root.xb = { pointerEvents: 'none' };

    // 1. Small brown dirt mound ("бугорок") + 7 low-poly faceted soil pebbles protruding from floor
    const moundGroup = new THREE.Group();
    root.add(moundGroup);

    const mound = new THREE.Mesh(this.geoMound, this.matDirtDark);
    mound.userData.matKind = 'dirtDark' satisfies PlantMatKind;
    mound.scale.set(1.22, 0.34, 1.15);
    mound.position.y = 0.025;
    mound.receiveShadow = true;
    moundGroup.add(mound);

    for (let k = 0; k < 7; k++) {
      const ang = (k / 7) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const rad = 0.08 + Math.random() * 0.14;
      const matKind: PlantMatKind = k % 2 === 0 ? 'dirtLight' : 'dirtDark';
      const pebble = new THREE.Mesh(
        k % 2 === 0 ? this.geoPebbleA : this.geoPebbleB,
        matKind === 'dirtLight' ? this.matDirtLight : this.matDirtDark,
      );
      pebble.userData.matKind = matKind;
      pebble.position.set(
        Math.cos(ang) * rad,
        0.015 + Math.random() * 0.025,
        Math.sin(ang) * rad,
      );
      pebble.scale.set(
        0.75 + Math.random() * 0.7,
        0.48 + Math.random() * 0.45,
        0.75 + Math.random() * 0.7,
      );
      pebble.rotation.set(Math.random() * 2, Math.random() * 3, Math.random() * 2);
      moundGroup.add(pebble);
    }

    // 2. Moon Grass Crown (matches card artwork: stepped triangular emerald leaves + glowing orbs on stalks)
    const crown = new THREE.Group();
    root.add(crown);

    // Subtle glowing spore halo behind buds
    const glowSpriteMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(glowSpriteMat);
    halo.position.set(0, 0.44, 0);
    halo.scale.set(0.68, 0.68, 1);
    halo.xb = { pointerEvents: 'none' };
    crown.add(halo);

    // Central & left stepped origami-triangle emerald stalks (matching the stepped triangles in image!)
    const leafStalkConfigs = [
      { rotZ: 0.14, rotY: 0.25, height: 0.58, tiers: 5 },
      { rotZ: -0.34, rotY: 2.35, height: 0.46, tiers: 3 },
      { rotZ: 0.28, rotY: 4.35, height: 0.42, tiers: 3 },
    ];

    for (const cfg of leafStalkConfigs) {
      const stalkPivot = new THREE.Group();
      stalkPivot.rotation.y = cfg.rotY;
      stalkPivot.rotation.z = cfg.rotZ;

      const stem = new THREE.Mesh(this.geoStem, this.matStemGreen);
      stem.userData.matKind = 'stem' satisfies PlantMatKind;
      stem.scale.set(1.0, cfg.height, 1.0);
      stem.position.y = cfg.height * 0.5;
      stalkPivot.add(stem);

      // Stacked pairs / tiers of geometric faceted triangle leaves
      for (let t = 0; t < cfg.tiers; t++) {
        const frac = (t + 1) / cfg.tiers;
        const yPos = cfg.height * (0.30 + frac * 0.68);
        const leafScale = 1.08 - frac * 0.34;
        const leafL = new THREE.Mesh(this.geoTriLeaf, this.matLeafEmerald);
        leafL.userData.matKind = 'leaf' satisfies PlantMatKind;
        leafL.position.set(-0.025 * leafScale, yPos, 0);
        leafL.scale.set(leafScale, leafScale, leafScale * 0.24);
        leafL.rotation.set(0.15, 0.22, 0.52);
        stalkPivot.add(leafL);

        const leafR = new THREE.Mesh(this.geoTriLeaf, this.matLeafEmerald);
        leafR.userData.matKind = 'leaf' satisfies PlantMatKind;
        leafR.position.set(0.025 * leafScale, yPos - 0.015, 0);
        leafR.scale.set(leafScale * 0.92, leafScale * 0.92, leafScale * 0.24);
        leafR.rotation.set(-0.15, -0.22, -0.58);
        stalkPivot.add(leafR);
      }
      crown.add(stalkPivot);
    }

    // 5 slender curved stalks tipped with glowing cyan & emerald-lime spherical orbs
    const orbStalkConfigs = [
      { rotY: 0.65, tilt: 0.32, len: 0.54, cyan: true, orbScale: 1.15 },
      { rotY: 1.55, tilt: 0.24, len: 0.62, cyan: false, orbScale: 1.05 },
      { rotY: 2.75, tilt: 0.40, len: 0.44, cyan: true, orbScale: 0.85 },
      { rotY: 3.95, tilt: 0.36, len: 0.48, cyan: false, orbScale: 1.0 },
      { rotY: 5.20, tilt: 0.28, len: 0.50, cyan: true, orbScale: 0.92 },
    ];

    for (const ocfg of orbStalkConfigs) {
      const filament = new THREE.Group();
      filament.rotation.y = ocfg.rotY;
      filament.rotation.z = -ocfg.tilt;

      const stem = new THREE.Mesh(this.geoStem, this.matStemGreen);
      stem.userData.matKind = 'stem' satisfies PlantMatKind;
      stem.scale.set(0.62, ocfg.len, 0.62);
      stem.position.y = ocfg.len * 0.5;
      filament.add(stem);

      const orbKind: PlantMatKind = ocfg.cyan ? 'orbCyan' : 'orbLime';
      const orb = new THREE.Mesh(
        this.geoOrb,
        ocfg.cyan ? this.matOrbCyan : this.matOrbLime,
      );
      orb.userData.matKind = orbKind;
      orb.position.y = ocfg.len + 0.018;
      orb.scale.setScalar(ocfg.orbScale);
      filament.add(orb);

      crown.add(filament);
    }

    // Ground gather indicator ring (visible only while actively gathering)
    const gatherRing = new THREE.Mesh(this.geoGatherRing, this.matGatherRing);
    gatherRing.rotation.x = -Math.PI / 2;
    gatherRing.position.y = 0.035;
    gatherRing.visible = false;
    gatherRing.xb = { pointerEvents: 'none' };
    root.add(gatherRing);

    return {
      id,
      root,
      moundGroup,
      crown,
      gatherRing,
      pos: pos.clone(),
      prevPos: pos.clone(),
      active: true,
      respawnTimer: 0,
      spawnAnimTimer: 0,
      dissolveTimer: 0,
      dissolveMats: null,
      harvestProgress: 0,
      harvestTickSoundAccum: 0,
      beingHarvestedThisFrame: false,
      slimeBiteTotal: 0,
      slimeBiteCounts: new Map<number, number>(),
      slimeHitShake: 0,
      swayPhase: Math.random() * Math.PI * 2,
      glowSpriteMat,
    };
  }

  /**
   * Finds the nearest active Moon Grass plant reachable by a hand palm (touch) or aim ray.
   */
  public findCandidateNearPoint(
    worldPt: THREE.Vector3,
    maxDist = 0.55,
  ): MoonGrassPlant | null {
    let best: MoonGrassPlant | null = null;
    let bestD = maxDist;
    for (const p of this.plants) {
      if (!p.active) continue;
      // Measure distance to plant center (~0.32m above floor)
      const dx = worldPt.x - p.pos.x;
      const dy = worldPt.y - (p.pos.y + 0.30);
      const dz = worldPt.z - p.pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d <= bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  /**
   * Browser aim/proximity helper: checks if player is standing near or aiming close to a Moon Grass plant.
   */
  public findBrowserTarget(
    playerPos: THREE.Vector3,
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): MoonGrassPlant | null {
    let best: MoonGrassPlant | null = null;
    let bestScore = Infinity;

    for (const p of this.plants) {
      if (!p.active) continue;
      const horizDist = Math.hypot(playerPos.x - p.pos.x, playerPos.z - p.pos.z);
      if (horizDist > 2.35) continue;

      const cx = p.pos.x;
      const cy = p.pos.y + 0.34;
      const cz = p.pos.z;
      const toX = cx - rayOrigin.x;
      const toY = cy - rayOrigin.y;
      const toZ = cz - rayOrigin.z;
      const along = toX * rayDir.x + toY * rayDir.y + toZ * rayDir.z;
      if (along < 0.1 || along > 2.75) continue;

      const perpX = toX - rayDir.x * along;
      const perpY = toY - rayDir.y * along;
      const perpZ = toZ - rayDir.z * along;
      const perpDist = Math.hypot(perpX, perpY, perpZ);

      if (perpDist <= 0.56 || horizDist <= 1.25) {
        const score = perpDist + horizDist * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = p;
        }
      }
    }
    return best;
  }

  /**
   * Advances gathering on a target plant for this frame.
   * Returns `true` on the exact frame the 3-second gather completes!
   */
  public advanceGather(plant: MoonGrassPlant, dt: number): boolean {
    if (!plant.active) return false;
    plant.beingHarvestedThisFrame = true;
    const prevPct = Math.floor((plant.harvestProgress / HARVEST_DURATION_SEC) * 4);
    plant.harvestProgress = Math.min(HARVEST_DURATION_SEC, plant.harvestProgress + dt);
    const nextPct = Math.floor((plant.harvestProgress / HARVEST_DURATION_SEC) * 4);

    if (nextPct > prevPct && plant.harvestProgress < HARVEST_DURATION_SEC) {
      sfx.playChime(440 + nextPct * 65);
    }

    if (plant.harvestProgress >= HARVEST_DURATION_SEC) {
      // Completed 3-second gather! Start 1.5s melting/vaporizing dissolve + flash + particle burst
      plant.active = false;
      plant.gatherRing.visible = false;
      plant.harvestProgress = 0;
      plant.beingHarvestedThisFrame = false;
      plant.respawnTimer = RESPAWN_DELAY_SEC;
      plant.prevPos.copy(plant.pos);
      this.progressSprite.visible = false;
      this.startDissolveEffect(plant);
      sfx.playGrab();
      sfx.playChime(698.46);
      return true;
    }
    return false;
  }

  /**
   * Registers a single bite/strike from a hungry slime against a Moon Grass plant.
   * Requires 3 total strikes to consume the plant; if multiple slimes strike the same
   * plant, whichever slime landed the most hits wins the meal and healing effect.
   */
  public applySlimeBite(
    plant: MoonGrassPlant,
    slimeId: number,
  ): { consumed: boolean; winnerSlimeId: number | null } {
    if (!plant.active) {
      return { consumed: false, winnerSlimeId: null };
    }

    plant.slimeBiteTotal += 1;
    plant.slimeBiteCounts.set(slimeId, (plant.slimeBiteCounts.get(slimeId) ?? 0) + 1);
    plant.slimeHitShake = 0.28;
    this.spawnSlimeBiteSparks(plant.pos);

    if (plant.slimeBiteTotal >= 3) {
      let winnerSlimeId = slimeId;
      let bestHits = -1;
      for (const [id, hits] of plant.slimeBiteCounts.entries()) {
        if (hits > bestHits || (hits === bestHits && id === slimeId)) {
          bestHits = hits;
          winnerSlimeId = id;
        }
      }

      plant.active = false;
      plant.gatherRing.visible = false;
      plant.harvestProgress = 0;
      plant.beingHarvestedThisFrame = false;
      plant.slimeBiteTotal = 0;
      plant.slimeBiteCounts.clear();
      plant.slimeHitShake = 0;
      plant.respawnTimer = RESPAWN_DELAY_SEC;
      plant.prevPos.copy(plant.pos);
      if (this.progressSprite.visible) {
        this.progressSprite.visible = false;
      }
      this.startDissolveEffect(plant);
      return { consumed: true, winnerSlimeId };
    }

    return { consumed: false, winnerSlimeId: null };
  }

  private spawnSlimeBiteSparks(pos: THREE.Vector3) {
    const group = new THREE.Group();
    group.position.copy(pos);
    group.xb = { pointerEvents: 'none' };

    const flashMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0x86efac,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashSprite = new THREE.Sprite(flashMat);
    flashSprite.position.set(0, 0.34, 0);
    flashSprite.scale.setScalar(0.2);
    flashSprite.xb = { pointerEvents: 'none' };
    group.add(flashSprite);

    const flashRingMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashRing = new THREE.Mesh(this.geoGatherRing, flashRingMat);
    flashRing.rotation.x = -Math.PI / 2;
    flashRing.position.y = 0.08;
    flashRing.scale.setScalar(0.42);
    flashRing.xb = { pointerEvents: 'none' };
    group.add(flashRing);

    const count = 12;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const lifetimes = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color(0x4ade80),
      new THREE.Color(0x86efac),
      new THREE.Color(0x22c55e),
    ];

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r0 = Math.random() * 0.14;
      positions[i * 3] = Math.cos(ang) * r0;
      positions[i * 3 + 1] = 0.16 + Math.random() * 0.34;
      positions[i * 3 + 2] = Math.sin(ang) * r0;

      const outSpeed = 0.25 + Math.random() * 0.65;
      velocities[i * 3] = Math.cos(ang) * outSpeed;
      velocities[i * 3 + 1] = 0.35 + Math.random() * 0.7;
      velocities[i * 3 + 2] = Math.sin(ang) * outSpeed;

      phases[i] = Math.random() * Math.PI * 2;
      lifetimes[i] = 0.55 + Math.random() * 0.25;
      sizes[i] = 0.55 + Math.random() * 0.45;

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 2.0);

    const pointsMat = new THREE.ShaderMaterial({
      uniforms: { uFade: { value: 1.0 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute vec3 aColor;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp((34.0 * aSize) / max(0.45, -mvPosition.z), 2.5, 16.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFade;
        varying vec3 vColor;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float dist = length(d);
          if (dist > 0.5) discard;
          float core = smoothstep(0.5, 0.08, dist);
          vec3 col = mix(vColor, vec3(1.0), core * 0.45);
          gl_FragColor = vec4(col, core * uFade * 0.85);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geo, pointsMat);
    points.xb = { pointerEvents: 'none' };
    group.add(points);

    this.group.add(group);
    this.activeBursts.push({
      group,
      flashSprite,
      flashMat,
      flashRing,
      flashRingMat,
      points,
      pointsMat,
      positions,
      velocities,
      phases,
      lifetimes,
      age: 0,
      maxAge: 0.72,
    });
  }

  private startDissolveEffect(plant: MoonGrassPlant) {
    // 1. Swap to per-plant transparent cloned materials so only this plant melts & vaporizes cleanly
    this.cleanupPlantDissolveMaterials(plant);
    const makeDissolveClone = (base: THREE.MeshStandardMaterial) => {
      const m = base.clone();
      m.transparent = true;
      m.opacity = 1;
      m.depthWrite = false;
      return m;
    };
    const mats: DissolveMatSet = {
      dirtDark: makeDissolveClone(this.matDirtDark),
      dirtLight: makeDissolveClone(this.matDirtLight),
      stem: makeDissolveClone(this.matStemGreen),
      leaf: makeDissolveClone(this.matLeafEmerald),
      orbCyan: makeDissolveClone(this.matOrbCyan),
      orbLime: makeDissolveClone(this.matOrbLime),
    };
    plant.dissolveMats = mats;
    plant.dissolveTimer = DISSOLVE_DURATION_SEC;

    plant.root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const kind = mesh.userData.matKind as PlantMatKind | undefined;
      if (kind && mats[kind]) {
        mesh.material = mats[kind];
      }
    });

    // 2. Spawn luminous flash + flying & fading particle burst at the plant position
    const group = new THREE.Group();
    group.position.copy(plant.pos);
    group.xb = { pointerEvents: 'none' };

    const flashMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: 0xa7f3d0,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashSprite = new THREE.Sprite(flashMat);
    flashSprite.position.set(0, 0.36, 0);
    flashSprite.scale.setScalar(0.32);
    flashSprite.xb = { pointerEvents: 'none' };
    group.add(flashSprite);

    const flashRingMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flashRing = new THREE.Mesh(this.geoGatherRing, flashRingMat);
    flashRing.rotation.x = -Math.PI / 2;
    flashRing.position.y = 0.14;
    flashRing.scale.setScalar(0.65);
    flashRing.xb = { pointerEvents: 'none' };
    group.add(flashRing);

    const count = 38;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const lifetimes = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color(0x67e8f9),
      new THREE.Color(0x4ade80),
      new THREE.Color(0x86efac),
      new THREE.Color(0x22d3ee),
      new THREE.Color(0xfef08a),
    ];

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r0 = Math.random() * 0.22;
      positions[i * 3] = Math.cos(ang) * r0;
      positions[i * 3 + 1] = 0.08 + Math.random() * 0.56;
      positions[i * 3 + 2] = Math.sin(ang) * r0;

      const outSpeed = 0.35 + Math.random() * 0.95;
      velocities[i * 3] = Math.cos(ang) * outSpeed + (Math.random() - 0.5) * 0.25;
      velocities[i * 3 + 1] = 0.45 + Math.random() * 1.15;
      velocities[i * 3 + 2] = Math.sin(ang) * outSpeed + (Math.random() - 0.5) * 0.25;

      phases[i] = Math.random() * Math.PI * 2;
      lifetimes[i] = 1.35 + Math.random() * 0.7;
      sizes[i] = 0.75 + Math.random() * 0.75;

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 3.0);

    const pointsMat = new THREE.ShaderMaterial({
      uniforms: {
        uFade: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute vec3 aColor;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp((48.0 * aSize) / max(0.45, -mvPosition.z), 3.0, 22.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFade;
        varying vec3 vColor;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float dist = length(d);
          if (dist > 0.5) discard;
          float core = smoothstep(0.5, 0.05, dist);
          vec3 col = mix(vColor, vec3(1.0), core * 0.6);
          gl_FragColor = vec4(col, core * uFade * 0.96);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geo, pointsMat);
    points.xb = { pointerEvents: 'none' };
    group.add(points);

    this.group.add(group);
    this.activeBursts.push({
      group,
      flashSprite,
      flashMat,
      flashRing,
      flashRingMat,
      points,
      pointsMat,
      positions,
      velocities,
      phases,
      lifetimes,
      age: 0,
      maxAge: 2.05,
    });
  }

  private cleanupPlantDissolveMaterials(plant: MoonGrassPlant) {
    if (!plant.dissolveMats) return;
    plant.root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const kind = mesh.userData.matKind as PlantMatKind | undefined;
      if (kind === 'dirtDark') mesh.material = this.matDirtDark;
      else if (kind === 'dirtLight') mesh.material = this.matDirtLight;
      else if (kind === 'stem') mesh.material = this.matStemGreen;
      else if (kind === 'leaf') mesh.material = this.matLeafEmerald;
      else if (kind === 'orbCyan') mesh.material = this.matOrbCyan;
      else if (kind === 'orbLime') mesh.material = this.matOrbLime;
    });
    plant.dissolveMats.dirtDark.dispose();
    plant.dissolveMats.dirtLight.dispose();
    plant.dissolveMats.stem.dispose();
    plant.dissolveMats.leaf.dispose();
    plant.dissolveMats.orbCyan.dispose();
    plant.dissolveMats.orbLime.dispose();
    plant.dissolveMats = null;
  }

  private disposeBurstAt(idx: number) {
    const b = this.activeBursts[idx];
    this.group.remove(b.group);
    b.flashMat.dispose();
    b.flashRingMat.dispose();
    b.points.geometry.dispose();
    b.pointsMat.dispose();
    this.activeBursts.splice(idx, 1);
  }

  private drawProgressBar(progressRatio: number) {
    const pct = Math.min(100, Math.max(0, Math.round(progressRatio * 100)));
    const langCode = i18n.code;
    if (pct === this.lastDrawnPct && langCode === this.lastDrawnLang) return;
    this.lastDrawnPct = pct;
    this.lastDrawnLang = langCode;

    const ctx = this.progressCtx;
    const w = this.progressCanvas.width;
    const h = this.progressCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Outer dark pill-free beveled panel
    ctx.fillStyle = 'rgba(5, 16, 28, 0.92)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 16, 12);
    ctx.fill();
    ctx.stroke();

    // Label + %
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 24px Inter, "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(i18n.lang.loot.harvestingLabel, 24, 18, w - 110);

    ctx.fillStyle = '#86efac';
    ctx.textAlign = 'right';
    ctx.fillText(`${pct}%`, w - 24, 18);

    // Progress bar track
    const barX = 24;
    const barY = 56;
    const barW = w - 48;
    const barH = 26;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 6);
    ctx.fill();
    ctx.stroke();

    // Progress bar glowing fill
    const fillW = Math.max(0, (barW - 6) * progressRatio);
    if (fillW > 2) {
      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, '#16a34a');
      grad.addColorStop(0.55, '#4ade80');
      grad.addColorStop(1, '#22d3ee');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(barX + 3, barY + 3, fillW, barH - 6, 4);
      ctx.fill();
    }

    this.progressTex.needsUpdate = true;
  }

  public update(elapsed: number, dt: number) {
    let activeBarPlant: MoonGrassPlant | null = null;

    for (const p of this.plants) {
      // 1.5-second plant melting & vaporizing transition right after harvest
      if (p.dissolveTimer > 0) {
        p.dissolveTimer = Math.max(0, p.dissolveTimer - dt);
        const t = 1 - p.dissolveTimer / DISSOLVE_DURATION_SEC; // 0 -> 1
        const meltScaleY = Math.max(0.02, 1 - Math.pow(t, 1.25) * 0.96);
        const meltScaleXZ = 1 + Math.sin(t * Math.PI) * 0.14 - t * 0.24;
        p.crown.scale.set(meltScaleXZ, meltScaleY, meltScaleXZ);
        p.crown.position.y = -t * 0.06;

        const foliageAlpha = Math.pow(Math.max(0, 1 - t), 1.3);
        const dirtAlpha = THREE.MathUtils.clamp(1 - Math.max(0, t - 0.35) / 0.65, 0, 1);
        p.moundGroup.scale.set(1, Math.max(0.08, dirtAlpha), 1);
        p.glowSpriteMat.opacity = 0.85 * foliageAlpha;

        if (p.dissolveMats) {
          p.dissolveMats.stem.opacity = foliageAlpha;
          p.dissolveMats.leaf.opacity = foliageAlpha;
          p.dissolveMats.orbCyan.opacity = foliageAlpha;
          p.dissolveMats.orbLime.opacity = foliageAlpha;
          p.dissolveMats.stem.emissiveIntensity = 0.45 + t * 1.4;
          p.dissolveMats.leaf.emissiveIntensity = 0.62 + t * 1.6;
          p.dissolveMats.orbCyan.emissiveIntensity = 2.1 + t * 1.8;
          p.dissolveMats.orbLime.emissiveIntensity = 1.95 + t * 1.8;
          p.dissolveMats.dirtDark.opacity = dirtAlpha;
          p.dissolveMats.dirtLight.opacity = dirtAlpha;
        }

        if (p.dissolveTimer === 0) {
          p.root.visible = false;
          p.crown.scale.set(1, 1, 1);
          p.crown.position.set(0, 0, 0);
          p.moundGroup.scale.set(1, 1, 1);
          this.cleanupPlantDissolveMaterials(p);
        }
      }

      if (!p.active) {
        if (p.respawnTimer > 0) {
          p.respawnTimer = Math.max(0, p.respawnTimer - dt);
          if (p.respawnTimer === 0) {
            // Respawn after 30s at a new random Room 6 spot (>= 2.4m away from old spot)
            const nextPos = this.pickRandomRoom6Spot(p.prevPos);
            p.pos.copy(nextPos);
            p.root.position.copy(nextPos);
            p.root.rotation.y = Math.random() * Math.PI * 2;
            p.crown.scale.set(1, 1, 1);
            p.crown.position.set(0, 0, 0);
            p.moundGroup.scale.set(1, 1, 1);
            this.cleanupPlantDissolveMaterials(p);
            p.root.scale.setScalar(0.12);
            p.root.visible = true;
            p.active = true;
            p.spawnAnimTimer = 0.45;
            p.harvestProgress = 0;
            p.slimeBiteTotal = 0;
            p.slimeBiteCounts.clear();
            p.slimeHitShake = 0;
          }
        }
        continue;
      }

      if (p.spawnAnimTimer > 0) {
        p.spawnAnimTimer = Math.max(0, p.spawnAnimTimer - dt);
        const t = 1 - p.spawnAnimTimer / 0.45;
        p.root.scale.setScalar(0.12 + 0.88 * (1 - Math.pow(1 - t, 3)));
      }

      if (p.slimeHitShake > 0) {
        p.slimeHitShake = Math.max(0, p.slimeHitShake - dt);
      }

      // Decay gather progress cleanly if player released fist / stepped away early
      if (!p.beingHarvestedThisFrame && p.harvestProgress > 0) {
        p.harvestProgress = Math.max(0, p.harvestProgress - dt * 1.9);
      }
      p.beingHarvestedThisFrame = false;

      // Gentle sway & gather / slime-bite quiver
      const hitShaking = p.slimeHitShake > 0;
      const swayAmp = hitShaking ? 0.16 : p.harvestProgress > 0 ? 0.08 : 0.032;
      const swayFreq = hitShaking ? 28.0 : p.harvestProgress > 0 ? 18.0 : 1.6;
      p.crown.rotation.z = Math.sin(elapsed * swayFreq + p.swayPhase) * swayAmp;
      p.crown.rotation.x = Math.cos(elapsed * (swayFreq * 0.8) + p.swayPhase) * swayAmp * 0.7;

      // Pulse glow halo
      p.glowSpriteMat.opacity = 0.56 + Math.sin(elapsed * 2.4 + p.swayPhase) * 0.18;

      if (p.harvestProgress > 0) {
        p.gatherRing.visible = true;
        const ratio = p.harvestProgress / HARVEST_DURATION_SEC;
        p.gatherRing.scale.setScalar(0.85 + ratio * 0.55);
        p.gatherRing.rotation.z += dt * 3.0;
        if (!activeBarPlant || p.harvestProgress > activeBarPlant.harvestProgress) {
          activeBarPlant = p;
        }
      } else {
        p.gatherRing.visible = false;
      }
    }

    // Update harvest flash & evaporating flying particle bursts
    for (let i = this.activeBursts.length - 1; i >= 0; i--) {
      const b = this.activeBursts[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.disposeBurstAt(i);
        continue;
      }

      // Short bright flash (0..0.42s)
      if (b.age < 0.42) {
        const ft = b.age / 0.42;
        b.flashSprite.visible = true;
        b.flashSprite.scale.setScalar(0.32 + Math.sin(ft * Math.PI * 0.6) * 0.92);
        b.flashMat.opacity = 0.95 * (1 - ft * ft);
      } else {
        b.flashSprite.visible = false;
      }

      // Expanding thin light ring (0..0.52s)
      if (b.age < 0.52) {
        const rt = b.age / 0.52;
        b.flashRing.visible = true;
        b.flashRing.scale.setScalar(0.65 + rt * 1.9);
        b.flashRingMat.opacity = 0.88 * (1 - rt);
      } else {
        b.flashRing.visible = false;
      }

      // Flying & fluttering vaporized particles
      const drag = Math.exp(-1.55 * dt);
      const count = b.phases.length;
      for (let k = 0; k < count; k++) {
        const ix = k * 3;
        const flutter = elapsed * 4.2 + b.phases[k];
        b.velocities[ix] = b.velocities[ix] * drag + Math.cos(flutter) * 0.35 * dt;
        b.velocities[ix + 1] = b.velocities[ix + 1] * Math.exp(-0.65 * dt) + 0.18 * dt;
        b.velocities[ix + 2] = b.velocities[ix + 2] * drag + Math.sin(flutter) * 0.35 * dt;

        b.positions[ix] += b.velocities[ix] * dt;
        b.positions[ix + 1] += b.velocities[ix + 1] * dt;
        b.positions[ix + 2] += b.velocities[ix + 2] * dt;
      }
      const posAttr = b.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;

      const fadeProgress = b.age / b.maxAge;
      b.pointsMat.uniforms.uFade.value = Math.pow(Math.max(0, 1 - fadeProgress), 1.45);
    }

    if (activeBarPlant) {
      const ratio = activeBarPlant.harvestProgress / HARVEST_DURATION_SEC;
      this.drawProgressBar(ratio);
      this.progressSprite.visible = true;
      this.progressSprite.position.set(
        activeBarPlant.pos.x,
        activeBarPlant.pos.y + 0.94,
        activeBarPlant.pos.z,
      );
    } else {
      this.progressSprite.visible = false;
    }
  }

  public dispose() {
    for (let i = this.activeBursts.length - 1; i >= 0; i--) {
      this.disposeBurstAt(i);
    }
    this.geoMound.dispose();
    this.geoPebbleA.dispose();
    this.geoPebbleB.dispose();
    this.geoStem.dispose();
    this.geoTriLeaf.dispose();
    this.geoOrb.dispose();
    this.geoGatherRing.dispose();

    this.matDirtDark.dispose();
    this.matDirtLight.dispose();
    this.matStemGreen.dispose();
    this.matLeafEmerald.dispose();
    this.matOrbCyan.dispose();
    this.matOrbLime.dispose();
    this.matGatherRing.dispose();
    this.glowTex.dispose();
    this.progressTex.dispose();
    (this.progressSprite.material as THREE.Material).dispose();
    for (const p of this.plants) {
      this.cleanupPlantDissolveMaterials(p);
      p.glowSpriteMat.dispose();
    }
  }
}
