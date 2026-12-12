import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';
import { SecretRarity } from '../inventory/PlayerRpgSystem';
import { SECRET_RARITY_HEX } from './DungeonLayout';

export type LockSymbolId = 'square' | 'diamond' | 'triangle' | 'circle' | 'star' | 'cross';

const ALL_SYMBOLS: LockSymbolId[] = ['square', 'diamond', 'triangle', 'circle', 'star', 'cross'];

interface RarityPuzzleSpec {
  symbolTypes: number;
  wheelCount: number;
  baseSpinSpeed: number;
  unlockXp: number;
}

const RARITY_PUZZLE_SPECS: Record<SecretRarity, RarityPuzzleSpec> = {
  white: { symbolTypes: 4, wheelCount: 1, baseSpinSpeed: 0.44, unlockXp: 55 },
  green: { symbolTypes: 4, wheelCount: 2, baseSpinSpeed: 0.56, unlockXp: 95 },
  blue: { symbolTypes: 5, wheelCount: 2, baseSpinSpeed: 0.68, unlockXp: 150 },
  purple: { symbolTypes: 5, wheelCount: 3, baseSpinSpeed: 0.80, unlockXp: 230 },
  gold: { symbolTypes: 6, wheelCount: 3, baseSpinSpeed: 0.94, unlockXp: 340 },
};

export type ChestPuzzleMode = 'hidden' | 'prompt' | 'puzzle' | 'celebrating';

export type ChestPuzzleAction =
  | { kind: 'none' }
  | { kind: 'wheelStepped' }
  | { kind: 'unlockingStarted' }
  | { kind: 'useLockpick' }
  | { kind: 'noLockpicks' }
  | { kind: 'magicNotReady' }
  | { kind: 'dismissed' }
  | { kind: 'unlocked'; xpGain: number }
  | { kind: 'failed' };

interface PromptHitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  id: 'useLockpick' | 'useMagic' | 'close';
}

interface SafeWheelUnit {
  root: THREE.Group;
  spinPivot: THREE.Group;
  cylMesh: THREE.Mesh;
  cylTex: THREE.CanvasTexture;
  cylMat: THREE.MeshStandardMaterial;
  upBtn: THREE.Mesh;
  downBtn: THREE.Mesh;
  badgeMesh: THREE.Mesh;
  targetCount: number;
  selectedIdx: number;
  currentAngle: number;
  targetAngle: number;
}

const _raycaster = new THREE.Raycaster();
const _localPt = new THREE.Vector3();
const _worldPt = new THREE.Vector3();
const _sphereNormal = new THREE.Vector3();

/**
 * Custom 3D Chest Lockpicking Rig:
 *  - 'prompt': floating choice plaque ("Ты хочешь вскрыть замок отмычкой?", Lockpick vs Magic).
 *  - 'puzzle': rotating matte-white 3D sphere covered on all sides in un-highlighted dark-ink symbols,
 *    alongside 1..3 edge-on ribbed safe wheels with target count badges, green ▲/▼ arrows,
 *    center tick notches ("рисочка"), and a big "ВСКРЫТЬ" button.
 */
export class ChestLockPuzzle3D {
  public readonly group = new THREE.Group();
  public mode: ChestPuzzleMode = 'hidden';

  private rarity: SecretRarity = 'white';
  private lockLevel = 1;
  private lockpicksCount = 0;

  // Prompt Plaque
  private promptGroup = new THREE.Group();
  private promptCanvas: HTMLCanvasElement;
  private promptCtx: CanvasRenderingContext2D;
  private promptTex: THREE.CanvasTexture;
  private promptMesh: THREE.Mesh;
  private promptHits: PromptHitRect[] = [];
  private promptHoverId: string | null = null;

  // Puzzle Stage
  private puzzleGroup = new THREE.Group();
  private spherePivot = new THREE.Group();
  private sphereMesh!: THREE.Mesh;
  private sphereMat!: THREE.MeshStandardMaterial;
  private sphereLight!: THREE.PointLight;
  private symbolTileGroup = new THREE.Group();

  private activeSymbols: LockSymbolId[] = [];
  private solutionSymbols: LockSymbolId[] = [];
  private wheels: SafeWheelUnit[] = [];

  private unlockBtnMesh!: THREE.Mesh;
  private unlockBtnCanvas: HTMLCanvasElement;
  private unlockBtnCtx: CanvasRenderingContext2D;
  private unlockBtnTex: THREE.CanvasTexture;

  private closeBtnMesh!: THREE.Mesh;
  private closeBtnTex: THREE.CanvasTexture;

  private hoverTargetKey: string | null = null;
  private interactCooldown = 0;
  private pokeCooldown = 0;
  private celebrateTimer = 0;
  private onUnlockReady?: (xpGain: number) => void;

  // VR direct wheel hand drag state
  private vrWheelDrag: {
    side: 'left' | 'right';
    wheelIdx: number;
    lastHandY: number;
    accumDeltaY: number;
  } | null = null;

  private sharedTileMats: Map<LockSymbolId, THREE.MeshBasicMaterial> = new Map();
  private sharedTileTexs: THREE.CanvasTexture[] = [];
  private sharedArrowUpTex!: THREE.CanvasTexture;
  private sharedArrowDownTex!: THREE.CanvasTexture;
  private sharedArrowUpMat!: THREE.MeshBasicMaterial;
  private sharedArrowDownMat!: THREE.MeshBasicMaterial;
  private disposables: { dispose: () => void }[] = [];

  constructor() {
    this.group.name = 'ChestLockPuzzle3D';
    this.group.visible = false;

    // 1. Prompt Plaque (floats in front of chest)
    this.promptCanvas = document.createElement('canvas');
    this.promptCanvas.width = 760;
    this.promptCanvas.height = 430;
    this.promptCtx = this.promptCanvas.getContext('2d')!;
    this.promptTex = new THREE.CanvasTexture(this.promptCanvas);
    this.promptTex.colorSpace = THREE.SRGBColorSpace;
    this.promptTex.anisotropy = 4;

    const pGeo = new THREE.PlaneGeometry(1.18, 0.67);
    const pMat = new THREE.MeshBasicMaterial({
      map: this.promptTex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.promptMesh = new THREE.Mesh(pGeo, pMat);
    this.promptGroup.position.set(0, 1.72, -4.02);
    this.promptGroup.add(this.promptMesh);
    this.promptGroup.visible = false;
    this.group.add(this.promptGroup);
    this.disposables.push(this.promptTex, pGeo, pMat);

    // 2. Puzzle Stage
    this.puzzleGroup.position.set(0, 1.74, -3.98);
    this.puzzleGroup.visible = false;
    this.group.add(this.puzzleGroup);

    this.buildSharedGlyphMaterials();
    this.buildSphereStage();

    // Big UNLOCK ("ВСКРЫТЬ") button canvas
    this.unlockBtnCanvas = document.createElement('canvas');
    this.unlockBtnCanvas.width = 360;
    this.unlockBtnCanvas.height = 180;
    this.unlockBtnCtx = this.unlockBtnCanvas.getContext('2d')!;
    this.unlockBtnTex = new THREE.CanvasTexture(this.unlockBtnCanvas);
    this.unlockBtnTex.colorSpace = THREE.SRGBColorSpace;
    const uGeo = new THREE.PlaneGeometry(0.42, 0.21);
    const uMat = new THREE.MeshBasicMaterial({
      map: this.unlockBtnTex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.unlockBtnMesh = new THREE.Mesh(uGeo, uMat);
    this.puzzleGroup.add(this.unlockBtnMesh);
    this.disposables.push(this.unlockBtnTex, uGeo, uMat);

    // Close ("✕") button for puzzle view
    const cCanvas = document.createElement('canvas');
    cCanvas.width = 96;
    cCanvas.height = 96;
    const cCtx = cCanvas.getContext('2d')!;
    cCtx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    cCtx.strokeStyle = '#fca5a5';
    cCtx.lineWidth = 5;
    cCtx.beginPath();
    cCtx.roundRect(8, 8, 80, 80, 18);
    cCtx.fill();
    cCtx.stroke();
    cCtx.fillStyle = '#ffffff';
    cCtx.font = 'bold 46px Inter, Arial, sans-serif';
    cCtx.textAlign = 'center';
    cCtx.textBaseline = 'middle';
    cCtx.fillText('✕', 48, 50);
    this.closeBtnTex = new THREE.CanvasTexture(cCanvas);
    this.closeBtnTex.colorSpace = THREE.SRGBColorSpace;
    const cGeo = new THREE.PlaneGeometry(0.11, 0.11);
    const cMat = new THREE.MeshBasicMaterial({
      map: this.closeBtnTex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.closeBtnMesh = new THREE.Mesh(cGeo, cMat);
    this.puzzleGroup.add(this.closeBtnMesh);
    this.disposables.push(this.closeBtnTex, cGeo, cMat);
  }

  private drawGlyph(
    ctx: CanvasRenderingContext2D,
    sym: LockSymbolId,
    cx: number,
    cy: number,
    r: number,
    color = '#0f172a',
  ) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    switch (sym) {
      case 'square': {
        const s = r * 1.45;
        ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
        break;
      }
      case 'diamond': {
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.85, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.85, 0);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'triangle': {
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.98);
        ctx.lineTo(r * 0.94, r * 0.78);
        ctx.lineTo(-r * 0.94, r * 0.78);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'circle': {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'star': {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
          const rad = i % 2 === 0 ? r * 1.02 : r * 0.44;
          const x = Math.cos(a) * rad;
          const y = Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'cross': {
        const arm = r * 0.36;
        const len = r * 0.94;
        ctx.fillRect(-arm, -len, arm * 2, len * 2);
        ctx.fillRect(-len, -arm, len * 2, arm * 2);
        break;
      }
    }
    ctx.restore();
  }

  private buildSharedGlyphMaterials() {
    // Uniform dark-ink decals on transparent canvas so symbols blend naturally onto the white sphere
    for (const sym of ALL_SYMBOLS) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 128, 128);
      this.drawGlyph(ctx, sym, 64, 64, 42, '#0f172a');

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.12,
        side: THREE.DoubleSide,
      });
      this.sharedTileTexs.push(tex);
      this.sharedTileMats.set(sym, mat);
      this.disposables.push(tex, mat);
    }

    const makeArrowTex = (dir: 'up' | 'down') => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 96;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'rgba(6, 40, 24, 0.88)';
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(8, 8, 112, 80, 16);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      if (dir === 'up') {
        ctx.moveTo(64, 22);
        ctx.lineTo(98, 70);
        ctx.lineTo(30, 70);
      } else {
        ctx.moveTo(64, 74);
        ctx.lineTo(98, 26);
        ctx.lineTo(30, 26);
      }
      ctx.closePath();
      ctx.fill();
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    this.sharedArrowUpTex = makeArrowTex('up');
    this.sharedArrowDownTex = makeArrowTex('down');
    this.sharedArrowUpMat = new THREE.MeshBasicMaterial({
      map: this.sharedArrowUpTex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.sharedArrowDownMat = new THREE.MeshBasicMaterial({
      map: this.sharedArrowDownTex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.disposables.push(
      this.sharedArrowUpTex,
      this.sharedArrowDownTex,
      this.sharedArrowUpMat,
      this.sharedArrowDownMat,
    );
  }

  private buildSphereStage() {
    this.spherePivot.position.set(-0.56, 0.02, 0);
    // Matte alabaster white sphere so dark symbols stand out cleanly everywhere
    const sGeo = new THREE.SphereGeometry(0.32, 32, 24);
    this.sphereMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      emissive: 0x334155,
      emissiveIntensity: 0.25,
      roughness: 0.72,
      metalness: 0.06,
    });
    this.sphereMesh = new THREE.Mesh(sGeo, this.sphereMat);
    this.spherePivot.add(this.sphereMesh, this.symbolTileGroup);

    // Subtle rim pedestal ring beneath sphere (visual anchor, does not highlight symbols)
    const standRingGeo = new THREE.TorusGeometry(0.24, 0.016, 10, 32);
    const standRingMat = new THREE.MeshStandardMaterial({
      color: 0xd4af5f,
      metalness: 0.85,
      roughness: 0.25,
    });
    const standRing = new THREE.Mesh(standRingGeo, standRingMat);
    standRing.rotation.x = Math.PI / 2;
    standRing.position.set(-0.56, -0.34, 0);

    this.sphereLight = new THREE.PointLight(0xffffff, 5.5, 4.0, 1.4);
    this.sphereLight.position.set(-0.56, 0.35, 0.75);

    this.puzzleGroup.add(this.spherePivot, standRing, this.sphereLight);
    this.disposables.push(sGeo, this.sphereMat, standRingGeo, standRingMat);
  }

  public openPrompt(rarity: SecretRarity, lockLevel: number, lockpicks: number) {
    this.rarity = rarity;
    this.lockLevel = Math.max(1, lockLevel);
    this.lockpicksCount = lockpicks;
    this.mode = 'prompt';
    this.group.visible = true;
    this.promptGroup.visible = true;
    this.puzzleGroup.visible = false;
    this.promptHoverId = null;
    this.vrWheelDrag = null;
    this.interactCooldown = 0.25;
    this.redrawPromptPlaque();
  }

  public syncLockpicks(lockpicks: number) {
    this.lockpicksCount = lockpicks;
    if (this.mode === 'prompt') {
      this.redrawPromptPlaque();
    }
  }

  public updateLockLevel(level: number) {
    this.lockLevel = Math.max(1, level);
  }

  public close() {
    this.mode = 'hidden';
    this.group.visible = false;
    this.promptGroup.visible = false;
    this.puzzleGroup.visible = false;
    this.vrWheelDrag = null;
  }

  public startPuzzle(onUnlockReady: (xpGain: number) => void) {
    this.onUnlockReady = onUnlockReady;
    this.mode = 'puzzle';
    this.group.visible = true;
    this.promptGroup.visible = false;
    this.puzzleGroup.visible = true;
    this.vrWheelDrag = null;
    this.interactCooldown = 0.25;

    const spec = RARITY_PUZZLE_SPECS[this.rarity];

    // 1. Shuffle distinct symbol glyphs and assign unique counts 1..N
    const shuffledGlyphs = [...ALL_SYMBOLS].sort(() => Math.random() - 0.5);
    this.activeSymbols = shuffledGlyphs.slice(0, spec.symbolTypes);
    const counts = Array.from({ length: spec.symbolTypes }, (_, i) => i + 1).sort(
      () => Math.random() - 0.5,
    );

    const pool: LockSymbolId[] = [];
    this.solutionSymbols = new Array(spec.wheelCount);

    for (let i = 0; i < spec.symbolTypes; i++) {
      const sym = this.activeSymbols[i];
      const cnt = counts[i];
      for (let c = 0; c < cnt; c++) {
        pool.push(sym);
      }
      // Target counts for wheels are strictly 1, 2, ... wheelCount
      if (cnt >= 1 && cnt <= spec.wheelCount) {
        this.solutionSymbols[cnt - 1] = sym;
      }
    }

    // 2. Populate Fibonacci 3D points across ALL sides of the sphere
    this.clearSphereTiles();
    const n = pool.length;
    const indices = Array.from({ length: n }, (_, i) => i).sort(() => Math.random() - 0.5);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const tileGeo = new THREE.PlaneGeometry(0.102, 0.102);

    for (let idx = 0; idx < n; idx++) {
      const fibIdx = indices[idx];
      const sym = pool[idx];
      const y = 1 - (fibIdx / Math.max(1, n - 1)) * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * fibIdx;
      const nx = Math.cos(theta) * rAtY;
      const nz = Math.sin(theta) * rAtY;

      _sphereNormal.set(nx, y, nz).normalize();
      const mat = this.sharedTileMats.get(sym)!;
      const tile = new THREE.Mesh(tileGeo, mat);
      tile.position.copy(_sphereNormal).multiplyScalar(0.326);
      tile.lookAt(_sphereNormal.clone().multiplyScalar(2.0));
      this.symbolTileGroup.add(tile);
    }

    this.sphereMat.color.setHex(0xf1f5f9);
    this.sphereMat.emissive.setHex(0x334155);
    this.sphereMat.emissiveIntensity = 0.25;
    this.spherePivot.rotation.set(Math.random() * 2, Math.random() * 2, 0);

    // 3. Build 1..3 Edge-On Safe Wheels + Unlock button
    this.rebuildSafeWheels(spec.wheelCount);
    this.redrawUnlockButton(false);
  }

  private clearSphereTiles() {
    const geos = new Set<THREE.BufferGeometry>();
    while (this.symbolTileGroup.children.length > 0) {
      const child = this.symbolTileGroup.children[0] as THREE.Mesh;
      this.symbolTileGroup.remove(child);
      geos.add(child.geometry);
    }
    geos.forEach((g) => g.dispose());
  }

  private clearSafeWheels() {
    for (const w of this.wheels) {
      this.puzzleGroup.remove(w.root);
      w.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (
            obj.material !== this.sharedArrowUpMat &&
            obj.material !== this.sharedArrowDownMat
          ) {
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        }
      });
      w.cylTex.dispose();
      const badgeMat = w.badgeMesh.material as THREE.MeshBasicMaterial;
      badgeMat.map?.dispose();
    }
    this.wheels.length = 0;
  }

  private createWheelRimTexture(symbols: LockSymbolId[]): THREE.CanvasTexture {
    const slots = symbols.length;
    const slotW = 140;
    const canvas = document.createElement('canvas');
    canvas.width = slots * slotW;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    for (let i = 0; i < slots; i++) {
      const sx = i * slotW;
      // Metallic silver-slate safe dial segment
      const grad = ctx.createLinearGradient(sx, 0, sx + slotW, 0);
      grad.addColorStop(0, '#cbd5e1');
      grad.addColorStop(0.5, '#f8fafc');
      grad.addColorStop(1, '#cbd5e1');
      ctx.fillStyle = grad;
      ctx.fillRect(sx, 0, slotW, 128);

      // Subtle grooved knurling border between symbol notches
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, 128);
      ctx.stroke();

      // Gold rim borders on outer edges (top/bottom of canvas map to left/right rims of edge-on wheel)
      ctx.fillStyle = '#d4af5f';
      ctx.fillRect(sx, 0, slotW, 11);
      ctx.fillRect(sx, 117, slotW, 11);

      // Rotate +90deg so glyph stands upright facing the player on the horizontal-axle wheel!
      ctx.save();
      ctx.translate(sx + slotW * 0.5, 64);
      ctx.rotate(Math.PI * 0.5);
      this.drawGlyph(ctx, symbols[i], 0, 0, 32, '#0f172a');
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.wrapS = THREE.RepeatWrapping;
    return tex;
  }

  private createNumberBadgeTexture(num: number): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(10, 18, 36, 0.92)';
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(48, 48, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 52px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), 48, 51);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private rebuildSafeWheels(wheelCount: number) {
    this.clearSafeWheels();
    const M = this.activeSymbols.length;
    const stepAngle = (Math.PI * 2) / M;
    const startX = wheelCount === 1 ? 0.18 : wheelCount === 2 ? 0.06 : -0.02;
    const spacingX = 0.27;

    for (let i = 0; i < wheelCount; i++) {
      const root = new THREE.Group();
      const wx = startX + i * spacingX;
      root.position.set(wx, 0, 0);

      // Target Count Number Badge at top (1, 2, or 3)
      const badgeTex = this.createNumberBadgeTexture(i + 1);
      const badgeMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.115, 0.115),
        new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, side: THREE.DoubleSide }),
      );
      badgeMesh.position.set(0, 0.38, 0.03);

      // Green Up Arrow
      const upBtn = new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.105), this.sharedArrowUpMat);
      upBtn.position.set(0, 0.24, 0.03);
      upBtn.userData.puzzleAction = { type: 'wheelUp', idx: i };

      // Edge-On Ribbed Safe Cylinder
      const spinPivot = new THREE.Group();
      const axleGroup = new THREE.Group();
      axleGroup.rotation.z = Math.PI / 2;

      const cylTex = this.createWheelRimTexture(this.activeSymbols);
      const cylMat = new THREE.MeshStandardMaterial({
        map: cylTex,
        roughness: 0.34,
        metalness: 0.28,
      });
      const sideEndMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.72,
        roughness: 0.35,
      });
      const cylGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.098, 28, 1, false);
      const cylMesh = new THREE.Mesh(cylGeo, [cylMat, sideEndMat, sideEndMat]);
      // Offset cylinder Y-angle by -0.5 slot so slot 0 center aligns cleanly to +Z
      cylMesh.rotation.y = -0.5 * stepAngle;
      cylMesh.userData.puzzleAction = { type: 'wheelCyl', idx: i };

      axleGroup.add(cylMesh);
      spinPivot.add(axleGroup);

      // Center front tick notches ("рисочка") flanking the equator on left & right of wheel
      const tickMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      const tickLeft = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.016, 0.022), tickMat);
      tickLeft.position.set(-0.072, 0, 0.148);
      const tickRight = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.016, 0.022), tickMat);
      tickRight.position.set(0.072, 0, 0.148);

      // Green Down Arrow
      const downBtn = new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.105), this.sharedArrowDownMat);
      downBtn.position.set(0, -0.24, 0.03);
      downBtn.userData.puzzleAction = { type: 'wheelDown', idx: i };

      root.add(badgeMesh, upBtn, spinPivot, tickLeft, tickRight, downBtn);
      this.puzzleGroup.add(root);

      // Pick a starting index that avoids trivially starting on the solution
      let initIdx = Math.floor(Math.random() * M);
      if (this.activeSymbols[initIdx] === this.solutionSymbols[i]) {
        initIdx = (initIdx + 1) % M;
      }
      const initAng = initIdx * stepAngle;
      spinPivot.rotation.x = initAng;

      this.wheels.push({
        root,
        spinPivot,
        cylMesh,
        cylTex,
        cylMat,
        upBtn,
        downBtn,
        badgeMesh,
        targetCount: i + 1,
        selectedIdx: initIdx,
        currentAngle: initAng,
        targetAngle: initAng,
      });
    }

    const lastWheelX = startX + (wheelCount - 1) * spacingX;
    this.unlockBtnMesh.position.set(lastWheelX + 0.34, 0, 0.02);
    this.unlockBtnMesh.userData.puzzleAction = { type: 'unlock' };

    this.closeBtnMesh.position.set(lastWheelX + 0.49, 0.34, 0.02);
    this.closeBtnMesh.userData.puzzleAction = { type: 'close' };
  }

  private getRarityLabel(): string {
    switch (this.rarity) {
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

  private redrawPromptPlaque() {
    const ctx = this.promptCtx;
    const w = this.promptCanvas.width;
    const h = this.promptCanvas.height;
    this.promptHits.length = 0;

    ctx.clearRect(0, 0, w, h);
    const hexNum = SECRET_RARITY_HEX[this.rarity];
    const hexCss = `#${hexNum.toString(16).padStart(6, '0')}`;

    // Glassy dark navy card
    ctx.fillStyle = 'rgba(7, 13, 28, 0.92)';
    ctx.strokeStyle = hexCss;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(10, 10, w - 20, h - 20, 24);
    ctx.fill();
    ctx.stroke();

    // Close X
    const closeHover = this.promptHoverId === 'close';
    const closeRect: PromptHitRect = { x: w - 74, y: 24, w: 48, h: 48, id: 'close' };
    ctx.fillStyle = closeHover ? 'rgba(239, 68, 68, 0.85)' : 'rgba(30, 41, 59, 0.85)';
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(closeRect.x, closeRect.y, closeRect.w, closeRect.h, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✕', closeRect.x + 24, closeRect.y + 25);
    this.promptHits.push(closeRect);

    // Rarity + Lockpicks subtitle
    ctx.fillStyle = hexCss;
    ctx.font = 'bold 22px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${this.getRarityLabel()}  ·  🗝 ${i18n.lang.rpg.lockpicksLabel}: ${this.lockpicksCount}`,
      w * 0.5,
      54,
      w - 170,
    );

    // Question title: "Ты хочешь вскрыть замок отмычкой?"
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 31px Inter, Arial, sans-serif';
    this.drawWrappedText(ctx, i18n.lang.secret.lockPromptTitle, w * 0.5, 118, w - 90, 38);

    // Button 1: Use Lockpick
    const bY = 236;
    const bH = 128;
    const bW = 318;
    const hasPick = this.lockpicksCount > 0;
    const hoverPick = this.promptHoverId === 'useLockpick';
    const rPick: PromptHitRect = { x: 46, y: bY, w: bW, h: bH, id: 'useLockpick' };
    ctx.fillStyle = !hasPick
      ? 'rgba(51, 65, 85, 0.72)'
      : hoverPick
        ? 'rgba(16, 185, 129, 0.42)'
        : 'rgba(6, 78, 59, 0.75)';
    ctx.strokeStyle = hasPick ? (hoverPick ? '#6ee7b7' : '#34d399') : '#94a3b8';
    ctx.lineWidth = hoverPick ? 4 : 3;
    ctx.beginPath();
    ctx.roundRect(rPick.x, rPick.y, rPick.w, rPick.h, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hasPick ? '#ecfdf5' : '#cbd5e1';
    ctx.font = 'bold 26px Inter, Arial, sans-serif';
    this.drawWrappedText(
      ctx,
      `🗝 ${i18n.lang.secret.btnUseLockpick}`,
      rPick.x + bW * 0.5,
      rPick.y + 48,
      bW - 28,
      32,
    );
    ctx.fillStyle = hasPick ? '#fde68a' : '#fca5a5';
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.fillText(`(${this.lockpicksCount})`, rPick.x + bW * 0.5, rPick.y + 102);
    this.promptHits.push(rPick);

    // Button 2: Use Magic
    const hoverMagic = this.promptHoverId === 'useMagic';
    const rMagic: PromptHitRect = { x: w - 46 - bW, y: bY, w: bW, h: bH, id: 'useMagic' };
    ctx.fillStyle = hoverMagic ? 'rgba(147, 51, 234, 0.46)' : 'rgba(59, 7, 100, 0.72)';
    ctx.strokeStyle = hoverMagic ? '#e9d5ff' : '#a855f7';
    ctx.lineWidth = hoverMagic ? 4 : 3;
    ctx.beginPath();
    ctx.roundRect(rMagic.x, rMagic.y, rMagic.w, rMagic.h, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f3e8ff';
    ctx.font = 'bold 26px Inter, Arial, sans-serif';
    this.drawWrappedText(
      ctx,
      `✦ ${i18n.lang.secret.btnUseMagic}`,
      rMagic.x + bW * 0.5,
      rMagic.y + 56,
      bW - 28,
      32,
    );
    this.promptHits.push(rMagic);

    this.promptTex.needsUpdate = true;
  }

  private redrawUnlockButton(hovered: boolean) {
    const ctx = this.unlockBtnCtx;
    const w = this.unlockBtnCanvas.width;
    const h = this.unlockBtnCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = hovered ? 'rgba(217, 119, 6, 0.94)' : 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = hovered ? '#fef08a' : '#fbbf24';
    ctx.lineWidth = hovered ? 7 : 5;
    ctx.beginPath();
    ctx.roundRect(10, 10, w - 20, h - 20, 24);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fef9c3';
    ctx.font = 'bold 46px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(i18n.lang.secret.btnUnlockChest, w * 0.5, h * 0.52, w - 42);
    this.unlockBtnTex.needsUpdate = true;
  }

  private drawWrappedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxW: number,
    lineH: number,
  ) {
    const words = text.split(' ');
    let line = '';
    const lines: string[] = [];
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    const totalH = (lines.length - 1) * lineH;
    lines.forEach((ln, idx) => {
      ctx.fillText(ln, x, y - totalH * 0.5 + idx * lineH);
    });
  }

  public refreshLanguage() {
    if (this.mode === 'prompt') this.redrawPromptPlaque();
    if (this.mode === 'puzzle') this.redrawUnlockButton(this.hoverTargetKey === 'unlock');
  }

  private stepWheel(idx: number, delta: number) {
    const w = this.wheels[idx];
    if (!w) return;
    const M = this.activeSymbols.length;
    w.selectedIdx = (w.selectedIdx + delta + M) % M;
    w.targetAngle += delta * ((Math.PI * 2) / M);
    sfx.playSafeWheelTick();
  }

  private evaluateCombination(): ChestPuzzleAction {
    for (let i = 0; i < this.wheels.length; i++) {
      const chosen = this.activeSymbols[this.wheels[i].selectedIdx];
      if (chosen !== this.solutionSymbols[i]) {
        sfx.playLockFailBuzzer();
        this.close();
        return { kind: 'failed' };
      }
    }

    // Success! Freeze sphere & trigger celebratory burst before opening chest!
    this.mode = 'celebrating';
    this.celebrateTimer = 0.42;
    this.sphereMat.color.setHex(0x6ee7b7);
    this.sphereMat.emissive.setHex(0x10b981);
    this.sphereMat.emissiveIntensity = 1.4;
    sfx.playChestUnlock();
    return { kind: 'unlockingStarted' };
  }

  public updateRayHover(origin: THREE.Vector3, dir: THREE.Vector3) {
    if (this.mode === 'hidden' || this.mode === 'celebrating') return;
    _raycaster.set(origin, dir);
    _raycaster.far = 6.5;

    if (this.mode === 'prompt') {
      const hits = _raycaster.intersectObject(this.promptMesh, false);
      let nextHover: string | null = null;
      if (hits.length > 0 && hits[0].uv) {
        const px = hits[0].uv.x * this.promptCanvas.width;
        const py = (1 - hits[0].uv.y) * this.promptCanvas.height;
        const found = this.promptHits.find(
          (r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h,
        );
        if (found) nextHover = found.id;
      }
      if (nextHover !== this.promptHoverId) {
        this.promptHoverId = nextHover;
        this.redrawPromptPlaque();
      }
      return;
    }

    if (this.mode === 'puzzle') {
      const targets: THREE.Object3D[] = [this.unlockBtnMesh, this.closeBtnMesh];
      for (const w of this.wheels) targets.push(w.upBtn, w.downBtn);
      const hits = _raycaster.intersectObjects(targets, false);
      let nextKey: string | null = null;
      if (hits.length > 0) {
        const act = hits[0].object.userData.puzzleAction;
        if (act?.type === 'unlock') nextKey = 'unlock';
        else if (act?.type === 'close') nextKey = 'close';
        else if (act) nextKey = `${act.type}_${act.idx}`;
      }
      if (nextKey !== this.hoverTargetKey) {
        const prevUnlock = this.hoverTargetKey === 'unlock';
        this.hoverTargetKey = nextKey;
        const nowUnlock = nextKey === 'unlock';
        if (prevUnlock !== nowUnlock) {
          this.redrawUnlockButton(nowUnlock);
        }
      }
    }
  }

  public handlePointerDown(origin: THREE.Vector3, dir: THREE.Vector3): ChestPuzzleAction {
    if (this.mode === 'hidden' || this.mode === 'celebrating' || this.interactCooldown > 0) {
      return { kind: 'none' };
    }

    _raycaster.set(origin, dir);
    _raycaster.far = 6.5;

    if (this.mode === 'prompt') {
      const hits = _raycaster.intersectObject(this.promptMesh, false);
      if (hits.length === 0 || !hits[0].uv) return { kind: 'none' };
      const px = hits[0].uv.x * this.promptCanvas.width;
      const py = (1 - hits[0].uv.y) * this.promptCanvas.height;
      const found = this.promptHits.find(
        (r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h,
      );
      if (!found) return { kind: 'none' };
      this.interactCooldown = 0.25;

      if (found.id === 'close') {
        sfx.playConsoleClick(false);
        this.close();
        return { kind: 'dismissed' };
      }
      if (found.id === 'useMagic') {
        sfx.playUiError();
        return { kind: 'magicNotReady' };
      }
      if (found.id === 'useLockpick') {
        if (this.lockpicksCount <= 0) {
          sfx.playUiError();
          return { kind: 'noLockpicks' };
        }
        sfx.playConsoleClick(true);
        return { kind: 'useLockpick' };
      }
    }

    if (this.mode === 'puzzle') {
      const targets: THREE.Object3D[] = [this.unlockBtnMesh, this.closeBtnMesh];
      for (const w of this.wheels) targets.push(w.upBtn, w.downBtn);
      const hits = _raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return { kind: 'none' };
      const act = hits[0].object.userData.puzzleAction;
      if (!act) return { kind: 'none' };
      this.interactCooldown = 0.14;

      if (act.type === 'wheelUp') {
        this.stepWheel(act.idx, 1);
        return { kind: 'wheelStepped' };
      }
      if (act.type === 'wheelDown') {
        this.stepWheel(act.idx, -1);
        return { kind: 'wheelStepped' };
      }
      if (act.type === 'close') {
        sfx.playConsoleClick(false);
        this.close();
        return { kind: 'dismissed' };
      }
      if (act.type === 'unlock') {
        return this.evaluateCombination();
      }
    }

    return { kind: 'none' };
  }

  /**
   * VR direct hand poke & direct safe-wheel vertical twist/drag support.
   */
  public handleVRHands(
    vrHands: {
      left: { pos: THREE.Vector3; triggerPressed: boolean };
      right: { pos: THREE.Vector3; triggerPressed: boolean };
    },
  ): ChestPuzzleAction {
    if (this.mode === 'hidden' || this.mode === 'celebrating') return { kind: 'none' };

    for (const side of ['left', 'right'] as const) {
      const hand = vrHands[side];
      if (hand.pos.y < -50) continue;

      if (this.mode === 'prompt' && this.pokeCooldown <= 0) {
        _localPt.copy(hand.pos);
        this.promptMesh.worldToLocal(_localPt);
        if (Math.abs(_localPt.z) < 0.14) {
          const u = _localPt.x / 1.18 + 0.5;
          const v = _localPt.y / 0.67 + 0.5;
          if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
            const px = u * this.promptCanvas.width;
            const py = (1 - v) * this.promptCanvas.height;
            const found = this.promptHits.find(
              (r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h,
            );
            if (found) {
              this.pokeCooldown = 0.38;
              if (found.id === 'close') {
                sfx.playConsoleClick(false);
                this.close();
                return { kind: 'dismissed' };
              }
              if (found.id === 'useMagic') {
                sfx.playUiError();
                return { kind: 'magicNotReady' };
              }
              if (found.id === 'useLockpick') {
                if (this.lockpicksCount <= 0) {
                  sfx.playUiError();
                  return { kind: 'noLockpicks' };
                }
                sfx.playConsoleClick(true);
                return { kind: 'useLockpick' };
              }
            }
          }
        }
      }

      if (this.mode === 'puzzle') {
        // 1. Direct finger drag on a safe wheel rim
        if (this.vrWheelDrag && this.vrWheelDrag.side === side) {
          if (!hand.triggerPressed) {
            this.vrWheelDrag = null;
          } else {
            const dy = hand.pos.y - this.vrWheelDrag.lastHandY;
            this.vrWheelDrag.lastHandY = hand.pos.y;
            this.vrWheelDrag.accumDeltaY += dy;
            const thresh = 0.055;
            while (this.vrWheelDrag.accumDeltaY >= thresh) {
              this.vrWheelDrag.accumDeltaY -= thresh;
              this.stepWheel(this.vrWheelDrag.wheelIdx, -1);
            }
            while (this.vrWheelDrag.accumDeltaY <= -thresh) {
              this.vrWheelDrag.accumDeltaY += thresh;
              this.stepWheel(this.vrWheelDrag.wheelIdx, 1);
            }
            return { kind: 'none' };
          }
        } else if (hand.triggerPressed) {
          for (let i = 0; i < this.wheels.length; i++) {
            this.wheels[i].root.getWorldPosition(_worldPt);
            if (hand.pos.distanceTo(_worldPt) < 0.19) {
              this.vrWheelDrag = {
                side,
                wheelIdx: i,
                lastHandY: hand.pos.y,
                accumDeltaY: 0,
              };
              return { kind: 'none' };
            }
          }
        }

        // 2. Direct finger poke on Up/Down Arrows, Unlock, or Close
        if (this.pokeCooldown <= 0) {
          for (let i = 0; i < this.wheels.length; i++) {
            const w = this.wheels[i];
            w.upBtn.getWorldPosition(_worldPt);
            if (hand.pos.distanceTo(_worldPt) < 0.1) {
              this.pokeCooldown = 0.25;
              this.stepWheel(i, 1);
              return { kind: 'none' };
            }
            w.downBtn.getWorldPosition(_worldPt);
            if (hand.pos.distanceTo(_worldPt) < 0.1) {
              this.pokeCooldown = 0.25;
              this.stepWheel(i, -1);
              return { kind: 'none' };
            }
          }

          this.unlockBtnMesh.getWorldPosition(_worldPt);
          if (hand.pos.distanceTo(_worldPt) < 0.19) {
            this.pokeCooldown = 0.4;
            return this.evaluateCombination();
          }

          this.closeBtnMesh.getWorldPosition(_worldPt);
          if (hand.pos.distanceTo(_worldPt) < 0.09) {
            this.pokeCooldown = 0.4;
            sfx.playConsoleClick(false);
            this.close();
            return { kind: 'dismissed' };
          }
        }
      }
    }

    if (this.vrWheelDrag && !vrHands[this.vrWheelDrag.side].triggerPressed) {
      this.vrWheelDrag = null;
    }
    return { kind: 'none' };
  }

  public update(elapsed: number, dt: number) {
    if (this.interactCooldown > 0) this.interactCooldown = Math.max(0, this.interactCooldown - dt);
    if (this.pokeCooldown > 0) this.pokeCooldown = Math.max(0, this.pokeCooldown - dt);

    if (this.mode === 'puzzle') {
      const spec = RARITY_PUZZLE_SPECS[this.rarity];
      const calmFactor = Math.max(0.58, 1 - (this.lockLevel - 1) * 0.04);
      const spin = spec.baseSpinSpeed * calmFactor;

      this.spherePivot.rotation.y += spin * dt;
      this.spherePivot.rotation.x += spin * 0.62 * dt;
      this.spherePivot.rotation.z = Math.sin(elapsed * 0.45) * 0.35;

      // Smoothly ease each safe wheel toward its notched angle
      const wheelAlpha = Math.min(1, dt * 16);
      for (const w of this.wheels) {
        w.currentAngle = THREE.MathUtils.lerp(w.currentAngle, w.targetAngle, wheelAlpha);
        w.spinPivot.rotation.x = w.currentAngle;
      }
    } else if (this.mode === 'celebrating') {
      this.celebrateTimer -= dt;
      const pulse = 1 + Math.sin(elapsed * 28) * 0.06;
      this.spherePivot.scale.setScalar(pulse);
      if (this.celebrateTimer <= 0) {
        this.spherePivot.scale.setScalar(1);
        this.close();
        this.onUnlockReady?.(RARITY_PUZZLE_SPECS[this.rarity].unlockXp);
      }
    }
  }

  public dispose() {
    this.clearSphereTiles();
    this.clearSafeWheels();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
