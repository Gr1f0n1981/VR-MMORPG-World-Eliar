import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';
import {
  drawAchievementEmblem,
  drawSquareAchievementCardCanvas,
} from '../inventory/ItemArtworkRenderer';
import {
  AchievementId,
  ConstructedSkillId,
  getAchievementDefinition,
  MobId,
  PlayerRpgSystem,
  SkillCategoryTab,
} from '../inventory/PlayerRpgSystem';
import { ProceduralTexturePack } from '../textures/proceduralTextures';
import { GeometryBatcher } from './GeometryBatcher';

export interface HomePodiumSlot {
  id: string;
  hall: 'central' | 'westWing' | 'eastWing' | 'topSanctum' | 'corridor' | 'westAlcove' | 'eastAlcove';
  shape: 'square' | 'rect' | 'circle' | 'corner';
  center: THREE.Vector3;
  topY: number;
  width: number;
  depth: number;
  radius: number;
  occupiedId: string | null;
}

export interface HomeShelfSlotBox {
  id: string;
  rackId: string;
  shelfIndex: number; // 0 (bottom) .. 5 (top)
  slotIndex: number; // 0 .. 5 left-to-right
  worldCenter: THREE.Vector3;
  box: THREE.Box3;
  anchor: THREE.Object3D;
  occupiedId: string | null;
}

interface BoxObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface CircleObstacle {
  cx: number;
  cz: number;
  radius: number;
}

interface WallScreenEntry {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
}

interface SkillWindowButton {
  id: string;
  kind: 'tab' | 'skill' | 'mob';
  tabId?: SkillCategoryTab;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SkillWindowEntry {
  index: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  titleKey: 'skillWindow1Title' | 'skillWindow2Title' | 'skillWindow3Title';
  accentHex: string;
  buttons: SkillWindowButton[];
}

interface ShelfTrophyVisual {
  slotId: string;
  achId: AchievementId;
  anchor: THREE.Object3D;
  holderGroup: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  tex: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  phase: number;
}

interface PickerHitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  action:
    | { type: 'close' }
    | { type: 'clear' }
    | { type: 'page'; delta: -1 | 1 }
    | { type: 'pick'; achId: AchievementId };
}

const _shelfRay = new THREE.Ray();
const _shelfHitPt = new THREE.Vector3();
const _pickerLocalPt = new THREE.Vector3();
const _pickerForward = new THREE.Vector3();
const _pickerRight = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);

const SQRT2 = Math.SQRT2;
const SKILL_CENTER_X = 0;
const SKILL_CENTER_Z = -25.6;
const SKILL_RADIUS = 4.6;
const SKILL_PODIUM_Y = 0.2;
const VESTIBULE_CX = 0;
const VESTIBULE_CZ = 21.3;
const VESTIBULE_R = 4.2;
const EXIT_PORTAL_Z = 25.05;

export const HOME_PORTAL_LIMIT_RADIUS = 100.0;
export const HOME_MAX_PORTALS_IN_RADIUS = 5;
export const HOME_PORTAL_POST_ENTRY_SEC = 10.0;

export class PlayerHomeWorld {
  public readonly group = new THREE.Group();
  public readonly worldPortalGroup = new THREE.Group();
  public readonly returnAnchorGroup = new THREE.Group();

  public readonly arrivalPos = new THREE.Vector3(0, 0, 22.5);
  public readonly exitPortalPos = new THREE.Vector3(0, 0, EXIT_PORTAL_Z);
  public readonly redPodiums: HomePodiumSlot[] = [];
  public readonly shelfSlotBoxes: HomeShelfSlotBox[] = [];

  private readonly textures: ProceduralTexturePack;
  private readonly batcher = new GeometryBatcher();

  private readonly boxObstacles: BoxObstacle[] = [];
  private readonly circleObstacles: CircleObstacle[] = [];
  private readonly disposables: { dispose: () => void }[] = [];

  // Dynamic visual assemblies
  private readonly floatingCrystals: { group: THREE.Group; baseY: number; phase: number }[] = [];
  private readonly wallScreens: WallScreenEntry[] = [];
  private readonly skillWindows: SkillWindowEntry[] = [];
  private skillFloorGlowMat!: THREE.MeshBasicMaterial;
  private skillWallMat!: THREE.MeshStandardMaterial;
  private skillSanctuaryActive = false;

  // Interactive Skill Circle state
  private rpg: PlayerRpgSystem | null = null;
  private unsubRpg: (() => void) | null = null;
  private readonly skillRaycaster = new THREE.Raycaster();
  private readonly skillPointerHover: Record<
    'left' | 'right' | 'mouse',
    { winIdx: number; btnId: string | null } | null
  > = { left: null, right: null, mouse: null };
  private skillPokeCooldown: Record<'left' | 'right', number> = { left: 0, right: 0 };
  private activeSkillTab: SkillCategoryTab = 'passive';
  public onSkillPanelAction?: (
    action: 'skillSelected' | 'mobBound' | 'mobNotReady',
    targetId: string,
  ) => void;
  public onShelfAchievementAction?: (
    action: 'placed' | 'cleared',
    achId?: AchievementId,
  ) => void;

  // Interactive Shelf Trophies & 3D Achievement Picker
  private readonly shelfTrophies = new Map<string, ShelfTrophyVisual>();
  private sharedTrophyGeo!: THREE.PlaneGeometry;
  private shelfHoverMesh!: THREE.Mesh;
  private shelfHoverMat!: THREE.MeshBasicMaterial;
  private readonly hoveredShelfSlot: Record<'left' | 'right' | 'mouse', string | null> = {
    left: null,
    right: null,
    mouse: null,
  };
  private activeHoveredSlotId: string | null = null;
  private lastHeadPos = new THREE.Vector3(0, 1.6, 22.5);

  private readonly pickerGroup = new THREE.Group();
  private pickerMesh!: THREE.Mesh;
  private pickerCanvas!: HTMLCanvasElement;
  private pickerCtx!: CanvasRenderingContext2D;
  private pickerTex!: THREE.CanvasTexture;
  private pickerHits: PickerHitRect[] = [];
  private pickerSlotId: string | null = null;
  private pickerPage = 0;
  private pickerHoverBtn: string | null = null;
  private readonly pickerPointerHover: Record<'left' | 'right' | 'mouse', string | null> = {
    left: null,
    right: null,
    mouse: null,
  };
  private readonly pickerRaycaster = new THREE.Raycaster();
  private pickerPokeCooldown: Record<'left' | 'right', number> = { left: 0, right: 0 };

  // Exit portal inside Circular Vestibule
  private exitVortexMat!: THREE.ShaderMaterial;
  private exitSignCanvas!: HTMLCanvasElement;
  private exitSignCtx!: CanvasRenderingContext2D;
  private exitSignTex!: THREE.CanvasTexture;
  private exitSparks!: THREE.Points;
  private exitSparkMeta: { angle: number; r: number; speed: number; yOff: number }[] = [];

  // Summonable Square World Portal (2m ahead of player in Dungeon / City)
  public worldPortalActive = false;
  public worldPortalOwnerEntered = false;
  public worldPortalRealm: 'dungeon' | 'city' = 'dungeon';
  public worldPortalRotY = 0;
  public readonly worldPortalPos = new THREE.Vector3();
  private worldPortalVortexMat!: THREE.ShaderMaterial;
  private worldPortalLabelCanvas!: HTMLCanvasElement;
  private worldPortalLabelCtx!: CanvasRenderingContext2D;
  private worldPortalLabelTex!: THREE.CanvasTexture;
  private worldPortalSparks!: THREE.Points;
  private worldPortalSparkMeta: { angle: number; r: number; speed: number; phase: number }[] = [];
  private worldPortalGlowLight!: THREE.PointLight;
  private worldPortalTimer = 0;

  // Invisible Pass-Through Return Anchor Trigger Box (restores exit portal at exact entry point)
  public returnAnchorActive = false;
  public returnAnchorRealm: 'dungeon' | 'city' = 'dungeon';
  public returnAnchorRotY = 0;
  public readonly returnAnchorPos = new THREE.Vector3();
  public readonly returnAnchorBox = new THREE.Box3();
  private returnAnchorTriggerMesh!: THREE.Mesh;

  // Shared Architectural Materials
  private floorMat!: THREE.MeshStandardMaterial;
  private darkWallMat!: THREE.MeshStandardMaterial;
  private lightPanelMat!: THREE.MeshStandardMaterial;
  private goldMat!: THREE.MeshStandardMaterial;
  private azureTrimMat!: THREE.MeshStandardMaterial;
  private crimsonTrimMat!: THREE.MeshStandardMaterial;
  private emeraldTrimMat!: THREE.MeshStandardMaterial;
  private obsidianPodiumMat!: THREE.MeshStandardMaterial;
  private sapphireCrystalMat!: THREE.MeshStandardMaterial;

  private floorTex!: THREE.CanvasTexture;
  private wallTex!: THREE.CanvasTexture;

  constructor(textures: ProceduralTexturePack) {
    this.textures = textures;
    this.group.name = 'PlayerHomeWorld';
    this.group.visible = false;

    this.worldPortalGroup.name = 'PlayerHomeWorldPortal';
    this.worldPortalGroup.visible = false;

    this.returnAnchorGroup.name = 'PlayerHomeReturnAnchorTrigger';
    this.returnAnchorGroup.visible = false;
    this.returnAnchorGroup.xb = { pointerEvents: 'none' };

    this.initMaterials();
    this.buildArchitectureAndRooms();
    this.buildAllRedPodiums();
    this.buildAllGreenShelves();
    this.buildCentralWallScreens();
    this.buildTopSkillSanctuary();
    this.buildShelfTrophySystem();
    this.buildExitPortal();
    this.buildLightingAndCrystalChandeliers();
    this.batcher.flushInto(() => this.group, true);

    this.buildSummonedWorldPortal();
    this.refreshLanguage();
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  // =========================================================================
  // MATERIALS (Obsidian & Veined White Marble + Gold 11 + Sapphire + Ruby)
  // =========================================================================
  private initMaterials() {
    this.floorTex = this.track(this.createVeinedObsidianFloorTexture());
    this.wallTex = this.track(this.createMarbleWallTexture());

    this.floorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: this.floorTex,
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.22,
      }),
    );

    this.darkWallMat = this.track(
      new THREE.MeshStandardMaterial({
        map: this.wallTex,
        color: 0x161c2c,
        roughness: 0.56,
        metalness: 0.26,
      }),
    );

    this.lightPanelMat = this.track(
      new THREE.MeshStandardMaterial({
        map: this.wallTex,
        color: 0xd4dde9,
        roughness: 0.42,
        metalness: 0.14,
      }),
    );

    // Gold 11 seamless texture used everywhere for gold trim, bezels, ribs & pillars
    this.goldMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf7db86,
        roughness: 0.26,
        metalness: 0.88,
        emissive: 0x2b1d04,
        emissiveIntensity: 0.22,
      }),
    );
    this.textures.bindMaterialTex(this.goldMat, 'goldTex', ['map']);

    this.azureTrimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x58b8ff,
        emissive: 0x1f88ff,
        emissiveIntensity: 1.5,
        roughness: 0.2,
        metalness: 0.35,
      }),
    );

    this.crimsonTrimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xff3b4e,
        emissive: 0xd61c2f,
        emissiveIntensity: 1.55,
        roughness: 0.25,
        metalness: 0.3,
      }),
    );

    this.emeraldTrimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x3be68c,
        emissive: 0x18b865,
        emissiveIntensity: 1.35,
        roughness: 0.28,
        metalness: 0.25,
      }),
    );

    this.obsidianPodiumMat = this.track(
      new THREE.MeshStandardMaterial({
        map: this.textures.darkMarble,
        color: 0x101522,
        roughness: 0.3,
        metalness: 0.38,
      }),
    );

    this.sapphireCrystalMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x62c8ff,
        emissive: 0x1f7aff,
        emissiveIntensity: 1.35,
        roughness: 0.14,
        metalness: 0.25,
        transparent: true,
        opacity: 0.9,
      }),
    );
  }

  private createVeinedObsidianFloorTexture(): THREE.CanvasTexture {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0c111d';
    ctx.fillRect(0, 0, size, size);

    // Subtle swirling dark marble clouds
    for (let i = 0; i < 60; i++) {
      const gx = (Math.sin(i * 12.7) * 0.5 + 0.5) * size;
      const gy = (Math.cos(i * 19.3) * 0.5 + 0.5) * size;
      const rad = 110 + (i % 5) * 45;
      const grad = ctx.createRadialGradient(gx, gy, 10, gx, gy, rad);
      grad.addColorStop(0, i % 2 === 0 ? 'rgba(32, 46, 76, 0.24)' : 'rgba(20, 28, 48, 0.22)');
      grad.addColorStop(1, 'rgba(12, 17, 29, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }

    // White and gold marble veins
    for (let v = 0; v < 26; v++) {
      ctx.beginPath();
      let vx = ((v * 173) % size);
      let vy = ((v * 251) % size);
      ctx.moveTo(vx, vy);
      for (let s = 0; s < 14; s++) {
        vx += Math.sin(v * 3.1 + s * 0.9) * 58 + 24;
        vy += Math.cos(v * 2.3 + s * 1.1) * 52 + 18;
        ctx.lineTo(vx, vy);
      }
      ctx.strokeStyle = v % 3 === 0 ? 'rgba(232, 198, 118, 0.34)' : 'rgba(205, 224, 248, 0.24)';
      ctx.lineWidth = v % 4 === 0 ? 2.6 : 1.4;
      ctx.stroke();
    }

    // Tile grid seams in brushed gold + faint sapphire highlight
    const step = 256;
    for (let g = 0; g <= size; g += step) {
      ctx.strokeStyle = 'rgba(220, 182, 92, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(size, g);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(84, 176, 255, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(g + 6, 0);
      ctx.lineTo(g + 6, size);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 1);
    return tex;
  }

  private createMarbleWallTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#aeb9cc';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 18; i++) {
      ctx.beginPath();
      let vx = (i * 97) % size;
      let vy = (i * 149) % size;
      ctx.moveTo(vx, vy);
      for (let s = 0; s < 9; s++) {
        vx += Math.cos(i * 1.7 + s * 0.8) * 44;
        vy += Math.sin(i * 2.1 + s * 0.7) * 44;
        ctx.lineTo(vx, vy);
      }
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(65,85,120,0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  // Helper to add a batched mesh cleanly
  private addStaticBox(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rotY = 0,
    receiveShadow = false,
  ) {
    const geom = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.receiveShadow = receiveShadow;
    this.batcher.addMesh(mesh);
  }

  private addStaticCyl(
    rt: number,
    rb: number,
    h: number,
    segs: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
  ) {
    const geom = new THREE.CylinderGeometry(rt, rb, h, segs);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, y, z);
    this.batcher.addMesh(mesh);
  }

  private addWallSegment(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    height: number,
    thickness = 0.42,
    baseY = 0,
  ) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const cx = (x1 + x2) * 0.5;
    const cz = (z1 + z2) * 0.5;
    const rotY = -Math.atan2(dz, dx);

    // Main dark obsidian marble wall
    this.addStaticBox(len, height, thickness, cx, baseY + height * 0.5, cz, this.darkWallMat, rotY, true);

    // Base plinth in Gold 11
    this.addStaticBox(len + 0.06, 0.28, thickness + 0.08, cx, baseY + 0.14, cz, this.goldMat, rotY);

    // Top cornice in Gold 11 + sapphire energy bead
    this.addStaticBox(len + 0.08, 0.34, thickness + 0.12, cx, baseY + height - 0.17, cz, this.goldMat, rotY);
    this.addStaticBox(len, 0.1, thickness + 0.14, cx, baseY + height - 0.44, cz, this.azureTrimMat, rotY);

    // Architectural pilasters every ~4.6m (obsidian + white veined panel + Gold 11 frame)
    const count = Math.max(1, Math.floor(len / 4.8));
    const step = len / count;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (let i = 0; i < count; i++) {
      const along = -len * 0.5 + (i + 0.5) * step;
      const px = cx + cos * along;
      const pz = cz - sin * along;
      if (height > 4.0) {
        // Light marble inset panel framed by Gold 11
        const insetW = Math.min(2.6, step * 0.56);
        const insetH = Math.min(5.2, height * 0.56);
        const insetY = baseY + 1.2 + insetH * 0.5;
        this.addStaticBox(insetW + 0.22, insetH + 0.22, thickness + 0.08, px, insetY, pz, this.goldMat, rotY);
        this.addStaticBox(insetW, insetH, thickness + 0.1, px, insetY, pz, this.lightPanelMat, rotY);
      }
      if (i > 0) {
        const jAlong = -len * 0.5 + i * step;
        const jx = cx + cos * jAlong;
        const jz = cz - sin * jAlong;
        this.addStaticBox(0.46, height, thickness + 0.22, jx, baseY + height * 0.5, jz, this.goldMat, rotY);
        this.addStaticBox(0.14, height * 0.84, thickness + 0.26, jx, baseY + height * 0.5, jz, this.azureTrimMat, rotY);
      }
    }
  }

  private addFloorArea(w: number, d: number, cx: number, cz: number, tileScale = 4) {
    const geom = new THREE.BoxGeometry(w, 0.22, d);
    const uvAttr = geom.attributes.uv;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * (w / tileScale), uvAttr.getY(i) * (d / tileScale));
    }
    const mesh = new THREE.Mesh(geom, this.floorMat);
    mesh.position.set(cx, -0.11, cz);
    mesh.receiveShadow = true;
    this.batcher.addMesh(mesh);
  }

  private addCeilingArea(w: number, d: number, cx: number, cz: number, height: number) {
    this.addStaticBox(w + 0.6, 0.45, d + 0.6, cx, height + 0.225, cz, this.darkWallMat);
    // Gold coffer beams along ceiling
    const span = Math.max(w, d);
    const beamCount = Math.max(2, Math.round(span / 6.5));
    if (w >= d) {
      for (let i = 1; i < beamCount; i++) {
        const bx = cx - w * 0.5 + (w * i) / beamCount;
        this.addStaticBox(0.44, 0.34, d, bx, height - 0.17, cz, this.goldMat);
        this.addStaticBox(0.14, 0.08, d - 0.8, bx, height - 0.35, cz, this.azureTrimMat);
      }
    } else {
      for (let i = 1; i < beamCount; i++) {
        const bz = cz - d * 0.5 + (d * i) / beamCount;
        this.addStaticBox(w, 0.34, 0.44, cx, height - 0.17, bz, this.goldMat);
        this.addStaticBox(w - 0.8, 0.08, 0.14, cx, height - 0.35, bz, this.azureTrimMat);
      }
    }
  }

  private addPortalArchwayFrame(
    cx: number,
    cz: number,
    width: number,
    height: number,
    rotY: number,
  ) {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const lx = cx - cos * (width * 0.5 + 0.35);
    const lz = cz + sin * (width * 0.5 + 0.35);
    const rx = cx + cos * (width * 0.5 + 0.35);
    const rz = cz - sin * (width * 0.5 + 0.35);

    this.addStaticBox(0.75, height, 0.85, lx, height * 0.5, lz, this.goldMat, rotY);
    this.addStaticBox(0.75, height, 0.85, rx, height * 0.5, rz, this.goldMat, rotY);
    this.addStaticBox(0.18, height * 0.85, 0.92, lx, height * 0.5, lz, this.azureTrimMat, rotY);
    this.addStaticBox(0.18, height * 0.85, 0.92, rx, height * 0.5, rz, this.azureTrimMat, rotY);
    this.addStaticBox(width + 1.5, 0.72, 0.96, cx, height + 0.2, cz, this.goldMat, rotY);
    this.addStaticBox(width + 0.6, 0.18, 1.0, cx, height - 0.2, cz, this.azureTrimMat, rotY);
  }

  // =========================================================================
  // 1. WINDOWLESS CLOSED ROOM COMPLEX (MATCHING BLUEPRINT PROPORTIONS)
  // =========================================================================
  private buildArchitectureAndRooms() {
    // --- A. CENTRAL HALL (17m x 24m: x in [-8.5, 8.5], z in [-11.5, 12.5], H=12.0m) ---
    const H_CENTRAL = 12.0;
    this.addFloorArea(17.0, 24.0, 0, 0.5, 4);
    this.addCeilingArea(17.0, 24.0, 0, 0.5, H_CENTRAL);

    // Ornate floor medallion ring in Central Hall
    this.addStaticCyl(4.4, 4.55, 0.03, 40, 0, 0.015, 1.8, this.goldMat);
    this.addStaticCyl(4.0, 4.08, 0.025, 40, 0, 0.02, 1.8, this.azureTrimMat);
    this.addStaticCyl(3.7, 3.7, 0.028, 40, 0, 0.022, 1.8, this.obsidianPodiumMat);

    // Central North wall (with North passage opening x in [-4.2, +4.2], H=9.0m)
    this.addWallSegment(-8.5, -11.5, -4.2, -11.5, H_CENTRAL);
    this.addWallSegment(4.2, -11.5, 8.5, -11.5, H_CENTRAL);
    this.addWallSegment(-4.2, -11.5, 4.2, -11.5, H_CENTRAL - 9.0, 0.42, 9.0);
    this.addPortalArchwayFrame(0, -11.5, 8.4, 9.0, 0);

    // Central South wall (with Entrance Corridor opening x in [-2.4, +2.4], H=5.6m)
    this.addWallSegment(-8.5, 12.5, -2.4, 12.5, H_CENTRAL);
    this.addWallSegment(2.4, 12.5, 8.5, 12.5, H_CENTRAL);
    this.addWallSegment(-2.4, 12.5, 2.4, 12.5, H_CENTRAL - 5.6, 0.42, 5.6);
    this.addPortalArchwayFrame(0, 12.5, 4.8, 5.6, 0);

    // Central West wall & East wall (with West/East passage openings z in [-1.0, +4.6], H=7.2m)
    for (const sign of [-1, 1] as const) {
      const wx = sign * 8.5;
      this.addWallSegment(wx, -11.5, wx, -1.0, H_CENTRAL);
      this.addWallSegment(wx, 4.6, wx, 12.5, H_CENTRAL);
      this.addWallSegment(wx, -1.0, wx, 4.6, H_CENTRAL - 7.2, 0.42, 7.2);
      this.addPortalArchwayFrame(wx, 1.8, 5.6, 7.2, Math.PI * 0.5);
    }

    // --- B. ENTRANCE CORRIDOR (4.8m x 5.0m) & CIRCULAR VESTIBULE (r = 4.2m) ---
    const H_CORR = 5.6;
    const H_VEST = 6.4;
    this.addFloorArea(4.8, 5.4, 0, 15.2, 3);
    this.addCeilingArea(4.8, 5.4, 0, 15.2, H_CORR);
    this.addWallSegment(-2.4, 12.5, -2.4, 17.95, H_CORR);
    this.addWallSegment(2.4, 12.5, 2.4, 17.95, H_CORR);

    // Circular Entrance Vestibule (center (0, 21.3), r = 4.2m)
    const vestFloorGeom = new THREE.CylinderGeometry(VESTIBULE_R + 0.3, VESTIBULE_R + 0.3, 0.22, 48);
    const vestFloorMesh = new THREE.Mesh(vestFloorGeom, this.floorMat);
    vestFloorMesh.position.set(VESTIBULE_CX, -0.11, VESTIBULE_CZ);
    vestFloorMesh.receiveShadow = true;
    this.batcher.addMesh(vestFloorMesh);

    this.addStaticCyl(VESTIBULE_R + 0.5, VESTIBULE_R + 0.5, 0.45, 48, VESTIBULE_CX, H_VEST + 0.225, VESTIBULE_CZ, this.darkWallMat);
    this.addStaticCyl(3.3, 3.38, 0.028, 40, VESTIBULE_CX, 0.015, VESTIBULE_CZ, this.goldMat);
    this.addStaticCyl(3.0, 3.04, 0.03, 40, VESTIBULE_CX, 0.018, VESTIBULE_CZ, this.azureTrimMat);
    this.addStaticCyl(2.8, 2.8, 0.032, 40, VESTIBULE_CX, 0.02, VESTIBULE_CZ, this.obsidianPodiumMat);

    // Segmented curved wall around Vestibule (leaving North gap opening to corridor x in [-2.4, +2.4])
    const segs = 28;
    for (let i = 0; i < segs; i++) {
      const a1 = (i / segs) * Math.PI * 2;
      const a2 = ((i + 1) / segs) * Math.PI * 2;
      const x1 = VESTIBULE_CX + Math.cos(a1) * VESTIBULE_R;
      const z1 = VESTIBULE_CZ + Math.sin(a1) * VESTIBULE_R;
      const x2 = VESTIBULE_CX + Math.cos(a2) * VESTIBULE_R;
      const z2 = VESTIBULE_CZ + Math.sin(a2) * VESTIBULE_R;
      const midX = (x1 + x2) * 0.5;
      const midZ = (z1 + z2) * 0.5;
      // Leave clean opening where Vestibule meets North corridor (z < 18.1 and |x| < 2.38)
      if (midZ < 18.1 && Math.abs(midX) < 2.38) continue;
      this.addWallSegment(x1, z1, x2, z2, H_VEST, 0.42);
    }
    // Soffit between corridor height and vestibule height
    this.addWallSegment(-2.4, 17.85, 2.4, 17.85, H_VEST - H_CORR, 0.42, H_CORR);

    // --- C. WEST & EAST PASSAGES + 25m x 31m WING HALLS + OUTER ALCOVES ---
    const H_WING = 11.5;
    const H_PASS = 7.2;
    for (const sign of [-1, 1] as const) {
      const passCx = sign * 11.5;
      this.addFloorArea(6.0, 5.6, passCx, 1.8, 3);
      this.addCeilingArea(6.0, 5.6, passCx, 1.8, H_PASS);
      this.addWallSegment(sign * 8.5, -1.0, sign * 14.5, -1.0, H_PASS);
      this.addWallSegment(sign * 8.5, 4.6, sign * 14.5, 4.6, H_PASS);

      const wingCx = sign * 27.0;
      this.addFloorArea(25.0, 31.0, wingCx, 1.0, 4);
      this.addCeilingArea(25.0, 31.0, wingCx, 1.0, H_WING);

      // Wing North & South solid closed walls
      this.addWallSegment(sign * 14.5, -14.5, sign * 39.5, -14.5, H_WING);
      this.addWallSegment(sign * 14.5, 16.5, sign * 39.5, 16.5, H_WING);

      // Inner Wing wall (at |x| = 14.5) with Central Passage opening z in [-1.0, +4.6]
      const innerX = sign * 14.5;
      this.addWallSegment(innerX, -14.5, innerX, -1.0, H_WING);
      this.addWallSegment(innerX, 4.6, innerX, 16.5, H_WING);
      this.addWallSegment(innerX, -1.0, innerX, 4.6, H_WING - H_PASS, 0.42, H_PASS);
      this.addPortalArchwayFrame(innerX, 1.8, 5.6, H_PASS, Math.PI * 0.5);

      // Outer Wing wall (at |x| = 39.5) with Side Alcove opening z in [-2.5, +4.5]
      const outerX = sign * 39.5;
      this.addWallSegment(outerX, -14.5, outerX, -2.5, H_WING);
      this.addWallSegment(outerX, 4.5, outerX, 16.5, H_WING);
      this.addWallSegment(outerX, -2.5, outerX, 4.5, H_WING - H_PASS, 0.42, H_PASS);
      this.addPortalArchwayFrame(outerX, 1.0, 7.0, H_PASS, Math.PI * 0.5);

      // Outer Alcove (3.5m deep x 7.0m wide)
      const alcCx = sign * 41.25;
      this.addFloorArea(3.5, 7.0, alcCx, 1.0, 3);
      this.addCeilingArea(3.5, 7.0, alcCx, 1.0, H_PASS);
      this.addWallSegment(sign * 39.5, -2.5, sign * 43.0, -2.5, H_PASS);
      this.addWallSegment(sign * 39.5, 4.5, sign * 43.0, 4.5, H_PASS);
      this.addWallSegment(sign * 43.0, -2.5, sign * 43.0, 4.5, H_PASS);
    }

    // --- D. NORTH PASSAGE (8.4m x 5.5m) & TOP SANCTUM HALL (25m x 17m with chamfered corners) ---
    const H_NPASS = 9.0;
    const H_SANCTUM = 12.0;
    this.addFloorArea(8.4, 5.5, 0, -14.25, 4);
    this.addCeilingArea(8.4, 5.5, 0, -14.25, H_NPASS);
    this.addWallSegment(-4.2, -17.0, -4.2, -11.5, H_NPASS);
    this.addWallSegment(4.2, -17.0, 4.2, -11.5, H_NPASS);

    // Top Sanctum main floor & ceiling
    this.addFloorArea(25.0, 17.0, 0, -25.5, 4);
    this.addCeilingArea(25.0, 17.0, 0, -25.5, H_SANCTUM);

    // South wall of Sanctum (opening x in [-4.2, +4.2])
    this.addWallSegment(-12.5, -17.0, -4.2, -17.0, H_SANCTUM);
    this.addWallSegment(4.2, -17.0, 12.5, -17.0, H_SANCTUM);
    this.addWallSegment(-4.2, -17.0, 4.2, -17.0, H_SANCTUM - H_NPASS, 0.42, H_NPASS);
    this.addPortalArchwayFrame(0, -17.0, 8.4, H_NPASS, 0);

    // West, East, Chamfered NW/NE, and North wall of Sanctum
    this.addWallSegment(-12.5, -17.0, -12.5, -30.8, H_SANCTUM);
    this.addWallSegment(-12.5, -30.8, -9.3, -34.0, H_SANCTUM);
    this.addWallSegment(-9.3, -34.0, 9.3, -34.0, H_SANCTUM);
    this.addWallSegment(9.3, -34.0, 12.5, -30.8, H_SANCTUM);
    this.addWallSegment(12.5, -30.8, 12.5, -17.0, H_SANCTUM);
  }

  // =========================================================================
  // 2. ALL 56 EMPTY RED PODIUMS (DARK OBSIDIAN + GOLD 11 + CRIMSON TRIM)
  // =========================================================================
  private addRectPodium(
    id: string,
    hall: HomePodiumSlot['hall'],
    shape: 'square' | 'rect' | 'corner',
    cx: number,
    cz: number,
    w: number,
    d: number,
    height: number,
    rotY = 0,
  ) {
    // Tier 1: stepped obsidian base + crimson glow collar
    const baseH = height * 0.46;
    const topH = height * 0.44;
    this.addStaticBox(w + 0.24, baseH, d + 0.24, cx, baseH * 0.5, cz, this.obsidianPodiumMat, rotY, true);
    this.addStaticBox(w + 0.28, 0.07, d + 0.28, cx, baseH, cz, this.crimsonTrimMat, rotY);

    // Tier 2: upper obsidian body + Gold 11 top trim collar
    this.addStaticBox(w, topH, d, cx, baseH + topH * 0.5, cz, this.obsidianPodiumMat, rotY, true);
    this.addStaticBox(w + 0.08, 0.08, d + 0.08, cx, height - 0.04, cz, this.goldMat, rotY);

    // Crimson corner gems on podium rim
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    for (const sx of [-0.5, 0.5]) {
      for (const sz of [-0.5, 0.5]) {
        const gx = cx + cos * (sx * w) + sin * (sz * d);
        const gz = cz - sin * (sx * w) + cos * (sz * d);
        this.addStaticBox(0.14, 0.14, 0.14, gx, height - 0.07, gz, this.crimsonTrimMat, rotY);
      }
    }

    // Track empty slot + axis-aligned collision box
    this.redPodiums.push({
      id,
      hall,
      shape,
      center: new THREE.Vector3(cx, height, cz),
      topY: height,
      width: w,
      depth: d,
      radius: Math.max(w, d) * 0.5,
      occupiedId: null,
    });

    if (Math.abs(rotY) > 0.1) {
      this.circleObstacles.push({ cx, cz, radius: Math.hypot(w, d) * 0.42 });
    } else {
      this.boxObstacles.push({
        minX: cx - w * 0.5 - 0.08,
        maxX: cx + w * 0.5 + 0.08,
        minZ: cz - d * 0.5 - 0.08,
        maxZ: cz + d * 0.5 + 0.08,
      });
    }
  }

  private addCirclePodium(
    id: string,
    hall: HomePodiumSlot['hall'],
    cx: number,
    cz: number,
    radius: number,
    height: number,
  ) {
    const baseH = height * 0.45;
    const topH = height * 0.45;
    this.addStaticCyl(radius + 0.14, radius + 0.18, baseH, 28, cx, baseH * 0.5, cz, this.obsidianPodiumMat);
    this.addStaticCyl(radius + 0.16, radius + 0.16, 0.06, 28, cx, baseH + 0.01, cz, this.crimsonTrimMat);
    this.addStaticCyl(radius, radius + 0.02, topH, 28, cx, baseH + topH * 0.5, cz, this.obsidianPodiumMat);
    this.addStaticCyl(radius + 0.04, radius + 0.04, 0.07, 28, cx, height - 0.035, cz, this.goldMat);

    // 4 crimson trim gems on cardinal sides
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      this.addStaticBox(
        0.13,
        0.12,
        0.13,
        cx + Math.cos(a) * radius,
        baseH + topH * 0.5,
        cz + Math.sin(a) * radius,
        this.crimsonTrimMat,
      );
    }

    this.redPodiums.push({
      id,
      hall,
      shape: 'circle',
      center: new THREE.Vector3(cx, height, cz),
      topY: height,
      width: radius * 2,
      depth: radius * 2,
      radius,
      occupiedId: null,
    });
    this.circleObstacles.push({ cx, cz, radius: radius + 0.12 });
  }

  private buildAllRedPodiums() {
    // 1. Entrance Corridor: 2 small rectangular podiums flanking West & East edges
    this.addRectPodium('corridor_w', 'corridor', 'rect', -1.96, 15.0, 0.72, 1.75, 0.44);
    this.addRectPodium('corridor_e', 'corridor', 'rect', 1.96, 15.0, 0.72, 1.75, 0.44);

    // 2. Central Hall: 4 chamfered corner podiums
    this.addRectPodium('central_nw', 'central', 'corner', -6.85, -9.85, 2.35, 2.35, 0.48, Math.PI * 0.25);
    this.addRectPodium('central_ne', 'central', 'corner', 6.85, -9.85, 2.35, 2.35, 0.48, -Math.PI * 0.25);
    this.addRectPodium('central_sw', 'central', 'corner', -6.85, 10.85, 2.35, 2.35, 0.48, -Math.PI * 0.25);
    this.addRectPodium('central_se', 'central', 'corner', 6.85, 10.85, 2.35, 2.35, 0.48, Math.PI * 0.25);

    // 3. West Wing & Mirror East Wing:
    //    - 1 Huge Central Boss Square Podium (7.4m x 7.4m)
    //    - 2 Medium Square Podiums (North & South, 3.4m x 3.4m)
    //    - 16 Circular Podiums (2 columns x 8)
    //    - 3 Small Outer Alcove Rect Podiums
    for (const side of ['west', 'east'] as const) {
      const sign = side === 'west' ? -1 : 1;
      const hall = side === 'west' ? 'westWing' : 'eastWing';
      const alcHall = side === 'west' ? 'westAlcove' : 'eastAlcove';
      const cx = sign * 27.0;

      // Huge center square boss podium
      this.addRectPodium(`${side}_boss_center`, hall, 'square', cx, 1.0, 7.4, 7.4, 0.72);

      // North & South medium square podiums
      this.addRectPodium(`${side}_med_n`, hall, 'square', cx, -12.3, 3.4, 3.4, 0.52);
      this.addRectPodium(`${side}_med_s`, hall, 'square', cx, 14.3, 3.4, 3.4, 0.52);

      // 16 circular podiums per wing (4 north + 4 south along outer & inner columns)
      const colXs = [cx - 10.1, cx + 10.1];
      const northZs = [-12.0, -9.2, -6.4, -3.6];
      const southZs = [5.6, 8.4, 11.2, 14.0];
      colXs.forEach((px, cIdx) => {
        northZs.forEach((pz, rIdx) => {
          this.addCirclePodium(`${side}_circ_n_${cIdx}_${rIdx}`, hall, px, pz, 1.04, 0.44);
        });
        southZs.forEach((pz, rIdx) => {
          this.addCirclePodium(`${side}_circ_s_${cIdx}_${rIdx}`, hall, px, pz, 1.04, 0.44);
        });
      });

      // 3 small rectangular podiums in outer side alcove
      const alcX = sign * 42.15;
      [-1.3, 1.0, 3.3].forEach((az, aIdx) => {
        this.addRectPodium(`${side}_alc_${aIdx}`, alcHall, 'rect', alcX, az, 0.92, 1.65, 0.46);
      });
    }

    // 4. Top Sanctum Hall: 6 Large Rectangular Podiums (3 West + 3 East)
    [-19.8, -24.2, -28.6].forEach((sz, idx) => {
      this.addRectPodium(`sanctum_w_${idx}`, 'topSanctum', 'rect', -10.65, sz, 2.7, 3.1, 0.56);
      this.addRectPodium(`sanctum_e_${idx}`, 'topSanctum', 'rect', 10.65, sz, 2.7, 3.1, 0.56);
    });
  }

  // =========================================================================
  // 3. ALL 14 GREEN 6-TIER SHELVING UNITS WITH 6x6 INVISIBLE PLACEMENT SLOTS
  // =========================================================================
  private addGreenShelfUnit(
    rackId: string,
    cx: number,
    cz: number,
    width: number,
    rotY: number,
  ) {
    const depth = 0.56;
    const height = 2.72;
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);

    // Back obsidian panel + Gold 11 top/bottom/side frame + glowing emerald edge accent
    this.addStaticBox(width, height, 0.08, cx - sin * (depth * 0.42), height * 0.5, cz - cos * (depth * 0.42), this.obsidianPodiumMat, rotY);
    for (const sx of [-width * 0.5 + 0.06, width * 0.5 - 0.06]) {
      const px = cx + cos * sx;
      const pz = cz - sin * sx;
      this.addStaticBox(0.11, height, depth, px, height * 0.5, pz, this.goldMat, rotY);
      this.addStaticBox(0.05, height - 0.24, 0.06, px + sin * (depth * 0.48), height * 0.5, pz + cos * (depth * 0.48), this.emeraldTrimMat, rotY);
    }
    this.addStaticBox(width + 0.1, 0.12, depth + 0.06, cx, height - 0.04, cz, this.goldMat, rotY);
    this.addStaticBox(width + 0.1, 0.12, depth + 0.06, cx, 0.06, cz, this.goldMat, rotY);

    // 6 horizontal shelves stacked vertically, each holding 6 invisible placement slots
    const shelfYs = [0.42, 0.84, 1.26, 1.68, 2.1, 2.52];
    const slotW = (width - 0.24) / 6;
    const slotH = 0.36;
    const slotD = depth - 0.12;

    shelfYs.forEach((sy, shelfIdx) => {
      this.addStaticBox(width - 0.1, 0.045, depth - 0.04, cx, sy, cz, this.obsidianPodiumMat, rotY, true);
      this.addStaticBox(width - 0.1, 0.02, 0.03, cx + sin * (depth * 0.47), sy, cz + cos * (depth * 0.47), this.goldMat, rotY);

      for (let slotIdx = 0; slotIdx < 6; slotIdx++) {
        const alongX = -width * 0.5 + 0.12 + slotW * (slotIdx + 0.5);
        const wx = cx + cos * alongX;
        const wz = cz - sin * alongX;
        const wy = sy + 0.025 + slotH * 0.5;

        const anchor = new THREE.Object3D();
        anchor.name = `${rackId}_s${shelfIdx}_i${slotIdx}`;
        anchor.position.set(wx, sy + 0.025, wz);
        anchor.rotation.y = rotY;
        this.group.add(anchor);

        // Subtle batched trophy pedestal pad on each shelf slot
        const padW = Math.min(0.22, slotW * 0.68);
        this.addStaticBox(padW, 0.014, 0.2, wx, sy + 0.03, wz, this.goldMat, rotY, true);

        const halfX = Math.abs(cos * (slotW * 0.48)) + Math.abs(sin * (slotD * 0.56));
        const halfZ = Math.abs(sin * (slotW * 0.48)) + Math.abs(cos * (slotD * 0.56));
        const box = new THREE.Box3(
          new THREE.Vector3(wx - halfX, sy + 0.02, wz - halfZ),
          new THREE.Vector3(wx + halfX, sy + 0.02 + slotH, wz + halfZ),
        );

        this.shelfSlotBoxes.push({
          id: `${rackId}_s${shelfIdx}_i${slotIdx}`,
          rackId,
          shelfIndex: shelfIdx,
          slotIndex: slotIdx,
          worldCenter: new THREE.Vector3(wx, wy, wz),
          box,
          anchor,
          occupiedId: null,
        });
      }
    });

    const extX = Math.abs(cos * (width * 0.5)) + Math.abs(sin * (depth * 0.5));
    const extZ = Math.abs(sin * (width * 0.5)) + Math.abs(cos * (depth * 0.5));
    this.boxObstacles.push({
      minX: cx - extX - 0.06,
      maxX: cx + extX + 0.06,
      minZ: cz - extZ - 0.06,
      maxZ: cz + extZ + 0.06,
    });
  }

  private buildAllGreenShelves() {
    // 1. Central Hall: 4 shelving units (2 north of wing passages, 2 south of wing passages)
    this.addGreenShelfUnit('central_w_n', -8.02, -2.2, 2.0, Math.PI * 0.5);
    this.addGreenShelfUnit('central_e_n', 8.02, -2.2, 2.0, -Math.PI * 0.5);
    this.addGreenShelfUnit('central_w_s', -8.02, 6.8, 2.7, Math.PI * 0.5);
    this.addGreenShelfUnit('central_e_s', 8.02, 6.8, 2.7, -Math.PI * 0.5);

    // 2. West & East Wings: 4 shelving units per wing (North wall x2, South wall x2)
    for (const side of ['west', 'east'] as const) {
      const sign = side === 'west' ? -1 : 1;
      const cx = sign * 27.0;
      this.addGreenShelfUnit(`${side}_n_1`, cx - 4.8, -14.02, 3.2, 0);
      this.addGreenShelfUnit(`${side}_n_2`, cx + 4.8, -14.02, 3.2, 0);
      this.addGreenShelfUnit(`${side}_s_1`, cx - 4.8, 16.02, 3.2, Math.PI);
      this.addGreenShelfUnit(`${side}_s_2`, cx + 4.8, 16.02, 3.2, Math.PI);
    }

    // 3. Top Sanctum North Wall: 2 shelving units
    this.addGreenShelfUnit('sanctum_n_w', -5.2, -33.52, 3.4, 0);
    this.addGreenShelfUnit('sanctum_n_e', 5.2, -33.52, 3.4, 0);
  }

  // =========================================================================
  // 4. CENTRAL HALL 16:9 BLUE WALL VIDEO SCREENS (UPPER WEST & EAST WALLS)
  // =========================================================================
  private buildCentralWallScreens() {
    const screenW = 4.8;
    const screenH = 2.7; // Strict 16:9 ratio
    const screenY = 3.25;
    const screenZ = -5.85;

    for (const sign of [-1, 1] as const) {
      const wallX = sign * 8.18;
      const rotY = sign === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;

      // Ornate Gold 11 & sapphire bezel frame
      this.addStaticBox(screenW + 0.34, screenH + 0.34, 0.14, wallX, screenY, screenZ, this.goldMat, rotY);
      this.addStaticBox(screenW + 0.12, screenH + 0.12, 0.16, wallX, screenY, screenZ, this.azureTrimMat, rotY);

      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d')!;
      const tex = this.track(new THREE.CanvasTexture(canvas));
      tex.colorSpace = THREE.SRGBColorSpace;

      const mat = this.track(
        new THREE.MeshBasicMaterial({
          map: tex,
          toneMapped: false,
        }),
      );
      const geom = this.track(new THREE.PlaneGeometry(screenW, screenH));
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(wallX - sign * 0.095, screenY, screenZ);
      mesh.rotation.y = rotY;
      this.group.add(mesh);

      this.wallScreens.push({ canvas, ctx, tex });
    }
  }

  private redrawWallScreens() {
    const h = i18n.lang.home;
    for (const s of this.wallScreens) {
      const { canvas, ctx, tex } = s;
      const w = canvas.width;
      const hh = canvas.height;

      const bg = ctx.createLinearGradient(0, 0, 0, hh);
      bg.addColorStop(0, '#07142b');
      bg.addColorStop(0.5, '#0b2248');
      bg.addColorStop(1, '#061022');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, hh);

      // Subtle holographic scanlines & 16:9 corner brackets
      ctx.strokeStyle = 'rgba(72, 182, 255, 0.25)';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 24, w - 48, hh - 48);

      ctx.strokeStyle = 'rgba(235, 195, 92, 0.65)';
      ctx.lineWidth = 6;
      const b = 56;
      ctx.beginPath();
      ctx.moveTo(36, 36 + b); ctx.lineTo(36, 36); ctx.lineTo(36 + b, 36);
      ctx.moveTo(w - 36 - b, 36); ctx.lineTo(w - 36, 36); ctx.lineTo(w - 36, 36 + b);
      ctx.moveTo(36, hh - 36 - b); ctx.lineTo(36, hh - 36); ctx.lineTo(36 + b, hh - 36);
      ctx.moveTo(w - 36 - b, hh - 36); ctx.lineTo(w - 36, hh - 36); ctx.lineTo(w - 36, hh - 36 - b);
      ctx.stroke();

      // Play badge icon
      ctx.beginPath();
      ctx.arc(w * 0.5, hh * 0.36, 54, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(42, 146, 255, 0.24)';
      ctx.fill();
      ctx.strokeStyle = '#6fd0ff';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(w * 0.5 - 16, hh * 0.36 - 24);
      ctx.lineTo(w * 0.5 + 26, hh * 0.36);
      ctx.lineTo(w * 0.5 - 16, hh * 0.36 + 24);
      ctx.closePath();
      ctx.fillStyle = '#a6e4ff';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#eef8ff';
      ctx.font = '700 44px system-ui, -apple-system, sans-serif';
      ctx.fillText(h.videoPlaceholder, w * 0.5, hh * 0.58);

      ctx.fillStyle = '#8cc9ff';
      ctx.font = '500 24px system-ui, -apple-system, sans-serif';
      ctx.fillText(h.videoSubPlaceholder, w * 0.5, hh * 0.69);

      tex.needsUpdate = true;
    }
  }

  // =========================================================================
  // 5. TOP SANCTUM PINK/MAGENTA CIRCULAR SKILL CRAFTING SANCTUARY
  // =========================================================================
  private buildTopSkillSanctuary() {
    // Raised ornate circular podium (h = 0.20m, r = 4.6m)
    this.addStaticCyl(SKILL_RADIUS + 0.22, SKILL_RADIUS + 0.36, SKILL_PODIUM_Y, 56, SKILL_CENTER_X, SKILL_PODIUM_Y * 0.5, SKILL_CENTER_Z, this.obsidianPodiumMat);
    this.addStaticCyl(SKILL_RADIUS + 0.06, SKILL_RADIUS + 0.06, 0.04, 56, SKILL_CENTER_X, SKILL_PODIUM_Y + 0.005, SKILL_CENTER_Z, this.goldMat);

    // Translucent magenta floor ring inlay
    const glowRingGeom = this.track(new THREE.RingGeometry(2.65, 4.18, 64));
    this.skillFloorGlowMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xe64cff,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const glowRing = new THREE.Mesh(glowRingGeom, this.skillFloorGlowMat);
    glowRing.rotation.x = -Math.PI * 0.5;
    glowRing.position.set(SKILL_CENTER_X, SKILL_PODIUM_Y + 0.015, SKILL_CENTER_Z);
    this.group.add(glowRing);

    // Translucent curved glass-like perimeter walls (leaving South doorway theta in [-0.52, +0.52])
    const startAngle = 0.52; // +Z South doorway right edge (using x = sin(a), z = cos(a))
    const arcLen = Math.PI * 2 - startAngle * 2;
    const glassGeom = this.track(
      new THREE.CylinderGeometry(
        SKILL_RADIUS - 0.08,
        SKILL_RADIUS - 0.08,
        2.6,
        56,
        1,
        true,
        startAngle,
        arcLen,
      ),
    );
    this.skillWallMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xd946ef,
        emissive: 0xa21caf,
        emissiveIntensity: 0.55,
        roughness: 0.12,
        metalness: 0.2,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const glassWall = new THREE.Mesh(glassGeom, this.skillWallMat);
    glassWall.position.set(SKILL_CENTER_X, SKILL_PODIUM_Y + 1.3, SKILL_CENTER_Z);
    this.group.add(glassWall);

    // Upper & lower Gold 11 rim around enclosure + 2 doorway flanking pillars
    const topRimGeom = this.track(
      new THREE.TorusGeometry(SKILL_RADIUS - 0.08, 0.075, 10, 56, arcLen),
    );
    const topRim = new THREE.Mesh(topRimGeom, this.goldMat);
    topRim.rotation.x = Math.PI * 0.5;
    topRim.rotation.z = Math.PI * 0.5 - startAngle;
    // Match cylinder's doorway gap cleanly with individual doorway columns
    topRim.visible = false; // Use clean Gold 11 pillars + segmented upper arc instead
    for (const sign of [-1, 1] as const) {
      const da = sign * startAngle;
      const px = SKILL_CENTER_X + Math.sin(da) * (SKILL_RADIUS - 0.06);
      const pz = SKILL_CENTER_Z + Math.cos(da) * (SKILL_RADIUS - 0.06);
      this.addStaticCyl(0.18, 0.24, 2.85, 16, px, SKILL_PODIUM_Y + 1.425, pz, this.goldMat);
      this.addStaticCyl(0.12, 0.12, 0.32, 12, px, SKILL_PODIUM_Y + 3.0, pz, this.sapphireCrystalMat);
    }

    // Upper Gold 11 cornice ring along the same doorway-opened arc
    const arcSegs = 28;
    for (let i = 0; i < arcSegs; i++) {
      const a1 = startAngle + (i / arcSegs) * arcLen;
      const a2 = startAngle + ((i + 1) / arcSegs) * arcLen;
      const am = (a1 + a2) * 0.5;
      const segW = Math.hypot(
        Math.sin(a2) - Math.sin(a1),
        Math.cos(a2) - Math.cos(a1),
      ) * (SKILL_RADIUS - 0.08);
      const px = SKILL_CENTER_X + Math.sin(am) * (SKILL_RADIUS - 0.08);
      const pz = SKILL_CENTER_Z + Math.cos(am) * (SKILL_RADIUS - 0.08);
      this.addStaticBox(segW + 0.05, 0.14, 0.16, px, SKILL_PODIUM_Y + 2.66, pz, this.goldMat, am);
    }

    // 3 Curved Semi-Circular Translucent Holographic Windows inside (arc facing center)
    const configs: {
      centerAngle: number;
      titleKey: SkillWindowEntry['titleKey'];
      accentHex: string;
    }[] = [
      { centerAngle: Math.PI - 0.88, titleKey: 'skillWindow1Title', accentHex: '#60d6ff' },
      { centerAngle: Math.PI, titleKey: 'skillWindow2Title', accentHex: '#f472ff' },
      { centerAngle: Math.PI + 0.88, titleKey: 'skillWindow3Title', accentHex: '#52f2b5' },
    ];

    const winRadius = 3.1;
    const winArc = 0.68;
    const winH = 1.48;
    configs.forEach((cfg, idx) => {
      const canvas = document.createElement('canvas');
      canvas.width = 768;
      canvas.height = 512;
      const ctx = canvas.getContext('2d')!;
      const tex = this.track(new THREE.CanvasTexture(canvas));
      tex.colorSpace = THREE.SRGBColorSpace;

      const geom = this.track(
        new THREE.CylinderGeometry(
          winRadius,
          winRadius,
          winH,
          28,
          1,
          true,
          cfg.centerAngle - winArc * 0.5,
          winArc,
        ),
      );
      // Invert U horizontally so text reads cleanly from inside looking outward
      const uv = geom.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, 1 - uv.getX(i));
      }

      const mat = this.track(
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.set(SKILL_CENTER_X, SKILL_PODIUM_Y + 1.56, SKILL_CENTER_Z);
      mesh.name = `HomeSkillWindow_${idx}`;
      this.group.add(mesh);

      this.skillWindows.push({
        index: idx,
        mesh,
        mat,
        canvas,
        ctx,
        tex,
        titleKey: cfg.titleKey,
        accentHex: cfg.accentHex,
        buttons: [],
      });
    });
  }

  private buildShelfTrophySystem() {
    this.sharedTrophyGeo = this.track(new THREE.PlaneGeometry(0.27, 0.27));

    // Single shared square glowing hover frame for whichever shelf slot the player aims at
    const hovCanvas = document.createElement('canvas');
    hovCanvas.width = 256;
    hovCanvas.height = 256;
    const hctx = hovCanvas.getContext('2d')!;
    hctx.strokeStyle = '#fde047';
    hctx.lineWidth = 14;
    hctx.beginPath();
    hctx.roundRect(14, 14, 228, 228, 22);
    hctx.stroke();
    hctx.fillStyle = 'rgba(253, 224, 71, 0.14)';
    hctx.fill();
    hctx.fillStyle = '#fef9c3';
    hctx.font = 'bold 48px system-ui, sans-serif';
    hctx.textAlign = 'center';
    hctx.textBaseline = 'middle';
    hctx.fillText('✦', 128, 128);

    const hovTex = this.track(new THREE.CanvasTexture(hovCanvas));
    hovTex.colorSpace = THREE.SRGBColorSpace;
    this.shelfHoverMat = this.track(
      new THREE.MeshBasicMaterial({
        map: hovTex,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.shelfHoverMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(0.29, 0.29)),
      this.shelfHoverMat,
    );
    this.shelfHoverMesh.name = 'ShelfTrophyHoverFrame';
    this.shelfHoverMesh.visible = false;
    this.shelfHoverMesh.renderOrder = 16;
    this.shelfHoverMesh.xb = { pointerEvents: 'none' };
    this.group.add(this.shelfHoverMesh);

    // 3D Achievement Picker Window (spawns in front of player when clicking any shelf slot)
    this.pickerGroup.name = 'ShelfAchievementPicker';
    this.pickerGroup.visible = false;
    this.pickerCanvas = document.createElement('canvas');
    this.pickerCanvas.width = 780;
    this.pickerCanvas.height = 780;
    this.pickerCtx = this.pickerCanvas.getContext('2d')!;
    this.pickerTex = this.track(new THREE.CanvasTexture(this.pickerCanvas));
    this.pickerTex.colorSpace = THREE.SRGBColorSpace;
    this.pickerTex.anisotropy = 4;

    const pMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.pickerTex,
        transparent: true,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    this.pickerMesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(0.84, 0.84)), pMat);
    this.pickerMesh.name = 'ShelfAchievementPickerMesh';
    this.pickerMesh.renderOrder = 22;
    this.pickerMesh.xb = { pointerEvents: 'none' };
    this.pickerGroup.add(this.pickerMesh);
    this.group.add(this.pickerGroup);
  }

  public setRpgSystem(rpg: PlayerRpgSystem) {
    if (this.rpg === rpg) return;
    this.unsubRpg?.();
    this.rpg = rpg;
    this.unsubRpg = rpg.subscribe(() => {
      this.redrawSkillWindows();
      this.syncShelfAchievementsFromRpg();
      if (this.pickerGroup.visible) {
        this.redrawAchievementPicker();
      }
    });
    this.redrawSkillWindows();
    this.syncShelfAchievementsFromRpg();
  }

  private wrapSkillText(
    ctx: CanvasRenderingContext2D,
    text: string | undefined,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
  ): number {
    if (!text) return y;
    const paragraphs = String(text).split('\n');
    let curY = y;
    for (const para of paragraphs) {
      const words = para.split(/\s+/);
      let line = '';
      for (const word of words) {
        if (!word) continue;
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          ctx.fillText(line, x, curY);
          line = word;
          curY += lineHeight;
        } else {
          line = test;
        }
      }
      if (line) {
        ctx.fillText(line, x, curY);
        curY += lineHeight;
      }
    }
    return curY;
  }

  private getHoveredButtonId(winIdx: number): string | null {
    for (const k of ['mouse', 'left', 'right'] as const) {
      const h = this.skillPointerHover[k];
      if (h && h.winIdx === winIdx && h.btnId) return h.btnId;
    }
    return null;
  }

  private getConstructedSkillDisplay(id: ConstructedSkillId): {
    id: ConstructedSkillId;
    title: string;
    desc: string;
    effectLine: string;
    icon: string;
    category: SkillCategoryTab;
    isMastery: boolean;
    level: number;
    xp: number;
    nextXp: number;
  } {
    const h = i18n.lang.home;
    const rpgDict = i18n.lang.rpg;
    if (id === 'aether_gather') {
      return {
        id,
        title: rpgDict.aetherGatherName,
        desc: rpgDict.aetherGatherDesc,
        effectLine: rpgDict.aetherGatherDesc,
        icon: '✦',
        category: 'passive',
        isMastery: false,
        level: 1,
        xp: 0,
        nextXp: 1,
      };
    }
    if (id === 'mob_summon') {
      return {
        id,
        title: rpgDict.summonMobName,
        desc: rpgDict.summonMobDesc,
        effectLine: rpgDict.summonMobDesc,
        icon: '◈',
        category: 'magic',
        isMastery: false,
        level: 1,
        xp: 0,
        nextXp: 1,
      };
    }
    const icons: Record<Exclude<ConstructedSkillId, 'aether_gather' | 'mob_summon'>, string> = {
      sword: '⚔',
      axe: '⚒',
      bow: '⌖',
      mace: '❖',
      dagger: '†',
      shield: '⛨',
      staff: '⚚',
      fireMagic: '✹',
    };
    const sk = this.rpg?.skills[id];
    const isFire = id === 'fireMagic';
    return {
      id,
      title: sk ? sk.getName() : id,
      desc: isFire ? h.fireMagicMasteryDesc : h.combatMasteryDesc,
      effectLine: isFire ? h.constructorFireMagicDesc : h.constructorMasteryBonus,
      icon: icons[id],
      category: isFire ? 'magic' : 'combat',
      isMastery: true,
      level: sk ? sk.level : 2,
      xp: sk ? sk.xp : 0,
      nextXp: sk ? sk.nextLevelXp : 250,
    };
  }

  private redrawSkillWindows() {
    const h = i18n.lang.home;
    const rpgDict = i18n.lang.rpg;
    const codexDict = i18n.lang.codex;
    const activeSkill = this.rpg?.activeConstructedSkill ?? null;
    const boundMob = this.rpg?.boundSummonMob ?? null;
    const codexEntries = this.rpg ? this.rpg.getDiscoveredCodexEntries() : [];

    for (const w of this.skillWindows) {
      const { canvas, ctx, tex, titleKey, accentHex, index } = w;
      const cw = canvas.width;
      const ch = canvas.height;
      w.buttons.length = 0;
      const hoveredBtn = this.getHoveredButtonId(index);

      ctx.clearRect(0, 0, cw, ch);

      const grad = ctx.createLinearGradient(0, 0, 0, ch);
      grad.addColorStop(0, 'rgba(34, 12, 58, 0.9)');
      grad.addColorStop(0.5, 'rgba(50, 16, 82, 0.84)');
      grad.addColorStop(1, 'rgba(24, 9, 44, 0.92)');
      ctx.fillStyle = grad;
      ctx.fillRect(10, 10, cw - 20, ch - 20);

      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 6;
      ctx.strokeRect(14, 14, cw - 28, ch - 28);

      ctx.strokeStyle = 'rgba(240, 200, 100, 0.78)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(26, 26, cw - 52, ch - 52);

      // Header line
      ctx.fillStyle = accentHex;
      ctx.font = '700 30px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(h[titleKey], cw * 0.5, index === 0 ? 58 : 76);

      if (index !== 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.24)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(54, 112);
        ctx.lineTo(cw - 54, 112);
        ctx.stroke();
      }

      if (index === 0) {
        // WINDOW 1: Categorized Learned & Combat/Magic Skills (3 Tabs)
        const tabs: { key: SkillCategoryTab; label: string; color: string }[] = [
          { key: 'passive', label: h.tabPassive, color: '#a855f7' },
          { key: 'combat', label: h.tabCombat, color: '#f59e0b' },
          { key: 'magic', label: h.tabMagic, color: '#38bdf8' },
        ];
        const tabGap = 12;
        const tabW = Math.floor((cw - 92 - tabGap * 2) / 3);
        const tabH = 40;
        const tabY = 88;
        tabs.forEach((tb, tIdx) => {
          const tx = 46 + tIdx * (tabW + tabGap);
          const btnId = `tab:${tb.key}`;
          const isActive = this.activeSkillTab === tb.key;
          const isHov = hoveredBtn === btnId;
          const cnt = this.rpg ? this.rpg.getConstructedSkillsByTab(tb.key).length : 0;

          w.buttons.push({
            id: btnId,
            kind: 'tab',
            tabId: tb.key,
            x: tx,
            y: tabY,
            w: tabW,
            h: tabH,
          });

          ctx.fillStyle = isActive
            ? 'rgba(255, 255, 255, 0.2)'
            : isHov
              ? 'rgba(96, 214, 255, 0.16)'
              : 'rgba(15, 23, 42, 0.58)';
          ctx.beginPath();
          ctx.roundRect(tx, tabY, tabW, tabH, 10);
          ctx.fill();

          ctx.strokeStyle = isActive
            ? tb.color
            : isHov
              ? '#7dd3fc'
              : 'rgba(148, 163, 184, 0.4)';
          ctx.lineWidth = isActive ? 3.5 : 1.5;
          ctx.stroke();

          ctx.fillStyle = isActive ? '#ffffff' : '#cbd5e1';
          ctx.font = isActive
            ? '700 18px system-ui, -apple-system, sans-serif'
            : '600 17px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${tb.label} (${cnt})`, tx + tabW * 0.5, tabY + tabH * 0.5 + 1);
        });

        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(46, 140);
        ctx.lineTo(cw - 46, 140);
        ctx.stroke();

        const tabSkillIds = this.rpg
          ? this.rpg.getConstructedSkillsByTab(this.activeSkillTab)
          : [];

        if (tabSkillIds.length === 0) {
          const emptyMsg =
            this.activeSkillTab === 'passive'
              ? h.noPassiveSkills
              : this.activeSkillTab === 'combat'
                ? h.noCombatSkills
                : h.noMagicSkills;
          ctx.fillStyle = '#e9d5ff';
          ctx.font = '600 23px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          this.wrapSkillText(ctx, emptyMsg, cw * 0.5, 255, cw - 120, 34);
        } else if (tabSkillIds.length <= 2) {
          let cardY = 154;
          for (const skillId of tabSkillIds) {
            const sk = this.getConstructedSkillDisplay(skillId);
            const isSelected = activeSkill === sk.id;
            const isHovered = hoveredBtn === sk.id;
            const bx = 48;
            const bw = cw - 96;
            const bh = 148;

            w.buttons.push({ id: sk.id, kind: 'skill', x: bx, y: cardY, w: bw, h: bh });

            ctx.fillStyle = isSelected
              ? 'rgba(168, 85, 247, 0.34)'
              : isHovered
                ? 'rgba(96, 214, 255, 0.24)'
                : 'rgba(255, 255, 255, 0.08)';
            ctx.beginPath();
            ctx.roundRect(bx, cardY, bw, bh, 14);
            ctx.fill();

            ctx.strokeStyle = isSelected
              ? '#fbbf24'
              : isHovered
                ? '#7dd3fc'
                : 'rgba(216, 180, 254, 0.45)';
            ctx.lineWidth = isSelected || isHovered ? 4 : 2;
            ctx.stroke();

            ctx.fillStyle = isSelected ? '#fde047' : '#a5f3fc';
            ctx.font = '800 30px system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(sk.icon, bx + 18, cardY + 38);

            const titleText = sk.isMastery
              ? `${sk.title} (${h.skillLevelShort} ${sk.level})`
              : sk.title;
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 23px system-ui, -apple-system, sans-serif';
            ctx.fillText(titleText, bx + 58, cardY + 38);

            if (isSelected) {
              ctx.fillStyle = '#fbbf24';
              ctx.font = '700 18px system-ui, sans-serif';
              ctx.textAlign = 'right';
              ctx.fillText('★ [Q]', bx + bw - 18, cardY + 38);
            } else {
              ctx.fillStyle = '#93c5fd';
              ctx.font = '600 16px system-ui, sans-serif';
              ctx.textAlign = 'right';
              ctx.fillText(h.selectSkillHint, bx + bw - 18, cardY + 38);
            }

            ctx.fillStyle = '#e2e8f0';
            ctx.font = '500 18px system-ui, -apple-system, sans-serif';
            ctx.textAlign = 'left';
            this.wrapSkillText(ctx, sk.desc, bx + 20, cardY + 80, bw - 40, 24);

            if (sk.isMastery) {
              const barX = bx + 20;
              const barY = cardY + bh - 24;
              const barW = bw - 40;
              const barH = 12;
              const ratio = Math.min(1, sk.xp / Math.max(1, sk.nextXp));
              ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
              ctx.beginPath();
              ctx.roundRect(barX, barY, barW, barH, 6);
              ctx.fill();
              if (ratio > 0) {
                ctx.fillStyle = '#38bdf8';
                ctx.beginPath();
                ctx.roundRect(barX, barY, Math.max(8, barW * ratio), barH, 6);
                ctx.fill();
              }
            }

            cardY += bh + 16;
          }
        } else {
          // 2-column compact grid for Combat tab when 3..7 weapons reach Lv.2+
          const cols = 2;
          const gapX = 16;
          const gapY = 8;
          const bx0 = 46;
          const by0 = 152;
          const cardW = Math.floor((cw - 92 - gapX) / cols);
          const cardH = 74;

          tabSkillIds.forEach((skillId, sIdx) => {
            const sk = this.getConstructedSkillDisplay(skillId);
            const col = sIdx % cols;
            const row = Math.floor(sIdx / cols);
            const bx = bx0 + col * (cardW + gapX);
            const by = by0 + row * (cardH + gapY);
            const isSelected = activeSkill === sk.id;
            const isHovered = hoveredBtn === sk.id;

            w.buttons.push({ id: sk.id, kind: 'skill', x: bx, y: by, w: cardW, h: cardH });

            ctx.fillStyle = isSelected
              ? 'rgba(168, 85, 247, 0.36)'
              : isHovered
                ? 'rgba(96, 214, 255, 0.24)'
                : 'rgba(255, 255, 255, 0.08)';
            ctx.beginPath();
            ctx.roundRect(bx, by, cardW, cardH, 11);
            ctx.fill();

            ctx.strokeStyle = isSelected
              ? '#fbbf24'
              : isHovered
                ? '#7dd3fc'
                : 'rgba(216, 180, 254, 0.42)';
            ctx.lineWidth = isSelected || isHovered ? 3.5 : 1.8;
            ctx.stroke();

            ctx.fillStyle = isSelected ? '#fde047' : '#a5f3fc';
            ctx.font = '800 22px system-ui, sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(sk.icon, bx + 14, by + 27);

            ctx.fillStyle = '#ffffff';
            ctx.font = '700 19px system-ui, -apple-system, sans-serif';
            ctx.fillText(sk.title, bx + 44, by + 27);

            ctx.textAlign = 'right';
            ctx.fillStyle = isSelected ? '#fbbf24' : '#fde68a';
            ctx.font = '700 16px system-ui, sans-serif';
            ctx.fillText(
              isSelected ? `★ [Q] ${h.skillLevelShort}${sk.level}` : `${h.skillLevelShort} ${sk.level}`,
              bx + cardW - 14,
              by + 27,
            );

            // Compact XP progress bar
            const barX = bx + 14;
            const barY = by + cardH - 18;
            const barW = cardW - 28;
            const barH = 8;
            const ratio = Math.min(1, sk.xp / Math.max(1, sk.nextXp));
            ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
            ctx.beginPath();
            ctx.roundRect(barX, barY, barW, barH, 4);
            ctx.fill();
            if (ratio > 0) {
              ctx.fillStyle = isSelected ? '#fbbf24' : '#38bdf8';
              ctx.beginPath();
              ctx.roundRect(barX, barY, Math.max(6, barW * ratio), barH, 4);
              ctx.fill();
            }
          });
        }
      } else if (index === 1) {
        // WINDOW 2: Skill Constructor
        const bx = 56;
        const by = 140;
        const bw = cw - 112;
        const bh = 310;

        ctx.fillStyle = 'rgba(22, 8, 42, 0.65)';
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 16);
        ctx.fill();
        ctx.strokeStyle = activeSkill ? '#fbbf24' : 'rgba(244, 114, 255, 0.5)';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.textAlign = 'center';
        if (!activeSkill) {
          ctx.fillStyle = '#f5d0fe';
          ctx.font = '700 25px system-ui, -apple-system, sans-serif';
          ctx.fillText(rpgDict.activeSkillNone, cw * 0.5, by + 108);

          ctx.fillStyle = '#cbd5e1';
          ctx.font = '500 20px system-ui, -apple-system, sans-serif';
          this.wrapSkillText(ctx, h.skillWindowSoon, cw * 0.5, by + 165, bw - 60, 28);
        } else {
          const sk = this.getConstructedSkillDisplay(activeSkill);
          const catLabel =
            sk.category === 'passive'
              ? h.tabPassive
              : sk.category === 'combat'
                ? h.tabCombat
                : h.tabMagic;

          ctx.fillStyle = '#fde047';
          ctx.font = '800 19px system-ui, -apple-system, sans-serif';
          ctx.fillText(`${h.constructorSlotLabel} · ${catLabel}`, cw * 0.5, by + 40);

          const fullTitle = sk.isMastery
            ? `${sk.icon} ${sk.title} (${h.skillLevelShort} ${sk.level})`
            : `${sk.icon} ${sk.title}`;
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 28px system-ui, -apple-system, sans-serif';
          ctx.fillText(fullTitle, cw * 0.5, by + 90);

          ctx.fillStyle = '#e9d5ff';
          ctx.font = '500 20px system-ui, -apple-system, sans-serif';
          this.wrapSkillText(ctx, sk.effectLine, cw * 0.5, by + 144, bw - 64, 28);

          if (sk.isMastery) {
            const barX = bx + 64;
            const barY = by + 230;
            const barW = bw - 128;
            const barH = 22;
            const ratio = Math.min(1, sk.xp / Math.max(1, sk.nextXp));
            ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
            ctx.beginPath();
            ctx.roundRect(barX, barY, barW, barH, 9);
            ctx.fill();
            if (ratio > 0) {
              ctx.fillStyle = '#38bdf8';
              ctx.beginPath();
              ctx.roundRect(barX, barY, Math.max(10, barW * ratio), barH, 9);
              ctx.fill();
            }
            ctx.fillStyle = '#f8fafc';
            ctx.font = '700 15px system-ui, sans-serif';
            ctx.fillText(`${sk.xp} / ${sk.nextXp} XP`, cw * 0.5, barY + barH * 0.5 + 1);
          } else if (activeSkill === 'mob_summon') {
            ctx.fillStyle = boundMob ? '#6ee7b7' : '#fda4af';
            ctx.font = '700 22px system-ui, -apple-system, sans-serif';
            const boundLabel =
              boundMob === 'slime' ? `${codexDict.slimeName} (100%)` : h.constructorUnbound;
            ctx.fillText(`${h.constructorMobLabel} ${boundLabel}`, cw * 0.5, by + 258);
          }
        }
      } else {
        // WINDOW 3: Studied Codex Creatures
        if (codexEntries.length === 0) {
          ctx.fillStyle = '#a7f3d0';
          ctx.font = '600 23px system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          this.wrapSkillText(ctx, h.noStudiedMobs, cw * 0.5, 238, cw - 120, 34);
        } else {
          let rowY = 142;
          for (const entry of codexEntries) {
            const bx = 54;
            const bw = cw - 108;
            const bh = 164;
            const ready = entry.killCount >= entry.studyTarget;
            const isBound = boundMob === entry.mobId;
            const isHovered = hoveredBtn === entry.mobId;

            w.buttons.push({ id: entry.mobId, kind: 'mob', x: bx, y: rowY, w: bw, h: bh });

            ctx.fillStyle = isBound
              ? 'rgba(16, 185, 129, 0.34)'
              : isHovered
                ? 'rgba(82, 242, 181, 0.22)'
                : 'rgba(255, 255, 255, 0.08)';
            ctx.beginPath();
            ctx.roundRect(bx, rowY, bw, bh, 14);
            ctx.fill();

            ctx.strokeStyle = isBound
              ? '#fbbf24'
              : ready
                ? '#34d399'
                : 'rgba(148, 163, 184, 0.45)';
            ctx.lineWidth = isBound || isHovered ? 4 : 2;
            ctx.stroke();

            const mobTitle = entry.mobId === 'slime' ? codexDict.slimeName : entry.mobId;
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 25px system-ui, -apple-system, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(mobTitle, bx + 24, rowY + 42);

            ctx.textAlign = 'right';
            if (isBound) {
              ctx.fillStyle = '#fbbf24';
              ctx.font = '700 18px system-ui, sans-serif';
              ctx.fillText(`★ ${codexDict.fullyStudiedBadge}`, bx + bw - 22, rowY + 42);
            } else if (ready) {
              ctx.fillStyle = '#6ee7b7';
              ctx.font = '700 17px system-ui, sans-serif';
              ctx.fillText(h.selectMobHint, bx + bw - 22, rowY + 42);
            } else {
              ctx.fillStyle = '#fca5a5';
              ctx.font = '600 19px system-ui, sans-serif';
              ctx.fillText(`${entry.killCount}/${entry.studyTarget}`, bx + bw - 22, rowY + 42);
            }

            // Progress bar
            const barX = bx + 24;
            const barY = rowY + 84;
            const barW = bw - 48;
            const barH = 26;
            const ratio = Math.min(1, entry.killCount / Math.max(1, entry.studyTarget));

            ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
            ctx.beginPath();
            ctx.roundRect(barX, barY, barW, barH, 10);
            ctx.fill();

            if (ratio > 0) {
              ctx.fillStyle = ready ? '#10b981' : '#38bdf8';
              ctx.beginPath();
              ctx.roundRect(barX, barY, Math.max(12, barW * ratio), barH, 10);
              ctx.fill();
            }

            ctx.fillStyle = '#f8fafc';
            ctx.font = '700 16px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(
              ready ? codexDict.fullyStudiedBadge : `${entry.killCount} / ${entry.studyTarget}`,
              barX + barW * 0.5,
              barY + barH * 0.5 + 1,
            );

            ctx.fillStyle = ready ? '#a7f3d0' : '#cbd5e1';
            ctx.font = '500 18px system-ui, -apple-system, sans-serif';
            ctx.fillText(
              ready ? h.selectMobHint : h.skillWindow3Sub,
              cw * 0.5,
              rowY + 138,
            );

            rowY += bh + 18;
          }
        }
      }

      tex.needsUpdate = true;
    }
  }

  private raycastSkillWindows(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): { winIdx: number; btn: SkillWindowButton | null } | null {
    if (!this.group.visible || this.skillWindows.length === 0) return null;
    this.skillRaycaster.set(rayOrigin, rayDir);
    this.skillRaycaster.near = 0.05;
    this.skillRaycaster.far = 7.5;
    const meshes = this.skillWindows.map((w) => w.mesh);
    const hits = this.skillRaycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;

    const first = hits[0];
    const win = this.skillWindows.find((w) => w.mesh === first.object);
    if (!win || !first.uv) return null;

    const cx = first.uv.x * win.canvas.width;
    const cy = (1 - first.uv.y) * win.canvas.height;
    let hitBtn: SkillWindowButton | null = null;
    for (const b of win.buttons) {
      if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
        hitBtn = b;
        break;
      }
    }
    return { winIdx: win.index, btn: hitBtn };
  }

  public isRayHoveringPanel(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    if (this.raycastAchievementPicker(rayOrigin, rayDir) !== null) return true;
    if (this.raycastSkillWindows(rayOrigin, rayDir) !== null) return true;
    return this.raycastShelfSlots(rayOrigin, rayDir) !== null;
  }

  public isShelfSlotHovered(): boolean {
    return this.activeHoveredSlotId !== null;
  }

  public isAchievementPickerOpen(): boolean {
    return this.pickerGroup.visible;
  }

  public closeAchievementPicker() {
    if (!this.pickerGroup.visible) return;
    this.pickerGroup.visible = false;
    this.pickerSlotId = null;
    this.pickerHoverBtn = null;
    this.pickerPointerHover.left = null;
    this.pickerPointerHover.right = null;
    this.pickerPointerHover.mouse = null;
  }

  private raycastShelfSlots(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): HomeShelfSlotBox | null {
    if (!this.group.visible || this.pickerGroup.visible) return null;
    _shelfRay.set(rayOrigin, rayDir);
    let bestSlot: HomeShelfSlotBox | null = null;
    let bestDistSq = 7.5 * 7.5;
    for (const slot of this.shelfSlotBoxes) {
      if (_shelfRay.intersectBox(slot.box, _shelfHitPt)) {
        const dSq = _shelfHitPt.distanceToSquared(rayOrigin);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestSlot = slot;
        }
      }
    }
    return bestSlot;
  }

  private raycastAchievementPicker(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): { btn: PickerHitRect | null } | null {
    if (!this.group.visible || !this.pickerGroup.visible) return null;
    this.pickerRaycaster.set(rayOrigin, rayDir);
    this.pickerRaycaster.near = 0.05;
    this.pickerRaycaster.far = 6.5;
    const hits = this.pickerRaycaster.intersectObject(this.pickerMesh, false);
    if (hits.length === 0) return null;
    const first = hits[0];
    let hitBtn: PickerHitRect | null = null;
    if (first.uv) {
      const cx = first.uv.x * this.pickerCanvas.width;
      const cy = (1 - first.uv.y) * this.pickerCanvas.height;
      for (let i = this.pickerHits.length - 1; i >= 0; i--) {
        const r = this.pickerHits[i];
        if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
          hitBtn = r;
          break;
        }
      }
    }
    return { btn: hitBtn };
  }

  private recomputeShelfAndPickerHover() {
    let nextSlot: string | null = null;
    for (const k of ['mouse', 'left', 'right'] as const) {
      if (this.hoveredShelfSlot[k]) {
        nextSlot = this.hoveredShelfSlot[k];
        break;
      }
    }
    this.activeHoveredSlotId = nextSlot;
    if (nextSlot && !this.pickerGroup.visible) {
      const slot = this.shelfSlotBoxes.find((s) => s.id === nextSlot);
      if (slot) {
        this.shelfHoverMesh.visible = true;
        this.shelfHoverMesh.position.set(
          slot.anchor.position.x,
          slot.anchor.position.y + 0.195,
          slot.anchor.position.z,
        );
        this.shelfHoverMesh.rotation.y = slot.anchor.rotation.y;
        this.shelfHoverMesh.translateZ(0.055);
      } else {
        this.shelfHoverMesh.visible = false;
      }
    } else {
      this.shelfHoverMesh.visible = false;
    }

    let nextBtn: string | null = null;
    for (const k of ['mouse', 'left', 'right'] as const) {
      if (this.pickerPointerHover[k]) {
        nextBtn = this.pickerPointerHover[k];
        break;
      }
    }
    if (nextBtn !== this.pickerHoverBtn) {
      this.pickerHoverBtn = nextBtn;
      if (this.pickerGroup.visible) {
        this.redrawAchievementPicker();
      }
    }
  }

  public updateRayHover(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    pointerKey: 'left' | 'right' | 'mouse' = 'mouse',
  ): boolean {
    if (this.pickerGroup.visible) {
      const pHit = this.raycastAchievementPicker(rayOrigin, rayDir);
      let bKey: string | null = null;
      if (pHit?.btn) {
        const a = pHit.btn.action;
        bKey =
          a.type === 'close'
            ? 'close'
            : a.type === 'clear'
              ? 'clear'
              : a.type === 'page'
                ? `page:${a.delta}`
                : `pick:${a.achId}`;
      }
      this.pickerPointerHover[pointerKey] = bKey;
      this.hoveredShelfSlot[pointerKey] = null;
      this.recomputeShelfAndPickerHover();
      if (pHit) return true;
    } else {
      this.pickerPointerHover[pointerKey] = null;
    }

    const res = this.raycastSkillWindows(rayOrigin, rayDir);
    const next = res ? { winIdx: res.winIdx, btnId: res.btn?.id ?? null } : null;
    const prev = this.skillPointerHover[pointerKey];
    const changed =
      (prev === null) !== (next === null) ||
      (prev !== null && next !== null && (prev.winIdx !== next.winIdx || prev.btnId !== next.btnId));
    this.skillPointerHover[pointerKey] = next;
    if (changed) {
      this.redrawSkillWindows();
    }
    if (res !== null) {
      this.hoveredShelfSlot[pointerKey] = null;
      this.recomputeShelfAndPickerHover();
      return true;
    }

    const slot = this.raycastShelfSlots(rayOrigin, rayDir);
    this.hoveredShelfSlot[pointerKey] = slot ? slot.id : null;
    this.recomputeShelfAndPickerHover();
    return slot !== null;
  }

  public clearRayHover(pointerKey?: 'left' | 'right' | 'mouse') {
    let changed = false;
    if (pointerKey) {
      if (this.skillPointerHover[pointerKey] !== null) {
        this.skillPointerHover[pointerKey] = null;
        changed = true;
      }
      this.hoveredShelfSlot[pointerKey] = null;
      this.pickerPointerHover[pointerKey] = null;
    } else {
      for (const k of ['left', 'right', 'mouse'] as const) {
        if (this.skillPointerHover[k] !== null) {
          this.skillPointerHover[k] = null;
          changed = true;
        }
        this.hoveredShelfSlot[k] = null;
        this.pickerPointerHover[k] = null;
      }
    }
    if (changed) this.redrawSkillWindows();
    this.recomputeShelfAndPickerHover();
  }

  private activateSkillWindowButton(btn: SkillWindowButton): boolean {
    if (!this.rpg) return false;
    if (btn.kind === 'tab' && btn.tabId) {
      if (this.activeSkillTab !== btn.tabId) {
        this.activeSkillTab = btn.tabId;
        this.redrawSkillWindows();
      }
      sfx.playChime(523.25);
      return true;
    }
    if (btn.kind === 'skill') {
      const ok = this.rpg.selectConstructedSkill(btn.id as ConstructedSkillId);
      if (ok) {
        sfx.playChime(783.99);
        this.onSkillPanelAction?.('skillSelected', btn.id);
      }
      return ok;
    }
    if (btn.kind === 'mob') {
      const ok = this.rpg.selectBoundSummonMob(btn.id as MobId);
      if (ok) {
        sfx.playChime(880);
        this.onSkillPanelAction?.('mobBound', btn.id);
      } else {
        sfx.playChime(310);
        this.onSkillPanelAction?.('mobNotReady', btn.id);
      }
      return true;
    }
    return false;
  }

  private openAchievementPickerForSlot(
    slot: HomeShelfSlotBox,
    headPos: THREE.Vector3,
    aimDir: THREE.Vector3,
  ) {
    this.pickerSlotId = slot.id;
    this.pickerPage = 0;

    // Place hologram 1.48m ahead of the player facing them cleanly
    _pickerForward.copy(aimDir).setY(0);
    if (_pickerForward.lengthSq() < 0.001) {
      _pickerForward
        .set(slot.worldCenter.x - headPos.x, 0, slot.worldCenter.z - headPos.z);
    }
    if (_pickerForward.lengthSq() < 0.001) _pickerForward.set(0, 0, -1);
    _pickerForward.normalize();
    _pickerRight.crossVectors(_pickerForward, _upVec).normalize();

    this.pickerGroup.position
      .copy(headPos)
      .addScaledVector(_pickerForward, 1.46);
    this.pickerGroup.position.y = THREE.MathUtils.clamp(headPos.y - 0.04, 1.15, 2.02);
    this.pickerGroup.lookAt(headPos.x, this.pickerGroup.position.y, headPos.z);
    this.pickerGroup.visible = true;
    this.shelfHoverMesh.visible = false;
    this.redrawAchievementPicker();
    sfx.playChime(659.25);
  }

  private triggerPickerAction(act: PickerHitRect['action']) {
    if (!this.rpg) return;
    if (act.type === 'close') {
      sfx.playConsoleClick(false);
      this.closeAchievementPicker();
      return;
    }
    if (act.type === 'page') {
      const unlocked = this.rpg.getUnlockedAchievementIds();
      const totalPages = Math.max(1, Math.ceil(unlocked.length / 6));
      this.pickerPage = THREE.MathUtils.clamp(this.pickerPage + act.delta, 0, totalPages - 1);
      sfx.playChime(523.25);
      this.redrawAchievementPicker();
      return;
    }
    if (act.type === 'clear') {
      if (this.pickerSlotId) {
        this.rpg.setHomeShelfAchievement(this.pickerSlotId, null);
        this.syncShelfAchievementsFromRpg();
        sfx.playChime(440);
        this.onShelfAchievementAction?.('cleared');
      }
      this.closeAchievementPicker();
      return;
    }
    if (act.type === 'pick') {
      if (this.pickerSlotId) {
        this.rpg.setHomeShelfAchievement(this.pickerSlotId, act.achId);
        this.syncShelfAchievementsFromRpg();
        sfx.playChime(783.99);
        this.onShelfAchievementAction?.('placed', act.achId);
      }
      this.closeAchievementPicker();
    }
  }

  public activateHoveredShelfSlot(headPos: THREE.Vector3, lookDir: THREE.Vector3): boolean {
    if (!this.group.visible || this.pickerGroup.visible) return false;
    const slot = this.raycastShelfSlots(headPos, lookDir);
    if (!slot) return false;
    this.openAchievementPickerForSlot(slot, headPos, lookDir);
    return true;
  }

  public handlePointerDown(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    if (this.pickerGroup.visible) {
      const pHit = this.raycastAchievementPicker(rayOrigin, rayDir);
      if (pHit) {
        if (pHit.btn) {
          this.triggerPickerAction(pHit.btn.action);
        }
        return true;
      }
    }

    const res = this.raycastSkillWindows(rayOrigin, rayDir);
    if (res) {
      if (res.btn) {
        this.activateSkillWindowButton(res.btn);
      }
      return true;
    }

    const slot = this.raycastShelfSlots(rayOrigin, rayDir);
    if (slot) {
      this.openAchievementPickerForSlot(slot, this.lastHeadPos, rayDir);
      return true;
    }

    return false;
  }

  /**
   * Allows physical VR hand poking directly onto any button inside the 3 curved skill windows
   * or onto the floating Achievement Picker when open.
   */
  public tryPokeSkillWindows(handWorldPos: THREE.Vector3, handKey: 'left' | 'right'): boolean {
    if (!this.group.visible || !this.rpg) return false;

    if (this.pickerGroup.visible && this.pickerPokeCooldown[handKey] <= 0) {
      _pickerLocalPt.copy(handWorldPos);
      this.pickerMesh.worldToLocal(_pickerLocalPt);
      if (
        Math.abs(_pickerLocalPt.z) <= 0.08 &&
        Math.abs(_pickerLocalPt.x) <= 0.42 &&
        Math.abs(_pickerLocalPt.y) <= 0.42
      ) {
        const px = ((_pickerLocalPt.x + 0.42) / 0.84) * this.pickerCanvas.width;
        const py = ((0.42 - _pickerLocalPt.y) / 0.84) * this.pickerCanvas.height;
        for (let i = this.pickerHits.length - 1; i >= 0; i--) {
          const r = this.pickerHits[i];
          if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
            this.pickerPokeCooldown[handKey] = 0.45;
            this.triggerPickerAction(r.action);
            return true;
          }
        }
      }
    }

    if (!this.skillSanctuaryActive) return false;
    if (this.skillPokeCooldown[handKey] > 0) return false;

    const dx = handWorldPos.x - SKILL_CENTER_X;
    const dz = handWorldPos.z - SKILL_CENTER_Z;
    const radial = Math.hypot(dx, dz);
    if (Math.abs(radial - 3.1) > 0.28) return false;

    const centerToHand = new THREE.Vector3(dx, 0, dz).normalize();
    const origin = handWorldPos.clone().addScaledVector(centerToHand, -0.35);
    const res = this.raycastSkillWindows(origin, centerToHand);
    if (res && res.btn) {
      this.skillPokeCooldown[handKey] = 0.55;
      return this.activateSkillWindowButton(res.btn);
    }
    return false;
  }

  public syncShelfAchievementsFromRpg() {
    const desired = this.rpg?.homeShelfAchievements;

    // Clear removed or changed trophies
    for (const [slotId, vis] of Array.from(this.shelfTrophies.entries())) {
      const nextAch = desired?.get(slotId);
      if (!nextAch) {
        vis.anchor.remove(vis.holderGroup);
        vis.tex.dispose();
        vis.mat.dispose();
        this.shelfTrophies.delete(slotId);
        const slot = this.shelfSlotBoxes.find((s) => s.id === slotId);
        if (slot) slot.occupiedId = null;
      } else if (nextAch !== vis.achId) {
        vis.achId = nextAch;
        drawSquareAchievementCardCanvas(vis.ctx, 384, {
          achievementId: nextAch,
          includeRails: false,
          includeCloseGem: false,
        });
        vis.tex.needsUpdate = true;
      }
    }

    if (!desired) return;

    // Create bright 1:1 square cards on newly assigned shelf slots (NO extra PointLights!)
    for (const [slotId, achId] of desired.entries()) {
      if (this.shelfTrophies.has(slotId)) continue;
      const slot = this.shelfSlotBoxes.find((s) => s.id === slotId);
      if (!slot) continue;

      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 384;
      const ctx = canvas.getContext('2d')!;
      drawSquareAchievementCardCanvas(ctx, 384, {
        achievementId: achId,
        includeRails: false,
        includeCloseGem: false,
      });
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;

      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        toneMapped: false,
      });

      const mesh = new THREE.Mesh(this.sharedTrophyGeo, mat);
      mesh.name = `ShelfTrophy_${slotId}`;
      mesh.xb = { pointerEvents: 'none' };

      const holderGroup = new THREE.Group();
      holderGroup.position.set(0, 0.195, 0.04);
      holderGroup.add(mesh);
      slot.anchor.add(holderGroup);
      slot.occupiedId = achId;

      this.shelfTrophies.set(slotId, {
        slotId,
        achId,
        anchor: slot.anchor,
        holderGroup,
        mesh,
        mat,
        tex,
        canvas,
        ctx,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private redrawAchievementPicker() {
    this.pickerHits = [];
    const ctx = this.pickerCtx;
    const w = this.pickerCanvas.width;
    const h = this.pickerCanvas.height;
    const aText = i18n.lang.achievements;
    const sText = i18n.lang.stats;

    ctx.clearRect(0, 0, w, h);

    // Bright gold-champagne hologram window
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, 'rgba(15, 23, 42, 0.94)');
    bg.addColorStop(1, 'rgba(30, 41, 59, 0.96)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(10, 10, w - 20, h - 20, 26);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();

    // Header
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(aText.pickerTitle, 36, 56, w - 130);

    // Close [X]
    const cx = w - 82;
    const cy = 32;
    const hoverClose = this.pickerHoverBtn === 'close';
    ctx.fillStyle = hoverClose ? 'rgba(239, 68, 68, 0.7)' : 'rgba(51, 65, 85, 0.85)';
    ctx.strokeStyle = hoverClose ? '#fca5a5' : 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx, cy, 50, 50, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✕', cx + 25, cy + 26);
    this.pickerHits.push({ x: cx, y: cy, w: 50, h: 50, action: { type: 'close' } });

    const unlocked = this.rpg ? this.rpg.getUnlockedAchievementIds() : [];
    const currentInSlot =
      this.rpg && this.pickerSlotId ? this.rpg.getHomeShelfAchievement(this.pickerSlotId) : null;

    if (unlocked.length === 0) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 24px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      this.wrapSkillText(ctx, aText.pickerEmpty, w * 0.5, h * 0.45, w - 110, 36);
    } else {
      const perPage = 6;
      const totalPages = Math.max(1, Math.ceil(unlocked.length / perPage));
      this.pickerPage = THREE.MathUtils.clamp(this.pickerPage, 0, totalPages - 1);
      const pageItems = unlocked.slice(this.pickerPage * perPage, this.pickerPage * perPage + perPage);

      const cols = 2;
      const gap = 16;
      const cardW = (w - 64 - gap) / cols;
      const cardH = 164;
      const startY = 104;

      pageItems.forEach((achId, idx) => {
        const def = getAchievementDefinition(achId);
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const bx = 32 + col * (cardW + gap);
        const by = startY + row * (cardH + gap);
        const isCurrent = currentInSlot === achId;
        const isHovered = this.pickerHoverBtn === `pick:${achId}`;

        // Crisp bright square-accent tile
        const tileGrad = ctx.createLinearGradient(bx, by, bx, by + cardH);
        tileGrad.addColorStop(0, isCurrent ? '#fef08a' : isHovered ? '#fffbeb' : '#fef9c3');
        tileGrad.addColorStop(1, isCurrent ? '#f59e0b' : '#fde68a');
        ctx.fillStyle = tileGrad;
        ctx.strokeStyle = isHovered ? '#ffffff' : isCurrent ? '#38bdf8' : def.accentHex;
        ctx.lineWidth = isHovered || isCurrent ? 4.5 : 2.5;
        ctx.beginPath();
        ctx.roundRect(bx, by, cardW, cardH, 16);
        ctx.fill();
        ctx.stroke();

        drawAchievementEmblem(ctx, bx + 54, by + cardH * 0.5, 34, def.category, def.accentHex, true);

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 21px Inter, Arial, sans-serif';
        ctx.fillText(def.getTitle(), bx + 102, by + 56, cardW - 118);

        ctx.fillStyle = '#334155';
        ctx.font = '600 16px Inter, Arial, sans-serif';
        ctx.fillText(def.getDesc(), bx + 102, by + 98, cardW - 118);

        this.pickerHits.push({
          x: bx,
          y: by,
          w: cardW,
          h: cardH,
          action: { type: 'pick', achId },
        });
      });

      // Pagination bar if more than 1 page
      if (totalPages > 1) {
        const py = h - 134;
        const bw = 150;
        const bh = 44;
        const drawPg = (x: number, label: string, delta: -1 | 1, enabled: boolean) => {
          const hov = this.pickerHoverBtn === `page:${delta}`;
          ctx.fillStyle = !enabled
            ? 'rgba(30,41,59,0.35)'
            : hov
              ? 'rgba(245,158,11,0.55)'
              : 'rgba(30,41,59,0.85)';
          ctx.strokeStyle = enabled ? '#fbbf24' : 'rgba(148,163,184,0.2)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(x, py, bw, bh, 11);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = enabled ? '#ffffff' : '#64748b';
          ctx.font = 'bold 18px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(label, x + bw * 0.5, py + bh * 0.52, bw - 14);
          if (enabled) {
            this.pickerHits.push({ x, y: py, w: bw, h: bh, action: { type: 'page', delta } });
          }
        };
        drawPg(32, `◀ ${sText.prevPage}`, -1, this.pickerPage > 0);
        drawPg(w - 32 - bw, `${sText.nextPage} ▶`, 1, this.pickerPage < totalPages - 1);
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 19px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          sText.pageLabel
            .replace('{cur}', String(this.pickerPage + 1))
            .replace('{total}', String(totalPages)),
          w * 0.5,
          py + bh * 0.52,
        );
      }
    }

    // Clear Slot Button when slot already holds a trophy
    if (currentInSlot) {
      const cwBtn = 320;
      const chBtn = 48;
      const bxBtn = (w - cwBtn) * 0.5;
      const byBtn = h - 74;
      const hovClr = this.pickerHoverBtn === 'clear';
      ctx.fillStyle = hovClr ? 'rgba(239, 68, 68, 0.85)' : 'rgba(127, 29, 29, 0.78)';
      ctx.strokeStyle = hovClr ? '#fecaca' : '#f87171';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(bxBtn, byBtn, cwBtn, chBtn, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`🗑 ${aText.pickerClearBtn}`, w * 0.5, byBtn + chBtn * 0.52, cwBtn - 20);
      this.pickerHits.push({ x: bxBtn, y: byBtn, w: cwBtn, h: chBtn, action: { type: 'clear' } });
    }

    this.pickerTex.needsUpdate = true;
  }

  // =========================================================================
  // 6. CIRCULAR VESTIBULE EXIT PORTAL + SUMMONABLE WORLD PORTAL (2M AHEAD)
  // =========================================================================
  private makePortalShaderMaterial(innerHex: number, outerHex: number): THREE.ShaderMaterial {
    return this.track(
      new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uInner: { value: new THREE.Color(innerHex) },
          uOuter: { value: new THREE.Color(outerHex) },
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
          uniform vec3 uInner;
          uniform vec3 uOuter;
          varying vec2 vUv;
          void main() {
            vec2 p = vUv - 0.5;
            float r = length(p) * 2.0;
            float angle = atan(p.y, p.x);
            float swirl = sin(angle * 6.0 - uTime * 3.4 + r * 9.0) * 0.5 + 0.5;
            float pulse = sin(r * 12.0 - uTime * 4.2) * 0.5 + 0.5;
            vec3 col = mix(uInner, uOuter, clamp(r * 0.85, 0.0, 1.0));
            col += vec3(0.45, 0.82, 1.0) * swirl * pulse * 0.42;
            float alpha = smoothstep(1.02, 0.72, r) * (0.72 + 0.22 * swirl);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      }),
    );
  }

  private buildExitPortal() {
    // Framed Gold 11 portal gate at South wall of Circular Vestibule
    const px = 0;
    const pz = EXIT_PORTAL_Z;
    this.addStaticBox(0.38, 3.2, 0.44, px - 1.38, 1.6, pz, this.goldMat);
    this.addStaticBox(0.38, 3.2, 0.44, px + 1.38, 1.6, pz, this.goldMat);
    this.addStaticBox(3.2, 0.42, 0.5, px, 3.25, pz, this.goldMat);
    this.addStaticBox(2.5, 0.14, 0.48, px, 0.07, pz, this.azureTrimMat);

    this.exitVortexMat = this.makePortalShaderMaterial(0xe0f7ff, 0x2688ff);
    const portalPlane = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(2.38, 2.9)),
      this.exitVortexMat,
    );
    portalPlane.position.set(px, 1.56, pz - 0.05);
    this.group.add(portalPlane);

    const exitLight = new THREE.PointLight(0x4cb8ff, 3.4, 11, 1.6);
    exitLight.position.set(px, 1.8, pz - 0.9);
    this.group.add(exitLight);

    // Floating localized sign above Exit Portal
    this.exitSignCanvas = document.createElement('canvas');
    this.exitSignCanvas.width = 768;
    this.exitSignCanvas.height = 160;
    this.exitSignCtx = this.exitSignCanvas.getContext('2d')!;
    this.exitSignTex = this.track(new THREE.CanvasTexture(this.exitSignCanvas));
    this.exitSignTex.colorSpace = THREE.SRGBColorSpace;
    const signMat = this.track(
      new THREE.MeshBasicMaterial({ map: this.exitSignTex, transparent: true, side: THREE.DoubleSide }),
    );
    const signMesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(2.8, 0.58)), signMat);
    signMesh.position.set(px, 3.88, pz - 0.12);
    this.group.add(signMesh);

    // Portal particles
    const sparkCount = 48;
    const sparkPos = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      const angle = (i / sparkCount) * Math.PI * 2;
      const r = 0.35 + (i % 5) * 0.18;
      this.exitSparkMeta.push({ angle, r, speed: 0.9 + (i % 4) * 0.35, yOff: (i % 7) * 0.36 });
      sparkPos[i * 3] = px + Math.cos(angle) * r;
      sparkPos[i * 3 + 1] = 0.4 + this.exitSparkMeta[i].yOff;
      sparkPos[i * 3 + 2] = pz - 0.15;
    }
    const sparkGeom = this.track(new THREE.BufferGeometry());
    sparkGeom.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = this.track(
      new THREE.PointsMaterial({
        map: this.textures.dustParticle,
        color: 0x7fd8ff,
        size: 0.16,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.exitSparks = new THREE.Points(sparkGeom, sparkMat);
    this.group.add(this.exitSparks);
  }

  private buildSummonedWorldPortal() {
    // 2.1m wide x 2.5m high glowing square Portal framed in Gold 11 (placed 2m in front of player)
    const frameW = 2.1;
    const frameH = 2.5;
    const pillarGeo = this.track(new THREE.BoxGeometry(0.18, frameH, 0.22));
    const lintelGeo = this.track(new THREE.BoxGeometry(frameW + 0.36, 0.22, 0.26));
    const trimGeo = this.track(new THREE.BoxGeometry(0.08, frameH - 0.2, 0.25));

    const leftP = new THREE.Mesh(pillarGeo, this.goldMat);
    leftP.position.set(-frameW * 0.5, frameH * 0.5, 0);
    const rightP = new THREE.Mesh(pillarGeo, this.goldMat);
    rightP.position.set(frameW * 0.5, frameH * 0.5, 0);
    const topL = new THREE.Mesh(lintelGeo, this.goldMat);
    topL.position.set(0, frameH + 0.08, 0);
    const botL = new THREE.Mesh(lintelGeo, this.goldMat);
    botL.position.set(0, 0.07, 0);
    const trimL = new THREE.Mesh(trimGeo, this.azureTrimMat);
    trimL.position.set(-frameW * 0.5, frameH * 0.5, 0);
    const trimR = new THREE.Mesh(trimGeo, this.azureTrimMat);
    trimR.position.set(frameW * 0.5, frameH * 0.5, 0);

    this.worldPortalGroup.add(leftP, rightP, topL, botL, trimL, trimR);

    this.worldPortalVortexMat = this.makePortalShaderMaterial(0xf5fcff, 0x2692ff);
    const vortexMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(frameW - 0.16, frameH - 0.16)),
      this.worldPortalVortexMat,
    );
    vortexMesh.position.set(0, frameH * 0.5 + 0.04, 0);
    this.worldPortalGroup.add(vortexMesh);

    this.worldPortalGlowLight = new THREE.PointLight(0x4cc4ff, 3.0, 9.5, 1.5);
    this.worldPortalGlowLight.position.set(0, frameH * 0.55, 0.25);
    this.worldPortalGroup.add(this.worldPortalGlowLight);

    this.worldPortalLabelCanvas = document.createElement('canvas');
    this.worldPortalLabelCanvas.width = 768;
    this.worldPortalLabelCanvas.height = 148;
    this.worldPortalLabelCtx = this.worldPortalLabelCanvas.getContext('2d')!;
    this.worldPortalLabelTex = this.track(new THREE.CanvasTexture(this.worldPortalLabelCanvas));
    this.worldPortalLabelTex.colorSpace = THREE.SRGBColorSpace;
    const labelMat = this.track(
      new THREE.MeshBasicMaterial({ map: this.worldPortalLabelTex, transparent: true, side: THREE.DoubleSide }),
    );
    const labelMesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(2.4, 0.46)), labelMat);
    labelMesh.position.set(0, frameH + 0.52, 0);
    this.worldPortalGroup.add(labelMesh);

    const cnt = 52;
    const pos = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      this.worldPortalSparkMeta.push({
        angle: (i / cnt) * Math.PI * 2,
        r: 0.4 + (i % 6) * 0.14,
        speed: 1.0 + (i % 5) * 0.28,
        phase: i * 0.4,
      });
    }
    const sGeom = this.track(new THREE.BufferGeometry());
    sGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const sMat = this.track(
      new THREE.PointsMaterial({
        map: this.textures.goldenDustParticle,
        color: 0xa0e8ff,
        size: 0.14,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.worldPortalSparks = new THREE.Points(sGeom, sMat);
    this.worldPortalGroup.add(this.worldPortalSparks);

    // Invisible pass-through trigger volume kept at the entry location while inside sanctuary
    const triggerGeom = this.track(new THREE.BoxGeometry(2.1, 2.5, 0.42));
    const triggerMat = this.track(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        colorWrite: false,
      }),
    );
    this.returnAnchorTriggerMesh = new THREE.Mesh(triggerGeom, triggerMat);
    this.returnAnchorTriggerMesh.name = 'PlayerHomeReturnAnchorBox';
    this.returnAnchorTriggerMesh.position.set(0, 1.25, 0);
    this.returnAnchorTriggerMesh.visible = false;
    this.returnAnchorTriggerMesh.xb = { pointerEvents: 'none' };
    this.returnAnchorGroup.add(this.returnAnchorTriggerMesh);
  }

  private drawPortalLabel(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, tex: THREE.CanvasTexture, title: string) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(8, 18, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(10, 10, w - 20, h - 20, 18);
    ctx.fill();

    ctx.strokeStyle = '#f2c864';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e8f7ff';
    ctx.font = '700 34px system-ui, -apple-system, sans-serif';
    ctx.fillText(title, w * 0.5, h * 0.52);

    tex.needsUpdate = true;
  }

  // =========================================================================
  // 7. INTERIOR LIGHTING & FLOATING SAPPHIRE CHANDELIER CRYSTALS
  // =========================================================================
  private buildLightingAndCrystalChandeliers() {
    const hallLights: [number, number, number, number, number, number][] = [
      [0, 9.2, 0.5, 0xd8ecff, 4.4, 34],
      [0, 5.2, 16.5, 0xaad8ff, 2.2, 16],
      [-27.0, 9.0, 1.0, 0xd8ecff, 4.8, 38],
      [27.0, 9.0, 1.0, 0xd8ecff, 4.8, 38],
      [-11.5, 5.5, 1.8, 0x9fd0ff, 2.0, 16],
      [11.5, 5.5, 1.8, 0x9fd0ff, 2.0, 16],
      [0, 9.2, -25.6, 0xf2baff, 4.6, 34],
    ];
    for (const [lx, ly, lz, color, intensity, dist] of hallLights) {
      const pl = new THREE.PointLight(color, intensity, dist, 1.3);
      pl.position.set(lx, ly, lz);
      this.group.add(pl);
    }

    // Floating sapphire chandelier crystals in Central Hall, West Wing, East Wing, and Top Sanctum
    const crystalSpots: [number, number, number][] = [
      [0, 9.2, 1.8],
      [-27.0, 8.8, 1.0],
      [27.0, 8.8, 1.0],
      [0, 9.4, -25.6],
    ];
    const shardGeo = this.track(new THREE.OctahedronGeometry(0.68, 0));
    crystalSpots.forEach(([cx, cy, cz], idx) => {
      const cg = new THREE.Group();
      cg.position.set(cx, cy, cz);
      const shard = new THREE.Mesh(shardGeo, this.sapphireCrystalMat);
      shard.scale.set(0.85, 1.75, 0.85);
      cg.add(shard);
      const ring = new THREE.Mesh(this.track(new THREE.TorusGeometry(1.1, 0.05, 8, 28)), this.goldMat);
      ring.rotation.x = Math.PI * 0.5;
      cg.add(ring);
      this.group.add(cg);
      this.floatingCrystals.push({ group: cg, baseY: cy, phase: idx * 1.3 });
    });
  }

  // =========================================================================
  // PUBLIC API: WORLD PORTAL SUMMON, ANCHOR BOX, COLLISION, HEIGHT, UPDATE
  // =========================================================================
  public spawnWorldPortal(
    headPos: THREE.Vector3,
    forwardXZ: THREE.Vector3,
    floorY: number,
    realm: 'dungeon' | 'city' = 'dungeon',
  ) {
    const dir = forwardXZ.clone().setY(0);
    if (dir.lengthSq() < 0.0001) dir.set(0, 0, -1);
    dir.normalize();

    this.worldPortalPos.set(
      headPos.x + dir.x * 2.0,
      floorY,
      headPos.z + dir.z * 2.0,
    );
    this.worldPortalRotY = Math.atan2(-dir.x, -dir.z);
    this.worldPortalRealm = realm;
    this.worldPortalOwnerEntered = false;

    this.worldPortalGroup.position.copy(this.worldPortalPos);
    this.worldPortalGroup.rotation.y = this.worldPortalRotY;
    this.worldPortalGroup.visible = true;
    this.worldPortalActive = true;
    this.worldPortalTimer = 45.0; // Auto-closes after 45s if owner never enters
  }

  public markOwnerEnteredAndPlaceAnchor() {
    // Invisible, completely pass-through trigger box remains at the exact entry point
    this.returnAnchorPos.copy(this.worldPortalPos);
    this.returnAnchorRotY = this.worldPortalRotY;
    this.returnAnchorRealm = this.worldPortalRealm;
    this.returnAnchorActive = true;

    this.returnAnchorGroup.position.copy(this.returnAnchorPos);
    this.returnAnchorGroup.rotation.y = this.returnAnchorRotY;
    this.returnAnchorBox.setFromCenterAndSize(
      new THREE.Vector3(this.returnAnchorPos.x, this.returnAnchorPos.y + 1.25, this.returnAnchorPos.z),
      new THREE.Vector3(2.1, 2.5, 0.42),
    );

    // Keep the outer portal visible to nearby players for 10 seconds after the owner steps inside
    this.worldPortalActive = true;
    this.worldPortalOwnerEntered = true;
    this.worldPortalTimer = HOME_PORTAL_POST_ENTRY_SEC;
  }

  public reopenWorldPortalAtReturnAnchor(): {
    realm: 'dungeon' | 'city';
    pos: THREE.Vector3;
    rotY: number;
  } | null {
    if (!this.returnAnchorActive) return null;

    this.worldPortalPos.copy(this.returnAnchorPos);
    this.worldPortalRotY = this.returnAnchorRotY;
    this.worldPortalRealm = this.returnAnchorRealm;
    this.worldPortalGroup.position.copy(this.worldPortalPos);
    this.worldPortalGroup.rotation.y = this.worldPortalRotY;
    this.worldPortalGroup.visible = true;
    this.worldPortalActive = true;
    this.worldPortalOwnerEntered = true;
    this.worldPortalTimer = HOME_PORTAL_POST_ENTRY_SEC;

    this.returnAnchorActive = false;

    return {
      realm: this.worldPortalRealm,
      pos: this.worldPortalPos.clone(),
      rotY: this.worldPortalRotY,
    };
  }

  public clearReturnAnchor() {
    this.returnAnchorActive = false;
  }

  public dismissWorldPortal() {
    this.worldPortalActive = false;
    this.worldPortalOwnerEntered = false;
    this.worldPortalGroup.visible = false;
    this.worldPortalTimer = 0;
  }

  public getLocalPortalOrAnchorSlot(realm: 'dungeon' | 'city'): { x: number; z: number } | null {
    if (this.returnAnchorActive && this.returnAnchorRealm === realm) {
      return { x: this.returnAnchorPos.x, z: this.returnAnchorPos.z };
    }
    if (this.worldPortalActive && this.worldPortalRealm === realm) {
      return { x: this.worldPortalPos.x, z: this.worldPortalPos.z };
    }
    return null;
  }

  public isNearWorldPortal(
    posXZ: THREE.Vector3,
    maxDist = 1.15,
    currentRealm: 'dungeon' | 'city' = 'dungeon',
  ): boolean {
    if (!this.worldPortalActive || this.worldPortalRealm !== currentRealm) return false;
    return Math.hypot(posXZ.x - this.worldPortalPos.x, posXZ.z - this.worldPortalPos.z) < maxDist;
  }

  public isNearExitPortal(posXZ: THREE.Vector3, maxDist = 1.35): boolean {
    return Math.hypot(posXZ.x - this.exitPortalPos.x, posXZ.z - this.exitPortalPos.z) < maxDist;
  }

  public getFloorHeightAt(x: number, z: number): number {
    const distSkill = Math.hypot(x - SKILL_CENTER_X, z - SKILL_CENTER_Z);
    if (distSkill <= SKILL_RADIUS) {
      return SKILL_PODIUM_Y;
    }
    return 0;
  }

  private isInsideWalkable(x: number, z: number, r: number): boolean {
    // 1. Central Hall
    if (x >= -8.5 + r && x <= 8.5 - r && z >= -11.5 + r && z <= 12.5 - r) return true;

    // 2. Entrance Corridor
    if (x >= -2.4 + r && x <= 2.4 - r && z >= 12.0 && z <= 18.0) return true;

    // 3. Circular Entrance Vestibule
    if (Math.hypot(x - VESTIBULE_CX, z - VESTIBULE_CZ) <= VESTIBULE_R - r) return true;

    // 4. West & East Passages
    if (Math.abs(x) >= 8.0 && Math.abs(x) <= 15.0 && z >= -1.0 + r && z <= 4.6 - r) return true;

    // 5. West & East Wing Halls
    if (Math.abs(x) >= 14.5 + r && Math.abs(x) <= 39.5 - r && z >= -14.5 + r && z <= 16.5 - r) {
      return true;
    }

    // 6. Outer West & East Side Alcoves
    if (Math.abs(x) >= 39.0 && Math.abs(x) <= 43.0 - r && z >= -2.5 + r && z <= 4.5 - r) {
      return true;
    }

    // 7. North Passage
    if (x >= -4.2 + r && x <= 4.2 - r && z >= -17.5 && z <= -11.0) return true;

    // 8. Top Sanctum with 45 deg NW/NE chamfers
    if (x >= -12.5 + r && x <= 12.5 - r && z >= -34.0 + r && z <= -17.0 - r) {
      if (x + z >= -43.3 + r * SQRT2 && z - x >= -43.3 + r * SQRT2) {
        return true;
      }
    }

    return false;
  }

  private resolveObstacles(x: number, z: number, r: number): [number, number] {
    let rx = x;
    let rz = z;

    for (const b of this.boxObstacles) {
      const cx = Math.max(b.minX, Math.min(rx, b.maxX));
      const cz = Math.max(b.minZ, Math.min(rz, b.maxZ));
      const dx = rx - cx;
      const dz = rz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-6) {
          const d = Math.sqrt(d2);
          rx = cx + (dx / d) * r;
          rz = cz + (dz / d) * r;
        } else {
          const dl = Math.abs(rx - b.minX);
          const dr = Math.abs(b.maxX - rx);
          const dt = Math.abs(rz - b.minZ);
          const db = Math.abs(b.maxZ - rz);
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) rx = b.minX - r;
          else if (m === dr) rx = b.maxX + r;
          else if (m === dt) rz = b.minZ - r;
          else rz = b.maxZ + r;
        }
      }
    }

    for (const c of this.circleObstacles) {
      const dx = rx - c.cx;
      const dz = rz - c.cz;
      const minD = c.radius + r;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD * minD && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        rx = c.cx + (dx / d) * minD;
        rz = c.cz + (dz / d) * minD;
      }
    }

    // Skill Sanctuary curved glass perimeter collision (excluding South doorway gap |angle| < 0.52)
    const sdx = rx - SKILL_CENTER_X;
    const sdz = rz - SKILL_CENTER_Z;
    const sdist = Math.hypot(sdx, sdz);
    const wallR = SKILL_RADIUS - 0.08;
    if (Math.abs(sdist - wallR) < r + 0.08 && sdist > 0.1) {
      const theta = Math.atan2(sdx, sdz); // 0 is South (+Z)
      if (Math.abs(theta) > 0.48) {
        const targetR = sdist < wallR ? wallR - (r + 0.08) : wallR + (r + 0.08);
        rx = SKILL_CENTER_X + (sdx / sdist) * targetR;
        rz = SKILL_CENTER_Z + (sdz / sdist) * targetR;
      }
    }

    return [rx, rz];
  }

  public resolveMovement(
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    radius = 0.48,
  ): { x: number; z: number } {
    const [ox, oz] = this.resolveObstacles(nextX, nextZ, radius);
    if (this.isInsideWalkable(ox, oz, radius)) {
      return { x: ox, z: oz };
    }
    const [oxOnly, ozPrev] = this.resolveObstacles(nextX, prevZ, radius);
    if (this.isInsideWalkable(oxOnly, ozPrev, radius)) {
      return { x: oxOnly, z: ozPrev };
    }
    const [oxPrev, ozOnly] = this.resolveObstacles(prevX, nextZ, radius);
    if (this.isInsideWalkable(oxPrev, ozOnly, radius)) {
      return { x: oxPrev, z: ozOnly };
    }
    return { x: prevX, z: prevZ };
  }

  public updateWorldPortal(
    elapsed: number,
    dt: number,
    currentOuterRealm?: 'dungeon' | 'city',
    isOwnerInsideHome = false,
  ) {
    if (!this.worldPortalActive) {
      this.worldPortalGroup.visible = false;
      return;
    }
    this.worldPortalTimer -= dt;
    if (this.worldPortalTimer <= 0) {
      this.dismissWorldPortal();
      return;
    }

    const shouldRender =
      !isOwnerInsideHome &&
      (currentOuterRealm === undefined || currentOuterRealm === this.worldPortalRealm);
    this.worldPortalGroup.visible = shouldRender;
    if (!shouldRender) return;

    this.worldPortalVortexMat.uniforms.uTime.value = elapsed;
    this.worldPortalGlowLight.intensity = 2.7 + Math.sin(elapsed * 4.5) * 0.45;

    const attr = this.worldPortalSparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.worldPortalSparkMeta.length; i++) {
      const m = this.worldPortalSparkMeta[i];
      const a = m.angle + elapsed * m.speed;
      attr.setXYZ(
        i,
        Math.cos(a) * m.r,
        1.28 + Math.sin(elapsed * 2.1 + m.phase) * 0.92,
        Math.sin(a) * 0.16,
      );
    }
    attr.needsUpdate = true;
  }

  public update(elapsed: number, dt: number, playerHeadPos: THREE.Vector3) {
    if (!this.group.visible) return;
    this.lastHeadPos.copy(playerHeadPos);
    if (this.skillPokeCooldown.left > 0) this.skillPokeCooldown.left = Math.max(0, this.skillPokeCooldown.left - dt);
    if (this.skillPokeCooldown.right > 0) this.skillPokeCooldown.right = Math.max(0, this.skillPokeCooldown.right - dt);
    if (this.pickerPokeCooldown.left > 0) this.pickerPokeCooldown.left = Math.max(0, this.pickerPokeCooldown.left - dt);
    if (this.pickerPokeCooldown.right > 0) this.pickerPokeCooldown.right = Math.max(0, this.pickerPokeCooldown.right - dt);

    // Gentle minimal bob & +/- 9 deg trophy sway on placed Home shelf achievement cards (never spins backward!)
    const maxYawRad = THREE.MathUtils.degToRad(9.0);
    for (const vis of this.shelfTrophies.values()) {
      vis.holderGroup.position.y = 0.195 + Math.sin(elapsed * 1.45 + vis.phase) * 0.008;
      vis.holderGroup.rotation.y = Math.sin(elapsed * 1.15 + vis.phase) * maxYawRad;
    }

    if (this.shelfHoverMesh.visible) {
      this.shelfHoverMat.opacity = 0.72 + Math.sin(elapsed * 5.2) * 0.22;
    }

    this.exitVortexMat.uniforms.uTime.value = elapsed;
    for (const fc of this.floatingCrystals) {
      fc.group.position.y = fc.baseY + Math.sin(elapsed * 1.4 + fc.phase) * 0.18;
      fc.group.rotation.y = elapsed * 0.45 + fc.phase;
    }

    const attr = this.exitSparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.exitSparkMeta.length; i++) {
      const m = this.exitSparkMeta[i];
      const a = m.angle + elapsed * m.speed;
      attr.setXYZ(
        i,
        Math.cos(a) * m.r,
        0.45 + ((m.yOff + elapsed * 0.65) % 2.4),
        EXIT_PORTAL_Z - 0.12 + Math.sin(a) * 0.14,
      );
    }
    attr.needsUpdate = true;

    // Brighten Skill Crafting Sanctuary windows smoothly when stepping inside
    const insideSkill =
      Math.hypot(playerHeadPos.x - SKILL_CENTER_X, playerHeadPos.z - SKILL_CENTER_Z) <
      SKILL_RADIUS - 0.15;
    this.skillSanctuaryActive = insideSkill;
    const targetOpacity = insideSkill ? 0.94 : 0.72;
    const targetFloorOp = insideSkill ? 0.56 + Math.sin(elapsed * 3.0) * 0.08 : 0.3;
    this.skillFloorGlowMat.opacity = THREE.MathUtils.lerp(
      this.skillFloorGlowMat.opacity,
      targetFloorOp,
      Math.min(1, dt * 6),
    );
    this.skillWallMat.emissiveIntensity = THREE.MathUtils.lerp(
      this.skillWallMat.emissiveIntensity,
      insideSkill ? 0.95 : 0.5,
      Math.min(1, dt * 6),
    );
    for (const w of this.skillWindows) {
      w.mat.opacity = THREE.MathUtils.lerp(w.mat.opacity, targetOpacity, Math.min(1, dt * 6));
    }
  }

  public isInsideSkillSanctuary(): boolean {
    return this.skillSanctuaryActive;
  }

  public refreshLanguage() {
    this.redrawWallScreens();
    this.redrawSkillWindows();
    for (const vis of this.shelfTrophies.values()) {
      drawSquareAchievementCardCanvas(vis.ctx, 384, {
        achievementId: vis.achId,
        includeRails: false,
        includeCloseGem: false,
      });
      vis.tex.needsUpdate = true;
    }
    if (this.pickerGroup.visible) {
      this.redrawAchievementPicker();
    }
    this.drawPortalLabel(
      this.exitSignCanvas,
      this.exitSignCtx,
      this.exitSignTex,
      i18n.lang.home.exitPortalTitle,
    );
    this.drawPortalLabel(
      this.worldPortalLabelCanvas,
      this.worldPortalLabelCtx,
      this.worldPortalLabelTex,
      i18n.lang.home.portalTitle,
    );
  }

  public dispose() {
    this.unsubRpg?.();
    this.unsubRpg = null;
    for (const vis of this.shelfTrophies.values()) {
      vis.anchor.remove(vis.holderGroup);
      vis.tex.dispose();
      vis.mat.dispose();
    }
    this.shelfTrophies.clear();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
