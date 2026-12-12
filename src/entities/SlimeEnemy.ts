import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import type { ActiveMoonGrassBuff } from './MoonGrassHealingSystem';
import type { MoonGrassManager, MoonGrassPlant } from './MoonGrassManager';
import {
  type MobBehaviorParticipant,
  type MobBehaviorState,
  MOB_SPECIES_BEHAVIOR,
  computeFleeEscapeDirection,
  createMobBehaviorState,
  escalateAllyGroupToRush,
  findNearestSameSpeciesAlly,
  resetMobEncounter,
  rollMobEncounterReaction,
  shouldForagePlants,
} from './MobBehaviorSystem';

interface SlimeDamagePopup {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
}

interface SlimeHealParticle {
  obj: THREE.Mesh | THREE.Sprite;
  mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  baseScale: number;
  baseOpacity: number;
  flutterPhase: number;
  isSprite: boolean;
}

export interface SlimeInstance {
  id: number;
  group: THREE.Group;
  outerDome: THREE.Mesh;
  innerNucleus: THREE.Mesh;
  hpBarSprite: THREE.Sprite;
  hpCanvas: HTMLCanvasElement;
  hpCtx: CanvasRenderingContext2D;
  hpTex: THREE.CanvasTexture;
  hp: number;
  displayHp: number;
  maxHp: number;
  level: number;
  massKg: number;
  airY: number;
  attackCooldown: number;
  alive: boolean;
  respawnTimer: number;
  homePos: THREE.Vector3;
  wanderTarget: THREE.Vector3;
  wanderTimer: number;
  hungerTimer: number; // >0: satiated wandering (60s after eating), <=0: hungry foraging Moon Grass
  targetPlantId: number | null;
  biteCooldown: number;
  healBuffs: ActiveMoonGrassBuff[];
  healMistAccum: number;
  hopPhase: number;
  hitFlash: number;
  velocity: THREE.Vector3;
  squash: number;
  behavior: MobBehaviorState;
  isAlly?: boolean;
  allyLifeTimer?: number;
}

// Room 6 safe interior bounding coordinates for random slime spawning
const ROOM6_SPAWN_ZONES: [number, number][] = [
  [56, -2],
  [68, 12],
  [85, 4],
  [98, 18],
  [104, -5],
  [76, -3],
  [92, 10],
  [112, 5],
];

// Exact Room 6 floor polygon from DungeonLayout (counter-clockwise in XZ)
const ROOM6_POLY: readonly [number, number][] = [
  [48, -10],
  [48, 22],
  [80, 22],
  [108, 30],
  [122, 4],
  [102, -18],
  [82, -10],
];

const INITIAL_HUNGER_STAGGER = [0, 0, 0, 18, 38];
const SATIETY_DURATION_SEC = 60.0;
const HEAL_DUST_PALETTE = [
  0x22c55e,
  0x4ade80,
  0x86efac,
  0x10b981,
  0x34d399,
];

type BarStage = 'green' | 'gold' | 'orange' | 'critical';

interface StagePalette {
  barTop: string;
  barMid: string;
  barBot: string;
  barGlow: string;
  frameLight: string;
  frameDark: string;
  rimStroke: string;
  crystalLight: string;
  crystalMid: string;
  crystalDark: string;
  crystalDeep: string;
  swirlColor: string;
  swirlCore: string;
  shardLight: string;
  shardDark: string;
  hpFill: string;
  hpStroke: string;
  hpGlow: string;
  lvlFill: string;
  lvlStroke: string;
  gemLight: string;
  gemMid: string;
  gemDark: string;
  crescentLight: string;
  crescentDark: string;
}

const STAGE_PALETTES: Record<BarStage, StagePalette> = {
  green: {
    barTop: '#bef264',
    barMid: '#22c55e',
    barBot: '#15803d',
    barGlow: '#4ade80',
    frameLight: '#bbf7d0',
    frameDark: '#166534',
    rimStroke: '#dcfce7',
    crystalLight: '#bbf7d0',
    crystalMid: '#22c55e',
    crystalDark: '#15803d',
    crystalDeep: '#052e16',
    swirlColor: '#4ade80',
    swirlCore: '#ecfccb',
    shardLight: '#bbf7d0',
    shardDark: '#16a34a',
    hpFill: '#ffffff',
    hpStroke: '#15803d',
    hpGlow: '#4ade80',
    lvlFill: '#ffffff',
    lvlStroke: '#064e3b',
    gemLight: '#ecfccb',
    gemMid: '#22c55e',
    gemDark: '#14532d',
    crescentLight: '#dcfce7',
    crescentDark: '#22c55e',
  },
  gold: {
    barTop: '#fef08a',
    barMid: '#eab308',
    barBot: '#a16207',
    barGlow: '#facc15',
    frameLight: '#fef3c7',
    frameDark: '#78350f',
    rimStroke: '#fde68a',
    crystalLight: '#fef9c3',
    crystalMid: '#facc15',
    crystalDark: '#ca8a04',
    crystalDeep: '#713f12',
    swirlColor: '#facc15',
    swirlCore: '#fef9c3',
    shardLight: '#fef08a',
    shardDark: '#ca8a04',
    hpFill: '#ffffff',
    hpStroke: '#b45309',
    hpGlow: '#facc15',
    lvlFill: '#ffffff',
    lvlStroke: '#78350f',
    gemLight: '#fef9c3',
    gemMid: '#facc15',
    gemDark: '#a16207',
    crescentLight: '#fef3c7',
    crescentDark: '#d97706',
  },
  orange: {
    barTop: '#fed7aa',
    barMid: '#f97316',
    barBot: '#9a3412',
    barGlow: '#fb923c',
    frameLight: '#ffedd5',
    frameDark: '#7c2d12',
    rimStroke: '#fdba74',
    crystalLight: '#ffedd5',
    crystalMid: '#fb923c',
    crystalDark: '#ea580c',
    crystalDeep: '#7c2d12',
    swirlColor: '#fb923c',
    swirlCore: '#ffedd5',
    shardLight: '#fed7aa',
    shardDark: '#ea580c',
    hpFill: '#ffffff',
    hpStroke: '#c2410c',
    hpGlow: '#f97316',
    lvlFill: '#ffffff',
    lvlStroke: '#7c2d12',
    gemLight: '#ffedd5',
    gemMid: '#f97316',
    gemDark: '#9a3412',
    crescentLight: '#fed7aa',
    crescentDark: '#ea580c',
  },
  critical: {
    barTop: '#fda4af',
    barMid: '#ef4444',
    barBot: '#7f1d1d',
    barGlow: '#ef4444',
    frameLight: '#e2e8f0',
    frameDark: '#334155',
    rimStroke: '#cbd5e1',
    crystalLight: '#f8fafc',
    crystalMid: '#94a3b8',
    crystalDark: '#475569',
    crystalDeep: '#1e293b',
    swirlColor: '#cbd5e1',
    swirlCore: '#f8fafc',
    shardLight: '#f1f5f9',
    shardDark: '#475569',
    hpFill: '#ff2e3b',
    hpStroke: '#450a0a',
    hpGlow: '#ef4444',
    lvlFill: '#ff2e3b',
    lvlStroke: '#1e0608',
    gemLight: '#fecaca',
    gemMid: '#ef4444',
    gemDark: '#7f1d1d',
    crescentLight: '#f1f5f9',
    crescentDark: '#475569',
  },
};

export class SlimeArenaManager {
  public readonly group = new THREE.Group();
  public readonly slimes: SlimeInstance[] = [];
  public readonly alliedSlimes: SlimeInstance[] = [];
  private popups: SlimeDamagePopup[] = [];
  private healParticles: SlimeHealParticle[] = [];
  private onSlimeKilled?: (slimePos: THREE.Vector3, slimeLevel: number) => void;
  private onSlimeDamaged?: (slime: SlimeInstance, actualDamage: number) => void;
  private allySeq = 1000;
  private readonly _fleeDir = new THREE.Vector2();
  private readonly _fleeTarget = new THREE.Vector3();
  private readonly _behaviorParticipants: MobBehaviorParticipant[] = [];

  private getBehaviorParticipants(): MobBehaviorParticipant[] {
    while (this._behaviorParticipants.length < this.slimes.length) {
      const idx = this._behaviorParticipants.length;
      const s = this.slimes[idx];
      this._behaviorParticipants.push({
        id: s.id,
        alive: s.alive,
        position: s.group.position,
        behavior: s.behavior,
      });
    }
    this._behaviorParticipants.length = this.slimes.length;
    for (let i = 0; i < this.slimes.length; i++) {
      const s = this.slimes[i];
      const p = this._behaviorParticipants[i];
      p.id = s.id;
      p.alive = s.alive;
      p.position = s.group.position;
      p.behavior = s.behavior;
    }
    return this._behaviorParticipants;
  }

  public setOnSlimeKilled(cb: (slimePos: THREE.Vector3, slimeLevel: number) => void) {
    this.onSlimeKilled = cb;
  }

  public setOnSlimeDamaged(cb: (slime: SlimeInstance, actualDamage: number) => void) {
    this.onSlimeDamaged = cb;
  }

  private outerMat: THREE.MeshPhysicalMaterial;
  private innerMat: THREE.MeshStandardMaterial;
  private sharedHealOrbGeo: THREE.SphereGeometry;
  private healDustTex: THREE.CanvasTexture;

  constructor() {
    this.group.name = 'SlimeArena5';

    // Glossy translucent lime-green jelly
    this.outerMat = new THREE.MeshPhysicalMaterial({
      color: 0x65d91e,
      emissive: 0x226b06,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });

    this.innerMat = new THREE.MeshStandardMaterial({
      color: 0x155e0d,
      emissive: 0x1c7c11,
      emissiveIntensity: 0.4,
      roughness: 0.25,
      metalness: 0.1,
    });

    this.sharedHealOrbGeo = new THREE.SphereGeometry(1, 10, 8);
    this.healDustTex = this.createHealDustTexture();

    this.spawnFiveSlimes();
  }

  private createHealDustTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(220, 252, 231, 1.0)');
    grad.addColorStop(0.32, 'rgba(134, 239, 172, 0.85)');
    grad.addColorStop(0.68, 'rgba(34, 197, 94, 0.35)');
    grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private isInsideRoom6Poly(x: number, z: number): boolean {
    let inside = false;
    for (let i = 0, j = ROOM6_POLY.length - 1; i < ROOM6_POLY.length; j = i++) {
      const xi = ROOM6_POLY[i][0];
      const zi = ROOM6_POLY[i][1];
      const xj = ROOM6_POLY[j][0];
      const zj = ROOM6_POLY[j][1];
      const intersect =
        zi > z !== zj > z &&
        x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  private pickFallbackWanderSpot(): THREE.Vector3 {
    for (let attempt = 0; attempt < 60; attempt++) {
      const x = 51 + Math.random() * 68;
      const z = -15 + Math.random() * 42;
      if (this.isInsideRoom6Poly(x, z)) {
        return new THREE.Vector3(x, 0, z);
      }
    }
    return new THREE.Vector3(84 + (Math.random() - 0.5) * 16, 0, 6 + (Math.random() - 0.5) * 14);
  }

  private clampSlimeInsideRoom6(s: SlimeInstance, margin = 0.92) {
    const x = s.group.position.x;
    const z = s.group.position.z;
    const inside = this.isInsideRoom6Poly(x, z);

    let bestDistSq = Infinity;
    let bestCx = x;
    let bestCz = z;
    let bestNx = 0;
    let bestNz = 0;

    for (let i = 0; i < ROOM6_POLY.length; i++) {
      const [ax, az] = ROOM6_POLY[i];
      const [bx, bz] = ROOM6_POLY[(i + 1) % ROOM6_POLY.length];
      const ex = bx - ax;
      const ez = bz - az;
      const lenSq = ex * ex + ez * ez;
      if (lenSq < 1e-6) continue;
      const t = THREE.MathUtils.clamp(((x - ax) * ex + (z - az) * ez) / lenSq, 0, 1);
      const cx = ax + ex * t;
      const cz = az + ez * t;
      const distSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestCx = cx;
        bestCz = cz;
        const len = Math.sqrt(lenSq);
        // Counter-clockwise Room 6 polygon -> inward normal is (+ez, -ex) / len
        bestNx = ez / len;
        bestNz = -ex / len;
      }
    }

    if (!inside || bestDistSq < margin * margin) {
      s.group.position.x = bestCx + bestNx * margin;
      s.group.position.z = bestCz + bestNz * margin;
      const vn = s.velocity.x * bestNx + s.velocity.z * bestNz;
      if (vn < 0) {
        s.velocity.x -= 1.45 * vn * bestNx;
        s.velocity.z -= 1.45 * vn * bestNz;
      }
    }
  }

  private spawnFiveSlimes() {
    const shuffled = [...ROOM6_SPAWN_ZONES].sort(() => Math.random() - 0.5).slice(0, 5);

    shuffled.forEach(([sx, sz], idx) => {
      const jitterX = sx + (Math.random() - 0.5) * 3.5;
      const jitterZ = sz + (Math.random() - 0.5) * 3.5;

      const g = new THREE.Group();
      g.position.set(jitterX, 0, jitterZ);

      // Outer gelatinous slime dome (+10% taller vertical profile)
      const domeGeo = new THREE.SphereGeometry(0.62, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.62);
      const outerDome = new THREE.Mesh(domeGeo, this.outerMat.clone());
      outerDome.scale.set(1.18, 0.968, 1.18);
      outerDome.position.y = 0.05;
      outerDome.renderOrder = 2;

      // Base puddle skirt
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.78, 0.1, 20),
        outerDome.material,
      );
      skirt.position.y = 0.05;

      // Dense inner emerald spherical nucleus (-15% smaller, per-slime cloned material for mood tint)
      const innerNucleus = new THREE.Mesh(new THREE.SphereGeometry(0.238, 16, 12), this.innerMat.clone());
      innerNucleus.position.y = 0.36;

      // Specular sheen highlight bubbles
      const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xd9f99d, transparent: true, opacity: 0.75 });
      const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), bubbleMat);
      b1.position.set(-0.22, 0.46, 0.35);
      const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), bubbleMat);
      b2.position.set(0.25, 0.35, 0.32);

      // High-res 4-Stage Animated Crystal Health Bar above slime
      const hpCanvas = document.createElement('canvas');
      hpCanvas.width = 768;
      hpCanvas.height = 240;
      const hpCtx = hpCanvas.getContext('2d')!;
      const hpTex = new THREE.CanvasTexture(hpCanvas);
      hpTex.colorSpace = THREE.SRGBColorSpace;
      const hpBarSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: hpTex, transparent: true, depthWrite: false }),
      );
      hpBarSprite.position.set(0, 1.48, 0);
      hpBarSprite.scale.set(2.15, 0.672, 1);
      hpBarSprite.xb = { pointerEvents: 'none' };

      g.add(innerNucleus, outerDome, skirt, b1, b2, hpBarSprite);
      this.group.add(g);

      const slime: SlimeInstance = {
        id: idx,
        group: g,
        outerDome,
        innerNucleus,
        hpBarSprite,
        hpCanvas,
        hpCtx,
        hpTex,
        hp: 260,
        displayHp: 260,
        maxHp: 260,
        level: 2,
        massKg: 50,
        airY: 0,
        attackCooldown: 0.8,
        alive: true,
        respawnTimer: 0,
        homePos: new THREE.Vector3(jitterX, 0, jitterZ),
        wanderTarget: this.pickFallbackWanderSpot(),
        wanderTimer: 8 + Math.random() * 6,
        hungerTimer: INITIAL_HUNGER_STAGGER[idx % INITIAL_HUNGER_STAGGER.length],
        targetPlantId: null,
        biteCooldown: 0.25 + idx * 0.14,
        healBuffs: [],
        healMistAccum: 0,
        hopPhase: Math.random() * Math.PI * 2,
        hitFlash: 0,
        velocity: new THREE.Vector3(),
        squash: 1,
        behavior: createMobBehaviorState('slime'),
      };
      this.drawHealthBar(slime, 0);
      this.slimes.push(slime);
    });
  }

  private traceChamferedBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    chamfer: number,
  ) {
    const ch = Math.min(chamfer, h * 0.5, w * 0.25);
    const midY = y + h * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, midY);
    ctx.lineTo(x + ch, y);
    ctx.lineTo(x + w - ch, y);
    ctx.lineTo(x + w, midY);
    ctx.lineTo(x + w - ch, y + h);
    ctx.lineTo(x + ch, y + h);
    ctx.closePath();
  }

  private drawFacetedGem(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    rx: number,
    ry: number,
    light: string,
    mid: string,
    dark: string,
    deep: string,
    outlineColor: string,
    glowColor: string,
  ) {
    ctx.save();
    ctx.translate(gx, gy);

    // Outer ambient glow
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.lineTo(rx, 0);
    ctx.lineTo(0, ry);
    ctx.lineTo(-rx, 0);
    ctx.closePath();
    ctx.fillStyle = dark;
    ctx.fill();
    ctx.shadowBlur = 0;

    // 4 outer bevel facets (top-left bright, top-right medium, bottom-left mid-dark, bottom-right deep)
    const irx = rx * 0.66;
    const iry = ry * 0.66;

    // Top-left facet
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.lineTo(0, -iry);
    ctx.lineTo(-irx, 0);
    ctx.lineTo(-rx, 0);
    ctx.closePath();
    ctx.fill();

    // Top-right facet
    ctx.fillStyle = mid;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.lineTo(rx, 0);
    ctx.lineTo(irx, 0);
    ctx.lineTo(0, -iry);
    ctx.closePath();
    ctx.fill();

    // Bottom-left facet
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(-rx, 0);
    ctx.lineTo(-irx, 0);
    ctx.lineTo(0, iry);
    ctx.lineTo(0, ry);
    ctx.closePath();
    ctx.fill();

    // Bottom-right facet
    ctx.fillStyle = deep;
    ctx.beginPath();
    ctx.moveTo(rx, 0);
    ctx.lineTo(0, ry);
    ctx.lineTo(0, iry);
    ctx.lineTo(irx, 0);
    ctx.closePath();
    ctx.fill();

    // Inner crystal diamond with glossy diagonal gradient
    const innerGrad = ctx.createLinearGradient(-irx * 0.6, -iry, irx * 0.6, iry);
    innerGrad.addColorStop(0, light);
    innerGrad.addColorStop(0.45, mid);
    innerGrad.addColorStop(1, dark);
    ctx.fillStyle = innerGrad;
    ctx.beginPath();
    ctx.moveTo(0, -iry);
    ctx.lineTo(irx, 0);
    ctx.lineTo(0, iry);
    ctx.lineTo(-irx, 0);
    ctx.closePath();
    ctx.fill();

    // Subtle specular diagonal sheen inside upper half
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.moveTo(0, -iry);
    ctx.lineTo(irx * 0.55, -iry * 0.45);
    ctx.lineTo(-irx * 0.35, iry * 0.15);
    ctx.lineTo(-irx, 0);
    ctx.closePath();
    ctx.fill();

    // Crisp inner bevel & corner ridge lines
    ctx.strokeStyle = 'rgba(255,255,255,0.68)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -iry);
    ctx.lineTo(irx, 0);
    ctx.lineTo(0, iry);
    ctx.lineTo(-irx, 0);
    ctx.closePath();
    ctx.moveTo(0, -ry);
    ctx.lineTo(0, -iry);
    ctx.moveTo(rx, 0);
    ctx.lineTo(irx, 0);
    ctx.moveTo(0, ry);
    ctx.lineTo(0, iry);
    ctx.moveTo(-rx, 0);
    ctx.lineTo(-irx, 0);
    ctx.stroke();

    // Outer dark + bright rim outline
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.lineTo(rx, 0);
    ctx.lineTo(0, ry);
    ctx.lineTo(-rx, 0);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.restore();
  }

  private drawOrbitSwirl(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    tilt: number,
    rotPhase: number,
    outerColor: string,
    coreColor: string,
  ) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);

    for (let ring = 0; ring < 2; ring++) {
      const startA = rotPhase + ring * Math.PI;
      const span = Math.PI * 0.92;
      const steps = 18;

      // Tapered crescent ribbon polygon along tilted ellipse
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = startA + t * span;
        const thickness = Math.sin(t * Math.PI) * 5.2;
        const px = Math.cos(a) * (rx + thickness);
        const py = Math.sin(a) * (ry + thickness * 0.7);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      for (let i = steps; i >= 0; i--) {
        const t = i / steps;
        const a = startA + t * span;
        const thickness = Math.sin(t * Math.PI) * 5.2;
        const px = Math.cos(a) * (rx - thickness * 0.55);
        const py = Math.sin(a) * (ry - thickness * 0.45);
        ctx.lineTo(px, py);
      }
      ctx.closePath();

      ctx.shadowColor = outerColor;
      ctx.shadowBlur = 10;
      ctx.fillStyle = outerColor;
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = coreColor;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSparkle(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    color: string,
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.28, -size * 0.28);
    ctx.lineTo(size, 0);
    ctx.lineTo(size * 0.28, size * 0.28);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.28, size * 0.28);
    ctx.lineTo(-size, 0);
    ctx.lineTo(-size * 0.28, -size * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /**
   * High-fidelity 4-stage crystal health bar matching the HUD artwork:
   * - >75%: Green crystal, green glow arcs & shards, green bar & white HP
   * - 50-75%: Gold crystal, gold arcs & shards, gold bar & white HP
   * - 25-50%: Orange crystal, orange arcs & shards, orange bar & white HP
   * - <=25%: Silver-grey crystal, grey arcs & shards, crimson RED level/HP/bar & red tip gem
   */
  private drawHealthBar(slime: SlimeInstance, elapsed: number) {
    const { hpCtx: ctx, hpCanvas: c, hpTex } = slime;
    ctx.clearRect(0, 0, c.width, c.height);

    const ratio = THREE.MathUtils.clamp(slime.displayHp / slime.maxHp, 0, 1);
    const stage: BarStage =
      ratio > 0.75 ? 'green' : ratio > 0.5 ? 'gold' : ratio > 0.25 ? 'orange' : 'critical';
    const pal = STAGE_PALETTES[stage];

    const cx = 148;
    const cy = 126;
    const crystalRx = 52;
    const crystalRy = 76;

    const barX = 186;
    const barY = 114;
    const barW = 474;
    const barH = 34;
    const chamfer = 15;

    ctx.save();

    // 1. Soft radial aura behind the crystal
    const aura = ctx.createRadialGradient(cx, cy, 10, cx, cy, 98);
    aura.addColorStop(0, stage === 'critical' ? 'rgba(226, 232, 240, 0.38)' : `${pal.swirlColor}55`);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.fill();

    // 2. Back half of orbiting energy swirl around crystal
    this.drawOrbitSwirl(
      ctx,
      cx,
      cy,
      86,
      44,
      -0.28,
      elapsed * 1.45 + slime.hopPhase,
      pal.swirlColor,
      pal.swirlCore,
    );

    // 3. Horizontal chamfered/pointed bar frame (tucked behind crystal on the left)
    const outerGrad = ctx.createLinearGradient(barX, barY, barX, barY + barH);
    outerGrad.addColorStop(0, pal.frameLight);
    outerGrad.addColorStop(0.5, pal.frameDark);
    outerGrad.addColorStop(1, pal.frameLight);

    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 10;
    this.traceChamferedBar(ctx, barX, barY, barW, barH, chamfer);
    ctx.fillStyle = outerGrad;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Inner dark recessed track
    const pad = 5;
    const innerX = barX + pad;
    const innerY = barY + pad;
    const innerW = barW - pad * 2;
    const innerH = barH - pad * 2;
    const innerChamfer = chamfer - 3;

    const trackGrad = ctx.createLinearGradient(innerX, innerY, innerX, innerY + innerH);
    trackGrad.addColorStop(0, '#0a0d14');
    trackGrad.addColorStop(0.5, '#181f2c');
    trackGrad.addColorStop(1, '#0f141e');
    this.traceChamferedBar(ctx, innerX, innerY, innerW, innerH, innerChamfer);
    ctx.fillStyle = trackGrad;
    ctx.fill();

    // 4. Energy HP Fill inside clipped inner track
    const visibleStartX = cx + crystalRx - 6; // where bar emerges from crystal
    const fillTrackW = innerX + innerW - visibleStartX;
    const fillW = Math.max(0, fillTrackW * ratio);
    const totalFillEnd = visibleStartX + fillW;

    if (fillW > 1) {
      ctx.save();
      this.traceChamferedBar(ctx, innerX, innerY, innerW, innerH, innerChamfer);
      ctx.clip();

      const fillGrad = ctx.createLinearGradient(innerX, innerY, innerX, innerY + innerH);
      fillGrad.addColorStop(0, pal.barTop);
      fillGrad.addColorStop(0.45, pal.barMid);
      fillGrad.addColorStop(1, pal.barBot);

      ctx.shadowColor = pal.barGlow;
      ctx.shadowBlur = 14;
      ctx.fillStyle = fillGrad;
      ctx.fillRect(innerX, innerY, totalFillEnd - innerX, innerH);
      ctx.shadowBlur = 0;

      // Top glossy specular highlight stripe along fill
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(innerX, innerY + 2, totalFillEnd - innerX, 4);
      ctx.restore();
    }

    // Crisp rim highlight along bar bezel
    this.traceChamferedBar(ctx, barX + 1.5, barY + 1.5, barW - 3, barH - 3, chamfer - 1);
    ctx.strokeStyle = pal.rimStroke;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 5. Right-side Crescent Blade Bracket (iconically curving around right bar tip)
    ctx.save();
    const cresX = barX + barW - 14;
    const cresY = barY + barH * 0.5;
    const cresGrad = ctx.createLinearGradient(cresX, cresY - 36, cresX + 24, cresY + 36);
    cresGrad.addColorStop(0, pal.crescentLight);
    cresGrad.addColorStop(0.5, pal.crescentDark);
    cresGrad.addColorStop(1, pal.crescentLight);

    ctx.shadowColor = pal.barGlow;
    ctx.shadowBlur = 8;
    ctx.fillStyle = cresGrad;
    ctx.beginPath();
    ctx.moveTo(cresX - 6, cresY - 36);
    ctx.quadraticCurveTo(cresX + 42, cresY, cresX - 6, cresY + 36);
    ctx.quadraticCurveTo(cresX + 24, cresY, cresX - 6, cresY - 36);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#0b1120';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // 6. Glowing Faceted Tip Diamond Gem sitting on the bar
    if (ratio > 0.005) {
      const pipX = THREE.MathUtils.clamp(
        totalFillEnd,
        visibleStartX + 18,
        innerX + innerW - 14,
      );
      const pipY = barY + barH * 0.5;
      this.drawFacetedGem(
        ctx,
        pipX,
        pipY,
        15,
        20,
        pal.gemLight,
        pal.gemMid,
        pal.gemDark,
        pal.crystalDeep,
        '#ffffff',
        pal.barGlow,
      );
    }

    // 7. HP Numeric readout above bar (10000 / 7200 / 3100 / 450 style)
    const hpText = `${Math.ceil(slime.displayHp)}`;
    const textX = barX + barW * 0.45;
    const textY = barY - 12;
    ctx.save();
    ctx.font = 'italic 900 48px "Segoe UI", Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    ctx.shadowColor = pal.hpGlow;
    ctx.shadowBlur = 14;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = pal.hpStroke;
    ctx.lineWidth = 8;
    ctx.strokeText(hpText, textX, textY);

    ctx.fillStyle = pal.hpFill;
    ctx.fillText(hpText, textX, textY);
    ctx.shadowBlur = 0;

    if (stage === 'critical') {
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1.2;
      ctx.strokeText(hpText, textX, textY);
    }
    ctx.restore();

    // 7b. Subtle encounter behavior indicator badge next to HP readout (only when active)
    if (!slime.isAlly && slime.behavior.reaction !== null) {
      const rx = barX + barW - 22;
      const ry = barY - 34;
      ctx.save();
      ctx.beginPath();
      ctx.arc(rx, ry, 18, 0, Math.PI * 2);
      if (slime.behavior.reaction === 'rush') {
        ctx.fillStyle = 'rgba(185, 28, 28, 0.92)';
        ctx.strokeStyle = '#fecaca';
      } else if (slime.behavior.reaction === 'seek_ally') {
        ctx.fillStyle = 'rgba(14, 116, 144, 0.92)';
        ctx.strokeStyle = '#a5f3fc';
      } else {
        ctx.fillStyle = 'rgba(180, 83, 9, 0.92)';
        ctx.strokeStyle = '#fde68a';
      }
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 22px "Segoe UI", Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const symbol =
        slime.behavior.reaction === 'rush'
          ? '!'
          : slime.behavior.reaction === 'seek_ally'
            ? '••'
            : '»';
      ctx.fillText(symbol, rx, ry + 1);
      ctx.restore();
    }

    // 8. Left Faceted Crystal Diamond (turns Silver-Grey in critical stage!)
    const pulse = 1 + Math.sin(elapsed * 3.8 + slime.hopPhase) * 0.03;
    this.drawFacetedGem(
      ctx,
      cx,
      cy,
      crystalRx * pulse,
      crystalRy * pulse,
      pal.crystalLight,
      pal.crystalMid,
      pal.crystalDark,
      pal.crystalDeep,
      '#ffffff',
      stage === 'critical' ? '#cbd5e1' : pal.swirlColor,
    );

    // 9. Front tilted swirl ribbon + floating mini crystal shards & star sparkles
    this.drawOrbitSwirl(
      ctx,
      cx,
      cy + 4,
      78,
      32,
      0.34,
      elapsed * 1.65 + slime.hopPhase + 1.2,
      pal.swirlColor,
      pal.swirlCore,
    );

    const shardOffsets: [number, number, number, number][] = [
      [-64, -46, 8, 13],
      [-76, 36, 11, 16],
      [62, -50, 9, 15],
      [58, 46, 7, 11],
      [-24, 68, 6, 9],
    ];
    shardOffsets.forEach(([ox, oy, srx, sry], i) => {
      const bobX = Math.cos(elapsed * 1.9 + i * 1.4 + slime.hopPhase) * 3.5;
      const bobY = Math.sin(elapsed * 2.3 + i * 1.7 + slime.hopPhase) * 4.5;
      this.drawFacetedGem(
        ctx,
        cx + ox + bobX,
        cy + oy + bobY,
        srx,
        sry,
        pal.shardLight,
        pal.crystalMid,
        pal.shardDark,
        pal.crystalDeep,
        '#ffffff',
        pal.swirlColor,
      );
    });

    const sparkPositions: [number, number, number][] = [
      [-52, -70, 7],
      [56, -72, 6],
      [-78, -6, 6],
      [66, 22, 5],
      [16, 74, 5],
    ];
    sparkPositions.forEach(([sx, sy, baseSize], i) => {
      const tw = 0.65 + 0.45 * Math.sin(elapsed * 5 + i * 1.8);
      this.drawSparkle(ctx, cx + sx, cy + sy, baseSize * tw, pal.swirlCore);
    });

    // 10. Level Number ("12") inside the crystal (white normally, crimson RED in critical!)
    ctx.save();
    ctx.font = 'italic 900 44px "Segoe UI", Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (stage === 'critical') {
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 12;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 8;
    }
    ctx.strokeStyle = pal.lvlStroke;
    ctx.lineWidth = 7;
    ctx.strokeText(String(slime.level), cx - 1, cy + 2);
    ctx.fillStyle = pal.lvlFill;
    ctx.fillText(String(slime.level), cx - 1, cy + 2);
    ctx.restore();

    ctx.restore();
    hpTex.needsUpdate = true;
  }

  /**
   * Spawns translucent glowing green orbs and fine emerald dust radiating outward & upward
   * from a healing slime (matching the player's Moon Grass healing visual).
   */
  private spawnSlimeHealBurst(slimePos: THREE.Vector3, count = 20) {
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
      const dirX = sinPhi * Math.cos(theta);
      const dirY = u * 0.72 + 0.34;
      const dirZ = sinPhi * Math.sin(theta);

      const isSprite = i % 2 === 1;
      const speed = isSprite ? 0.42 + Math.random() * 0.85 : 0.6 + Math.random() * 1.15;
      const colorHex = HEAL_DUST_PALETTE[i % HEAL_DUST_PALETTE.length];
      const baseOpacity = isSprite ? 0.62 + Math.random() * 0.25 : 0.56 + Math.random() * 0.24;
      const baseScale = isSprite ? 0.14 + Math.random() * 0.14 : 0.024 + Math.random() * 0.032;

      let obj: THREE.Mesh | THREE.Sprite;
      let mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
      if (isSprite) {
        mat = new THREE.SpriteMaterial({
          map: this.healDustTex,
          color: colorHex,
          transparent: true,
          opacity: baseOpacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        obj = new THREE.Sprite(mat);
      } else {
        mat = new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: baseOpacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        obj = new THREE.Mesh(this.sharedHealOrbGeo, mat);
      }

      obj.position.set(
        slimePos.x + dirX * 0.32,
        slimePos.y + 0.36 + dirY * 0.16,
        slimePos.z + dirZ * 0.32,
      );
      obj.scale.setScalar(baseScale * 0.5);
      obj.renderOrder = 14;
      obj.xb = { pointerEvents: 'none' };
      this.group.add(obj);

      this.healParticles.push({
        obj,
        mat,
        vel: new THREE.Vector3(dirX * speed, dirY * speed, dirZ * speed),
        age: 0,
        maxAge: 0.95 + Math.random() * 0.55,
        baseScale,
        baseOpacity,
        flutterPhase: Math.random() * Math.PI * 2,
        isSprite,
      });
    }
  }

  /**
   * Emits 2 gentle luminous translucent green dust motes drifting up around the slime while regenerating.
   */
  private spawnSlimeHealDustMote(slimePos: THREE.Vector3) {
    for (let k = 0; k < 2; k++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 0.22 + Math.random() * 0.45;
      const isSprite = k === 0;
      const colorHex = HEAL_DUST_PALETTE[Math.floor(Math.random() * HEAL_DUST_PALETTE.length)];
      const baseOpacity = isSprite ? 0.52 + Math.random() * 0.22 : 0.48 + Math.random() * 0.22;
      const baseScale = isSprite ? 0.11 + Math.random() * 0.12 : 0.018 + Math.random() * 0.022;

      let obj: THREE.Mesh | THREE.Sprite;
      let mat: THREE.MeshBasicMaterial | THREE.SpriteMaterial;
      if (isSprite) {
        mat = new THREE.SpriteMaterial({
          map: this.healDustTex,
          color: colorHex,
          transparent: true,
          opacity: baseOpacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        obj = new THREE.Sprite(mat);
      } else {
        mat = new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: baseOpacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        obj = new THREE.Mesh(this.sharedHealOrbGeo, mat);
      }

      obj.position.set(
        slimePos.x + Math.cos(ang) * r,
        slimePos.y + 0.16 + Math.random() * 0.46,
        slimePos.z + Math.sin(ang) * r,
      );
      obj.scale.setScalar(baseScale * 0.65);
      obj.renderOrder = 14;
      obj.xb = { pointerEvents: 'none' };
      this.group.add(obj);

      this.healParticles.push({
        obj,
        mat,
        vel: new THREE.Vector3(
          Math.cos(ang) * (0.14 + Math.random() * 0.24),
          0.42 + Math.random() * 0.48,
          Math.sin(ang) * (0.14 + Math.random() * 0.24),
        ),
        age: 0,
        maxAge: 0.85 + Math.random() * 0.45,
        baseScale,
        baseOpacity,
        flutterPhase: Math.random() * Math.PI * 2,
        isSprite,
      });
    }
  }

  /**
   * Applies damage and true physics knockback computed from `impactForceKg / slime.massKg`.
   * Example: 50 kg slime hit with 50 kg -> 1.0x push (~1.1m); 100 kg -> 2x push; 250 kg Shield Bash -> 5x flight!
   */
  public applyDamage(
    slime: SlimeInstance,
    amount: number,
    hitDirection: THREE.Vector3,
    impactForceKg = 45,
  ): number {
    if (!slime.alive) return 0;
    const prevHp = slime.hp;
    slime.hp = Math.max(0, slime.hp - amount);
    const actualDamage = Math.max(0, prevHp - slime.hp);
    slime.hitFlash = 0.25;

    const massRatio = impactForceKg / Math.max(10, slime.massKg);
    slime.squash = THREE.MathUtils.clamp(0.78 - massRatio * 0.08, 0.38, 0.72);

    if (hitDirection.lengthSq() > 0.0001) {
      const horizDir = hitDirection.clone().setY(0).normalize();
      const horizSpeed = THREE.MathUtils.clamp(massRatio * 5.2, 0.8, 22.0);
      slime.velocity.x += horizDir.x * horizSpeed;
      slime.velocity.z += horizDir.z * horizSpeed;
      if (massRatio >= 1.35) {
        slime.velocity.y = Math.max(slime.velocity.y, THREE.MathUtils.clamp(massRatio * 1.15, 1.5, 5.8));
      }
    }
    sfx.playSlimeHit();

    this.spawnFloatingPopup(
      slime.group.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
      `-${amount}`,
      '#fde047',
    );

    if (actualDamage > 0 && !slime.isAlly) {
      this.onSlimeDamaged?.(slime, actualDamage);

      // Combat reaction escalation on hit:
      // - Fleeing slime switches into last-stand counterattack ('rush')
      // - Seeking-ally slime OR its sought ally immediately escalate together into 'rush'
      // - Calm slime hit from afar enters 'rush' (and rallies any nearby seeker)
      const wasFleeing = slime.behavior.reaction === 'flee';
      const participants = this.getBehaviorParticipants();
      const targetPart = participants.find((p) => p.id === slime.id);
      if (targetPart) {
        const escalated = escalateAllyGroupToRush(targetPart, participants);
        if (wasFleeing || escalated.length > 0) {
          sfx.playMobAlertRush();
        }
      }
    }

    if (slime.hp <= 0) {
      const killPos = slime.group.position.clone();
      slime.alive = false;
      slime.respawnTimer = 6.0;
      slime.airY = 0;
      slime.healBuffs.length = 0;
      slime.healMistAccum = 0;
      slime.targetPlantId = null;
      slime.velocity.set(0, 0, 0);
      resetMobEncounter(slime.behavior);
      slime.group.visible = false;
      sfx.playSlimePop();
      if (!slime.isAlly) {
        this.onSlimeKilled?.(killPos, slime.level);
      }
    }
    return actualDamage;
  }

  public healSlimeWithMoonGrass(slime: SlimeInstance): boolean {
    if (!slime.alive) return false;
    slime.healBuffs.push({
      elapsedSinceTick: 2.95, // immediate +5 HP pulse + 3 more ticks over 12s
      ticksRemaining: 4,
      healPerTick: 5,
    });
    this.spawnSlimeHealBurst(slime.group.position, 24);
    sfx.playChime(783.99);
    return true;
  }

  public spawnAlliedSlime(spawnPos: THREE.Vector3): SlimeInstance {
    // Limit to 2 active allied slimes at once (replace oldest if exceeding)
    if (this.alliedSlimes.length >= 2) {
      const oldest = this.alliedSlimes.shift()!;
      this.group.remove(oldest.group);
      oldest.hpTex.dispose();
      (oldest.hpBarSprite.material as THREE.Material).dispose();
      (oldest.outerDome.material as THREE.Material).dispose();
    }

    const idx = this.allySeq++;
    const g = new THREE.Group();
    g.position.set(spawnPos.x, 0, spawnPos.z);

    const allyOuterMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x7e22ce,
      emissiveIntensity: 0.72,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const allyInnerMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0xd084ff,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.15,
    });

    const domeGeo = new THREE.SphereGeometry(0.56, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const outerDome = new THREE.Mesh(domeGeo, allyOuterMat);
    outerDome.scale.set(1.14, 0.94, 1.14);
    outerDome.position.y = 0.05;
    outerDome.renderOrder = 2;

    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.09, 18), allyOuterMat);
    skirt.position.y = 0.05;

    const innerNucleus = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), allyInnerMat);
    innerNucleus.position.y = 0.34;

    const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xe9d5ff, transparent: true, opacity: 0.85 });
    const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), bubbleMat);
    b1.position.set(-0.2, 0.44, 0.32);

    const hpCanvas = document.createElement('canvas');
    hpCanvas.width = 768;
    hpCanvas.height = 240;
    const hpCtx = hpCanvas.getContext('2d')!;
    const hpTex = new THREE.CanvasTexture(hpCanvas);
    hpTex.colorSpace = THREE.SRGBColorSpace;
    const hpBarSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: hpTex, transparent: true, depthWrite: false }),
    );
    hpBarSprite.position.set(0, 1.38, 0);
    hpBarSprite.scale.set(1.95, 0.61, 1);
    hpBarSprite.xb = { pointerEvents: 'none' };

    g.add(innerNucleus, outerDome, skirt, b1, hpBarSprite);
    this.group.add(g);

    const ally: SlimeInstance = {
      id: idx,
      group: g,
      outerDome,
      innerNucleus,
      hpBarSprite,
      hpCanvas,
      hpCtx,
      hpTex,
      hp: 260,
      displayHp: 260,
      maxHp: 260,
      level: 3,
      massKg: 50,
      airY: 0,
      attackCooldown: 0.4,
      alive: true,
      respawnTimer: 0,
      homePos: spawnPos.clone(),
      wanderTarget: spawnPos.clone(),
      wanderTimer: 5,
      hungerTimer: 999,
      targetPlantId: null,
      biteCooldown: 0.5,
      healBuffs: [],
      healMistAccum: 0,
      hopPhase: Math.random() * Math.PI * 2,
      hitFlash: 0,
      velocity: new THREE.Vector3(),
      squash: 1,
      behavior: createMobBehaviorState('slime'),
      isAlly: true,
      allyLifeTimer: 60.0,
    };
    this.drawHealthBar(ally, 0);
    this.alliedSlimes.push(ally);
    this.spawnSlimeHealBurst(spawnPos, 26);
    return ally;
  }

  private spawnFloatingPopup(pos: THREE.Vector3, text: string, color = '#fde047') {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 8;
    ctx.font = 'bold 54px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText(text, 128, 48);
    ctx.fillText(text, 128, 48);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sprite.position.copy(pos);
    sprite.scale.set(0.9, 0.34, 1);
    this.group.add(sprite);
    this.popups.push({ sprite, life: 0.9, maxLife: 0.9 });
  }

  private findNearestActivePlant(
    slimePos: THREE.Vector3,
    moonGrass: MoonGrassManager,
  ): MoonGrassPlant | null {
    let best: MoonGrassPlant | null = null;
    let bestDist = Infinity;
    for (const p of moonGrass.plants) {
      if (!p.active) continue;
      const d = Math.hypot(p.pos.x - slimePos.x, p.pos.z - slimePos.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  public update(
    elapsed: number,
    dt: number,
    playerPos: THREE.Vector3,
    moonGrass?: MoonGrassManager,
    onAttackPlayer?: (
      damage: number,
      slimePos: THREE.Vector3,
      slimeMassKg: number,
      slimeLevel: number,
    ) => void,
  ) {
    for (const s of this.slimes) {
      if (!s.alive) {
        s.respawnTimer -= dt;
        if (s.respawnTimer <= 0) {
          s.alive = true;
          s.hp = s.maxHp;
          s.displayHp = s.maxHp;
          s.airY = 0;
          s.attackCooldown = 0.8;
          s.healBuffs.length = 0;
          s.healMistAccum = 0;
          s.targetPlantId = null;
          s.hungerTimer = 12 + Math.random() * 22;
          s.wanderTarget.copy(
            moonGrass ? moonGrass.pickRandomWanderSpot(s.homePos) : this.pickFallbackWanderSpot(),
          );
          s.wanderTimer = 9 + Math.random() * 6;
          s.biteCooldown = 0.35 + Math.random() * 0.45;
          s.velocity.set(0, 0, 0);
          resetMobEncounter(s.behavior);
          s.group.position.copy(s.homePos);
          s.group.visible = true;
          this.drawHealthBar(s, elapsed);
        }
        continue;
      }

      const distToPlayer = Math.hypot(playerPos.x - s.group.position.x, playerPos.z - s.group.position.z);

      // 1. Tick exact Moon Grass healing buffs (+5 HP every 3s for 12s, stackable)
      if (s.healBuffs.length > 0) {
        let tickedCount = 0;
        let healedAmount = 0;
        for (let bIdx = s.healBuffs.length - 1; bIdx >= 0; bIdx--) {
          const buff = s.healBuffs[bIdx];
          buff.elapsedSinceTick += dt;
          while (buff.elapsedSinceTick >= 3.0 && buff.ticksRemaining > 0) {
            buff.elapsedSinceTick -= 3.0;
            buff.ticksRemaining -= 1;
            tickedCount += 1;
            const prevHp = s.hp;
            s.hp = Math.min(s.maxHp, s.hp + buff.healPerTick);
            healedAmount += Math.round(s.hp - prevHp);
          }
          if (buff.ticksRemaining <= 0) {
            s.healBuffs.splice(bIdx, 1);
          }
        }

        if (tickedCount > 0) {
          const orbCount = Math.min(36, 18 + (tickedCount - 1) * 8);
          this.spawnSlimeHealBurst(s.group.position, orbCount);
          if (healedAmount > 0) {
            this.spawnFloatingPopup(
              new THREE.Vector3(s.group.position.x, s.group.position.y + 1.15, s.group.position.z),
              `+${healedAmount}`,
              '#4ade80',
            );
          }
          if (distToPlayer < 22) {
            sfx.playChime(783.99);
          }
        }

        if (s.healBuffs.length > 0) {
          s.healMistAccum += dt;
          if (s.healMistAccum >= 0.11) {
            s.healMistAccum = 0;
            this.spawnSlimeHealDustMote(s.group.position);
          }
        } else {
          s.healMistAccum = 0;
        }
      }

      // Smooth HP interpolation + animated crystal bar redraw when nearby
      s.displayHp = THREE.MathUtils.lerp(s.displayHp, s.hp, Math.min(1, dt * 8));
      if (distToPlayer < 45) {
        this.drawHealthBar(s, elapsed);
      }

      // 2. Internal hunger cycle: counts down from 60s after eating; <=0 means hungry
      if (s.hungerTimer > 0) {
        s.hungerTimer = Math.max(0, s.hungerTimer - dt);
      }

      // 3. Per-encounter randomized danger awareness & reaction rolling (Herbivore rules)
      const speciesSpec = MOB_SPECIES_BEHAVIOR[s.behavior.species];
      const participants = this.getBehaviorParticipants();
      const selfPart = participants.find((p) => p.id === s.id)!;

      if (distToPlayer < speciesSpec.senseRadius) {
        s.behavior.dangerMemoryTimer = 2.6;
        if (s.behavior.reaction === null) {
          const nearestAlly = findNearestSameSpeciesAlly(selfPart, participants, 36.0);
          const rolled = rollMobEncounterReaction(s.behavior, nearestAlly !== null);
          if (rolled === 'seek_ally' && nearestAlly) {
            s.behavior.allyTargetId = nearestAlly.id;
          }
          if (distToPlayer < 22) {
            if (rolled === 'rush') sfx.playMobAlertRush();
            else if (rolled === 'seek_ally') sfx.playMobSeekAlly();
            else if (rolled === 'flee') sfx.playMobFlee();
          }
        }
      } else if (s.behavior.reaction !== null) {
        const decayRate = distToPlayer > speciesSpec.escapeResetRadius ? 1.0 : 0.45;
        s.behavior.dangerMemoryTimer -= dt * decayRate;
        if (s.behavior.dangerMemoryTimer <= 0 || distToPlayer > speciesSpec.escapeResetRadius + 4.5) {
          // Player escaped without fighting -> return to calm routine & re-roll freshly next encounter
          resetMobEncounter(s.behavior);
        }
      }

      // 4. Choose active target, speed, and hop cadence based on current encounter reaction or calm routine
      let targetPlant: MoonGrassPlant | null = null;
      let targetPos = s.wanderTarget;
      let moveSpeed = 0.95;
      let stopDistance = 1.25;
      let hopRate = 3.2;
      let lookTargetPos: THREE.Vector3 | null = null;

      if (s.behavior.reaction === 'rush') {
        targetPos = playerPos;
        moveSpeed = 1.65;
        stopDistance = 1.5;
        hopRate = 3.85;
      } else if (s.behavior.reaction === 'seek_ally') {
        let ally =
          s.behavior.allyTargetId !== null
            ? this.slimes.find((o) => o.alive && o.id === s.behavior.allyTargetId) ?? null
            : null;
        if (!ally) {
          const replacement = findNearestSameSpeciesAlly(selfPart, participants, 36.0);
          if (replacement) {
            s.behavior.allyTargetId = replacement.id;
            ally = this.slimes.find((o) => o.id === replacement.id) ?? null;
          } else {
            s.behavior.reaction = Math.random() < 0.5 ? 'rush' : 'flee';
          }
        }

        if (s.behavior.reaction === 'seek_ally' && ally) {
          const distToAlly = Math.hypot(
            ally.group.position.x - s.group.position.x,
            ally.group.position.z - s.group.position.z,
          );
          // If the sought ally is actively rushing/fighting nearby, join the fight together
          if (ally.behavior.reaction === 'rush' && distToAlly < 4.5) {
            escalateAllyGroupToRush(selfPart, participants);
            targetPos = playerPos;
            moveSpeed = 1.65;
            stopDistance = 1.5;
            hopRate = 3.85;
          } else if (distToAlly > 2.25) {
            targetPos = ally.group.position;
            moveSpeed = 1.75;
            stopDistance = 1.85;
            hopRate = 3.7;
          } else {
            // Huddled beside ally, watching the player without attacking unless provoked
            targetPos = ally.group.position;
            moveSpeed = 0.65;
            stopDistance = 1.85;
            hopRate = 3.1;
            lookTargetPos = playerPos;
          }
        }
      } else if (s.behavior.reaction === 'flee') {
        s.behavior.fleeJitterTimer -= dt;
        if (s.behavior.fleeJitterTimer <= 0) {
          s.behavior.fleeJitterAngle = (Math.random() - 0.5) * 0.88;
          s.behavior.fleeJitterTimer = 1.0 + Math.random() * 1.1;
        }
        computeFleeEscapeDirection(
          s.group.position.x,
          s.group.position.z,
          playerPos.x,
          playerPos.z,
          s.behavior.fleeJitterAngle,
          (x, z) => this.isInsideRoom6Poly(x, z),
          this._fleeDir,
        );
        this._fleeTarget.set(
          s.group.position.x + this._fleeDir.x * 5.0,
          0,
          s.group.position.z + this._fleeDir.y * 5.0,
        );
        targetPos = this._fleeTarget;
        moveSpeed = 1.88;
        stopDistance = 0.25;
        hopRate = 4.35;
      }

      if (s.behavior.reaction === null) {
        if (shouldForagePlants(s.behavior) && s.hungerTimer <= 0 && moonGrass) {
          if (s.targetPlantId !== null) {
            const existing = moonGrass.plants.find((p) => p.id === s.targetPlantId && p.active);
            targetPlant = existing ?? null;
          }
          if (!targetPlant) {
            targetPlant = this.findNearestActivePlant(s.group.position, moonGrass);
            s.targetPlantId = targetPlant ? targetPlant.id : null;
          }
          if (targetPlant) {
            targetPos = targetPlant.pos;
            moveSpeed = 1.28;
            stopDistance = 1.05;
          } else {
            // All plants currently dissolving/respawning -> roam until one regrows
            s.wanderTimer -= dt;
            const dw = Math.hypot(
              s.wanderTarget.x - s.group.position.x,
              s.wanderTarget.z - s.group.position.z,
            );
            if (dw < 1.85 || s.wanderTimer <= 0) {
              s.wanderTarget.copy(moonGrass.pickRandomWanderSpot(s.group.position));
              s.wanderTimer = 8 + Math.random() * 6;
            }
          }
        } else {
          // Satiated (or non-herbivore): travel randomly around Room 6
          s.targetPlantId = null;
          s.wanderTimer -= dt;
          const dw = Math.hypot(
            s.wanderTarget.x - s.group.position.x,
            s.wanderTarget.z - s.group.position.z,
          );
          if (dw < 1.85 || s.wanderTimer <= 0) {
            s.wanderTarget.copy(
              moonGrass ? moonGrass.pickRandomWanderSpot(s.group.position) : this.pickFallbackWanderSpot(),
            );
            s.wanderTimer = 9 + Math.random() * 7;
          }
        }
      }

      const dx = targetPos.x - s.group.position.x;
      const dz = targetPos.z - s.group.position.z;
      const d = Math.hypot(dx, dz);

      const hopWave = Math.sin(elapsed * hopRate + s.hopPhase);
      const hopHeight = Math.max(0, hopWave) * 0.35;

      if (s.airY <= 0.05 && d > stopDistance && hopWave > 0.1) {
        s.group.position.x += (dx / d) * moveSpeed * dt;
        s.group.position.z += (dz / d) * moveSpeed * dt;
      }

      // Smoothly turn body toward gaze/movement direction
      const faceDx = lookTargetPos ? lookTargetPos.x - s.group.position.x : dx;
      const faceDz = lookTargetPos ? lookTargetPos.z - s.group.position.z : dz;
      if (faceDx * faceDx + faceDz * faceDz > 0.01) {
        const desiredYaw = Math.atan2(faceDx, faceDz);
        let diff = desiredYaw - s.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        s.group.rotation.y += diff * Math.min(1, dt * 6.5);
      }

      // 5. Combat strikes (only when actively aggressive 'rush') vs Moon Grass eating (only when calm herbivore)
      if (s.behavior.reaction === 'rush' && distToPlayer < 2.3 && s.airY <= 0.35) {
        s.attackCooldown -= dt;
        if (s.attackCooldown <= 0) {
          s.attackCooldown = 1.5;
          const dmg = 22 + Math.floor(Math.random() * 11); // 22..32
          s.squash = 1.38;
          if (d > 0.05) {
            s.velocity.x += (dx / d) * 1.9;
            s.velocity.z += (dz / d) * 1.9;
          }
          onAttackPlayer?.(dmg, s.group.position, s.massKg, s.level);
        }
      } else {
        s.attackCooldown = Math.max(0.35, s.attackCooldown - dt);
      }

      if (
        s.behavior.reaction === null &&
        shouldForagePlants(s.behavior) &&
        distToPlayer >= speciesSpec.senseRadius &&
        s.hungerTimer <= 0 &&
        targetPlant &&
        targetPlant.active &&
        moonGrass
      ) {
        if (d <= 1.48 && s.airY <= 0.25) {
          s.biteCooldown -= dt;
          if (s.biteCooldown <= 0) {
            // Varied strike cadence per slime/hit so competing slimes deal different hit counts
            s.biteCooldown = 0.85 + Math.random() * 0.55;
            s.squash = 1.36;
            if (d > 0.05) {
              s.velocity.x += (dx / d) * 1.15;
              s.velocity.z += (dz / d) * 1.15;
            }
            if (distToPlayer < 20) {
              sfx.playSlimeHit();
            }

            const biteRes = moonGrass.applySlimeBite(targetPlant, s.id);
            if (biteRes.consumed && biteRes.winnerSlimeId !== null) {
              const winner = this.slimes.find((w) => w.id === biteRes.winnerSlimeId);
              if (winner) {
                winner.hungerTimer = SATIETY_DURATION_SEC;
                winner.targetPlantId = null;
                winner.wanderTarget.copy(moonGrass.pickRandomWanderSpot(winner.group.position));
                winner.wanderTimer = 9 + Math.random() * 6;
                // Apply identical Moon Grass healing effect (+5 HP every 3s for 12s) + green dust burst
                winner.healBuffs.push({
                  elapsedSinceTick: 0,
                  ticksRemaining: 4,
                  healPerTick: 5,
                });
                this.spawnSlimeHealBurst(winner.group.position, 22);
                if (distToPlayer < 22) {
                  sfx.playChime(587.33);
                }
              }
              // Any losing slimes targeting that same plant remain hungry and find another plant immediately
              for (const other of this.slimes) {
                if (other.id !== biteRes.winnerSlimeId && other.targetPlantId === targetPlant.id) {
                  other.targetPlantId = null;
                }
              }
            }
          }
        } else {
          s.biteCooldown = Math.max(0.15, s.biteCooldown - dt);
        }
      }

      // Soft separation between nearby slimes so competing slimes nibble side-by-side cleanly
      for (const other of this.slimes) {
        if (other.id === s.id || !other.alive) continue;
        const sx = s.group.position.x - other.group.position.x;
        const sz = s.group.position.z - other.group.position.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.001 && sd < 1.32) {
          const push = (1.32 - sd) * 2.1 * dt;
          s.group.position.x += (sx / sd) * push;
          s.group.position.z += (sz / sd) * push;
        }
      }

      // Knockback flight physics (horizontal + vertical parabolic arc) & Room 6 polygon wall bounce
      if (s.airY > 0 || s.velocity.y > 0) {
        s.airY += s.velocity.y * dt;
        s.velocity.y -= 13.5 * dt;
        if (s.airY <= 0) {
          s.airY = 0;
          if (s.velocity.y < -2.2) {
            s.velocity.y = -s.velocity.y * 0.25;
            s.squash = 0.58;
            sfx.playSlimeHit();
          } else {
            s.velocity.y = 0;
          }
        }
      }

      s.group.position.x += s.velocity.x * dt;
      s.group.position.z += s.velocity.z * dt;
      s.group.position.y = hopHeight + s.airY;

      const dragRate = s.airY > 0.05 ? 1.45 : 4.2;
      const damp = Math.max(0, 1 - dt * dragRate);
      s.velocity.x *= damp;
      s.velocity.z *= damp;

      this.clampSlimeInsideRoom6(s, 0.92);

      // Squash & stretch + inner nucleus wobble (faster nervous quiver when fleeing)
      const wobbleRate = s.behavior.reaction === 'flee' ? 11.5 : 6.4;
      s.squash = THREE.MathUtils.lerp(s.squash, 1 + Math.sin(elapsed * wobbleRate + s.hopPhase) * 0.08, Math.min(1, dt * 10));
      const invSq = 1 / Math.sqrt(Math.max(0.4, s.squash));
      s.outerDome.scale.set(1.18 * invSq, 0.968 * s.squash, 1.18 * invSq);
      s.innerNucleus.position.y = 0.36 + Math.sin(elapsed * 4.5 + s.hopPhase) * 0.06;

      // Hit flash feedback vs healing tint vs encounter behavior emissive mood
      const mat = s.outerDome.material as THREE.MeshPhysicalMaterial;
      const nucMat = s.innerNucleus.material as THREE.MeshStandardMaterial;
      if (s.hitFlash > 0) {
        s.hitFlash = Math.max(0, s.hitFlash - dt);
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 1.6;
        nucMat.emissive.setHex(0xffffff);
        nucMat.emissiveIntensity = 1.2;
      } else if (s.healBuffs.length > 0) {
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 0.72 + Math.sin(elapsed * 5.0 + s.hopPhase) * 0.25;
        nucMat.emissive.setHex(0x16a34a);
        nucMat.emissiveIntensity = 0.65;
      } else if (s.behavior.reaction === 'rush') {
        mat.emissive.setHex(0x7f1d1d);
        mat.emissiveIntensity = 0.56 + Math.sin(elapsed * 7.0 + s.hopPhase) * 0.14;
        nucMat.emissive.setHex(0xdc2626);
        nucMat.emissiveIntensity = 0.85;
      } else if (s.behavior.reaction === 'seek_ally') {
        mat.emissive.setHex(0x0e7490);
        mat.emissiveIntensity = 0.52;
        nucMat.emissive.setHex(0x06b6d4);
        nucMat.emissiveIntensity = 0.65;
      } else if (s.behavior.reaction === 'flee') {
        mat.emissive.setHex(0x854d0e);
        mat.emissiveIntensity = 0.58 + Math.sin(elapsed * 10.0 + s.hopPhase) * 0.16;
        nucMat.emissive.setHex(0xeab308);
        nucMat.emissiveIntensity = 0.72;
      } else {
        mat.emissive.setHex(0x226b06);
        mat.emissiveIntensity = 0.45;
        nucMat.emissive.setHex(0x1c7c11);
        nucMat.emissiveIntensity = 0.4;
      }
    }

    // Update Allied Summoned Slimes (follow player, hunt hostile Room 6 slimes)
    for (let i = this.alliedSlimes.length - 1; i >= 0; i--) {
      const ally = this.alliedSlimes[i];
      ally.allyLifeTimer = (ally.allyLifeTimer ?? 60) - dt;
      if (!ally.alive || (ally.allyLifeTimer ?? 0) <= 0) {
        this.group.remove(ally.group);
        ally.hpTex.dispose();
        (ally.hpBarSprite.material as THREE.Material).dispose();
        (ally.outerDome.material as THREE.Material).dispose();
        this.alliedSlimes.splice(i, 1);
        continue;
      }

      // Find nearest alive hostile slime within 24m
      let nearestEnemy: SlimeInstance | null = null;
      let nearestEnemyDist = 24.0;
      for (const foe of this.slimes) {
        if (!foe.alive) continue;
        const fd = Math.hypot(
          foe.group.position.x - ally.group.position.x,
          foe.group.position.z - ally.group.position.z,
        );
        if (fd < nearestEnemyDist) {
          nearestEnemyDist = fd;
          nearestEnemy = foe;
        }
      }

      const targetPos = nearestEnemy ? nearestEnemy.group.position : playerPos;
      const dx = targetPos.x - ally.group.position.x;
      const dz = targetPos.z - ally.group.position.z;
      const d = Math.hypot(dx, dz);
      const stopDist = nearestEnemy ? 1.35 : 2.6;
      const speed = nearestEnemy ? 2.45 : 2.15;

      const hopWave = Math.sin(elapsed * 3.8 + ally.hopPhase);
      const hopHeight = Math.max(0, hopWave) * 0.34;
      if (d > stopDist && hopWave > 0.05) {
        ally.group.position.x += (dx / d) * speed * dt;
        ally.group.position.z += (dz / d) * speed * dt;
      }

      if (nearestEnemy && d < 1.95) {
        ally.attackCooldown -= dt;
        if (ally.attackCooldown <= 0) {
          ally.attackCooldown = 1.2;
          ally.squash = 1.38;
          const hitDir = new THREE.Vector3(dx, 0, dz).normalize();
          this.applyDamage(nearestEnemy, 28 + Math.floor(Math.random() * 10), hitDir, 65);
        }
      } else {
        ally.attackCooldown = Math.max(0.25, ally.attackCooldown - dt);
      }

      ally.displayHp = THREE.MathUtils.lerp(ally.displayHp, ally.hp, Math.min(1, dt * 8));
      this.drawHealthBar(ally, elapsed);

      ally.group.position.x += ally.velocity.x * dt;
      ally.group.position.z += ally.velocity.z * dt;
      ally.group.position.y = hopHeight;
      ally.velocity.multiplyScalar(Math.max(0, 1 - dt * 4.5));

      ally.squash = THREE.MathUtils.lerp(ally.squash, 1 + Math.sin(elapsed * 6.4 + ally.hopPhase) * 0.08, Math.min(1, dt * 10));
      const invSq = 1 / Math.sqrt(Math.max(0.4, ally.squash));
      ally.outerDome.scale.set(1.14 * invSq, 0.94 * ally.squash, 1.14 * invSq);
      ally.innerNucleus.position.y = 0.34 + Math.sin(elapsed * 4.5 + ally.hopPhase) * 0.06;
    }

    // Update luminous green healing dust & translucent orb particles
    const healDrag = Math.exp(-1.75 * dt);
    for (let i = this.healParticles.length - 1; i >= 0; i--) {
      const p = this.healParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.group.remove(p.obj);
        p.mat.dispose();
        this.healParticles.splice(i, 1);
        continue;
      }

      const lifeT = p.age / p.maxAge;
      const flutter = p.age * 5.0 + p.flutterPhase;
      p.vel.x = p.vel.x * healDrag + Math.cos(flutter) * 0.16 * dt;
      p.vel.y = p.vel.y * healDrag + 0.26 * dt;
      p.vel.z = p.vel.z * healDrag + Math.sin(flutter) * 0.16 * dt;
      p.obj.position.addScaledVector(p.vel, dt);

      const grow = lifeT < 0.18 ? 0.5 + (lifeT / 0.18) * 0.65 : 1.15 - lifeT * 0.45;
      p.obj.scale.setScalar(p.baseScale * grow);
      p.mat.opacity = p.baseOpacity * Math.pow(Math.max(0, 1 - lifeT), 1.35);
    }

    // Floating damage / healing popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life -= dt;
      p.sprite.position.y += dt * 1.1;
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, p.life / p.maxLife);
      if (p.life <= 0) {
        this.group.remove(p.sprite);
        (p.sprite.material as THREE.SpriteMaterial).map?.dispose();
        p.sprite.material.dispose();
        this.popups.splice(i, 1);
      }
    }
  }

  public dispose() {
    for (const p of this.healParticles) {
      this.group.remove(p.obj);
      p.mat.dispose();
    }
    this.healParticles.length = 0;

    for (const p of this.popups) {
      this.group.remove(p.sprite);
      (p.sprite.material as THREE.SpriteMaterial).map?.dispose();
      p.sprite.material.dispose();
    }
    this.popups.length = 0;

    for (const s of [...this.slimes, ...this.alliedSlimes]) {
      s.hpTex.dispose();
      (s.hpBarSprite.material as THREE.Material).dispose();
      (s.outerDome.material as THREE.Material).dispose();
      (s.innerNucleus.material as THREE.Material).dispose();
      s.group.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
        }
      });
    }
    this.alliedSlimes.length = 0;

    this.outerMat.dispose();
    this.innerMat.dispose();
    this.sharedHealOrbGeo.dispose();
    this.healDustTex.dispose();
  }
}
