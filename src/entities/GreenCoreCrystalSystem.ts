import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { DungeonComplex, ROOM_CENTERS } from '../world/DungeonLayout';
import { CoreMatrixPanel } from '../ui/CoreMatrixPanel';
import { BestiaryCodexPanel } from '../ui/BestiaryCodexPanel';
import { CrystalState, VRHandPoseInput } from './SoulCrystalSystem';
import type { PlayerRpgSystem } from '../inventory/PlayerRpgSystem';

export type ChamberRitualState = 'idle' | 'active' | 'shattering' | 'completed';

export interface GreenCoreCrystalOptions {
  dungeon: DungeonComplex;
  rpg?: PlayerRpgSystem;
  onRitualStarted?: () => void;
  onRitualCompleted?: () => void;
  onClaimed?: () => void;
  onSummoned?: () => void;
}

interface GlassShard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
}

interface SmokeParticleMeta {
  angle: number;
  radius: number;
  baseY: number;
  riseSpeed: number;
  swirlSpeed: number;
  phase: number;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();

const CHAMBER_RADIUS = 4.02;
const CHAMBER_HEIGHT = 4.6;
const WALL_RISE_DURATION = 0.85;
const RITUAL_DURATION = 10.0;
const SMOKE_PULL_START = 8.2;
const SHARD_LIFETIME = 1.65;

export class GreenCoreCrystalSystem {
  public readonly group = new THREE.Group();

  private dungeon: DungeonComplex;
  private onRitualStarted?: () => void;
  private onRitualCompleted?: () => void;
  private onClaimed?: () => void;
  private onSummoned?: () => void;

  public owned = false;
  public state: CrystalState = 'hidden';
  public ritualState: ChamberRitualState = 'idle';
  private ritualTimer = 0;
  private shatterTimer = 0;

  // Room 5 Glass Chamber + Violet Smoke + Shards
  private chamberGroup = new THREE.Group();
  private wallLiftGroup = new THREE.Group();
  private wallGlassMat!: THREE.MeshStandardMaterial;
  private wallRimMat!: THREE.MeshStandardMaterial;
  private chamberLight!: THREE.PointLight;
  private shardsGroup = new THREE.Group();
  private shards: GlassShard[] = [];
  private shardMat!: THREE.MeshStandardMaterial;

  private smokePoints!: THREE.Points;
  private smokeTex!: THREE.CanvasTexture;
  private smokeMat!: THREE.PointsMaterial;
  private smokePositions!: Float32Array;
  private smokeMeta: SmokeParticleMeta[] = [];

  private sparklePoints!: THREE.Points;
  private sparkleTex!: THREE.CanvasTexture;
  private sparkleMat!: THREE.PointsMaterial;
  private sparklePositions!: Float32Array;
  private sparkleMeta: SmokeParticleMeta[] = [];

  // Green Crystal 3D visuals (matches Golden Crystal silhouette, emerald palette)
  private crystalRoot = new THREE.Group();
  private crystalCoreMesh!: THREE.Mesh;
  private crystalInnerMesh!: THREE.Mesh;
  private crystalRingMesh!: THREE.Mesh;
  private crystalLight!: THREE.PointLight;
  private auraPoints!: THREE.Points;
  private auraTexture!: THREE.CanvasTexture;
  private auraPositions!: Float32Array;
  private auraBaseOffsets: { angle: number; radius: number; y: number; speed: number }[] = [];

  // Left-hand 2s palm-up charging ring & 5s palm-down fist dismiss ring
  private chargeRingGroup = new THREE.Group();
  private chargeRingFill!: THREE.Mesh;
  private chargeRingTrack!: THREE.Mesh;
  private chargeTrackMat!: THREE.MeshBasicMaterial;
  private chargeFillMat!: THREE.MeshBasicMaterial;
  private chargeTimer = 0;
  private summonSide: 'left' | 'browser' = 'left';
  private summonGraceTimer = 0;
  private summonDismissTimer = 0;
  private awayFromPanelTimer = 0;
  private touchCooldown = 0;
  private playerName = '';
  private issuedToPlayers = new Set<string>();

  // Pop-out & absorption kinematics
  private crystalPos = new THREE.Vector3();
  private crystalVel = new THREE.Vector3();
  private absorbElapsed = 0;
  private absorbStartPos = new THREE.Vector3();
  private hasBounced = false;

  // Right-side Floating 5-Core Matrix Panel + Left Codex Window ("Кодекс животных и мобов")
  public corePanel: CoreMatrixPanel;
  public codexPanel: BestiaryCodexPanel;

  constructor(opts: GreenCoreCrystalOptions) {
    this.dungeon = opts.dungeon;
    this.onRitualStarted = opts.onRitualStarted;
    this.onRitualCompleted = opts.onRitualCompleted;
    this.onClaimed = opts.onClaimed;
    this.onSummoned = opts.onSummoned;
    this.group.name = 'GreenCoreCrystalSystem';

    this.buildChamberVisuals();
    this.buildCrystalMesh();
    this.buildChargeRing();
    this.corePanel = new CoreMatrixPanel(() => this.closeCorePanel());
    this.codexPanel = new BestiaryCodexPanel(() => this.closeCorePanel());
    if (opts.rpg) {
      this.codexPanel.setRpgSystem(opts.rpg);
    }
    this.group.add(this.corePanel.group, this.codexPanel.group);
    this.refreshLocalization();
  }

  public setRpgSystem(rpg: PlayerRpgSystem) {
    this.codexPanel.setRpgSystem(rpg);
  }

  private buildChamberVisuals() {
    const cx = ROOM_CENTERS.room5.x;
    const cz = ROOM_CENTERS.room5.z;
    this.chamberGroup.position.set(cx, 0, cz);
    this.chamberGroup.xb = { pointerEvents: 'none' };

    // Anchor wallLiftGroup at platform top edge (y = 0.08m) so scale.y smoothly extrudes walls up from floor
    this.wallLiftGroup.position.y = DungeonComplex.ROOM5_PLATFORM_HEIGHT - 0.02;
    this.wallLiftGroup.visible = false;

    this.wallGlassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.72,
      roughness: 0.08,
      metalness: 0.25,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.wallRimMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.45,
      roughness: 0.18,
      metalness: 0.6,
      transparent: true,
      opacity: 0.85,
    });

    const panelCount = 24;
    const panelWidth = 2 * CHAMBER_RADIUS * Math.sin(Math.PI / panelCount) + 0.025;
    const panelGeo = new THREE.BoxGeometry(panelWidth, CHAMBER_HEIGHT, 0.09);
    // Pivot each panel at its bottom edge so scaling wallLiftGroup.scale.y grows cleanly upward
    panelGeo.translate(0, CHAMBER_HEIGHT * 0.5, 0);

    for (let i = 0; i < panelCount; i++) {
      const a = (i / panelCount) * Math.PI * 2;
      const panel = new THREE.Mesh(panelGeo, this.wallGlassMat);
      panel.position.set(Math.cos(a) * CHAMBER_RADIUS, 0, Math.sin(a) * CHAMBER_RADIUS);
      panel.rotation.y = -a + Math.PI / 2;
      this.wallLiftGroup.add(panel);
    }

    const topRim = new THREE.Mesh(
      new THREE.TorusGeometry(CHAMBER_RADIUS, 0.075, 10, 48),
      this.wallRimMat,
    );
    topRim.rotation.x = Math.PI / 2;
    topRim.position.y = CHAMBER_HEIGHT;

    const baseRim = new THREE.Mesh(
      new THREE.TorusGeometry(CHAMBER_RADIUS, 0.065, 8, 48),
      this.wallRimMat,
    );
    baseRim.rotation.x = Math.PI / 2;
    baseRim.position.y = 0.04;

    this.wallLiftGroup.add(topRim, baseRim);
    this.chamberGroup.add(this.wallLiftGroup);

    // Pre-build 48 shattering glass wall shards (initially hidden)
    this.shardsGroup.visible = false;
    this.shardMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.9,
      roughness: 0.1,
      metalness: 0.3,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const shardGeo = new THREE.BoxGeometry(panelWidth * 0.72, CHAMBER_HEIGHT * 0.42, 0.07);
    for (let i = 0; i < panelCount * 2; i++) {
      const m = new THREE.Mesh(shardGeo, this.shardMat);
      this.shardsGroup.add(m);
      this.shards.push({
        mesh: m,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
      });
    }
    this.chamberGroup.add(this.shardsGroup);

    // Dark-violet thick translucent smoke puffs inside the 8m chamber
    this.smokeTex = this.createSmokePuffTexture();
    const smokeCount = 120;
    this.smokePositions = new Float32Array(smokeCount * 3);
    for (let i = 0; i < smokeCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 0.25 + Math.sqrt(Math.random()) * 3.45;
      const baseY = 0.35 + Math.random() * (CHAMBER_HEIGHT - 0.7);
      this.smokeMeta.push({
        angle,
        radius,
        baseY,
        riseSpeed: 0.32 + Math.random() * 0.35,
        swirlSpeed: 0.35 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
      });
      this.smokePositions[i * 3] = Math.cos(angle) * radius;
      this.smokePositions[i * 3 + 1] = baseY;
      this.smokePositions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    smokeGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.0, 0), 9.0);
    this.smokeMat = new THREE.PointsMaterial({
      color: 0x3b0764,
      map: this.smokeTex,
      size: 2.15,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.smokePoints = new THREE.Points(smokeGeo, this.smokeMat);
    this.smokePoints.visible = false;
    this.chamberGroup.add(this.smokePoints);

    // Sparkling magical floating motes inside the chamber
    this.sparkleTex = this.createDustMoteTexture(0x86efac, 0xc084fc);
    const sparkleCount = 140;
    this.sparklePositions = new Float32Array(sparkleCount * 3);
    for (let i = 0; i < sparkleCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 0.2 + Math.sqrt(Math.random()) * 3.65;
      const baseY = 0.2 + Math.random() * (CHAMBER_HEIGHT - 0.3);
      this.sparkleMeta.push({
        angle,
        radius,
        baseY,
        riseSpeed: 0.55 + Math.random() * 0.65,
        swirlSpeed: 0.65 + Math.random() * 0.85,
        phase: Math.random() * Math.PI * 2,
      });
      this.sparklePositions[i * 3] = Math.cos(angle) * radius;
      this.sparklePositions[i * 3 + 1] = baseY;
      this.sparklePositions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(this.sparklePositions, 3));
    spGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.0, 0), 9.0);
    this.sparkleMat = new THREE.PointsMaterial({
      color: 0xd8b4fe,
      map: this.sparkleTex,
      size: 0.13,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparklePoints = new THREE.Points(spGeo, this.sparkleMat);
    this.sparklePoints.visible = false;
    this.chamberGroup.add(this.sparklePoints);

    this.chamberLight = new THREE.PointLight(0x9333ea, 0, 14, 1.3);
    this.chamberLight.position.set(0, 2.4, 0);
    this.chamberGroup.add(this.chamberLight);

    this.group.add(this.chamberGroup);
  }

  private buildCrystalMesh() {
    // Elongated 4-sided faceted rhombic diamond crystal — vibrant emerald green
    const outerGeo = new THREE.OctahedronGeometry(0.115, 0);
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 1.55,
      roughness: 0.14,
      metalness: 0.52,
      transparent: true,
      opacity: 0.9,
    });
    this.crystalCoreMesh = new THREE.Mesh(outerGeo, outerMat);
    this.crystalCoreMesh.scale.set(0.64, 1.72, 0.64);

    // Bright pale-emerald inner diamond core
    const innerGeo = new THREE.OctahedronGeometry(0.068, 0);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xdcfce7,
      transparent: true,
      opacity: 0.95,
    });
    this.crystalInnerMesh = new THREE.Mesh(innerGeo, innerMat);
    this.crystalInnerMesh.scale.set(0.55, 1.55, 0.55);

    // Delicate emerald filigree halo ring around equator
    const ringGeo = new THREE.TorusGeometry(0.135, 0.007, 8, 28);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x86efac,
      emissive: 0x22c55e,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.85,
    });
    this.crystalRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.crystalRingMesh.rotation.x = Math.PI * 0.36;

    // Bright green point light
    this.crystalLight = new THREE.PointLight(0x4ade80, 5.5, 6.5, 1.4);

    // Orbiting emerald spark particles
    const count = 22;
    this.auraPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.auraBaseOffsets.push({
        angle: (i / count) * Math.PI * 2,
        radius: 0.12 + Math.random() * 0.14,
        y: (Math.random() - 0.5) * 0.36,
        speed: 1.6 + Math.random() * 1.8,
      });
    }
    this.auraTexture = this.createDustMoteTexture(0x86efac, 0x22c55e);
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.auraPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0x86efac,
      map: this.auraTexture,
      size: 0.026,
      alphaTest: 0.01,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.auraPoints = new THREE.Points(pGeo, pMat);

    this.crystalRoot.add(
      this.crystalCoreMesh,
      this.crystalInnerMesh,
      this.crystalRingMesh,
      this.crystalLight,
      this.auraPoints,
    );
    this.crystalRoot.visible = false;
    this.crystalRoot.xb = { pointerEvents: 'none' };
    this.group.add(this.crystalRoot);
  }

  private createSmokePuffTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(59, 7, 100, 0.88)');
    grad.addColorStop(0.45, 'rgba(88, 28, 135, 0.52)');
    grad.addColorStop(0.78, 'rgba(46, 16, 101, 0.18)');
    grad.addColorStop(1, 'rgba(46, 16, 101, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createDustMoteTexture(midHex: number, outerHex: number): THREE.CanvasTexture {
    const mid = new THREE.Color(midHex);
    const outer = new THREE.Color(outerHex);
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(
      0.34,
      `rgba(${Math.round(mid.r * 255)}, ${Math.round(mid.g * 255)}, ${Math.round(mid.b * 255)}, 0.88)`,
    );
    grad.addColorStop(
      0.7,
      `rgba(${Math.round(outer.r * 255)}, ${Math.round(outer.g * 255)}, ${Math.round(outer.b * 255)}, 0.28)`,
    );
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildChargeRing() {
    const trackGeo = new THREE.RingGeometry(0.052, 0.064, 32);
    this.chargeTrackMat = new THREE.MeshBasicMaterial({
      color: 0x86efac,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chargeRingTrack = new THREE.Mesh(trackGeo, this.chargeTrackMat);
    this.chargeRingTrack.rotation.x = -Math.PI / 2;

    const fillGeo = new THREE.RingGeometry(0.044, 0.07, 32);
    this.chargeFillMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chargeRingFill = new THREE.Mesh(fillGeo, this.chargeFillMat);
    this.chargeRingFill.rotation.x = -Math.PI / 2;

    this.chargeRingGroup.add(this.chargeRingTrack, this.chargeRingFill);
    this.chargeRingGroup.visible = false;
    this.chargeRingGroup.xb = { pointerEvents: 'none' };
    this.group.add(this.chargeRingGroup);
  }

  public isHostHand(side: 'left' | 'right'): boolean {
    return this.state === 'summoned' && this.summonSide === 'left' && side === 'left';
  }

  public isChamberLocked(): boolean {
    return this.ritualState === 'active';
  }

  public getRitualRemainingSeconds(): number {
    return this.ritualState === 'active' ? Math.max(0, RITUAL_DURATION - this.ritualTimer) : 0;
  }

  /**
   * Hard containment inside the 8m glass cylinder while the 10-second ritual is active.
   */
  public constrainPlayerInChamber(pos: THREE.Vector3): void {
    if (this.ritualState !== 'active') return;
    const cx = ROOM_CENTERS.room5.x;
    const cz = ROOM_CENTERS.room5.z;
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const d = Math.hypot(dx, dz);
    const maxR = CHAMBER_RADIUS - 0.52;
    if (d > maxR && d > 0.0001) {
      pos.x = cx + (dx / d) * maxR;
      pos.z = cz + (dz / d) * maxR;
    }
  }

  public setPlayerName(name: string) {
    this.playerName = name.trim();
  }

  public refreshLocalization() {
    this.corePanel.markDirty();
    this.codexPanel.markDirty();
  }

  private getPlayerKey(): string {
    return (this.playerName || '__local__').trim().toLowerCase();
  }

  private startChamberRitual() {
    if (this.ritualState !== 'idle' || this.owned || this.issuedToPlayers.has(this.getPlayerKey())) {
      return;
    }
    this.ritualState = 'active';
    this.ritualTimer = 0;
    this.wallLiftGroup.visible = true;
    this.wallLiftGroup.scale.y = 0.01;
    this.wallGlassMat.opacity = 0.44;
    this.wallRimMat.opacity = 0.88;
    this.shardsGroup.visible = false;
    this.smokePoints.visible = true;
    this.smokeMat.opacity = 0;
    this.sparklePoints.visible = true;
    this.sparkleMat.opacity = 0;
    this.chamberLight.intensity = 0;
    this.chamberLight.color.setHex(0x9333ea);

    sfx.playCoreChamberWallsRise();
    sfx.playCoreRitualMusic();
    this.onRitualStarted?.();
  }

  private triggerWallsShatterAndPopCrystal(playerHeadPos: THREE.Vector3) {
    this.ritualState = 'shattering';
    this.shatterTimer = 0;
    this.wallLiftGroup.visible = false;
    this.smokePoints.visible = false;
    this.sparklePoints.visible = false;
    this.chamberLight.intensity = 0;

    // Launch 48 glass shards radially outward from the 24 perimeter wall panels
    this.shardsGroup.visible = true;
    this.shardMat.opacity = 0.78;
    const panelCount = 24;
    for (let i = 0; i < this.shards.length; i++) {
      const panelIdx = i >> 1;
      const isUpper = (i & 1) === 1;
      const a = (panelIdx / panelCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
      const shard = this.shards[i];
      shard.mesh.position.set(
        Math.cos(a) * CHAMBER_RADIUS,
        (isUpper ? 3.2 : 1.2) + (Math.random() - 0.5) * 0.6,
        Math.sin(a) * CHAMBER_RADIUS,
      );
      shard.mesh.rotation.set(
        Math.random() * Math.PI,
        -a + Math.PI / 2,
        Math.random() * Math.PI,
      );
      const speed = 3.8 + Math.random() * 3.8;
      shard.vel.set(
        Math.cos(a) * speed + (Math.random() - 0.5) * 1.4,
        1.4 + Math.random() * 3.4,
        Math.sin(a) * speed + (Math.random() - 0.5) * 1.4,
      );
      shard.rotVel.set(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
      );
    }

    sfx.playGlassShatter();
    this.spawnWorldGreenCrystalPop(playerHeadPos);
    this.onRitualCompleted?.();
  }

  private spawnWorldGreenCrystalPop(playerHeadPos: THREE.Vector3) {
    const cx = ROOM_CENTERS.room5.x;
    const cz = ROOM_CENTERS.room5.z;
    this.state = 'popping';
    this.hasBounced = false;
    this.crystalPos.set(cx, 1.35, cz);

    // Pop sideways toward a clearly visible spot ~2.2..3.0m from center (away from player)
    const toPlayer = new THREE.Vector2(playerHeadPos.x - cx, playerHeadPos.z - cz);
    const baseAngle = toPlayer.lengthSq() > 0.05 ? Math.atan2(toPlayer.y, toPlayer.x) : Math.PI / 2;
    const sideSign = Math.random() < 0.5 ? -1 : 1;
    const ang = baseAngle + sideSign * (Math.PI * 0.42 + Math.random() * 0.45);
    const dist = 2.4 + Math.random() * 0.7;
    const targetX = cx + Math.cos(ang) * dist;
    const targetZ = cz + Math.sin(ang) * dist;

    const flightTime = 0.88;
    this.crystalVel.set(
      (targetX - this.crystalPos.x) / flightTime,
      4.4,
      (targetZ - this.crystalPos.z) / flightTime,
    );

    this.crystalRoot.visible = true;
    this.crystalRoot.scale.setScalar(1.0);
    this.crystalRoot.position.copy(this.crystalPos);
    sfx.playCrystalPop();
  }

  public isWorldPickupAvailable(): boolean {
    return !this.owned && (this.state === 'popping' || this.state === 'floating');
  }

  public getWorldCrystalPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.crystalRoot.position);
  }

  public startClaimAbsorption(playerHeadPos: THREE.Vector3) {
    if (this.owned || this.state === 'absorbing' || this.state === 'hidden') return;
    this.state = 'absorbing';
    this.absorbElapsed = 0;
    this.absorbStartPos.copy(this.crystalRoot.position);
    sfx.playCrystalClaim();
    void playerHeadPos;
  }

  public toggleBrowserSummon(camera: THREE.Camera) {
    if (!this.owned) return;
    if (this.state === 'summoned' || this.corePanel.visible) {
      this.dismissSummoned();
      this.closeCorePanel();
      return;
    }
    this.summonAboveHand('browser', camera);
    this.openCorePanel(camera);
  }

  public interactBrowser(camera: THREE.Camera): boolean {
    const camPos = camera.position;
    const rayDir = _vecA.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

    // 1. Claim floating/popping green crystal in Room 5
    if (this.isWorldPickupAvailable()) {
      const toCrys = _vecB.copy(this.crystalRoot.position).sub(camPos);
      const dist = toCrys.length();
      const along = toCrys.dot(rayDir);
      const perp = along > 0 ? _vecB.sub(rayDir.clone().multiplyScalar(along)).length() : dist;
      if (dist < 2.3 || (along > 0.2 && along < 3.8 && perp < 0.68)) {
        this.startClaimAbsorption(camPos);
        return true;
      }
    }

    // 2. Toggle right-side Core Panel if green crystal is currently summoned
    if (this.owned && this.state === 'summoned') {
      const dist = this.crystalRoot.position.distanceTo(camPos);
      if (dist < 2.0) {
        this.toggleCorePanel(camera);
        return true;
      }
    }

    return false;
  }

  public canBrowserInteract(camera: THREE.Camera): boolean {
    const camPos = camera.position;
    const rayDir = _vecA.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

    if (this.isWorldPickupAvailable()) {
      const toCrys = _vecB.copy(this.crystalRoot.position).sub(camPos);
      const dist = toCrys.length();
      const along = toCrys.dot(rayDir);
      const perp = along > 0 ? _vecB.sub(rayDir.clone().multiplyScalar(along)).length() : dist;
      if (dist < 2.3 || (along > 0.2 && along < 3.8 && perp < 0.68)) {
        return true;
      }
    }
    return false;
  }

  private summonAboveHand(side: 'left' | 'browser', camera: THREE.Camera) {
    this.state = 'summoned';
    this.summonSide = side;
    this.summonGraceTimer = 0.35;
    this.summonDismissTimer = 0;
    this.chargeTimer = 0;
    this.chargeRingGroup.visible = false;
    this.chargeTrackMat.color.setHex(0x86efac);
    this.chargeFillMat.color.setHex(0x22c55e);
    this.crystalRoot.visible = true;
    this.crystalRoot.scale.setScalar(0.46);
    sfx.playCrystalPop();
    this.onSummoned?.();

    if (side === 'browser') {
      const offset = _vecA.set(-0.28, -0.14, -0.58).applyQuaternion(camera.quaternion);
      this.crystalRoot.position.copy(camera.position).add(offset);
    }
  }

  private dismissSummoned() {
    if (this.state === 'summoned') {
      this.state = 'hidden';
      this.crystalRoot.visible = false;
    }
    this.summonDismissTimer = 0;
    this.chargeTimer = 0;
    this.chargeRingGroup.visible = false;
    this.chargeTrackMat.color.setHex(0x86efac);
    this.chargeFillMat.color.setHex(0x22c55e);
    this.crystalRoot.scale.setScalar(0.46);
  }

  public toggleCorePanel(camera: THREE.Camera) {
    if (this.corePanel.visible) {
      this.closeCorePanel();
    } else {
      this.openCorePanel(camera);
    }
  }

  public openCorePanel(camera: THREE.Camera) {
    this.corePanel.openToLeftOf(camera);
    this.codexPanel.openToLeftOfCore(camera);
    this.awayFromPanelTimer = 0;
  }

  public closeCorePanel() {
    this.corePanel.close();
    this.codexPanel.close();
    this.awayFromPanelTimer = 0;
    if (this.summonSide === 'browser' && this.state === 'summoned') {
      this.dismissSummoned();
    }
  }

  public resetWorldState() {
    this.closeCorePanel();
    this.wallLiftGroup.visible = false;
    this.shardsGroup.visible = false;
    this.smokePoints.visible = false;
    this.sparklePoints.visible = false;
    this.chamberLight.intensity = 0;

    if (!this.owned) {
      this.ritualState = 'idle';
      this.ritualTimer = 0;
      this.state = 'hidden';
      this.crystalRoot.visible = false;
    } else {
      this.dismissSummoned();
    }
  }

  public update(
    dt: number,
    elapsed: number,
    inVR: boolean,
    inOtherRealm: boolean,
    camera: THREE.Camera,
    vrHands?: { left?: VRHandPoseInput; right?: VRHandPoseInput },
  ) {
    if (this.touchCooldown > 0) this.touchCooldown = Math.max(0, this.touchCooldown - dt);
    if (this.summonGraceTimer > 0) this.summonGraceTimer = Math.max(0, this.summonGraceTimer - dt);

    const headPos = camera.getWorldPosition(_vecB);

    // 1. Update Core Matrix Panel & left Bestiary Codex Panel; auto-close if player walks >10m away for 30s
    const handPts = inVR && vrHands ? { left: vrHands.left?.pos, right: vrHands.right?.pos } : undefined;
    this.corePanel.update(dt, handPts);
    this.codexPanel.update(dt, handPts);
    if (this.corePanel.visible) {
      if (this.corePanel.group.position.distanceTo(headPos) > 10.0) {
        this.awayFromPanelTimer += dt;
        if (this.awayFromPanelTimer >= 30.0) {
          this.closeCorePanel();
          this.dismissSummoned();
        }
      } else {
        this.awayFromPanelTimer = 0;
      }
    }

    // 2. Room 5 First Core Chamber Ritual Sequence (8m platform trigger -> 10s walls & violet mist -> shatter + green crystal pop)
    this.chamberGroup.visible = !inOtherRealm;
    if (!inOtherRealm && this.ritualState === 'idle' && !this.owned) {
      const distCenter = Math.hypot(
        headPos.x - ROOM_CENTERS.room5.x,
        headPos.z - ROOM_CENTERS.room5.z,
      );
      if (distCenter <= 3.32) {
        this.startChamberRitual();
      }
    }

    if (this.ritualState === 'active') {
      this.ritualTimer += dt;
      const t = this.ritualTimer;

      // Smoothly grow translucent blue/cyan glass walls out of floor over first 0.85s
      const riseT = Math.min(1, t / WALL_RISE_DURATION);
      const easeRise = 1 - Math.pow(1 - riseT, 3);
      this.wallLiftGroup.scale.y = Math.max(0.01, easeRise);
      this.wallGlassMat.opacity = 0.25 + 0.2 * easeRise + Math.sin(elapsed * 2.6) * 0.03;

      // Dark translucent violet mist swirls inside and gets sucked upward into ceiling in last 1.8s
      const pullProgress = t > SMOKE_PULL_START
        ? THREE.MathUtils.clamp((t - SMOKE_PULL_START) / (RITUAL_DURATION - SMOKE_PULL_START), 0, 1)
        : 0;
      const fadeIn = THREE.MathUtils.clamp(t / 1.4, 0, 1);
      const fadeOut = 1 - Math.pow(pullProgress, 1.45);
      this.smokeMat.opacity = 0.56 * fadeIn * fadeOut;
      this.sparkleMat.opacity = 0.92 * fadeIn * (1 - Math.pow(pullProgress, 2.2));
      this.chamberLight.intensity = (12 + Math.sin(elapsed * 3.1) * 2.5) * fadeIn * (1 - pullProgress * 0.7);

      for (let i = 0; i < this.smokeMeta.length; i++) {
        const m = this.smokeMeta[i];
        const a = m.angle + elapsed * m.swirlSpeed * (1 + pullProgress * 2.4);
        const r = m.radius * (1 - pullProgress * 0.76);
        let y = (m.baseY + elapsed * m.riseSpeed) % (CHAMBER_HEIGHT - 0.5);
        y += 0.35;
        if (pullProgress > 0) {
          y = THREE.MathUtils.lerp(y, CHAMBER_HEIGHT + 5.8, pullProgress * pullProgress);
        }
        this.smokePositions[i * 3] = Math.cos(a) * r;
        this.smokePositions[i * 3 + 1] = y;
        this.smokePositions[i * 3 + 2] = Math.sin(a) * r;
      }
      this.smokePoints.geometry.attributes.position.needsUpdate = true;

      for (let i = 0; i < this.sparkleMeta.length; i++) {
        const m = this.sparkleMeta[i];
        const a = m.angle + elapsed * m.swirlSpeed * (1 + pullProgress * 2.8);
        const r = m.radius * (1 - pullProgress * 0.65);
        let y = ((m.baseY + elapsed * m.riseSpeed) % (CHAMBER_HEIGHT - 0.2)) + 0.2;
        if (pullProgress > 0) {
          y = THREE.MathUtils.lerp(y, CHAMBER_HEIGHT + 6.4, pullProgress * 0.9);
        }
        this.sparklePositions[i * 3] = Math.cos(a) * r;
        this.sparklePositions[i * 3 + 1] = y;
        this.sparklePositions[i * 3 + 2] = Math.sin(a) * r;
      }
      this.sparklePoints.geometry.attributes.position.needsUpdate = true;

      if (t >= RITUAL_DURATION) {
        this.triggerWallsShatterAndPopCrystal(headPos);
      }
    } else if (this.ritualState === 'shattering') {
      this.shatterTimer += dt;
      const p = Math.min(1, this.shatterTimer / SHARD_LIFETIME);
      this.shardMat.opacity = 0.78 * (1 - p);

      for (let i = 0; i < this.shards.length; i++) {
        const s = this.shards[i];
        s.vel.y -= 13.5 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        if (s.mesh.position.y < 0.14) {
          s.mesh.position.y = 0.14;
          s.vel.y = Math.abs(s.vel.y) * 0.35;
          s.vel.x *= 0.75;
          s.vel.z *= 0.75;
        }
        s.mesh.rotation.x += s.rotVel.x * dt;
        s.mesh.rotation.y += s.rotVel.y * dt;
        s.mesh.rotation.z += s.rotVel.z * dt;
        s.mesh.scale.setScalar(1 - p * 0.45);
      }

      if (p >= 1) {
        this.shardsGroup.visible = false;
        this.ritualState = 'completed';
      }
    }

    // 3. Room 5 world green crystal pop-out physics, bounce & hover
    if (this.state === 'popping') {
      this.crystalRoot.visible = !inOtherRealm;
      this.crystalVel.y -= 11.2 * dt;
      this.crystalPos.addScaledVector(this.crystalVel, dt);

      if (this.crystalPos.y <= 0.28) {
        this.crystalPos.y = 0.28;
        if (!this.hasBounced) {
          this.hasBounced = true;
          this.crystalVel.y = 3.1;
          this.crystalVel.x *= 0.25;
          this.crystalVel.z *= 0.25;
          sfx.playPropImpact(0.45, 'candlestick');
        } else {
          this.state = 'floating';
          this.crystalVel.set(0, 0, 0);
        }
      } else if (this.hasBounced && this.crystalVel.y <= 0 && this.crystalPos.y <= 1.15) {
        this.state = 'floating';
        this.crystalVel.set(0, 0, 0);
      }

      if (!this.dungeon.isPointWalkable(this.crystalPos.x, this.crystalPos.z, 0.35)) {
        this.crystalVel.x *= -0.45;
        this.crystalVel.z *= -0.45;
        this.crystalPos.addScaledVector(this.crystalVel, dt * 2);
      }
      this.crystalRoot.position.copy(this.crystalPos);
    } else if (this.state === 'floating') {
      this.crystalRoot.visible = !inOtherRealm;
      this.crystalPos.y = THREE.MathUtils.lerp(this.crystalPos.y, 1.12, Math.min(1, dt * 4));
      this.crystalRoot.position.set(
        this.crystalPos.x,
        this.crystalPos.y + Math.sin(elapsed * 2.6) * 0.08,
        this.crystalPos.z,
      );
    } else if (this.state === 'absorbing') {
      this.absorbElapsed += dt;
      const t = Math.min(1, this.absorbElapsed / 0.38);
      const ease = t * t * (3 - 2 * t);
      const chestPos = _vecA.copy(headPos).add(new THREE.Vector3(0, -0.25, 0));
      this.crystalRoot.position.lerpVectors(this.absorbStartPos, chestPos, ease);
      this.crystalRoot.scale.setScalar(1.0 - ease * 0.85);
      this.crystalCoreMesh.rotation.y += dt * 14;
      if (t >= 1) {
        this.owned = true;
        this.issuedToPlayers.add(this.getPlayerKey());
        this.state = 'hidden';
        this.crystalRoot.visible = false;
        this.onClaimed?.();
      }
    }

    // 4. Touch-to-claim check for Room 5 world green crystal
    if (this.isWorldPickupAvailable() && !inOtherRealm) {
      let touched = false;
      if (inVR && vrHands) {
        for (const side of ['left', 'right'] as const) {
          const h = vrHands[side];
          if (!h) continue;
          const dist = h.pos.distanceTo(this.crystalRoot.position);
          if (dist < 0.36 || (h.triggerPressed && dist < 0.72)) {
            touched = true;
            break;
          }
        }
      } else {
        const horizDist = Math.hypot(
          headPos.x - this.crystalRoot.position.x,
          headPos.z - this.crystalRoot.position.z,
        );
        if (horizDist < 1.05 && Math.abs(headPos.y - 0.35 - this.crystalRoot.position.y) < 1.35) {
          touched = true;
        }
      }
      if (touched) {
        this.startClaimAbsorption(headPos);
      }
    }

    // 5. Owned Green Crystal: STRICTLY LEFT-HAND-ONLY 2s palm-up summon, right-hand touch toggle, 5s left-fist dismiss
    if (this.owned && this.state !== 'absorbing') {
      if (inVR && vrHands) {
        if (this.state === 'hidden') {
          const leftHand = vrHands.left;
          const leftTracked = Boolean(leftHand && leftHand.pos.y > -100 && leftHand.palmUp);

          if (leftTracked && leftHand) {
            this.chargeTimer += dt;
            const palm = leftHand.pos;
            this.chargeTrackMat.color.setHex(0x86efac);
            this.chargeFillMat.color.setHex(0x22c55e);
            this.chargeRingGroup.visible = true;
            this.chargeRingGroup.position.set(palm.x, palm.y + 0.11, palm.z);
            const prog = Math.min(1, this.chargeTimer / 2.0);
            this.chargeRingFill.scale.setScalar(0.35 + prog * 0.85);
            this.chargeRingGroup.rotation.y += dt * (2.5 + prog * 5);
            if (this.chargeTimer >= 2.0) {
              this.summonAboveHand('left', camera);
            }
          } else {
            this.chargeTimer = Math.max(0, this.chargeTimer - dt * 2.5);
            if (this.chargeTimer <= 0.01) {
              this.chargeRingGroup.visible = false;
            }
          }
        } else if (this.state === 'summoned') {
          if (this.summonSide !== 'left') {
            this.summonSide = 'left';
          }
          const hostHand = vrHands.left;
          const otherHand = vrHands.right;
          const hostTracked = Boolean(hostHand && hostHand.pos.y > -100);

          if (hostTracked && hostHand) {
            this.crystalRoot.visible = true;
            this.crystalRoot.position.set(
              hostHand.pos.x,
              hostHand.pos.y + 0.16 + Math.sin(elapsed * 3.0) * 0.014,
              hostHand.pos.z,
            );

            // Dismiss: turn LEFT hand palm-down + clench fist and hold for 5.0 seconds
            if (hostHand.palmDownFist && this.summonGraceTimer <= 0) {
              this.summonDismissTimer += dt;
              const prog = Math.min(1, this.summonDismissTimer / 5.0);
              this.chargeTrackMat.color.setHex(0xfca5a5);
              this.chargeFillMat.color.setHex(0xf97316);
              this.chargeRingGroup.visible = true;
              this.chargeRingGroup.position.set(hostHand.pos.x, hostHand.pos.y + 0.09, hostHand.pos.z);
              this.chargeRingFill.scale.setScalar(1.2 - prog * 0.96);
              this.chargeRingGroup.rotation.y -= dt * (2.4 + prog * 6.5);
              this.crystalRoot.scale.setScalar(0.46 * (1 - prog * 0.58));

              if (this.summonDismissTimer >= 5.0) {
                this.dismissSummoned();
                this.touchCooldown = 0.6;
                sfx.playCrystalDismiss();
              }
            } else {
              this.summonDismissTimer = Math.max(0, this.summonDismissTimer - dt * 1.5);
              const prog = Math.min(1, this.summonDismissTimer / 5.0);
              this.crystalRoot.scale.setScalar(0.46 * (1 - prog * 0.58));
              if (this.summonDismissTimer > 0.01) {
                this.chargeTrackMat.color.setHex(0xfca5a5);
                this.chargeFillMat.color.setHex(0xf97316);
                this.chargeRingGroup.visible = true;
                this.chargeRingGroup.position.set(hostHand.pos.x, hostHand.pos.y + 0.09, hostHand.pos.z);
                this.chargeRingFill.scale.setScalar(1.2 - prog * 0.96);
              } else {
                this.chargeRingGroup.visible = false;
              }
            }
          } else {
            this.crystalRoot.visible = false;
            this.summonDismissTimer = Math.max(0, this.summonDismissTimer - dt * 1.5);
            this.chargeRingGroup.visible = false;
          }

          // Touch summoned green crystal on left palm with RIGHT hand -> toggle right-side Core Panel
          if (
            this.state === 'summoned' &&
            hostTracked &&
            this.summonGraceTimer <= 0 &&
            this.touchCooldown <= 0 &&
            otherHand &&
            otherHand.pos.y > -100
          ) {
            const distOther = otherHand.pos.distanceTo(this.crystalRoot.position);
            if (distOther < 0.26 || (otherHand.triggerPressed && distOther < 0.45)) {
              this.touchCooldown = 0.6;
              this.toggleCorePanel(camera);
            }
          }
        }
      } else if (!inVR && this.state === 'summoned') {
        // Browser mode: green crystal gently hovers at front-left when summoned via [V]
        const offset = _vecA.set(-0.3, -0.14, -0.62).applyQuaternion(camera.quaternion);
        this.crystalRoot.position
          .copy(camera.position)
          .add(offset)
          .add(new THREE.Vector3(0, Math.sin(elapsed * 3.0) * 0.015, 0));
      }
    }

    // 6. Animate green crystal spin, ring & orbiting emerald sparks when visible
    if (this.crystalRoot.visible && this.state !== 'absorbing') {
      this.crystalCoreMesh.rotation.y += dt * 1.45;
      this.crystalInnerMesh.rotation.y -= dt * 2.1;
      this.crystalRingMesh.rotation.z += dt * 1.8;
      this.crystalRingMesh.rotation.y += dt * 0.9;
      const dismissFade = this.state === 'summoned' ? 1 - Math.min(1, this.summonDismissTimer / 5.0) * 0.72 : 1;
      this.crystalLight.intensity = (4.6 + Math.sin(elapsed * 4.2) * 1.2) * dismissFade;

      for (let i = 0; i < this.auraBaseOffsets.length; i++) {
        const b = this.auraBaseOffsets[i];
        const a = b.angle + elapsed * b.speed;
        this.auraPositions[i * 3] = Math.cos(a) * b.radius;
        this.auraPositions[i * 3 + 1] = b.y + Math.sin(elapsed * 2.5 + i) * 0.04;
        this.auraPositions[i * 3 + 2] = Math.sin(a) * b.radius;
      }
      this.auraPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  public dispose() {
    this.corePanel.dispose();
    this.codexPanel.dispose();
    this.wallLiftGroup.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).geometry.dispose();
    });
    this.wallGlassMat.dispose();
    this.wallRimMat.dispose();
    this.shardsGroup.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).geometry.dispose();
    });
    this.shardMat.dispose();
    this.smokePoints.geometry.dispose();
    this.smokeMat.dispose();
    this.smokeTex.dispose();
    this.sparklePoints.geometry.dispose();
    this.sparkleMat.dispose();
    this.sparkleTex.dispose();

    this.crystalCoreMesh.geometry.dispose();
    (this.crystalCoreMesh.material as THREE.Material).dispose();
    this.crystalInnerMesh.geometry.dispose();
    (this.crystalInnerMesh.material as THREE.Material).dispose();
    this.crystalRingMesh.geometry.dispose();
    (this.crystalRingMesh.material as THREE.Material).dispose();
    this.auraPoints.geometry.dispose();
    (this.auraPoints.material as THREE.Material).dispose();
    this.auraTexture.dispose();
    this.chargeRingTrack.geometry.dispose();
    this.chargeTrackMat.dispose();
    this.chargeRingFill.geometry.dispose();
    this.chargeFillMat.dispose();
  }
}
