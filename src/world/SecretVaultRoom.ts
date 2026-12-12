import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';
import { SecretRarity } from '../inventory/PlayerRpgSystem';
import { ProceduralTexturePack } from '../textures/proceduralTextures';
import {
  ChestLockPuzzle3D,
  ChestPuzzleAction,
} from './ChestLockPuzzle3D';
import { SECRET_RARITY_HEX } from './DungeonLayout';

export const SECRET_VAULT_DURATION_SEC = 600; // 10 minutes inside Secret Vault
export const SECRET_GAS_KILL_DURATION_SEC = 3.8; // Unavoidable lethal gas fill duration
export const SECRET_LOCKPICK_SPAWN_COUNT = 10;

const LOCKPICK_SPAWN_SPOTS: [number, number, number][] = [
  [-5.8, 0.04, -5.6],
  [5.8, 0.04, -5.6],
  [-5.15, 0.04, -1.75],
  [5.15, 0.04, -1.8],
  [-5.15, 0.04, 1.85],
  [5.15, 0.04, 1.1],
  [-3.6, 0.04, 5.2],
  [-1.6, 0.04, 6.2],
  [1.8, 0.04, 6.1],
  [-3.25, 0.16, -4.15],
  [3.25, 0.16, -4.15],
  [-2.8, 0.04, 1.6],
  [2.9, 0.04, -1.2],
  [-0.45, 0.04, -2.35],
  [4.1, 0.04, 3.6],
  [-4.6, 0.04, 4.4],
];

export type SecretChestPhase = 'locked' | 'picking' | 'opened' | 'looted';

export type ChestInteractionResult =
  | { kind: 'none' }
  | { kind: 'openedPrompt' }
  | { kind: 'useLockpick' }
  | { kind: 'noLockpicks' }
  | { kind: 'magicNotReady' }
  | { kind: 'lockFailed' }
  | { kind: 'unlocked'; rarity: SecretRarity; xpGain: number };

interface LockpickPickup {
  mesh: THREE.Group;
  collected: boolean;
  phase: number;
}

const _tmpVec = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();

export class SecretVaultRoom {
  public readonly group = new THREE.Group();
  public readonly halfSize = 7.5; // Exact 15.0 m x 15.0 m vault
  public readonly ceilingHeight = 9.5;
  public readonly arrivalPos = new THREE.Vector3(0, 0, 5.3);
  public readonly chestPos = new THREE.Vector3(0, 0.36, -4.9);
  public readonly exitCrystalPos = new THREE.Vector3(5.35, 0, 5.35);

  private textures: ProceduralTexturePack;
  private floorTex!: THREE.CanvasTexture;
  private lockCrestMat!: THREE.MeshStandardMaterial;
  private lockCrestLight!: THREE.PointLight;
  private rarityCrystalMat!: THREE.MeshBasicMaterial;

  // Animated chest lid & loot crystal
  private chestLidPivot = new THREE.Group();
  private lidOpenProgress = 0;
  private lootGroup = new THREE.Group();
  private lootMesh!: THREE.Mesh;
  private lootHalo!: THREE.Mesh;

  // Custom 3D Sphere + Edge-On Safe Wheels Lockpicking Rig
  public readonly lockPuzzle: ChestLockPuzzle3D;

  // 10 Scattered Silver Lockpick Pickups
  private lockpickItems: LockpickPickup[] = [];
  private lockpickMat!: THREE.MeshStandardMaterial;
  private lockpickRingMat!: THREE.MeshBasicMaterial;

  // Ceiling crystal & Green exit crystal
  private ceilingCrystalGroup = new THREE.Group();
  private exitCrystalGroup = new THREE.Group();
  private exitHaloRing!: THREE.Mesh;
  private exitSignSprite!: THREE.Sprite;
  private exitSparks!: THREE.Points;
  private exitSparkMeta: { angle: number; radius: number; speed: number; phase: number }[] = [];
  private exitLight!: THREE.PointLight;
  private exitCrystalMat!: THREE.MeshStandardMaterial;

  // Vault architecture lights/materials shifted during toxic gas phase
  private energyCyanMat!: THREE.MeshStandardMaterial;
  private blueCrystalMat!: THREE.MeshStandardMaterial;
  private centerLight!: THREE.PointLight;
  private northLight!: THREE.PointLight;
  private westLight!: THREE.PointLight;
  private eastLight!: THREE.PointLight;

  // Floating 3D Vault 10-minute countdown plaque
  private timerCanvas!: HTMLCanvasElement;
  private timerCtx!: CanvasRenderingContext2D;
  private timerTex!: THREE.CanvasTexture;
  private timerMesh!: THREE.Mesh;
  private lastTimerDrawnSec = -1;

  // Toxic gas fill & swirling atmosphere
  private gasCloudPoints!: THREE.Points;
  private gasCloudMat!: THREE.PointsMaterial;
  private gasCloudMeta: { x: number; z: number; speed: number; phase: number; sway: number }[] = [];
  private gasVeilGroup = new THREE.Group();
  private gasVeilMats: THREE.MeshBasicMaterial[] = [];

  // Dynamic lockpicking & vault state
  public rarity: SecretRarity = 'white';
  public phase: SecretChestPhase = 'locked';
  private lockLevel = 1;
  private touchCooldown = 0;

  private vaultRemaining = SECRET_VAULT_DURATION_SEC;
  private gasActive = false;
  private gasElapsed = 0;
  private gasDeathFired = false;

  // Static obstacles (chest dais, urns, 6 crystal pedestals, exit pedestal)
  private obstacles: { cx: number; cz: number; radius: number }[] = [];
  private disposables: { dispose: () => void }[] = [];

  constructor(textures: ProceduralTexturePack) {
    this.textures = textures;
    this.group.name = 'SecretVaultRoom';
    this.group.visible = false;
    this.buildArchitecture();
    this.buildChest();
    this.lockPuzzle = new ChestLockPuzzle3D();
    this.group.add(this.lockPuzzle.group);
    this.buildLockpickPool();
    this.buildGreenExitCrystal();
    this.buildTimerPlaque();
    this.buildToxicGasSystem();
  }

  public getRarityLabel(r: SecretRarity = this.rarity): string {
    switch (r) {
      case 'white':
        return i18n.lang.secret.rarityWhite;
      case 'green':
        return i18n.lang.secret.rarityGreen;
      case 'blue':
        return i18n.lang.secret.rarityBlue;
      case 'purple':
        return i18n.lang.secret.rarityPurple;
      case 'gold':
        return i18n.lang.secret.rarityGold;
    }
  }

  public configureForRun(rarity: SecretRarity, lockpickingLevel: number) {
    this.rarity = rarity;
    this.lockLevel = Math.max(1, lockpickingLevel);
    this.phase = 'locked';
    this.lidOpenProgress = 0;
    this.chestLidPivot.rotation.x = 0;
    this.lockPuzzle.close();
    this.lootGroup.visible = false;
    this.touchCooldown = 0.25;

    this.vaultRemaining = SECRET_VAULT_DURATION_SEC;
    this.gasActive = false;
    this.gasElapsed = 0;
    this.gasDeathFired = false;
    this.resetAtmosphere();
    this.redrawTimerPlaque(true);

    const hex = SECRET_RARITY_HEX[rarity];
    this.lockCrestMat.color.setHex(hex);
    this.lockCrestMat.emissive.setHex(hex);
    this.lockCrestLight.color.setHex(hex);
    (this.lootMesh.material as THREE.MeshStandardMaterial).color.setHex(hex);
    (this.lootMesh.material as THREE.MeshStandardMaterial).emissive.setHex(hex);
    (this.lootHalo.material as THREE.MeshBasicMaterial).color.setHex(hex);

    this.scatterLockpicks();
  }

  public getRemainingSeconds(): number {
    return this.vaultRemaining;
  }

  public isGasActive(): boolean {
    return this.gasActive;
  }

  public getGasProgress(): number {
    if (!this.gasActive) return 0;
    return THREE.MathUtils.clamp(this.gasElapsed / SECRET_GAS_KILL_DURATION_SEC, 0, 1);
  }

  public resetAtmosphere() {
    this.gasActive = false;
    this.gasElapsed = 0;
    this.gasDeathFired = false;
    if (this.gasCloudPoints) this.gasCloudPoints.visible = false;
    if (this.gasVeilGroup) this.gasVeilGroup.visible = false;
    if (this.gasCloudMat) this.gasCloudMat.opacity = 0;
    for (const m of this.gasVeilMats) m.opacity = 0;

    if (this.energyCyanMat) {
      this.energyCyanMat.color.setHex(0x38bdf8);
      this.energyCyanMat.emissive.setHex(0x0ea5e9);
      this.energyCyanMat.emissiveIntensity = 2.2;
    }
    if (this.blueCrystalMat) {
      this.blueCrystalMat.emissive.setHex(0x38bdf8);
      this.blueCrystalMat.emissiveIntensity = 1.5;
    }
    if (this.centerLight) {
      this.centerLight.color.setHex(0x7dd3fc);
      this.centerLight.intensity = 28;
    }
    if (this.northLight) {
      this.northLight.color.setHex(0xbae6fd);
      this.northLight.intensity = 18;
    }
    if (this.westLight) {
      this.westLight.color.setHex(0xc084fc);
      this.westLight.intensity = 11;
    }
    if (this.eastLight) {
      this.eastLight.color.setHex(0xc084fc);
      this.eastLight.intensity = 11;
    }
    if (this.exitCrystalMat) {
      this.exitCrystalMat.emissive.setHex(0x059669);
      this.exitCrystalMat.emissiveIntensity = 2.1;
      this.exitCrystalMat.opacity = 0.92;
    }
    if (this.exitSignSprite) {
      this.exitSignSprite.visible = true;
    }
    if (this.lockCrestMat) {
      const hex = SECRET_RARITY_HEX[this.rarity];
      this.lockCrestMat.color.setHex(hex);
      this.lockCrestMat.emissive.setHex(hex);
      this.lockCrestMat.emissiveIntensity = 1.85;
    }
    if (this.lockCrestLight) {
      this.lockCrestLight.color.setHex(SECRET_RARITY_HEX[this.rarity]);
      this.lockCrestLight.intensity = 12;
    }
  }

  public updateLockLevel(lockpickingLevel: number) {
    this.lockLevel = Math.max(1, lockpickingLevel);
    this.lockPuzzle.updateLockLevel(this.lockLevel);
  }

  private createVaultFloorTexture(): THREE.CanvasTexture {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const cy = size * 0.5;

    // 1. White-grey marble base
    ctx.fillStyle = '#dde4ef';
    ctx.fillRect(0, 0, size, size);
    const bgGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, size * 0.7);
    bgGrad.addColorStop(0, '#eef3fa');
    bgGrad.addColorStop(0.65, '#cfd9e8');
    bgGrad.addColorStop(1, '#b6c4d9');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle marble veining
    ctx.strokeStyle = 'rgba(110, 128, 158, 0.25)';
    for (let i = 0; i < 42; i++) {
      ctx.beginPath();
      let vx = Math.random() * size;
      let vy = Math.random() * size;
      ctx.moveTo(vx, vy);
      for (let s = 0; s < 10; s++) {
        vx += (Math.random() - 0.4) * 90;
        vy += (Math.random() - 0.5) * 90;
        ctx.lineTo(vx, vy);
      }
      ctx.lineWidth = 0.8 + Math.random() * 1.6;
      ctx.stroke();
    }

    // 2. Dark obsidian marble border frame & geometric cross bands (matching blueprint)
    const pad = 74;
    ctx.strokeStyle = '#182235';
    ctx.lineWidth = 42;
    ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);

    ctx.strokeStyle = '#182235';
    ctx.lineWidth = 24;
    // Cardinal dark strips
    ctx.beginPath();
    ctx.moveTo(cx, pad);
    ctx.lineTo(cx, size - pad);
    ctx.moveTo(pad, cy);
    ctx.lineTo(size - pad, cy);
    ctx.stroke();

    // Inner square grid framing
    const innerPad = 196;
    ctx.strokeStyle = '#202d44';
    ctx.lineWidth = 14;
    ctx.strokeRect(innerPad, innerPad, size - innerPad * 2, size - innerPad * 2);

    // Gold filigree outlines
    ctx.strokeStyle = '#d4af5f';
    ctx.lineWidth = 5;
    ctx.strokeRect(pad - 21, pad - 21, size - (pad - 21) * 2, size - (pad - 21) * 2);
    ctx.strokeRect(pad + 21, pad + 21, size - (pad + 21) * 2, size - (pad + 21) * 2);
    ctx.strokeRect(innerPad - 8, innerPad - 8, size - (innerPad - 8) * 2, size - (innerPad - 8) * 2);

    // Glowing cyan border seams
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);

    // 3. Central star-compass mandala
    ctx.save();
    ctx.translate(cx, cy);

    // Outer dark marble medallion ring
    ctx.fillStyle = '#162033';
    ctx.beginPath();
    ctx.arc(0, 0, 215, 0, Math.PI * 2);
    ctx.fill();

    // Glowing cyan & gold concentric rings
    const rings: [number, string, number][] = [
      [215, '#d4af5f', 7],
      [196, '#38bdf8', 5],
      [152, '#d4af5f', 5],
      [134, '#38bdf8', 4],
      [82, '#d4af5f', 4],
    ];
    for (const [r, col, lw] of rings) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 8-point compass rose star
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const rad = i % 4 === 0 ? 178 : i % 2 === 0 ? 115 : 46;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright cyan core diamond
    ctx.fillStyle = '#bae6fd';
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(34, 0);
    ctx.lineTo(0, 34);
    ctx.lineTo(-34, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  private buildArchitecture() {
    const H = this.ceilingHeight;
    const half = this.halfSize;

    const whiteMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.whiteMarble,
      roughness: 0.28,
      metalness: 0.1,
    });
    const darkMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.darkMarble,
      roughness: 0.24,
      metalness: 0.22,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: this.textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    this.textures.bindMaterialTex(goldMat, 'goldTex', ['map']);
    this.energyCyanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.2,
      roughness: 0.15,
      metalness: 0.1,
    });
    const energyCyanMat = this.energyCyanMat;
    const bannerMat = new THREE.MeshStandardMaterial({
      map: this.textures.bannerTex,
      roughness: 0.65,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x164e34,
      roughness: 0.72,
      metalness: 0.05,
    });
    this.blueCrystalMat = new THREE.MeshStandardMaterial({
      map: this.textures.blueCrystalTex,
      emissiveMap: this.textures.blueCrystalTex,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.12,
      metalness: 0.22,
    });
    const blueCrystalMat = this.blueCrystalMat;
    const purpleCrystalMat = new THREE.MeshStandardMaterial({
      map: this.textures.purpleCrystalTex,
      emissiveMap: this.textures.purpleCrystalTex,
      emissive: 0xa855f7,
      emissiveIntensity: 1.5,
      roughness: 0.14,
      metalness: 0.22,
    });
    this.textures.bindMaterialTex(blueCrystalMat, 'blueCrystalTex', ['map', 'emissiveMap']);
    this.textures.bindMaterialTex(purpleCrystalMat, 'purpleCrystalTex', ['map', 'emissiveMap']);

    this.floorTex = this.createVaultFloorTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorTex,
      roughness: 0.16,
      metalness: 0.34,
      envMapIntensity: 1.25,
    });

    this.disposables.push(
      whiteMarbleMat,
      darkMarbleMat,
      goldMat,
      energyCyanMat,
      bannerMat,
      foliageMat,
      blueCrystalMat,
      purpleCrystalMat,
      this.floorTex,
      floorMat,
    );

    // 1. 15.0m x 15.0m Marble & Mandala Floor
    const floorGeo = new THREE.PlaneGeometry(half * 2, half * 2);
    floorGeo.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    this.group.add(floor);
    this.disposables.push(floorGeo);

    // Ceiling slab
    const ceilGeo = new THREE.PlaneGeometry(half * 2 + 0.5, half * 2 + 0.5);
    ceilGeo.rotateX(Math.PI / 2);
    const ceiling = new THREE.Mesh(ceilGeo, darkMarbleMat);
    ceiling.position.y = H;
    this.group.add(ceiling);
    this.disposables.push(ceilGeo);

    // 2. Perimeter 15m x 15m walls + seamless tiled gold plinth + cornice
    const makeTiledBox = (w: number, h: number, d: number, tileM = 1.2) => {
      const box = new THREE.BoxGeometry(w, h, d);
      const uv = box.attributes.uv as THREE.BufferAttribute;
      const norm = box.attributes.normal as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const nx = Math.abs(norm.getX(i));
        const ny = Math.abs(norm.getY(i));
        const uScale = nx > 0.5 ? d / tileM : w / tileM;
        const vScale = ny > 0.5 ? d / tileM : h / tileM;
        uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
      }
      uv.needsUpdate = true;
      return box;
    };

    const wallThickness = 0.5;
    const makeWall = (w: number, d: number, x: number, z: number, rotY = 0) => {
      const geo = new THREE.BoxGeometry(w, H, d);
      const wall = new THREE.Mesh(geo, whiteMarbleMat);
      wall.position.set(x, H * 0.5, z);
      wall.rotation.y = rotY;
      this.group.add(wall);

      const plinthGeo = makeTiledBox(w + 0.12, 0.45, d + 0.18, 1.2);
      const plinth = new THREE.Mesh(plinthGeo, goldMat);
      plinth.position.set(x, 0.225, z);
      plinth.rotation.y = rotY;
      this.group.add(plinth);

      const corniceGeo = makeTiledBox(w + 0.14, 0.4, d + 0.2, 1.2);
      const cornice = new THREE.Mesh(corniceGeo, goldMat);
      cornice.position.set(x, H - 0.2, z);
      cornice.rotation.y = rotY;
      this.group.add(cornice);

      this.disposables.push(geo, plinthGeo, corniceGeo);
    };

    makeWall(half * 2 + 0.5, wallThickness, 0, -half); // North
    makeWall(half * 2 + 0.5, wallThickness, 0, half); // South
    makeWall(wallThickness, half * 2 + 0.5, -half, 0); // West
    makeWall(wallThickness, half * 2 + 0.5, half, 0); // East

    // Chamfered corner wall piers (4 corners)
    const chamferGeo = new THREE.BoxGeometry(3.2, H, 0.55);
    const cornerCoords: [number, number, number][] = [
      [-half + 1.05, -half + 1.05, Math.PI / 4],
      [half - 1.05, -half + 1.05, -Math.PI / 4],
      [-half + 1.05, half - 1.05, -Math.PI / 4],
      [half - 1.05, half - 1.05, Math.PI / 4],
    ];
    for (const [cx, cz, ry] of cornerCoords) {
      const m = new THREE.Mesh(chamferGeo, darkMarbleMat);
      m.position.set(cx, H * 0.5, cz);
      m.rotation.y = ry;
      this.group.add(m);
    }
    this.disposables.push(chamferGeo);

    // 3. Ornate Columns along North/South/East/West bays
    const colBaseGeo = new THREE.CylinderGeometry(0.42, 0.5, 0.65, 12);
    const colShaftGeo = new THREE.CylinderGeometry(0.3, 0.34, H - 1.5, 16);
    const colCapGeo = new THREE.CylinderGeometry(0.52, 0.34, 0.65, 12);
    const colTrimGeo = new THREE.TorusGeometry(0.38, 0.04, 8, 20);
    this.disposables.push(colBaseGeo, colShaftGeo, colCapGeo, colTrimGeo);

    const colCoords: [number, number][] = [
      [-1.85, -6.95],
      [1.85, -6.95],
      [-4.35, -6.95],
      [4.35, -6.95],
      [-6.95, -2.0],
      [-6.95, 2.0],
      [6.95, -2.0],
      [6.95, 2.0],
      [-2.1, 6.95],
      [2.1, 6.95],
    ];
    for (const [cx, cz] of colCoords) {
      const col = new THREE.Group();
      col.position.set(cx, 0, cz);
      const b = new THREE.Mesh(colBaseGeo, darkMarbleMat);
      b.position.y = 0.325;
      const s = new THREE.Mesh(colShaftGeo, whiteMarbleMat);
      s.position.y = H * 0.5;
      const cap = new THREE.Mesh(colCapGeo, goldMat);
      cap.position.y = H - 0.5;
      const ring = new THREE.Mesh(colTrimGeo, energyCyanMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = H * 0.52;
      col.add(b, s, cap, ring);
      this.group.add(col);
    }

    // 4. Recessed glowing cyan niches along North centerpiece, West, East, and South arch
    const makeGlowNiche = (x: number, z: number, rotY: number, w: number, h: number) => {
      const g = new THREE.Group();
      g.position.set(x, h * 0.5 + 0.55, z);
      g.rotation.y = rotY;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.36, h + 0.36, 0.14), goldMat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.16), darkMarbleMat);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.72, h * 0.82), energyCyanMat);
      glow.position.z = 0.1;
      g.add(frame, back, glow);
      this.group.add(g);
      this.disposables.push(frame.geometry, back.geometry, glow.geometry);
    };
    makeGlowNiche(0, -7.22, 0, 2.5, 4.6); // North main shrine backdrop
    makeGlowNiche(-7.22, -3.5, Math.PI / 2, 1.8, 4.2);
    makeGlowNiche(-7.22, 0, Math.PI / 2, 1.8, 2.9); // Shorter West center niche so centered banner hangs cleanly above
    makeGlowNiche(-7.22, 3.5, Math.PI / 2, 1.8, 4.2);
    makeGlowNiche(7.22, -3.5, -Math.PI / 2, 1.8, 4.2);
    makeGlowNiche(7.22, 0, -Math.PI / 2, 1.8, 2.9); // Shorter East center niche so centered banner hangs cleanly above
    makeGlowNiche(0, 7.22, Math.PI, 2.8, 4.2); // South entrance arch backdrop

    // Royal blue & gold 8-point star banners: centered in North bays and dead-center (z = 0) on West & East walls
    const bannerGeo = new THREE.PlaneGeometry(1.1, 2.8);
    const rodGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.28, 10);
    rodGeo.rotateZ(Math.PI / 2);
    this.disposables.push(bannerGeo, rodGeo);
    for (const [bx, by, bz, ry] of [
      [-3.1, 5.1, -7.14, 0],
      [3.1, 5.1, -7.14, 0],
      [-7.14, 5.65, 0, Math.PI / 2],
      [7.14, 5.65, 0, -Math.PI / 2],
    ] as [number, number, number, number][]) {
      const bg = new THREE.Group();
      bg.position.set(bx, by, bz);
      bg.rotation.y = ry;
      const bm = new THREE.Mesh(bannerGeo, bannerMat);
      const rod = new THREE.Mesh(rodGeo, goldMat);
      rod.position.set(0, 1.42, 0.02);
      bg.add(bm, rod);
      this.group.add(bg);
    }

    // 5. Three-step closed watertight North Dais beneath Chest (walkable up to y = 0.36)
    const stepRadii = [2.35, 1.9, 1.45];
    const daisPivotZ = -4.85;
    const daisBackDepth = 1.0; // Extends back to z = -5.85 (solid closed back behind chest)
    for (let i = 0; i < stepRadii.length; i++) {
      const r = stepRadii[i];
      const shape = new THREE.Shape();
      shape.moveTo(-r, daisBackDepth);
      shape.lineTo(-r, 0);
      shape.absarc(0, 0, r, Math.PI, Math.PI * 2, false);
      shape.lineTo(r, daisBackDepth);
      shape.closePath();

      const stepGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.12,
        bevelEnabled: false,
        curveSegments: 36,
      });
      stepGeo.rotateX(-Math.PI / 2);

      const step = new THREE.Mesh(stepGeo, i % 2 === 0 ? whiteMarbleMat : darkMarbleMat);
      step.position.set(0, i * 0.12, daisPivotZ);
      this.group.add(step);

      const trimGeo = new THREE.TorusGeometry(r, 0.024, 8, 36, Math.PI);
      const trim = new THREE.Mesh(trimGeo, energyCyanMat);
      trim.rotation.x = Math.PI / 2;
      trim.position.set(0, (i + 1) * 0.12, daisPivotZ);
      this.group.add(trim);
      this.disposables.push(stepGeo, trimGeo);
    }

    // 6. Twin ornate marble-and-gold urns with green bushes flanking Chest
    const makeUrn = (ux: number, uz: number) => {
      const g = new THREE.Group();
      g.position.set(ux, 0, uz);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.65, 0.9), darkMarbleMat);
      plinth.position.y = 0.325;
      const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), whiteMarbleMat);
      bowl.scale.set(1, 1.25, 1);
      bowl.position.y = 1.1;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.05, 8, 20), goldMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 1.52;
      const bush1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 1), foliageMat);
      bush1.position.y = 1.86;
      const bush2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.34, 1), foliageMat);
      bush2.position.set(0.16, 2.08, -0.1);
      g.add(plinth, bowl, rim, bush1, bush2);
      this.group.add(g);
      this.obstacles.push({ cx: ux, cz: uz, radius: 0.72 });
      this.disposables.push(
        plinth.geometry,
        bowl.geometry,
        rim.geometry,
        bush1.geometry,
        bush2.geometry,
      );
    };
    makeUrn(-2.9, -5.25);
    makeUrn(2.9, -5.25);

    // 7. Purple crystal pedestals along West (3) & East (3) walls (keeping SE corner clear for Exit Crystal)
    const purplePedCoords: [number, number][] = [
      [-6.15, -3.5],
      [-6.15, 0.0],
      [-6.15, 3.5],
      [6.15, -3.5],
      [6.15, -0.2],
      [6.15, 2.4],
    ];
    for (const [px, pz] of purplePedCoords) {
      const ped = new THREE.Group();
      ped.position.set(px, 0, pz);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 0.35, 10), darkMarbleMat);
      base.position.y = 0.175;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.65, 10), whiteMarbleMat);
      col.position.y = 0.65;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.44, 0.15, 10), goldMat);
      cap.position.y = 1.04;
      const c1 = this.makeCrystalSpike(0.18, 0.78, purpleCrystalMat);
      c1.position.y = 1.44;
      const c2 = this.makeCrystalSpike(0.11, 0.48, purpleCrystalMat);
      c2.position.set(0.16, 1.28, 0.08);
      c2.rotation.z = -0.35;
      const c3 = this.makeCrystalSpike(0.1, 0.42, purpleCrystalMat);
      c3.position.set(-0.15, 1.26, -0.09);
      c3.rotation.z = 0.38;
      ped.add(base, col, cap, c1, c2, c3);
      this.group.add(ped);
      this.obstacles.push({ cx: px, cz: pz, radius: 0.72 });
      this.disposables.push(
        base.geometry,
        col.geometry,
        cap.geometry,
        c1.geometry,
        c2.geometry,
        c3.geometry,
      );
    }

    // 8. Ceiling dome rings & giant central suspended blue crystal
    for (const [r, tube, mat] of [
      [4.2, 0.14, goldMat],
      [2.8, 0.09, energyCyanMat],
      [1.55, 0.07, goldMat],
    ] as [number, number, THREE.Material][]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 48), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = H - 0.18;
      this.group.add(ring);
      this.disposables.push(ring.geometry);
    }

    this.ceilingCrystalGroup.position.set(0, 6.7, 0);
    const bigBlue = this.makeCrystalSpike(0.68, 2.45, blueCrystalMat);
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.05, 10, 36), energyCyanMat);
    haloRing.rotation.x = Math.PI / 2;
    this.ceilingCrystalGroup.add(bigBlue, haloRing);
    this.group.add(this.ceilingCrystalGroup);
    this.disposables.push(bigBlue.geometry, haloRing.geometry);

    // 9. Crisp interior illumination (ambient vault + central crystal glow + warm gold rim lights)
    this.centerLight = new THREE.PointLight(0x7dd3fc, 28, 22, 1.15);
    this.centerLight.position.set(0, 6.4, 0);
    this.northLight = new THREE.PointLight(0xbae6fd, 18, 14, 1.25);
    this.northLight.position.set(0, 3.2, -3.5);
    this.westLight = new THREE.PointLight(0xc084fc, 11, 13, 1.3);
    this.westLight.position.set(-4.6, 2.3, 0);
    this.eastLight = new THREE.PointLight(0xc084fc, 11, 13, 1.3);
    this.eastLight.position.set(4.6, 2.3, -1.2);
    this.group.add(this.centerLight, this.northLight, this.westLight, this.eastLight);
  }

  private buildChest() {
    // Chest exact footprint: 2.0 m W x 0.9 m H x 1.0 m D seated on North dais (y = 0.36)
    const chestRoot = new THREE.Group();
    chestRoot.position.copy(this.chestPos);

    const chestMarble = new THREE.MeshStandardMaterial({
      map: this.textures.whiteMarble,
      color: 0xcbd5e1,
      roughness: 0.32,
      metalness: 0.25,
    });
    const chestTrim = new THREE.MeshStandardMaterial({
      map: this.textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    this.textures.bindMaterialTex(chestTrim, 'goldTex', ['map']);
    const chestInterior = new THREE.MeshStandardMaterial({
      color: 0x0b1224,
      roughness: 0.6,
      metalness: 0.2,
    });
    this.lockCrestMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xf8fafc,
      emissiveIntensity: 1.85,
      roughness: 0.14,
      metalness: 0.4,
    });
    this.disposables.push(chestMarble, chestTrim, chestInterior, this.lockCrestMat);

    // Lower chest hull (2.0m x 0.56m x 1.0m)
    const baseHull = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.56, 1.0), chestMarble);
    baseHull.position.y = 0.28;
    const baseSkirt = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.12, 1.08), chestTrim);
    baseSkirt.position.y = 0.06;
    const midBand = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.07, 1.05), chestTrim);
    midBand.position.y = 0.54;
    const interiorLiner = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.03, 0.78), chestInterior);
    interiorLiner.position.y = 0.562;
    const frontSeam = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.04, 0.03), this.lockCrestMat);
    frontSeam.position.set(0, 0.34, 0.505);

    // Corner armored pillars
    const cornerGeo = new THREE.BoxGeometry(0.16, 0.58, 0.16);
    for (const [cx, cz] of [
      [-0.95, -0.45],
      [0.95, -0.45],
      [-0.95, 0.45],
      [0.95, 0.45],
    ]) {
      const c = new THREE.Mesh(cornerGeo, chestTrim);
      c.position.set(cx, 0.29, cz);
      chestRoot.add(c);
    }

    // Front 4-point star lock escutcheon
    const lockPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 16), chestTrim);
    lockPlate.rotation.x = Math.PI / 2;
    lockPlate.position.set(0, 0.42, 0.515);
    const lockCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), this.lockCrestMat);
    lockCore.scale.set(0.9, 1.2, 0.55);
    lockCore.position.set(0, 0.42, 0.555);

    this.lockCrestLight = new THREE.PointLight(0xf8fafc, 12, 7.5, 1.3);
    this.lockCrestLight.position.set(0, 0.75, 0.9);

    chestRoot.add(
      baseHull,
      baseSkirt,
      midBand,
      interiorLiner,
      frontSeam,
      lockPlate,
      lockCore,
      this.lockCrestLight,
    );

    // Hinged lid pivot at rear edge (z = -0.5, y = 0.56) -> swings cleanly backward (-rotation.x)
    this.chestLidPivot.position.set(0, 0.56, -0.5);
    const lidBody = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.34, 1.02), chestMarble);
    lidBody.position.set(0, 0.17, 0.5);
    const lidBevel = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.12, 0.78), chestTrim);
    lidBevel.position.set(0, 0.36, 0.5);
    const lidSeam = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.035, 1.04), this.lockCrestMat);
    lidSeam.position.set(0, 0.24, 0.5);
    this.chestLidPivot.add(lidBody, lidBevel, lidSeam);
    chestRoot.add(this.chestLidPivot);

    // Subtle open-chest glow burst
    this.lootGroup.position.set(0, 0.88, 0);
    this.lootGroup.visible = false;
    const lootMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5,
      roughness: 0.18,
      metalness: 0.5,
    });
    this.lootMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), lootMat);
    this.lootMesh.scale.set(0.85, 1.2, 0.85);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    this.lootHalo = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.35, 24), haloMat);
    this.lootHalo.rotation.x = Math.PI / 2;
    this.lootGroup.add(this.lootMesh, this.lootHalo);
    chestRoot.add(this.lootGroup);

    this.group.add(chestRoot);

    this.disposables.push(
      baseHull.geometry,
      baseSkirt.geometry,
      midBand.geometry,
      interiorLiner.geometry,
      frontSeam.geometry,
      cornerGeo,
      lockPlate.geometry,
      lockCore.geometry,
      lidBody.geometry,
      lidBevel.geometry,
      lidSeam.geometry,
      this.lootMesh.geometry,
      lootMat,
      this.lootHalo.geometry,
      haloMat,
    );
  }

  private buildLockpickPool() {
    this.lockpickMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.48,
      metalness: 0.9,
      roughness: 0.22,
    });
    this.lockpickRingMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shaftGeo = new THREE.CylinderGeometry(0.011, 0.008, 0.26, 6);
    const tipGeo = new THREE.CylinderGeometry(0.009, 0.004, 0.06, 6);
    const ringGeo = new THREE.RingGeometry(0.14, 0.165, 18);
    ringGeo.rotateX(-Math.PI / 2);
    this.disposables.push(this.lockpickMat, this.lockpickRingMat, shaftGeo, tipGeo, ringGeo);

    for (let i = 0; i < SECRET_LOCKPICK_SPAWN_COUNT; i++) {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(shaftGeo, this.lockpickMat);
      shaft.rotation.z = Math.PI / 2;
      shaft.position.y = 0.05;

      const tip = new THREE.Mesh(tipGeo, this.lockpickMat);
      tip.position.set(0.145, 0.068, 0);
      tip.rotation.z = 0.65;

      const ring = new THREE.Mesh(ringGeo, this.lockpickRingMat);
      ring.position.y = 0.008;

      g.add(shaft, tip, ring);
      g.visible = false;
      this.group.add(g);
      this.lockpickItems.push({ mesh: g, collected: true, phase: Math.random() * Math.PI * 2 });
    }
  }

  private scatterLockpicks() {
    const spots = [...LOCKPICK_SPAWN_SPOTS].sort(() => Math.random() - 0.5);
    for (let i = 0; i < this.lockpickItems.length; i++) {
      const lp = this.lockpickItems[i];
      const [sx, , sz] = spots[i % spots.length];
      const sy = this.getFloorHeightAt(sx, sz) + 0.04;
      lp.collected = false;
      lp.mesh.position.set(sx, sy, sz);
      lp.mesh.rotation.y = Math.random() * Math.PI * 2;
      lp.mesh.visible = true;
    }
  }

  public tryCollectLockpickNear(pos: THREE.Vector3, maxDist = 0.85): boolean {
    if (this.gasActive) return false;
    for (const lp of this.lockpickItems) {
      if (lp.collected) continue;
      if (Math.hypot(pos.x - lp.mesh.position.x, pos.z - lp.mesh.position.z) <= maxDist) {
        lp.collected = true;
        lp.mesh.visible = false;
        sfx.playLockpickPickup();
        return true;
      }
    }
    return false;
  }

  public tryCollectLockpickRay(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 2.8): boolean {
    if (this.gasActive) return false;
    _raycaster.set(origin, dir);
    _raycaster.far = maxDist;
    const meshes: THREE.Object3D[] = [];
    for (const lp of this.lockpickItems) {
      if (!lp.collected) meshes.push(lp.mesh);
    }
    if (meshes.length === 0) return false;
    const hits = _raycaster.intersectObjects(meshes, true);
    if (hits.length === 0) return false;
    let obj: THREE.Object3D | null = hits[0].object;
    while (obj && obj.parent !== this.group) obj = obj.parent;
    const found = this.lockpickItems.find((x) => !x.collected && x.mesh === obj);
    if (!found) return false;
    found.collected = true;
    found.mesh.visible = false;
    sfx.playLockpickPickup();
    return true;
  }

  public hasNearbyLockpick(pos: THREE.Vector3, maxDist = 2.1): boolean {
    if (this.gasActive) return false;
    return this.lockpickItems.some(
      (lp) => !lp.collected && Math.hypot(pos.x - lp.mesh.position.x, pos.z - lp.mesh.position.z) <= maxDist,
    );
  }

  private createExitSignSprite(): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 80;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 80);
    ctx.fillStyle = 'rgba(6, 40, 26, 0.78)';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(12, 12, 232, 56, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 30px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(i18n.lang.secret.exitSign, 128, 42);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    this.disposables.push(tex, mat);
    const sp = new THREE.Sprite(mat);
    sp.scale.set(1.4, 0.44, 1);
    return sp;
  }

  public refreshLanguage() {
    this.lockPuzzle.refreshLanguage();
    if (!this.exitSignSprite) return;
    const oldMat = this.exitSignSprite.material as THREE.SpriteMaterial;
    const fresh = this.createExitSignSprite();
    this.exitSignSprite.material = fresh.material;
    oldMat.map?.dispose();
    oldMat.dispose();
  }

  private buildGreenExitCrystal() {
    this.exitCrystalGroup.position.copy(this.exitCrystalPos);

    const pedMat = new THREE.MeshStandardMaterial({
      map: this.textures.darkMarble,
      color: 0x0d2118,
      roughness: 0.28,
      metalness: 0.25,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: this.textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    this.textures.bindMaterialTex(goldMat, 'goldTex', ['map']);
    this.exitCrystalMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 2.1,
      roughness: 0.14,
      metalness: 0.25,
      transparent: true,
      opacity: 0.92,
    });
    const greenMat = this.exitCrystalMat;
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.8,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.disposables.push(pedMat, goldMat, greenMat, haloMat);

    const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.22, 0.28, 12), pedMat);
    pedBase.position.y = 0.14;
    const pedRing = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.045, 8, 32), haloMat);
    pedRing.rotation.x = Math.PI / 2;
    pedRing.position.y = 0.04;

    // Giant faceted emerald-green crystal cluster (~2.2m tall, visibly unmistakable Exit)
    const cluster = new THREE.Group();
    cluster.position.y = 0.28;
    const main = this.makeCrystalSpike(0.46, 2.05, greenMat);
    main.position.y = 1.15;
    const sub1 = this.makeCrystalSpike(0.26, 1.3, greenMat);
    sub1.position.set(0.38, 0.72, -0.15);
    sub1.rotation.z = -0.32;
    const sub2 = this.makeCrystalSpike(0.24, 1.2, greenMat);
    sub2.position.set(-0.34, 0.68, 0.22);
    sub2.rotation.z = 0.34;
    const sub3 = this.makeCrystalSpike(0.2, 1.0, greenMat);
    sub3.position.set(0.08, 0.56, 0.38);
    sub3.rotation.x = 0.36;
    cluster.add(main, sub1, sub2, sub3);

    this.exitHaloRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.12, 32), haloMat);
    this.exitHaloRing.rotation.x = Math.PI / 2;
    this.exitHaloRing.position.y = 1.45;

    const sign = this.createExitSignSprite();
    sign.position.set(0, 2.75, 0);
    this.exitSignSprite = sign;

    this.exitLight = new THREE.PointLight(0x10b981, 24, 14, 1.25);
    this.exitLight.position.set(0, 1.7, 0);

    // Swirling green dust particles rising around exit crystal
    const count = 56;
    const posArr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.25 + Math.random() * 0.9;
      posArr[i * 3] = Math.cos(a) * r;
      posArr[i * 3 + 1] = 0.25 + Math.random() * 2.4;
      posArr[i * 3 + 2] = Math.sin(a) * r;
      this.exitSparkMeta.push({
        angle: a,
        radius: r,
        speed: 0.45 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
      });
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const sparkMat = new THREE.PointsMaterial({
      size: 0.09,
      map: this.textures.dustParticle,
      color: 0x34d399,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.exitSparks = new THREE.Points(sparkGeo, sparkMat);

    this.exitCrystalGroup.add(
      pedBase,
      pedRing,
      cluster,
      this.exitHaloRing,
      sign,
      this.exitLight,
      this.exitSparks,
    );
    this.group.add(this.exitCrystalGroup);

    this.disposables.push(
      pedBase.geometry,
      pedRing.geometry,
      main.geometry,
      sub1.geometry,
      sub2.geometry,
      sub3.geometry,
      this.exitHaloRing.geometry,
      sparkGeo,
      sparkMat,
    );
  }

  private buildTimerPlaque() {
    this.timerCanvas = document.createElement('canvas');
    this.timerCanvas.width = 360;
    this.timerCanvas.height = 112;
    this.timerCtx = this.timerCanvas.getContext('2d')!;
    this.timerTex = new THREE.CanvasTexture(this.timerCanvas);
    this.timerTex.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.PlaneGeometry(1.75, 0.54);
    const mat = new THREE.MeshBasicMaterial({
      map: this.timerTex,
      transparent: true,
      depthWrite: false,
    });
    this.timerMesh = new THREE.Mesh(geo, mat);
    this.timerMesh.position.set(0, 4.95, -6.88);
    this.group.add(this.timerMesh);
    this.disposables.push(this.timerTex, geo, mat);
    this.redrawTimerPlaque(true);
  }

  private redrawTimerPlaque(force = false) {
    const sec = Math.max(0, Math.ceil(this.vaultRemaining));
    if (!force && sec === this.lastTimerDrawnSec) return;
    this.lastTimerDrawnSec = sec;

    const ctx = this.timerCtx;
    const w = this.timerCanvas.width;
    const h = this.timerCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    const timeStr = `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;

    const isGas = this.gasActive || sec === 0;
    const isUrgent = sec <= 30;
    const isWarn = sec <= 120;
    const stroke = isGas ? '#22c55e' : isUrgent ? '#ef4444' : isWarn ? '#f59e0b' : '#38bdf8';
    const textCol = isGas ? '#4ade80' : isUrgent ? '#fca5a5' : isWarn ? '#fde68a' : '#e0f2fe';

    ctx.fillStyle = 'rgba(7, 14, 30, 0.86)';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(10, 10, w - 20, h - 20, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = textCol;
    ctx.font = 'bold 52px Inter, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isGas ? `☠ ${timeStr}` : `⏳ ${timeStr}`, w * 0.5, h * 0.52);
    this.timerTex.needsUpdate = true;
  }

  private createGasPuffTexture(): THREE.CanvasTexture {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx);
    grad.addColorStop(0, 'rgba(134, 239, 172, 0.92)');
    grad.addColorStop(0.45, 'rgba(34, 197, 94, 0.55)');
    grad.addColorStop(0.8, 'rgba(21, 128, 61, 0.18)');
    grad.addColorStop(1, 'rgba(6, 78, 59, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.disposables.push(tex);
    return tex;
  }

  private buildToxicGasSystem() {
    const gasTex = this.createGasPuffTexture();
    const count = 240;
    const posArr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Cluster denser around the chest & spread throughout the 15x15m vault
      const nearChest = i < 75;
      const x = nearChest
        ? (Math.random() - 0.5) * 3.8
        : (Math.random() - 0.5) * 13.8;
      const z = nearChest
        ? this.chestPos.z + (Math.random() - 0.5) * 2.8
        : (Math.random() - 0.5) * 13.8;
      const y = 0.25 + Math.random() * 6.5;
      posArr[i * 3] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;
      this.gasCloudMeta.push({
        x,
        z,
        speed: 0.75 + Math.random() * 1.3,
        phase: Math.random() * Math.PI * 2,
        sway: 0.25 + Math.random() * 0.45,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    this.gasCloudMat = new THREE.PointsMaterial({
      size: 2.3,
      map: gasTex,
      color: 0x4ade80,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.gasCloudPoints = new THREE.Points(geo, this.gasCloudMat);
    this.gasCloudPoints.visible = false;
    this.group.add(this.gasCloudPoints);
    this.disposables.push(geo, this.gasCloudMat);

    // Three rising suffocating mist planes across the whole chamber
    const veilGeo = new THREE.PlaneGeometry(14.6, 14.6);
    veilGeo.rotateX(-Math.PI / 2);
    this.disposables.push(veilGeo);
    for (const h of [0.75, 1.7, 2.85]) {
      const mMat = new THREE.MeshBasicMaterial({
        color: 0x16a34a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const veil = new THREE.Mesh(veilGeo, mMat);
      veil.position.y = h;
      this.gasVeilGroup.add(veil);
      this.gasVeilMats.push(mMat);
      this.disposables.push(mMat);
    }
    this.gasVeilGroup.visible = false;
    this.group.add(this.gasVeilGroup);
  }

  private makeCrystalSpike(radius: number, height: number, material: THREE.Material): THREE.Mesh {
    const topY = height * 0.5;
    const midY = height * 0.16;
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
      positions.push(0, topY, 0, x1, midY, z1, x0, midY, z0);
      uvs.push(0.5, 0.96, 0.82, 0.62, 0.18, 0.62);
      positions.push(0, botY, 0, x0, midY, z0, x1, midY, z1);
      uvs.push(0.5, 0.04, 0.18, 0.62, 0.82, 0.62);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }

  public getFloorHeightAt(x: number, z: number): number {
    // 3-step closed North dais centered at (0, -4.85) with back wall at z = -5.85
    if (z >= -5.85) {
      const dz = z - -4.85;
      const tiers: [number, number][] = [
        [1.45, 0.36],
        [1.9, 0.24],
        [2.35, 0.12],
      ];
      for (const [r, h] of tiers) {
        if (dz <= 0) {
          if (Math.abs(x) <= r) return h;
        } else if (x * x + dz * dz <= r * r) {
          return h;
        }
      }
    }
    return 0;
  }

  public resolveMovement(
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    playerRadius = 0.48,
  ): { x: number; z: number } {
    const limit = this.halfSize - playerRadius - 0.35;
    let rx = THREE.MathUtils.clamp(nextX, -limit, limit);
    let rz = THREE.MathUtils.clamp(nextZ, -limit, limit);

    // Keep out of chamfered corner piers cleanly
    const cornerDiagLimit = this.halfSize * 2 - 2.35;
    if (Math.abs(rx) + Math.abs(rz) > cornerDiagLimit) {
      if (Math.abs(prevX) + Math.abs(rz) <= cornerDiagLimit) {
        rx = prevX;
      } else if (Math.abs(rx) + Math.abs(prevZ) <= cornerDiagLimit) {
        rz = prevZ;
      } else {
        rx = prevX;
        rz = prevZ;
      }
    }

    // Exact chest AABB collision so player can walk cleanly up the 3 dais steps right to the chest front
    const chestHalfW = 1.06 + playerRadius;
    const chestHalfD = 0.56 + playerRadius;
    const cdx = rx - this.chestPos.x;
    const cdz = rz - this.chestPos.z;
    if (Math.abs(cdx) < chestHalfW && Math.abs(cdz) < chestHalfD) {
      const penX = chestHalfW - Math.abs(cdx);
      const penZ = chestHalfD - Math.abs(cdz);
      if (penX < penZ) {
        rx = this.chestPos.x + (cdx >= 0 ? chestHalfW : -chestHalfW);
      } else {
        rz = this.chestPos.z + (cdz >= 0 ? chestHalfD : -chestHalfD);
      }
    }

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

  public isNearChest(pos: THREE.Vector3, maxDist = 2.6): boolean {
    return Math.hypot(pos.x - this.chestPos.x, pos.z - this.chestPos.z) <= maxDist;
  }

  public isNearExitCrystal(pos: THREE.Vector3, maxDist = 2.3): boolean {
    return Math.hypot(pos.x - this.exitCrystalPos.x, pos.z - this.exitCrystalPos.z) <= maxDist;
  }

  public openChestPrompt(lockpicks: number): ChestInteractionResult {
    if (this.gasActive || this.touchCooldown > 0 || this.phase !== 'locked') {
      return { kind: 'none' };
    }
    if (this.lockPuzzle.mode !== 'hidden') return { kind: 'none' };
    this.touchCooldown = 0.35;
    this.lockPuzzle.openPrompt(this.rarity, this.lockLevel, lockpicks);
    sfx.playConsoleClick(true);
    return { kind: 'openedPrompt' };
  }

  public beginLockpickingPuzzle(onUnlocked: (res: ChestInteractionResult) => void) {
    this.phase = 'picking';
    this.lockPuzzle.startPuzzle((xpGain) => {
      this.phase = 'looted';
      this.lootGroup.visible = true;
      onUnlocked({ kind: 'unlocked', rarity: this.rarity, xpGain });
    });
  }

  public mapPuzzleAction(
    act: ChestPuzzleAction,
    onUnlocked: (res: ChestInteractionResult) => void,
  ): ChestInteractionResult {
    if (act.kind === 'useLockpick') {
      return { kind: 'useLockpick' };
    }
    if (act.kind === 'noLockpicks') {
      return { kind: 'noLockpicks' };
    }
    if (act.kind === 'magicNotReady') {
      return { kind: 'magicNotReady' };
    }
    if (act.kind === 'failed') {
      this.phase = 'locked';
      return { kind: 'lockFailed' };
    }
    if (act.kind === 'dismissed') {
      if (this.phase === 'picking') this.phase = 'locked';
      return { kind: 'none' };
    }
    if (act.kind === 'unlocked') {
      this.phase = 'looted';
      this.lootGroup.visible = true;
      const res: ChestInteractionResult = {
        kind: 'unlocked',
        rarity: this.rarity,
        xpGain: act.xpGain,
      };
      onUnlocked(res);
      return res;
    }
    return { kind: 'none' };
  }

  public getBrowserPrompt(playerPos: THREE.Vector3): string {
    if (this.gasActive) {
      return i18n.lang.secret.exitSealedPrompt;
    }
    if (this.isNearExitCrystal(playerPos, 2.7)) {
      return i18n.lang.secret.exitCrystalPrompt;
    }
    if (this.hasNearbyLockpick(playerPos, 2.0)) {
      return i18n.lang.secret.pickLockpickPrompt;
    }
    if (this.isNearChest(playerPos, 3.2)) {
      if (this.lockPuzzle.mode === 'prompt') {
        return '';
      }
      if (this.lockPuzzle.mode === 'puzzle') {
        return i18n.lang.secret.puzzleHint;
      }
      if (this.phase === 'locked') {
        return i18n.lang.secret.touchChestPrompt.replace('{rarity}', this.getRarityLabel());
      }
    }
    return '';
  }

  public update(
    elapsed: number,
    dt: number,
    playerPos: THREE.Vector3,
    lockpicksCount: number,
    vrHands?: { left: { pos: THREE.Vector3; triggerPressed: boolean }; right: { pos: THREE.Vector3; triggerPressed: boolean } },
    onChestAction?: (res: ChestInteractionResult) => void,
    onLockpickCollected?: () => void,
    onExitTouch?: () => void,
    onGasTriggered?: () => void,
    onGasComplete?: () => void,
  ) {
    if (this.touchCooldown > 0) this.touchCooldown = Math.max(0, this.touchCooldown - dt);

    // 0. 10-minute Vault Countdown & Toxic Gas Atmosphere Transformation
    if (!this.gasActive) {
      this.vaultRemaining = Math.max(0, this.vaultRemaining - dt);
      this.redrawTimerPlaque(false);
      if (this.vaultRemaining <= 0) {
        this.gasActive = true;
        this.gasElapsed = 0;
        this.gasDeathFired = false;
        this.lockPuzzle.close();
        if (this.exitSignSprite) this.exitSignSprite.visible = false;
        this.gasCloudPoints.visible = true;
        this.gasVeilGroup.visible = true;
        this.redrawTimerPlaque(true);
        onGasTriggered?.();
      }
    } else {
      this.gasElapsed += dt;
      const t = THREE.MathUtils.clamp(this.gasElapsed / SECRET_GAS_KILL_DURATION_SEC, 0, 1);
      const flicker = 0.65 + Math.sin(elapsed * 22) * 0.35;

      // Shift vault trims, crystal, chest lock crest & lights into sickly toxic green
      this.energyCyanMat.color.setHex(0x22c55e);
      this.energyCyanMat.emissive.setHex(0x16a34a);
      this.energyCyanMat.emissiveIntensity = 1.6 + t * 1.4;
      this.blueCrystalMat.emissive.setHex(0x22c55e);
      this.centerLight.color.setHex(0x22c55e);
      this.centerLight.intensity = 22 * (1 - t * 0.45) * flicker;
      this.northLight.color.setHex(0x4ade80);
      this.northLight.intensity = 16 * flicker;
      this.westLight.color.setHex(0x16a34a);
      this.westLight.intensity = 10 * flicker;
      this.eastLight.color.setHex(0x16a34a);
      this.eastLight.intensity = 10 * flicker;
      this.lockCrestMat.color.setHex(0x4ade80);
      this.lockCrestMat.emissive.setHex(0x22c55e);
      this.lockCrestMat.emissiveIntensity = 2.6 * flicker;
      this.lockCrestLight.color.setHex(0x22c55e);
      this.lockCrestLight.intensity = 16 * flicker;

      // Seal & extinguish the green exit crystal
      this.exitCrystalMat.emissive.setHex(0x064e3b);
      this.exitCrystalMat.emissiveIntensity = Math.max(0.15, 2.1 * (1 - t));
      this.exitCrystalMat.opacity = Math.max(0.35, 0.92 * (1 - t * 0.5));
      this.exitLight.intensity = Math.max(1, 20 * (1 - t));

      // Billow toxic gas clouds & mist planes throughout the 15x15m hall
      this.gasCloudMat.opacity = Math.min(0.88, 0.18 + t * 0.72);
      const gAttr = this.gasCloudPoints.geometry.attributes.position as THREE.BufferAttribute;
      const gArr = gAttr.array as Float32Array;
      for (let i = 0; i < gAttr.count; i++) {
        const m = this.gasCloudMeta[i];
        let gy = gArr[i * 3 + 1] + m.speed * (0.9 + t * 1.8) * dt;
        if (gy > 6.8) gy = 0.25;
        gArr[i * 3] = m.x + Math.sin(elapsed * 1.4 + m.phase) * m.sway;
        gArr[i * 3 + 1] = gy;
        gArr[i * 3 + 2] = m.z + Math.cos(elapsed * 1.2 + m.phase) * m.sway;
      }
      gAttr.needsUpdate = true;

      this.gasVeilGroup.position.y = Math.sin(elapsed * 1.8) * 0.08 + t * 0.45;
      for (let i = 0; i < this.gasVeilMats.length; i++) {
        this.gasVeilMats[i].opacity = Math.min(0.46, t * (0.32 + i * 0.06));
      }

      if (this.gasElapsed >= SECRET_GAS_KILL_DURATION_SEC && !this.gasDeathFired) {
        this.gasDeathFired = true;
        onGasComplete?.();
      }
    }

    // 1. Ceiling blue crystal gentle spin + bob
    this.ceilingCrystalGroup.position.y = 6.7 + Math.sin(elapsed * 1.4) * 0.14;
    this.ceilingCrystalGroup.rotation.y += dt * 0.45;

    // 2. Exit green crystal pulse + halo spin + rising emerald sparks
    this.exitHaloRing.rotation.z += dt * 0.9;
    if (!this.gasActive) {
      this.exitLight.intensity = 22 + Math.sin(elapsed * 3.1) * 4;
    }
    const spAttr = this.exitSparks.geometry.attributes.position as THREE.BufferAttribute;
    const spArr = spAttr.array as Float32Array;
    for (let i = 0; i < spAttr.count; i++) {
      const m = this.exitSparkMeta[i];
      let y = spArr[i * 3 + 1] + m.speed * dt;
      if (y > 2.75) y = 0.25;
      const ang = m.angle + elapsed * 0.8 + m.phase;
      spArr[i * 3] = Math.cos(ang) * m.radius;
      spArr[i * 3 + 1] = y;
      spArr[i * 3 + 2] = Math.sin(ang) * m.radius;
    }
    spAttr.needsUpdate = true;

    // 3. Subtle pulse on scattered silver lockpicks + walk-over pickup
    if (!this.gasActive) {
      for (const lp of this.lockpickItems) {
        if (lp.collected) continue;
        lp.mesh.children[0].position.y = 0.05 + Math.sin(elapsed * 3.0 + lp.phase) * 0.014;
      }
      if (this.tryCollectLockpickNear(playerPos, 0.72)) {
        onLockpickCollected?.();
      }
    }

    // 4. Custom 3D Chest Lock Puzzle rotation & auto-close if player walks far away
    this.lockPuzzle.syncLockpicks(lockpicksCount);
    this.lockPuzzle.update(elapsed, dt);
    if (this.lockPuzzle.mode === 'prompt' && !this.isNearChest(playerPos, 4.4)) {
      this.lockPuzzle.close();
    } else if (this.lockPuzzle.mode === 'puzzle' && !this.isNearChest(playerPos, 5.5)) {
      this.lockPuzzle.close();
      if (this.phase === 'picking') this.phase = 'locked';
    }

    // 5. Smoothly open chest lid
    if ((this.phase === 'opened' || this.phase === 'looted') && this.lidOpenProgress < 1) {
      this.lidOpenProgress = Math.min(1, this.lidOpenProgress + dt * 1.8);
      const ease = 1 - Math.pow(1 - this.lidOpenProgress, 3);
      this.chestLidPivot.rotation.x = -ease * 1.42;
    }
    if (this.lootGroup.visible) {
      this.lootGroup.position.y = 0.88 + Math.sin(elapsed * 2.8) * 0.06;
      this.lootMesh.rotation.y += dt * 1.6;
      this.lootHalo.rotation.z -= dt * 1.2;
    }

    // 6. VR hand touch detection (Exit Crystal, Lockpicks, Chest Prompt, Puzzle Poke/Spin)
    if (!this.gasActive && vrHands) {
      if (this.lockPuzzle.mode !== 'hidden' && onChestAction) {
        const pAct = this.lockPuzzle.handleVRHands(vrHands);
        if (pAct.kind !== 'none') {
          const mapped = this.mapPuzzleAction(pAct, onChestAction);
          if (mapped.kind !== 'none') onChestAction(mapped);
        }
      }

      if (this.touchCooldown <= 0) {
        const checkHand = (h: { pos: THREE.Vector3; triggerPressed: boolean }) => {
          if (h.pos.y < -50) return false;
          if (this.tryCollectLockpickNear(h.pos, 0.45)) {
            onLockpickCollected?.();
            return true;
          }
          if (
            Math.hypot(h.pos.x - this.exitCrystalPos.x, h.pos.z - this.exitCrystalPos.z) < 1.15 &&
            h.pos.y >= 0.2 &&
            h.pos.y <= 2.6
          ) {
            this.touchCooldown = 0.8;
            onExitTouch?.();
            return true;
          }
          _tmpVec.set(this.chestPos.x, 1.0, this.chestPos.z);
          if (
            this.phase === 'locked' &&
            this.lockPuzzle.mode === 'hidden' &&
            h.pos.distanceTo(_tmpVec) < 1.25
          ) {
            const res = this.openChestPrompt(lockpicksCount);
            if (res.kind !== 'none') onChestAction?.(res);
            return true;
          }
          return false;
        };
        if (!checkHand(vrHands.left)) {
          checkHand(vrHands.right);
        }
      }
    }
  }

  public dispose() {
    this.lockPuzzle.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
