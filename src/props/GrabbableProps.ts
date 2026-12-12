import * as THREE from 'three';
import {
  BodySetId,
  BodySlot,
  buildHeadMesh,
  buildSetPreviewMesh,
  GranularSlot,
  HeadRaceId,
} from '../avatar/AvatarCatalog';
import { i18n, LanguageCode } from '../i18n/translations';
import { createLanguageCubeTexture, ProceduralTexturePack } from '../textures/proceduralTextures';
import { DungeonComplex, ROOM_CENTERS } from '../world/DungeonLayout';
import { Room4PortalCube } from '../world/Room4PortalCube';
import { sfx } from '../audio/soundEffects';
import {
  ItemRarity,
  PickupForgeResult,
  RARITY_COLORS,
  RpgItem,
  SkillKey,
  WEAPON_SPECS,
  WeaponKind,
} from '../inventory/PlayerRpgSystem';
import type { SlimeArenaManager } from '../entities/SlimeEnemy';

export type PropKind =
  | 'languageCube'
  | 'customPart'
  | 'vase'
  | 'candlestick'
  | 'weapon'
  | 'book'
  | 'lootCapsule'
  | 'weight'
  | 'bench';

export interface GrabbableProp {
  id: string;
  kind: PropKind;
  mesh: THREE.Group;
  homePos: THREE.Vector3;
  restY: number;
  radius: number;
  weightKg: number;
  localBounds: THREE.Box3;
  tipHeightRatio: number;
  settled: boolean;
  damageMin: number;
  damageMax: number;
  velocity: THREE.Vector3;
  angularVel: THREE.Vector3;
  isHeld: boolean;
  heldBy: 'left' | 'right' | 'mouse' | null;
  holdLocalPos: THREE.Vector3;
  holdLocalQuat: THREE.Quaternion;
  isBarbell?: boolean;
  barbellHalfLen?: number;
  barbellPlateY?: number;
  secondaryHeldBy?: 'left' | 'right' | null;
  primaryLocalAnchor?: THREE.Vector3;
  secondaryLocalAnchor?: THREE.Vector3;
  coopEndSide?: 'neg' | 'pos' | null;
  needsPrimaryRebind?: boolean;
  awaitingLiftSupport?: boolean;
  dualHandInitialized?: boolean;
  dualLocalPos?: THREE.Vector3;
  dualLocalQuat?: THREE.Quaternion;
  lastWorldPos: THREE.Vector3;
  handSpeed: number;
  hitCooldown: number;
  impactCooldown: number;
  lastRepY?: number;
  lastRepTime?: number;
  // Specific metadata
  languageCode?: LanguageCode;
  customSlot?: BodySlot;
  raceId?: HeadRaceId;
  setId?: BodySetId;
  forgeWeaponKind?: WeaponKind;
  podiumIndex?: number;
  respawnTimer?: number;
  dockConsumeTimer?: number;
  respawnAnimTimer?: number;
  isConsoleSpawned?: boolean;
  consoleId?: string;
  spawnAnimTimer?: number;
  baseScale?: number;
  vaseRespawnAnimTimer?: number;
  vaseColor?: 'white' | 'black';
  rpgWeaponItem?: RpgItem;
  rpgBookItem?: RpgItem;
  lootCapsuleItem?: RpgItem;
  lootCapsuleLabel?: {
    sprite: THREE.Sprite;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    tex: THREE.CanvasTexture;
    mat: THREE.SpriteMaterial;
  };
  droppedWeaponState?: 'falling' | 'grounded' | 'floating';
  droppedBookState?: 'falling' | 'grounded' | 'floating';
  groundSettleTimer?: number;
  floatingRecallTimer?: number;
  floatPhase?: number;
  floatDriftPhase?: number;
  floatBaseY?: number;
  floatAnchorX?: number;
  floatAnchorZ?: number;
  floatBeacon?: THREE.Points;
  preferredBackSide?: 'leftBack' | 'rightBack';
  getLabel: () => string;
}

export interface GrabbableMatch {
  prop: GrabbableProp;
  byRay: boolean;
  surfaceDist: number;
}

export interface LabelRef {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  getText: () => string;
  color: string;
}

interface ForgePodiumSlot {
  kind: WeaponKind;
  pos: THREE.Vector3;
  prop: GrabbableProp;
  respawnTimer: number;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

interface ThrownOrbProjectile {
  mesh: THREE.Group;
  vel: THREE.Vector3;
  age: number;
}

interface FirePoolEffect {
  group: THREE.Group;
  pos: THREE.Vector3;
  age: number;
  maxLife: number;
  nextTickAt: number;
  ticksDone: number;
  shaderMat: THREE.ShaderMaterial;
  emberMat: THREE.PointsMaterial;
  light: THREE.PointLight;
}

interface ArrowProjectile {
  mesh: THREE.Group;
  vel: THREE.Vector3;
  spawnPos: THREE.Vector3;
  resolved: boolean;
  stuck: boolean;
  age: number;
  stuckTimer: number;
}

export class PropsManager {
  public readonly group = new THREE.Group();
  public readonly props: GrabbableProp[] = [];
  public readonly labels: LabelRef[] = [];

  public greenTargetPos = new THREE.Vector3(0, 1.24, 0);
  public greenTargetCube!: THREE.Mesh;
  private greenTargetMat!: THREE.MeshStandardMaterial;
  public wellCenterPos = new THREE.Vector3(ROOM_CENTERS.room4.x, 1.35, ROOM_CENTERS.room4.z);
  public portalCube!: Room4PortalCube;
  private portalLabelRef: LabelRef | null = null;
  private portalStatusText = '';
  private lastDrawnPortalText = '';

  private textures: ProceduralTexturePack;
  private dungeon: DungeonComplex;
  private onLanguagePicked: (code: LanguageCode) => void;
  private onCustomPartEquipped: (slot: BodySlot, raceOrSet: string) => void;
  private onForgeWeaponPickup?: (
    kind: WeaponKind,
    hand: 'left' | 'right',
  ) => PickupForgeResult;
  private onHistorySecretUnlocked?: () => void;
  public onDroppedWeaponRecall?: (
    item: RpgItem,
    preferredBack: 'leftBack' | 'rightBack',
    worldPos: THREE.Vector3,
  ) => void;
  public onPickupLootCapsule?: (prop: GrabbableProp) => void;
  public onPickupDroppedBook?: (prop: GrabbableProp) => void;
  public onArrowResolved?: (
    hit: boolean,
    distanceMeters: number,
    impactPos: THREE.Vector3,
  ) => void;

  private historyTriggerBoxes: {
    center: THREE.Vector3;
    halfSize: number;
    maxY: number;
    boxMesh: THREE.Mesh;
  }[] = [];
  private historySecretUnlocked = false;
  private lastOccupiedHistoryPlatforms = 0;
  private pendingHistoryResetVases: GrabbableProp[] = [];
  private historyVaseResetTimer = 0;

  private matWhiteMarble: THREE.MeshStandardMaterial;
  private matDarkMarble: THREE.MeshStandardMaterial;
  private matGold: THREE.MeshStandardMaterial;
  private matEnergyBlue: THREE.MeshStandardMaterial;
  private matCrystalBlade: THREE.MeshStandardMaterial;
  private matSteelDark: THREE.MeshStandardMaterial;
  private matFireOrb: THREE.MeshStandardMaterial;
  private matBowWood: THREE.MeshStandardMaterial;
  private matShieldFace: THREE.MeshStandardMaterial;
  private matFeather: THREE.MeshStandardMaterial;
  private matWhiteVase: THREE.MeshStandardMaterial;
  private matBlackVase: THREE.MeshStandardMaterial;

  private forgePodiums: ForgePodiumSlot[] = [];
  private podiumParticleMat: THREE.ShaderMaterial | null = null;
  private podiumParticles: THREE.Points | null = null;
  private droppedBeaconMat: THREE.ShaderMaterial | null = null;
  private fadingBeacons: { pts: THREE.Points; mat: THREE.ShaderMaterial; age: number; duration: number }[] = [];
  private vaseGoldenBurstMat: THREE.ShaderMaterial | null = null;
  private vaseGoldenBursts: {
    pts: THREE.Points;
    mat: THREE.ShaderMaterial;
    age: number;
    duration: number;
  }[] = [];
  private thrownOrbs: ThrownOrbProjectile[] = [];
  private firePools: FirePoolEffect[] = [];
  private arrowProjectiles: ArrowProjectile[] = [];
  private fireSparkTex: THREE.CanvasTexture | null = null;

  private consoleSpawnSeq = 0;

  private raycaster = new THREE.Raycaster();
  private _invMat = new THREE.Matrix4();
  private _localPt = new THREE.Vector3();
  private _worldPt = new THREE.Vector3();
  private _closestPt = new THREE.Vector3();
  private _box = new THREE.Box3();
  private _boxCenter = new THREE.Vector3();
  private _rayPt = new THREE.Vector3();
  private _toChild = new THREE.Vector3();
  private _hitDir = new THREE.Vector3();
  private _lookTarget = new THREE.Vector3();
  private _localUp = new THREE.Vector3();
  private _targetUp = new THREE.Vector3();
  private _tipQuat = new THREE.Quaternion();
  private _stepQuat = new THREE.Quaternion();
  private _idQuat = new THREE.Quaternion();
  private _worldUp = new THREE.Vector3(0, 1, 0);
  private _barX = new THREE.Vector3();
  private _barY = new THREE.Vector3();
  private _barZ = new THREE.Vector3();
  private _barMidW = new THREE.Vector3();
  private _barMidL = new THREE.Vector3();
  private _barNegA = new THREE.Vector3();
  private _barPosA = new THREE.Vector3();
  private _barBasis = new THREE.Matrix4();
  private _dualRigQuat = new THREE.Quaternion();
  private _dualInvQuat = new THREE.Quaternion();
  private _dualUp1 = new THREE.Vector3();
  private _dualUp2 = new THREE.Vector3();

  constructor(
    textures: ProceduralTexturePack,
    dungeon: DungeonComplex,
    onLanguagePicked: (code: LanguageCode) => void,
    onCustomPartEquipped: (slot: BodySlot, raceOrSet: string) => void,
    onForgeWeaponPickup?: (kind: WeaponKind, hand: 'left' | 'right') => PickupForgeResult,
    onHistorySecretUnlocked?: () => void,
  ) {
    this.textures = textures;
    this.dungeon = dungeon;
    this.onLanguagePicked = onLanguagePicked;
    this.onCustomPartEquipped = onCustomPartEquipped;
    this.onForgeWeaponPickup = onForgeWeaponPickup;
    this.onHistorySecretUnlocked = onHistorySecretUnlocked;
    this.group.name = 'GrabbableProps';

    this.matWhiteMarble = new THREE.MeshStandardMaterial({
      map: textures.whiteMarble,
      roughness: 0.32,
      metalness: 0.1,
    });
    this.matDarkMarble = new THREE.MeshStandardMaterial({
      map: textures.darkMarble,
      roughness: 0.3,
      metalness: 0.2,
    });
    this.matGold = new THREE.MeshStandardMaterial({
      map: textures.goldTex,
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.78,
    });
    textures.bindMaterialTex(this.matGold, 'goldTex', ['map']);
    this.matEnergyBlue = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.1,
      roughness: 0.15,
    });
    this.matCrystalBlade = new THREE.MeshStandardMaterial({
      map: textures.blueCrystalTex,
      emissiveMap: textures.blueCrystalTex,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.25,
      roughness: 0.12,
      metalness: 0.3,
    });
    textures.bindMaterialTex(this.matCrystalBlade, 'blueCrystalTex', ['map', 'emissiveMap']);

    this.matSteelDark = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.28,
      metalness: 0.82,
    });
    this.matFireOrb = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 2.2,
      roughness: 0.14,
      metalness: 0.2,
    });
    this.matBowWood = new THREE.MeshStandardMaterial({
      color: 0x5c3a21,
      roughness: 0.42,
      metalness: 0.18,
    });
    this.matShieldFace = new THREE.MeshStandardMaterial({
      color: 0x1e3a5f,
      roughness: 0.26,
      metalness: 0.72,
    });
    this.matFeather = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x059669,
      emissiveIntensity: 0.65,
      roughness: 0.35,
    });
    this.matWhiteVase = new THREE.MeshStandardMaterial({
      map: textures.whiteVaseTex,
      roughness: 0.24,
      metalness: 0.16,
    });
    textures.bindMaterialTex(this.matWhiteVase, 'whiteVaseTex', ['map']);
    this.matBlackVase = new THREE.MeshStandardMaterial({
      map: textures.blackVaseTex,
      roughness: 0.22,
      metalness: 0.22,
    });
    textures.bindMaterialTex(this.matBlackVase, 'blackVaseTex', ['map']);

    this.buildRoom2LanguageHall();
    this.buildRoom4CustomizationHall();
    this.buildRoom5ForgeWeapons();
    this.buildCorridorVases();
    this.buildRoom1HistoryTriggerBoxes();
    this.buildHallCandlesticks();
    this.buildGymWeightsAndBenches();
  }

  private calculateWeightFromTypeAndSize(
    kind: PropKind,
    bounds: THREE.Box3,
    explicitKg?: number,
  ): number {
    if (explicitKg !== undefined) return explicitKg;
    const sx = Math.max(0.05, bounds.max.x - bounds.min.x);
    const sy = Math.max(0.05, bounds.max.y - bounds.min.y);
    const sz = Math.max(0.05, bounds.max.z - bounds.min.z);
    const boxVol = sx * sy * sz;

    // Effective solid volume factor * material density (kg/m^3)
    let rawKg = 2;
    if (kind === 'languageCube') {
      rawKg = boxVol * 0.72 * 92; // Enchanted rune stone block -> ~3 kg
    } else if (kind === 'customPart') {
      rawKg = boxVol * 0.36 * 120; // Armor/head mold -> ~2 kg
    } else if (kind === 'vase') {
      rawKg = boxVol * 0.27 * 240; // Hollow marble urn scales cubically with size -> ~5 kg small, ~13 kg large
    } else if (kind === 'candlestick') {
      rawKg = boxVol * 0.14 * 520; // Tapered bronze/obsidian shaft -> ~4 kg small, ~14 kg tall
    } else if (kind === 'bench') {
      rawKg = boxVol * 0.38 * 270; // Heavy stone & oak bench -> ~78 kg
    } else if (kind === 'weight') {
      rawKg = boxVol * 0.45 * 2400; // Forged iron gym plate/barbell
    } else {
      rawKg = boxVol * 0.32 * 450;
    }
    return Math.max(1, Math.round(rawKg));
  }

  private computeLocalBoundsAndTip(mesh: THREE.Group): {
    bounds: THREE.Box3;
    tipHeightRatio: number;
  } {
    const prevPos = mesh.position.clone();
    const prevQuat = mesh.quaternion.clone();
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(mesh);
    mesh.position.copy(prevPos);
    mesh.quaternion.copy(prevQuat);
    mesh.updateMatrixWorld(true);
    const sx = Math.max(0.08, bounds.max.x - bounds.min.x);
    const sy = Math.max(0.08, bounds.max.y - bounds.min.y);
    const sz = Math.max(0.08, bounds.max.z - bounds.min.z);
    return {
      bounds,
      tipHeightRatio: sy / Math.max(sx, sz),
    };
  }

  private computeWorldMinY(prop: GrabbableProp): number {
    prop.mesh.updateMatrix();
    const el = prop.mesh.matrix.elements;
    const bMin = prop.localBounds.min;
    const bMax = prop.localBounds.max;
    return (
      prop.mesh.position.y +
      (el[1] >= 0 ? el[1] * bMin.x : el[1] * bMax.x) +
      (el[5] >= 0 ? el[5] * bMin.y : el[5] * bMax.y) +
      (el[9] >= 0 ? el[9] * bMin.z : el[9] * bMax.z)
    );
  }

  // =========================================================================
  // ROOM 2: LANGUAGE CUBES + CENTRAL GREEN HINT CUBE
  // =========================================================================
  private buildRoom2LanguageHall() {
    const cx = ROOM_CENTERS.room2.x;
    const cz = ROOM_CENTERS.room2.z;

    // Slim ~25cm wide central pedestal so players can walk right up and place a cube by hand
    const centralPed = this.dungeon.createOrnatePedestal(0.125, 0.95);
    centralPed.position.set(cx, 0, cz);
    this.group.add(centralPed);
    this.dungeon.obstacles.push({ cx, cz, radius: 0.14 });

    // Translucent Green Hint Cube hovering right above the 25cm central pedestal
    this.greenTargetMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.48,
    });
    this.greenTargetCube = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.42, 0.42),
      this.greenTargetMat,
    );
    this.greenTargetCube.position.copy(this.greenTargetPos);
    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.44, 0.44, 0.44)),
      new THREE.LineBasicMaterial({ color: 0x86efac }),
    );
    this.greenTargetCube.add(wire);
    this.group.add(this.greenTargetCube);

    this.createFloatingLabel(
      new THREE.Vector3(cx, 1.96, cz),
      () => i18n.lang.ui.langHint,
      '#86efac',
      2.6,
    );

    const langs: { code: LanguageCode; label: string; accent: string }[] = [
      { code: 'ru', label: 'Русский', accent: '#38bdf8' },
      { code: 'en', label: 'English', accent: '#60a5fa' },
      { code: 'es', label: 'Español', accent: '#f59e0b' },
      { code: 'de', label: 'Deutsch', accent: '#a855f7' },
      { code: 'fr', label: 'Français', accent: '#ec4899' },
      { code: 'ja', label: '日本語', accent: '#34d399' },
    ];

    langs.forEach((l, idx) => {
      // Arrange in an accessible semicircle in front of the player coming from Room 1 (+Z)
      const angle = Math.PI * 0.2 + (idx / (langs.length - 1)) * Math.PI * 0.6;
      const dist = 4.6;
      const px = cx + Math.cos(angle) * dist * (idx % 2 === 0 ? 1 : 0.92);
      const pz = cz + Math.sin(angle) * dist * 0.65 - 1.5;

      // Clean spread in arc from West to North to East:
      const arcA = -Math.PI * 0.88 + (idx / (langs.length - 1)) * Math.PI * 0.76;
      const rx = cx + Math.cos(arcA) * 4.5;
      const rz = cz + Math.sin(arcA) * 4.5;
      void px;
      void pz;

      const ped = this.dungeon.createOrnatePedestal(0.45, 0.92);
      ped.position.set(rx, 0, rz);
      this.group.add(ped);

      const cubeGroup = new THREE.Group();
      const cubeTex = createLanguageCubeTexture(l.code, l.label, l.accent);
      const cubeMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.36, 0.36),
        new THREE.MeshStandardMaterial({
          map: cubeTex,
          roughness: 0.25,
          metalness: 0.2,
          emissive: new THREE.Color(l.accent),
          emissiveIntensity: 0.22,
        }),
      );
      cubeGroup.add(cubeMesh);
      const home = new THREE.Vector3(rx, 1.15, rz);
      cubeGroup.position.copy(home);
      this.group.add(cubeGroup);

      this.createFloatingLabel(
        new THREE.Vector3(rx, 1.62, rz),
        () => l.label,
        l.accent,
        1.25,
      );

      const lb = this.computeLocalBoundsAndTip(cubeGroup);
      this.props.push({
        id: `lang_${l.code}`,
        kind: 'languageCube',
        mesh: cubeGroup,
        homePos: home,
        restY: 1.15,
        radius: 0.22,
        weightKg: this.calculateWeightFromTypeAndSize('languageCube', lb.bounds),
        localBounds: lb.bounds,
        tipHeightRatio: lb.tipHeightRatio,
        settled: true,
        damageMin: 18,
        damageMax: 26,
        velocity: new THREE.Vector3(),
        angularVel: new THREE.Vector3(),
        isHeld: false,
        heldBy: null,
        holdLocalPos: new THREE.Vector3(),
        holdLocalQuat: new THREE.Quaternion(),
        lastWorldPos: home.clone(),
        handSpeed: 0,
        hitCooldown: 0,
        impactCooldown: 0,
        languageCode: l.code,
        getLabel: () => l.label,
      });
    });
  }

  // =========================================================================
  // ROOM 4: CENTRAL ENERGY PORTAL CUBE (WALK-IN + TOUCH-TO-EQUIP)
  // =========================================================================
  private buildRoom4CustomizationHall() {
    const cx = ROOM_CENTERS.room4.x;
    const cz = ROOM_CENTERS.room4.z;
    this.portalCube = new Room4PortalCube(this.textures, this.dungeon);
    this.wellCenterPos.copy(this.portalCube.centerPos);
    this.group.add(this.portalCube.group);

    this.portalLabelRef = this.createFloatingLabel(
      new THREE.Vector3(cx, this.portalCube.portalHeight + 0.42, cz),
      () => this.portalStatusText || i18n.lang.ui.wellHint,
      '#7dd3fc',
      3.1,
    );
  }

  public setPortalLabelOverride(text: string) {
    this.portalStatusText = text;
    const display = text || i18n.lang.ui.wellHint;
    if (display !== this.lastDrawnPortalText && this.portalLabelRef) {
      this.lastDrawnPortalText = display;
      this.drawLabel(this.portalLabelRef);
    }
  }

  private isPropTouchingPortal(prop: GrabbableProp): boolean {
    if (this.portalCube.isPointTouching(prop.mesh.position, 0.14)) {
      return true;
    }
    prop.mesh.updateMatrixWorld(true);
    this._box.setFromObject(prop.mesh);
    const cx = this.portalCube.centerPos.x;
    const cz = this.portalCube.centerPos.z;
    const pad = this.portalCube.halfSpan + 0.12;
    return (
      this._box.max.x >= cx - pad &&
      this._box.min.x <= cx + pad &&
      this._box.max.z >= cz - pad &&
      this._box.min.z <= cz + pad &&
      this._box.max.y >= 0.02 &&
      this._box.min.y <= this.portalCube.portalHeight + 0.12
    );
  }

  public spawnConsolePartProp(
    consoleId: string,
    spawnPos: THREE.Vector3,
    slot: GranularSlot,
    variantId: string,
    getLabel: () => string,
  ): GrabbableProp {
    // Replace any unheld materialized part still sitting on this console's podium
    for (let i = this.props.length - 1; i >= 0; i--) {
      const existing = this.props[i];
      if (existing.isConsoleSpawned && existing.consoleId === consoleId && !existing.isHeld) {
        this.disposeAndRemovePropAt(i);
      }
    }

    const raceId = slot === 'head' ? (variantId as HeadRaceId) : undefined;
    const setId = slot !== 'head' ? (variantId as BodySetId) : undefined;
    const mesh =
      slot === 'head' && raceId
        ? buildHeadMesh(raceId)
        : buildSetPreviewMesh(slot as Exclude<BodySlot, 'head'>, setId!);
    mesh.scale.setScalar(0.14);
    mesh.position.copy(spawnPos);
    this.group.add(mesh);

    const home = spawnPos.clone();
    const lb = this.computeLocalBoundsAndTip(mesh);
    const prop: GrabbableProp = {
      id: `console_${consoleId}_${++this.consoleSpawnSeq}`,
      kind: 'customPart',
      mesh,
      homePos: home,
      restY: spawnPos.y,
      radius: 0.27,
      weightKg: this.calculateWeightFromTypeAndSize('customPart', lb.bounds),
      localBounds: lb.bounds,
      tipHeightRatio: lb.tipHeightRatio,
      settled: true,
      damageMin: 15,
      damageMax: 24,
      velocity: new THREE.Vector3(),
      angularVel: new THREE.Vector3(),
      isHeld: false,
      heldBy: null,
      holdLocalPos: new THREE.Vector3(),
      holdLocalQuat: new THREE.Quaternion(),
      lastWorldPos: home.clone(),
      handSpeed: 0,
      hitCooldown: 0,
      impactCooldown: 0,
      customSlot: slot,
      raceId,
      setId,
      isConsoleSpawned: true,
      consoleId,
      spawnAnimTimer: 0.42,
      getLabel,
    };
    this.props.push(prop);
    return prop;
  }

  private disposeAndRemovePropAt(index: number) {
    const prop = this.props[index];
    this.removeDroppedWeaponGoldenBeacon(prop);
    this.group.remove(prop.mesh);
    prop.mesh.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
    this.props.splice(index, 1);
  }

  // =========================================================================
  // ROOM 5: FORGE OF THE FIRST CORE — 8 PODIUMS, HOVERING, 1.5M PARTICLES, 10S RESPAWN
  // =========================================================================
  private buildRoom5ForgeWeapons() {
    const cx = ROOM_CENTERS.room5.x;
    const cz = ROOM_CENTERS.room5.z;

    const weaponOrder: WeaponKind[] = [
      'sword',
      'dagger',
      'staff',
      'axe',
      'mace',
      'shield',
      'orb',
      'bow',
    ];

    const particlesPerPodium = 20;
    const totalParticles = weaponOrder.length * particlesPerPodium;
    const pPositions = new Float32Array(totalParticles * 3);
    const pPodiumPos = new Float32Array(totalParticles * 3);
    const pPhase = new Float32Array(totalParticles);
    const pRadius = new Float32Array(totalParticles);
    const pSpeed = new Float32Array(totalParticles);
    const pColor = new Float32Array(totalParticles * 3);
    const tempColor = new THREE.Color();

    weaponOrder.forEach((kind, idx) => {
      const spec = WEAPON_SPECS[kind];
      const angle = (idx / weaponOrder.length) * Math.PI * 2 + 0.22;
      const r = 5.8;
      const px = cx + Math.cos(angle) * r;
      const pz = cz + Math.sin(angle) * r;

      const ped = this.dungeon.createOrnatePedestal(0.45, 0.92);
      ped.position.set(px, 0, pz);
      this.group.add(ped);

      // Glowing magic halo ring on top of podium (also indicates 10s respawn recharge)
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(spec.accentColor),
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.42, 32), ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.set(px, 0.94, pz);
      this.group.add(ringMesh);

      const weapon = this.createWeaponMesh(kind, {
        forHand: false,
        rarity: spec.rarity,
      });
      const restY = 1.32;
      const home = new THREE.Vector3(px, restY, pz);
      weapon.position.copy(home);
      this.group.add(weapon);

      this.createFloatingLabel(
        new THREE.Vector3(px, 2.25, pz),
        spec.getName,
        RARITY_COLORS[spec.rarity].hex,
        1.45,
      );

      const lb = this.computeLocalBoundsAndTip(weapon);
      const prop: GrabbableProp = {
        id: `forge_${kind}_${idx}`,
        kind: 'weapon',
        forgeWeaponKind: kind,
        podiumIndex: idx,
        mesh: weapon,
        homePos: home,
        restY,
        radius: 0.3,
        weightKg: spec.weightKg,
        localBounds: lb.bounds,
        tipHeightRatio: lb.tipHeightRatio,
        settled: true,
        damageMin: spec.dmgMin,
        damageMax: spec.dmgMax,
        velocity: new THREE.Vector3(),
        angularVel: new THREE.Vector3(),
        isHeld: false,
        heldBy: null,
        holdLocalPos: new THREE.Vector3(),
        holdLocalQuat: new THREE.Quaternion(),
        lastWorldPos: home.clone(),
        handSpeed: 0,
        hitCooldown: 0,
        impactCooldown: 0,
        getLabel: spec.getName,
      };
      this.props.push(prop);

      this.forgePodiums.push({
        kind,
        pos: new THREE.Vector3(px, 0.92, pz),
        prop,
        respawnTimer: 0,
        ringMesh,
        ringMat,
      });

      // Populate rising magic particles for this podium (fades out at +1.5m)
      tempColor.set(spec.accentColor);
      for (let j = 0; j < particlesPerPodium; j++) {
        const pi = idx * particlesPerPodium + j;
        pPositions[pi * 3] = px;
        pPositions[pi * 3 + 1] = 0.92;
        pPositions[pi * 3 + 2] = pz;

        pPodiumPos[pi * 3] = px;
        pPodiumPos[pi * 3 + 1] = 0.92;
        pPodiumPos[pi * 3 + 2] = pz;

        pPhase[pi] = j / particlesPerPodium + Math.random() * 0.04;
        pRadius[pi] = 0.12 + Math.random() * 0.24;
        pSpeed[pi] = 0.38 + Math.random() * 0.26;

        pColor[pi * 3] = tempColor.r;
        pColor[pi * 3 + 1] = tempColor.g;
        pColor[pi * 3 + 2] = tempColor.b;
      }
    });

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    pGeo.setAttribute('aPodiumPos', new THREE.BufferAttribute(pPodiumPos, 3));
    pGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhase, 1));
    pGeo.setAttribute('aRadius', new THREE.BufferAttribute(pRadius, 1));
    pGeo.setAttribute('aSpeed', new THREE.BufferAttribute(pSpeed, 1));
    pGeo.setAttribute('aColor', new THREE.BufferAttribute(pColor, 3));
    // Generous bounding sphere across Room 5 so frustum culling never clips rising sparks
    pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 1.7, cz), 9.0);

    this.podiumParticleMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute vec3 aPodiumPos;
        attribute float aPhase;
        attribute float aRadius;
        attribute float aSpeed;
        attribute vec3 aColor;
        varying float vAlpha;
        varying vec3 vColor;

        void main() {
          float t = fract(aPhase + uTime * aSpeed);
          float h = t * 1.5; // strictly rises 1.5m above podium and vanishes
          float angle = aPhase * 6.28318 + t * 4.2;
          float r = aRadius * (1.0 - t * 0.38);
          vec3 worldPos = aPodiumPos + vec3(cos(angle) * r, h, sin(angle) * r);

          float fadeIn = smoothstep(0.0, 0.14, t);
          float fadeOut = 1.0 - smoothstep(0.62, 1.0, t);
          vAlpha = fadeIn * fadeOut;
          vColor = aColor;

          vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
          gl_PointSize = clamp(42.0 / max(0.5, -mvPosition.z), 3.0, 18.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vColor;

        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float dist = length(d);
          if (dist > 0.5) discard;
          float core = smoothstep(0.5, 0.05, dist);
          vec3 col = mix(vColor, vec3(1.0), core * 0.45);
          gl_FragColor = vec4(col, core * vAlpha * 0.92);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.podiumParticles = new THREE.Points(pGeo, this.podiumParticleMat);
    this.podiumParticles.xb = { pointerEvents: 'none' };
    this.group.add(this.podiumParticles);
  }

  private ensureDroppedBeaconMaterial(): THREE.ShaderMaterial {
    if (this.droppedBeaconMat) return this.droppedBeaconMat;
    this.droppedBeaconMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        attribute float aPhase;
        attribute float aRadius;
        attribute float aSpeed;
        attribute float aHeight;
        attribute float aSize;
        attribute vec3 aColor;
        varying float vAlpha;
        varying vec3 vColor;

        void main() {
          float t = fract(aPhase + uTime * aSpeed);
          float h = t * aHeight;
          float angle = aPhase * 6.28318 + t * 3.6;
          float r = aRadius * (0.72 + 0.45 * sin(t * 3.14159));
          vec3 localPos = vec3(cos(angle) * r, h, sin(angle) * r);

          float fadeIn = smoothstep(0.0, 0.12, t);
          float fadeOut = 1.0 - smoothstep(0.55, 1.0, t);
          vAlpha = fadeIn * fadeOut;
          vColor = aColor;

          vec4 mvPosition = modelViewMatrix * vec4(localPos, 1.0);
          gl_PointSize = clamp((58.0 * aSize) / max(0.5, -mvPosition.z), 3.5, 22.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vAlpha;
        varying vec3 vColor;

        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float dist = length(d);
          if (dist > 0.5) discard;
          float core = smoothstep(0.5, 0.04, dist);
          vec3 col = mix(vColor, vec3(1.0, 0.99, 0.88), core * 0.65);
          gl_FragColor = vec4(col, core * vAlpha * 0.96 * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return this.droppedBeaconMat;
  }

  private attachDroppedWeaponGoldenBeacon(p: GrabbableProp, floorY: number) {
    this.removeDroppedWeaponGoldenBeacon(p);

    const count = 36;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const radii = new Float32Array(count);
    const speeds = new Float32Array(count);
    const heights = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color(0xfef08a),
      new THREE.Color(0xfde047),
      new THREE.Color(0xfbbf24),
      new THREE.Color(0xf59e0b),
    ];

    for (let i = 0; i < count; i++) {
      phases[i] = Math.random();
      radii[i] = 0.14 + Math.random() * 0.36;
      speeds[i] = 0.34 + Math.random() * 0.30;
      heights[i] = 2.2 + Math.random() * 0.95; // Rises high (~2.2-3.15m) so visible from afar
      sizes[i] = 0.78 + Math.random() * 0.65;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aHeight', new THREE.BufferAttribute(heights, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.6, 0), 3.8);

    const pts = new THREE.Points(geo, this.ensureDroppedBeaconMaterial());
    pts.position.set(p.floatAnchorX ?? p.mesh.position.x, floorY + 0.06, p.floatAnchorZ ?? p.mesh.position.z);
    pts.xb = { pointerEvents: 'none' };
    this.group.add(pts);
    p.floatBeacon = pts;
  }

  private removeDroppedWeaponGoldenBeacon(p: GrabbableProp) {
    if (!p.floatBeacon) return;
    this.group.remove(p.floatBeacon);
    p.floatBeacon.geometry?.dispose();
    p.floatBeacon = undefined;
  }

  private fadeOutDroppedWeaponGoldenBeacon(p: GrabbableProp, duration = 0.95) {
    if (!p.floatBeacon) return;
    const pts = p.floatBeacon;
    p.floatBeacon = undefined;
    const mat = this.ensureDroppedBeaconMaterial().clone();
    mat.uniforms.uOpacity.value = 1.0;
    pts.material = mat;
    this.fadingBeacons.push({ pts, mat, age: 0, duration });
  }

  private ensureVaseGoldenBurstMaterial(): THREE.ShaderMaterial {
    if (this.vaseGoldenBurstMat) return this.vaseGoldenBurstMat;
    this.vaseGoldenBurstMat = new THREE.ShaderMaterial({
      uniforms: {
        uAge: { value: 0 },
        uDuration: { value: 0.95 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aVel;
        attribute float aSize;
        attribute vec3 aColor;
        uniform float uAge;
        uniform float uDuration;
        varying float vAlpha;
        varying vec3 vColor;

        void main() {
          float t = clamp(uAge / max(0.01, uDuration), 0.0, 1.0);
          float spread = 1.0 - pow(1.0 - t, 2.35);
          vec3 localPos = position + aVel * (spread * 0.72);
          float swirl = t * 1.25;
          float c = cos(swirl);
          float s = sin(swirl);
          localPos.xz = mat2(c, -s, s, c) * localPos.xz;
          localPos.y += t * 0.24;

          float fadeIn = smoothstep(0.0, 0.06, t);
          float fadeOut = 1.0 - smoothstep(0.32, 1.0, t);
          vAlpha = fadeIn * fadeOut;
          vColor = aColor;

          vec4 mvPosition = modelViewMatrix * vec4(localPos, 1.0);
          gl_PointSize = clamp((54.0 * aSize * (1.0 - t * 0.6)) / max(0.4, -mvPosition.z), 2.5, 22.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vColor;

        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float dist = length(d);
          if (dist > 0.5) discard;
          float core = smoothstep(0.5, 0.04, dist);
          vec3 col = mix(vColor, vec3(1.0, 0.99, 0.9), core * 0.68);
          gl_FragColor = vec4(col, core * vAlpha * 0.98);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return this.vaseGoldenBurstMat;
  }

  private spawnVaseGoldenDispersionBurst(vasePos: THREE.Vector3, radius: number) {
    const count = 56;
    const positions = new Float32Array(count * 3);
    const vels = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const colors = new Float32Array(count * 3);

    const palette = [
      new THREE.Color(0xfffbeb),
      new THREE.Color(0xfef08a),
      new THREE.Color(0xfde047),
      new THREE.Color(0xfbbf24),
      new THREE.Color(0xf59e0b),
    ];

    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 0.04 + Math.random() * radius;
      const y = 0.06 + Math.random() * 0.78;
      positions[i * 3] = Math.cos(ang) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(ang) * r;

      const outSpd = 0.9 + Math.random() * 1.95;
      vels[i * 3] = Math.cos(ang) * outSpd + (Math.random() - 0.5) * 0.35;
      vels[i * 3 + 1] = 0.45 + Math.random() * 1.45;
      vels[i * 3 + 2] = Math.sin(ang) * outSpd + (Math.random() - 0.5) * 0.35;

      sizes[i] = 0.68 + Math.random() * 0.76;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aVel', new THREE.BufferAttribute(vels, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 3.0);

    const duration = 0.95;
    const mat = this.ensureVaseGoldenBurstMaterial().clone();
    mat.uniforms.uAge.value = 0;
    mat.uniforms.uDuration.value = duration;

    const pts = new THREE.Points(geo, mat);
    pts.position.copy(vasePos);
    pts.xb = { pointerEvents: 'none' };
    this.group.add(pts);
    this.vaseGoldenBursts.push({ pts, mat, age: 0, duration });
  }

  private evaporateAndRestoreHistoryVases() {
    const vases = this.pendingHistoryResetVases.splice(0);
    if (vases.length === 0) return;

    if (this.group.visible) {
      sfx.playChime(880);
    }

    for (const p of vases) {
      this.spawnVaseGoldenDispersionBurst(
        p.mesh.position,
        p.vaseColor === 'white' ? 0.34 : 0.24,
      );
      p.isHeld = false;
      p.heldBy = null;
      p.mesh.position.copy(p.homePos);
      p.mesh.rotation.set(0, 0, 0);
      p.velocity.set(0, 0, 0);
      p.angularVel.set(0, 0, 0);
      p.settled = true;
      p.lastWorldPos.copy(p.homePos);
      p.mesh.visible = true;
      const baseScale = p.baseScale ?? 1;
      p.mesh.scale.setScalar(baseScale * 0.12);
      p.vaseRespawnAnimTimer = 0.44;
    }
  }

  public tickHistoryVaseReset(dt: number) {
    if (this.historyVaseResetTimer > 0) {
      this.historyVaseResetTimer = Math.max(0, this.historyVaseResetTimer - dt);
      if (this.historyVaseResetTimer === 0 && this.pendingHistoryResetVases.length > 0) {
        this.evaporateAndRestoreHistoryVases();
      }
    }

    for (let i = this.vaseGoldenBursts.length - 1; i >= 0; i--) {
      const b = this.vaseGoldenBursts[i];
      b.age += dt;
      b.mat.uniforms.uAge.value = b.age;
      if (b.age >= b.duration) {
        this.group.remove(b.pts);
        b.pts.geometry?.dispose();
        b.mat.dispose();
        this.vaseGoldenBursts.splice(i, 1);
      }
    }
  }

  public createArrowMesh(): THREE.Group {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.83, 6),
      this.matBowWood,
    );
    shaft.rotation.x = Math.PI / 2;
    // Tip (+Z) faces lookAt target; feathers (-Z) sit in the draw hand
    const head = new THREE.Mesh(
      new THREE.ConeGeometry(0.022, 0.075, 4),
      this.matCrystalBlade,
    );
    head.rotation.x = Math.PI / 2;
    head.position.z = 0.445;

    const fletch1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.004, 0.048, 0.1),
      this.matFeather,
    );
    fletch1.position.z = -0.355;
    const fletch2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.048, 0.004, 0.1),
      this.matFeather,
    );
    fletch2.position.z = -0.355;

    g.add(shaft, head, fletch1, fletch2);
    return g;
  }

  public createWeaponMesh(
    type: WeaponKind,
    opts?: { forHand?: boolean; rarity?: ItemRarity },
  ): THREE.Group {
    const g = new THREE.Group();
    if (type === 'sword') {
      const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), this.matGold);
      pommel.position.y = -0.12;
      const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.22, 8), this.matDarkMarble);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.06), this.matGold);
      guard.position.y = 0.12;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.74, 0.018), this.matCrystalBlade);
      blade.position.y = 0.5;
      const coreLine = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.62, 0.024), this.matEnergyBlue);
      coreLine.position.y = 0.48;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.15, 4), this.matCrystalBlade);
      tip.rotation.y = Math.PI / 4;
      tip.position.y = 0.94;
      g.add(pommel, hilt, guard, blade, coreLine, tip);
    } else if (type === 'dagger') {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.16, 8), this.matDarkMarble);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.042), this.matGold);
      guard.position.y = 0.085;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.34, 0.014), this.matCrystalBlade);
      blade.position.y = 0.27;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.11, 4), this.matEnergyBlue);
      tip.rotation.y = Math.PI / 4;
      tip.position.y = 0.49;
      g.add(grip, guard, blade, tip);
    } else if (type === 'staff') {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.021, 1.24, 10), this.matGold);
      shaft.position.y = 0.18;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.08, 8), this.matDarkMarble);
      collar.position.y = 0.78;
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 20), this.matGold);
      crown.position.y = 0.9;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.088, 0), this.matEnergyBlue);
      gem.scale.set(0.7, 1.5, 0.7);
      gem.position.y = 0.9;
      g.add(shaft, collar, crown, gem);
    } else if (type === 'axe') {
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.88, 8), this.matDarkMarble);
      haft.position.y = 0.18;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.14, 8), this.matGold);
      cap.position.y = 0.56;
      const bladeL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.022), this.matSteelDark);
      bladeL.position.set(-0.11, 0.56, 0);
      bladeL.rotation.z = 0.18;
      const edgeL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.026), this.matCrystalBlade);
      edgeL.position.set(-0.2, 0.56, 0);
      edgeL.rotation.z = 0.18;
      const bladeR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.022), this.matSteelDark);
      bladeR.position.set(0.11, 0.56, 0);
      bladeR.rotation.z = -0.18;
      const edgeR = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.026), this.matCrystalBlade);
      edgeR.position.set(0.2, 0.56, 0);
      edgeR.rotation.z = -0.18;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.14, 4), this.matGold);
      spike.position.y = 0.7;
      g.add(haft, cap, bladeL, edgeL, bladeR, edgeR, spike);
    } else if (type === 'mace') {
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.75, 8), this.matDarkMarble);
      handle.position.y = 0.1;
      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.135, 0), this.matGold);
      head.position.y = 0.54;
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.155, 0), this.matEnergyBlue);
      core.position.y = 0.54;
      g.add(handle, head, core);
    } else if (type === 'shield') {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.21, 0.036, 8), this.matShieldFace);
      plate.rotation.x = Math.PI / 2;
      plate.scale.set(0.86, 1, 1.15);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.024, 8, 8), this.matGold);
      rim.scale.set(0.86, 1.15, 1);
      rim.rotation.z = Math.PI / 8;
      const boss = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), this.matEnergyBlue);
      boss.scale.set(1, 1, 0.5);
      boss.position.z = 0.024;
      const barV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.44, 0.022), this.matGold);
      barV.position.z = 0.016;
      const barH = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.032, 0.022), this.matGold);
      barH.position.z = 0.016;
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 8), this.matDarkMarble);
      grip.position.z = -0.055;
      g.add(plate, rim, boss, barV, barH, grip);
    } else if (type === 'orb') {
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.155, 1), this.matFireOrb);
      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.016, 8, 24), this.matGold);
      ring1.rotation.x = Math.PI * 0.32;
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.012, 8, 24), this.matGold);
      ring2.rotation.y = Math.PI * 0.4;
      g.add(orb, ring1, ring2);
    } else {
      // Bow + bowstring: grip riser centered at (0, 0, 0), limbs sweep backward (+Z) so hand holds riser directly
      const curvePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const y = (t - 0.5) * 0.98;
        const offset = Math.abs(t - 0.5) * 2;
        const sweepBack = Math.pow(offset, 1.75) * 0.235 - Math.pow(offset, 4.0) * 0.035;
        curvePts.push(new THREE.Vector3(0, y, sweepBack));
      }
      const bowCurve = new THREE.CatmullRomCurve3(curvePts);
      const bowGeo = new THREE.TubeGeometry(bowCurve, 20, 0.021, 8, false);
      const limbs = new THREE.Mesh(bowGeo, this.matBowWood);
      const riser = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.19, 0.054), this.matGold);
      riser.position.set(0, 0, 0);
      const topTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), this.matEnergyBlue);
      topTip.position.copy(curvePts[curvePts.length - 1]);
      const botTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), this.matEnergyBlue);
      botTip.position.copy(curvePts[0]);

      const strGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.49, 0.2),
        new THREE.Vector3(0, 0, 0.2),
        new THREE.Vector3(0, -0.49, 0.2),
      ]);
      const strMat = new THREE.LineBasicMaterial({ color: 0x99f6e4 });
      const bowString = new THREE.Line(strGeo, strMat);
      bowString.name = 'bowString';
      g.userData.bowString = bowString;
      g.add(limbs, riser, topTip, botTip, bowString);

      if (!opts?.forHand) {
        // Fan of 3 showcase arrows beside the bow on podium (tips pointing up)
        for (let k = -1; k <= 1; k++) {
          const arr = this.createArrowMesh();
          arr.rotation.x = -Math.PI / 2;
          arr.rotation.z = k * 0.16;
          arr.position.set(0.18 + k * 0.04, 0.095, 0.08);
          g.add(arr);
        }
      }
    }
    attachRarityOutline(g, RARITY_COLORS[opts?.rarity ?? 'white'].num, 0.008);
    return g;
  }

  // =========================================================================
  // CORRIDOR VASES (4 per corridor, grabbable & throwable with size-scaled DMG!)
  // =========================================================================
  private buildCorridorVases() {
    this.dungeon.vasePlacements.forEach((vp, idx) => {
      const vase = this.createVaseMesh(vp.large);
      const scale = vp.large ? 1.25 : 0.9;
      vase.scale.setScalar(scale);
      const restY = 0;
      vase.position.set(vp.position.x, restY, vp.position.z);
      this.group.add(vase);

      const lb = this.computeLocalBoundsAndTip(vase);
      this.props.push({
        id: `vase_${idx}`,
        kind: 'vase',
        mesh: vase,
        homePos: vase.position.clone(),
        restY,
        radius: vp.large ? 0.34 : 0.22,
        weightKg: this.calculateWeightFromTypeAndSize('vase', lb.bounds),
        localBounds: lb.bounds,
        tipHeightRatio: lb.tipHeightRatio,
        settled: true,
        damageMin: vp.large ? 50 : 22,
        damageMax: vp.large ? 65 : 32,
        velocity: new THREE.Vector3(),
        angularVel: new THREE.Vector3(),
        isHeld: false,
        heldBy: null,
        holdLocalPos: new THREE.Vector3(),
        holdLocalQuat: new THREE.Quaternion(),
        lastWorldPos: vase.position.clone(),
        handSpeed: 0,
        hitCooldown: 0,
        impactCooldown: 0,
        baseScale: scale,
        vaseColor: vp.large ? 'white' : 'black',
        getLabel: () => (vp.large ? i18n.lang.items.vaseLarge : i18n.lang.items.vaseSmall),
      });
    });
  }

  private buildRoom1HistoryTriggerBoxes() {
    const invisMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const plat of this.dungeon.spawnPlatforms) {
      const boxMesh = new THREE.Mesh(
        new THREE.BoxGeometry(plat.halfSize * 2, 1.4, plat.halfSize * 2),
        invisMat,
      );
      boxMesh.position.set(plat.x, plat.height + 0.7, plat.z);
      boxMesh.visible = false;
      boxMesh.xb = { pointerEvents: 'none' };
      this.group.add(boxMesh);
      this.historyTriggerBoxes.push({
        center: new THREE.Vector3(plat.x, plat.height, plat.z),
        halfSize: plat.halfSize,
        maxY: plat.height + 1.4,
        boxMesh,
      });
    }
  }

  public resetHistorySecretState() {
    this.historySecretUnlocked = false;
    this.lastOccupiedHistoryPlatforms = 0;
    this.pendingHistoryResetVases.length = 0;
    this.historyVaseResetTimer = 0;
  }

  private evaluateRoom1HistoryVases() {
    if (this.historyTriggerBoxes.length < 6) return;

    let occupiedPlatforms = 0;
    let totalVasesOnPlatforms = 0;
    let whiteCount = 0;
    let blackCount = 0;
    const matchedVases: GrabbableProp[] = [];

    for (const tb of this.historyTriggerBoxes) {
      let countHere = 0;
      for (const p of this.props) {
        if (p.kind !== 'vase' || p.isHeld || !p.mesh.visible || !p.vaseColor) continue;
        const px = p.mesh.position.x;
        const py = p.mesh.position.y;
        const pz = p.mesh.position.z;
        if (
          Math.abs(px - tb.center.x) <= tb.halfSize + 0.08 &&
          Math.abs(pz - tb.center.z) <= tb.halfSize + 0.08 &&
          py >= 0.1 &&
          py <= tb.maxY
        ) {
          countHere += 1;
          totalVasesOnPlatforms += 1;
          matchedVases.push(p);
          if (p.vaseColor === 'white') whiteCount += 1;
          else blackCount += 1;
        }
      }
      if (countHere > 0) occupiedPlatforms += 1;
    }

    if (occupiedPlatforms > this.lastOccupiedHistoryPlatforms && !this.historySecretUnlocked) {
      sfx.playSafeWheelTick();
    }
    this.lastOccupiedHistoryPlatforms = occupiedPlatforms;

    // Strictly 3 white vases + 3 black vases across all 6 Room 1 platforms (never 4 white!)
    if (
      !this.historySecretUnlocked &&
      occupiedPlatforms === 6 &&
      totalVasesOnPlatforms === 6 &&
      whiteCount === 3 &&
      blackCount === 3
    ) {
      this.historySecretUnlocked = true;
      this.pendingHistoryResetVases = matchedVases;
      this.historyVaseResetTimer = 5.0;
      this.onHistorySecretUnlocked?.();
    }
  }

  private createVaseMesh(large: boolean): THREE.Group {
    const g = new THREE.Group();
    const pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.14, 0),
      new THREE.Vector2(0.16, 0.08),
      new THREE.Vector2(0.24, 0.34),
      new THREE.Vector2(0.19, 0.56),
      new THREE.Vector2(0.1, 0.68),
      new THREE.Vector2(0.15, 0.78),
      new THREE.Vector2(0.11, 0.78),
    ];
    const body = new THREE.Mesh(
      new THREE.LatheGeometry(pts, 24),
      large ? this.matWhiteVase : this.matBlackVase,
    );
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.024, 8, 20), this.matGold);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.74;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), this.matEnergyBlue);
    gem.position.y = 0.85;
    g.add(body, collar, gem);
    return g;
  }

  // =========================================================================
  // HALL CANDLESTICKS (4 per hall near walls, incl. Tall Human-Height 1.75m!)
  // =========================================================================
  private buildHallCandlesticks() {
    this.dungeon.candlestickPlacements.forEach((cp, idx) => {
      const stick = this.createCandlestickMesh(cp.tall);
      stick.position.set(cp.position.x, 0, cp.position.z);
      this.group.add(stick);

      // Tall candlestick deals 2x damage of the small candlestick!
      const dmgMin = cp.tall ? 48 : 24;
      const dmgMax = cp.tall ? 64 : 32;
      const lb = this.computeLocalBoundsAndTip(stick);

      this.props.push({
        id: `candlestick_${idx}`,
        kind: 'candlestick',
        mesh: stick,
        homePos: stick.position.clone(),
        restY: 0,
        radius: cp.tall ? 0.24 : 0.16,
        weightKg: this.calculateWeightFromTypeAndSize('candlestick', lb.bounds),
        localBounds: lb.bounds,
        tipHeightRatio: lb.tipHeightRatio,
        settled: true,
        damageMin: dmgMin,
        damageMax: dmgMax,
        velocity: new THREE.Vector3(),
        angularVel: new THREE.Vector3(),
        isHeld: false,
        heldBy: null,
        holdLocalPos: new THREE.Vector3(),
        holdLocalQuat: new THREE.Quaternion(),
        lastWorldPos: stick.position.clone(),
        handSpeed: 0,
        hitCooldown: 0,
        impactCooldown: 0,
        getLabel: () =>
          cp.tall ? i18n.lang.items.candlestickTall : i18n.lang.items.candlestickSmall,
      });
    });
  }

  /**
   * Small ornate candlestick OR Tall human-height (~1.75m) candlestick modeled after 33466656_26c35924.jpg:
   * dark obsidian shaft, central golden diamond collar, glowing cyan crystals top/center/base.
   */
  private createCandlestickMesh(tall: boolean): THREE.Group {
    const g = new THREE.Group();
    const totalH = tall ? 1.75 : 0.65;
    const rBase = tall ? 0.16 : 0.09;

    const base = new THREE.Mesh(new THREE.CylinderGeometry(rBase * 0.85, rBase, totalH * 0.12, 8), this.matDarkMarble);
    base.position.y = totalH * 0.06;

    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(rBase * 0.92, rBase * 0.92, totalH * 0.04, 8), this.matGold);
    baseRing.position.y = totalH * 0.14;

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(rBase * 0.48, rBase * 0.52, totalH * 0.68, 8),
      this.matDarkMarble,
    );
    shaft.position.y = totalH * 0.5;

    // Gold vertical ribs along shaft
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.018, totalH * 0.64, 0.018), this.matGold);
      rib.position.set(Math.cos(a) * rBase * 0.5, totalH * 0.5, Math.sin(a) * rBase * 0.5);
      g.add(rib);
    }

    // Center diamond golden guard + blue crystal core (matches 33466656_26c35924.jpg)
    const midGuard = new THREE.Mesh(new THREE.OctahedronGeometry(rBase * 0.82, 0), this.matGold);
    midGuard.scale.set(0.9, 1.6, 0.9);
    midGuard.position.y = totalH * 0.5;

    const midGem = new THREE.Mesh(new THREE.OctahedronGeometry(rBase * 0.45, 0), this.matEnergyBlue);
    midGem.scale.set(0.6, 1.4, 0.6);
    midGem.position.set(0, totalH * 0.58, rBase * 0.52);

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(rBase * 0.8, rBase * 0.55, totalH * 0.12, 8), this.matGold);
    crown.position.y = totalH * 0.88;

    const topFlame = new THREE.Mesh(new THREE.OctahedronGeometry(rBase * 0.48, 0), this.matEnergyBlue);
    topFlame.scale.set(0.7, 1.8, 0.7);
    topFlame.position.y = totalH * 0.99;

    g.add(base, baseRing, shaft, midGuard, midGem, crown, topFlame);
    return g;
  }

  // =========================================================================
  // STRENGTH GYM WEIGHTS (20, 35, 50, 70, 105 kg) & HEAVY BENCHES (78 kg)
  // =========================================================================
  private buildGymWeightsAndBenches() {
    const weightSpecs: {
      style: 'dumbbell' | 'kettlebell' | 'barbell';
      weightKg: number;
      dmgMin: number;
      dmgMax: number;
      radius: number;
      getLabel: () => string;
      accent: string;
      pos: [number, number];
      rotY: number;
    }[] = [
      // Room 5 Forge South Wall Training Line (clear of center podiums & doorways)
      {
        style: 'dumbbell',
        weightKg: 20,
        dmgMin: 26,
        dmgMax: 34,
        radius: 0.22,
        getLabel: () => i18n.lang.items.dumbbell20,
        accent: '#94a3b8',
        pos: [57.2, 73.3],
        rotY: 0,
      },
      {
        style: 'kettlebell',
        weightKg: 35,
        dmgMin: 38,
        dmgMax: 50,
        radius: 0.22,
        getLabel: () => i18n.lang.items.dumbbell35,
        accent: '#38bdf8',
        pos: [60.0, 73.3],
        rotY: 0,
      },
      {
        style: 'barbell',
        weightKg: 50,
        dmgMin: 52,
        dmgMax: 68,
        radius: 0.36,
        getLabel: () => i18n.lang.items.dumbbell50,
        accent: '#f59e0b',
        pos: [63.0, 73.3],
        rotY: 0,
      },
      {
        style: 'barbell',
        weightKg: 70,
        dmgMin: 74,
        dmgMax: 94,
        radius: 0.42,
        getLabel: () => i18n.lang.items.barbell70,
        accent: '#f97316',
        pos: [66.2, 73.3],
        rotY: 0,
      },
      {
        style: 'barbell',
        weightKg: 105,
        dmgMin: 105,
        dmgMax: 135,
        radius: 0.46,
        getLabel: () => i18n.lang.items.barbell105,
        accent: '#ef4444',
        pos: [69.5, 73.3],
        rotY: 0,
      },
      // Room 6 Slime Arena North-West Training Corner (throwable high-weight arsenal!)
      {
        style: 'dumbbell',
        weightKg: 20,
        dmgMin: 26,
        dmgMax: 34,
        radius: 0.22,
        getLabel: () => i18n.lang.items.dumbbell20,
        accent: '#94a3b8',
        pos: [51.6, -6.5],
        rotY: 0.4,
      },
      {
        style: 'kettlebell',
        weightKg: 35,
        dmgMin: 38,
        dmgMax: 50,
        radius: 0.22,
        getLabel: () => i18n.lang.items.dumbbell35,
        accent: '#38bdf8',
        pos: [54.4, -6.5],
        rotY: 0.2,
      },
      {
        style: 'barbell',
        weightKg: 50,
        dmgMin: 52,
        dmgMax: 68,
        radius: 0.36,
        getLabel: () => i18n.lang.items.dumbbell50,
        accent: '#f59e0b',
        pos: [57.6, -6.5],
        rotY: 0,
      },
      {
        style: 'barbell',
        weightKg: 70,
        dmgMin: 74,
        dmgMax: 94,
        radius: 0.42,
        getLabel: () => i18n.lang.items.barbell70,
        accent: '#f97316',
        pos: [61.0, -6.5],
        rotY: 0,
      },
    ];

    weightSpecs.forEach((ws, idx) => {
      const mesh = this.createGymWeightMesh(ws.style, ws.weightKg);
      mesh.position.set(ws.pos[0], 0, ws.pos[1]);
      mesh.rotation.y = ws.rotY;
      this.group.add(mesh);

      const lb = this.computeLocalBoundsAndTip(mesh);
      // Adjust resting floor Y so bottom touches y=0 cleanly
      const minY = this.computeWorldMinY({ mesh, localBounds: lb.bounds } as GrabbableProp);
      if (minY !== 0) {
        mesh.position.y -= minY;
      }

      this.createFloatingLabel(
        new THREE.Vector3(ws.pos[0], 1.15, ws.pos[1]),
        () => `${ws.getLabel()}`,
        ws.accent,
        1.15,
      );

      const barbellMeta =
        ws.style === 'barbell'
          ? (() => {
              const pairs = ws.weightKg >= 100 ? 3 : ws.weightKg >= 70 ? 2 : 1;
              const innerBaseOffset = ws.weightKg >= 100 ? 0.5 : ws.weightKg >= 70 ? 0.46 : 0.4;
              const sleeveSpan = 0.05 + pairs * 0.06;
              const endProtrusion = 0.22;
              const barLen = (innerBaseOffset + sleeveSpan + endProtrusion) * 2;
              const rPlate = ws.weightKg >= 100 ? 0.24 : ws.weightKg >= 70 ? 0.21 : 0.18;
              return { halfLen: barLen * 0.5 - 0.11, plateY: rPlate };
            })()
          : null;

      this.props.push({
        id: `weight_${ws.weightKg}_${idx}`,
        kind: 'weight',
        mesh,
        homePos: mesh.position.clone(),
        restY: mesh.position.y,
        radius: ws.radius,
        weightKg: ws.weightKg,
        localBounds: lb.bounds,
        tipHeightRatio: lb.tipHeightRatio,
        settled: true,
        damageMin: ws.dmgMin,
        damageMax: ws.dmgMax,
        velocity: new THREE.Vector3(),
        angularVel: new THREE.Vector3(),
        isHeld: false,
        heldBy: null,
        holdLocalPos: new THREE.Vector3(),
        holdLocalQuat: new THREE.Quaternion(),
        isBarbell: ws.style === 'barbell',
        barbellHalfLen: barbellMeta?.halfLen,
        barbellPlateY: barbellMeta?.plateY,
        secondaryHeldBy: null,
        coopEndSide: null,
        lastWorldPos: mesh.position.clone(),
        handSpeed: 0,
        hitCooldown: 0,
        impactCooldown: 0,
        getLabel: ws.getLabel,
      });
    });

    // Heavy Stone & Oak Dungeon Benches (78 kg — requires co-op lifting until solo strength >= 78!)
    const benchSpots: { x: number; z: number; rotY: number }[] = [
      { x: 8.3, z: 32.0, rotY: Math.PI / 2 }, // Room 1 East wall
      { x: 74.7, z: 62.0, rotY: Math.PI / 2 }, // Room 5 East wall
      { x: 50.3, z: 6.0, rotY: Math.PI / 2 }, // Room 6 West wall
    ];

    benchSpots.forEach((bs, idx) => {
      const mesh = this.createHeavyBenchMesh();
      mesh.position.set(bs.x, 0, bs.z);
      mesh.rotation.y = bs.rotY;
      this.group.add(mesh);

      const lb = this.computeLocalBoundsAndTip(mesh);
      const benchKg = this.calculateWeightFromTypeAndSize('bench', lb.bounds, 78);
      this.createFloatingLabel(
        new THREE.Vector3(bs.x, 1.35, bs.z),
        () => `${i18n.lang.items.heavyBench} · ${benchKg} ${i18n.lang.rpg.kgUnit}`,
        '#f59e0b',
        1.45,
      );

      this.props.push({
        id: `bench_${idx}`,
        kind: 'bench',
        mesh,
        homePos: mesh.position.clone(),
        restY: 0,
        radius: 0.45,
        weightKg: benchKg,
        localBounds: lb.bounds,
        tipHeightRatio: lb.tipHeightRatio,
        settled: true,
        damageMin: 82,
        damageMax: 112,
        velocity: new THREE.Vector3(),
        angularVel: new THREE.Vector3(),
        isHeld: false,
        heldBy: null,
        holdLocalPos: new THREE.Vector3(),
        holdLocalQuat: new THREE.Quaternion(),
        lastWorldPos: mesh.position.clone(),
        handSpeed: 0,
        hitCooldown: 0,
        impactCooldown: 0,
        getLabel: () => i18n.lang.items.heavyBench,
      });
    });
  }

  private createGymWeightMesh(
    style: 'dumbbell' | 'kettlebell' | 'barbell',
    weightKg: number,
  ): THREE.Group {
    const g = new THREE.Group();
    if (style === 'dumbbell') {
      const rPlate = 0.14;
      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.38, 10),
        this.matGold,
      );
      bar.rotation.z = Math.PI / 2;
      bar.position.y = rPlate;

      for (const sx of [-0.14, 0.14]) {
        const plate = new THREE.Mesh(
          new THREE.CylinderGeometry(rPlate, rPlate, 0.075, 6),
          this.matSteelDark,
        );
        plate.rotation.z = Math.PI / 2;
        plate.position.set(sx, rPlate, 0);
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 0.088, 8),
          this.matGold,
        );
        cap.rotation.z = Math.PI / 2;
        cap.position.set(sx, rPlate, 0);
        g.add(plate, cap);
      }
      g.add(bar);
    } else if (style === 'kettlebell') {
      const bell = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 14, 12),
        this.matSteelDark,
      );
      bell.scale.set(1, 0.92, 1);
      bell.position.y = 0.13;
      const flatBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.12, 0.03, 12),
        this.matDarkMarble,
      );
      flatBase.position.y = 0.015;
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.022, 8, 18, Math.PI),
        this.matGold,
      );
      arch.position.y = 0.23;
      const badge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.052, 0.02, 12),
        this.matEnergyBlue,
      );
      badge.rotation.x = Math.PI / 2;
      badge.position.set(0, 0.13, 0.135);
      g.add(flatBase, bell, arch, badge);
    } else {
      // Barbell (50 / 70 / 105 kg) with extended protruding end grip handles for 2-hand & 2-player co-op lifts
      const pairs = weightKg >= 100 ? 3 : weightKg >= 70 ? 2 : 1;
      const innerBaseOffset = weightKg >= 100 ? 0.5 : weightKg >= 70 ? 0.46 : 0.4;
      const sleeveSpan = 0.05 + pairs * 0.06;
      const endProtrusion = 0.22;
      const barLen = (innerBaseOffset + sleeveSpan + endProtrusion) * 2;
      const rPlate = weightKg >= 100 ? 0.24 : weightKg >= 70 ? 0.21 : 0.18;

      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, barLen, 12),
        this.matGold,
      );
      bar.rotation.z = Math.PI / 2;
      bar.position.y = rPlate;
      g.add(bar);

      // Inner shoulder-width knurled grips
      for (const dir of [-1, 1]) {
        const innerGrip = new THREE.Mesh(
          new THREE.CylinderGeometry(0.026, 0.026, 0.18, 10),
          this.matDarkMarble,
        );
        innerGrip.rotation.z = Math.PI / 2;
        innerGrip.position.set(dir * 0.26, rPlate, 0);
        g.add(innerGrip);

        // Plate mounting collar & stacked plates
        const innerBaseX = dir * innerBaseOffset;
        const sleeve = new THREE.Mesh(
          new THREE.CylinderGeometry(0.038, 0.038, sleeveSpan + 0.04, 10),
          this.matGold,
        );
        sleeve.rotation.z = Math.PI / 2;
        sleeve.position.set(innerBaseX + dir * (sleeveSpan * 0.45), rPlate, 0);
        g.add(sleeve);

        for (let p = 0; p < pairs; p++) {
          const rad = rPlate - p * 0.022;
          const plate = new THREE.Mesh(
            new THREE.CylinderGeometry(rad, rad, 0.048, 16),
            p === 0 ? this.matSteelDark : this.matDarkMarble,
          );
          plate.rotation.z = Math.PI / 2;
          plate.position.set(innerBaseX + dir * (p * 0.06 + 0.02), rPlate, 0);
          g.add(plate);

          if (weightKg >= 70 && p === pairs - 1) {
            const rim = new THREE.Mesh(
              new THREE.TorusGeometry(rad * 0.72, 0.012, 8, 16),
              this.matGold,
            );
            rim.rotation.y = Math.PI / 2;
            rim.position.set(innerBaseX + dir * (p * 0.06 + 0.046), rPlate, 0);
            g.add(rim);
          }
        }

        // Protruding outer co-op hand grip & glowing ring accent past the outermost plate
        const outerGripX = dir * (barLen * 0.5 - 0.11);
        const outerGrip = new THREE.Mesh(
          new THREE.CylinderGeometry(0.028, 0.028, 0.16, 12),
          this.matSteelDark,
        );
        outerGrip.rotation.z = Math.PI / 2;
        outerGrip.position.set(outerGripX, rPlate, 0);

        const outerRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.031, 0.006, 8, 14),
          this.matEnergyBlue,
        );
        outerRing.rotation.y = Math.PI / 2;
        outerRing.position.set(dir * (barLen * 0.5 - 0.17), rPlate, 0);

        const pommelCap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, 0.026, 12),
          this.matGold,
        );
        pommelCap.rotation.z = Math.PI / 2;
        pommelCap.position.set(dir * (barLen * 0.5 - 0.013), rPlate, 0);

        g.add(outerGrip, outerRing, pommelCap);
      }
    }
    return g;
  }

  private createHeavyBenchMesh(): THREE.Group {
    const g = new THREE.Group();
    // Thick oak seat slab (1.64m x 0.08m x 0.48m at y=0.46)
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(1.64, 0.085, 0.48),
      this.matBowWood,
    );
    seat.position.y = 0.46;
    g.add(seat);

    // Reinforced iron trim under seat
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.56, 0.05, 0.42),
      this.matSteelDark,
    );
    frame.position.y = 0.4;
    g.add(frame);

    // Tie beam connecting legs
    const tie = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 1.32, 8),
      this.matSteelDark,
    );
    tie.rotation.z = Math.PI / 2;
    tie.position.y = 0.18;
    g.add(tie);

    // 4 carved stone/iron legs + brass corner rivets
    const legOffsets: [number, number][] = [
      [-0.66, -0.17],
      [0.66, -0.17],
      [-0.66, 0.17],
      [0.66, 0.17],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.42, 0.11),
        this.matDarkMarble,
      );
      leg.position.set(lx, 0.21, lz);
      const foot = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 0.05, 0.15),
        this.matSteelDark,
      );
      foot.position.set(lx, 0.025, lz);
      const rivet = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.02, 8),
        this.matGold,
      );
      rivet.position.set(lx * 1.12, 0.508, lz * 1.15);
      g.add(leg, foot, rivet);
    }
    return g;
  }

  // =========================================================================
  // FLOATING LABELS (Language-reactive)
  // =========================================================================
  private createFloatingLabel(
    pos: THREE.Vector3,
    getText: () => string,
    color: string,
    widthMeters: number,
  ): LabelRef {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.set(widthMeters, widthMeters * 0.25, 1);
    sprite.xb = { pointerEvents: 'none' };
    this.group.add(sprite);

    const ref: LabelRef = { sprite, canvas, ctx, tex, getText, color };
    this.drawLabel(ref);
    this.labels.push(ref);
    return ref;
  }

  private drawLabel(ref: LabelRef) {
    const { canvas, ctx, tex, getText, color } = ref;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 13, 28, 0.78)';
    ctx.beginPath();
    ctx.roundRect(12, 18, canvas.width - 24, canvas.height - 36, 18);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getText(), canvas.width / 2, canvas.height / 2, canvas.width - 52);
    tex.needsUpdate = true;
  }

  public refreshLabels() {
    for (const ref of this.labels) {
      this.drawLabel(ref);
    }
    for (const p of this.props) {
      if (p.kind === 'lootCapsule' && p.lootCapsuleLabel && p.lootCapsuleItem) {
        this.drawLootCapsuleLabel(p.lootCapsuleLabel, p.lootCapsuleItem);
      }
    }
  }

  // =========================================================================
  // GRAB, RELEASE, DROP-ZONE CHECKS & PHYSICS UPDATE
  // =========================================================================

  /**
   * Measures the exact minimum Euclidean distance from `worldPoint` to ANY visible
   * child mesh bounding volume of `prop` (oriented bounding box in child local space).
   * Returns 0 when `worldPoint` is inside any part of the object.
   */
  public getDistanceToPropSurface(
    prop: GrabbableProp,
    worldPoint: THREE.Vector3,
    outClosest?: THREE.Vector3,
  ): number {
    prop.mesh.updateMatrixWorld(true);
    let minDist = Infinity;
    let foundMesh = false;

    prop.mesh.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh || !m.visible || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox;
      if (!bb) return;

      foundMesh = true;
      this._invMat.copy(m.matrixWorld).invert();
      this._localPt.copy(worldPoint).applyMatrix4(this._invMat);
      this._localPt.clamp(bb.min, bb.max);
      this._worldPt.copy(this._localPt).applyMatrix4(m.matrixWorld);

      const d = worldPoint.distanceTo(this._worldPt);
      if (d < minDist) {
        minDist = d;
        outClosest?.copy(this._worldPt);
      }
    });

    if (!foundMesh) {
      const d = prop.mesh.position.distanceTo(worldPoint);
      outClosest?.copy(prop.mesh.position);
      return d;
    }
    return minDist;
  }

  public findGrabbableWithInfo(
    worldPos: THREE.Vector3,
    maxDist: number,
    preferRayOrigin?: THREE.Vector3,
    preferRayDir?: THREE.Vector3,
    callerHand?: 'left' | 'right' | 'mouse',
  ): GrabbableMatch | null {
    let bestTouch: GrabbableMatch | null = null;
    let bestRay: GrabbableMatch | null = null;
    let bestRayScore = Infinity;

    for (const p of this.props) {
      if (!p.mesh.visible || (p.dockConsumeTimer ?? 0) > 0) continue;
      if (p.isHeld) {
        const allowSecondHand = Boolean(
          !p.secondaryHeldBy &&
            callerHand &&
            callerHand !== 'mouse' &&
            p.heldBy &&
            p.heldBy !== callerHand &&
            p.heldBy !== 'mouse',
        );
        if (!allowSecondHand) continue;
      }

      const touchReach = p.isHeld ? Math.max(maxDist, 0.34) : maxDist;
      const surfaceDist = this.getDistanceToPropSurface(p, worldPos, this._closestPt);
      if (surfaceDist <= touchReach) {
        if (!bestTouch || surfaceDist < bestTouch.surfaceDist) {
          bestTouch = { prop: p, byRay: false, surfaceDist };
        }
        continue;
      }

      if (preferRayOrigin && preferRayDir && !p.isHeld) {
        this.raycaster.set(preferRayOrigin, preferRayDir);
        this.raycaster.near = 0.05;
        this.raycaster.far = 3.8;
        const hits = this.raycaster.intersectObject(p.mesh, true);
        if (hits.length > 0) {
          const hitDist = hits[0].distance;
          if (hitDist < bestRayScore) {
            bestRayScore = hitDist;
            bestRay = { prop: p, byRay: true, surfaceDist: hitDist };
          }
          continue;
        }

        // Thin-object assist: project each child mesh center onto the ray and check distance to OBB surface
        let bestChildRayScore = Infinity;
        p.mesh.traverse((child) => {
          const m = child as THREE.Mesh;
          if (!m.isMesh || !m.visible || !m.geometry) return;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          const bb = m.geometry.boundingBox;
          if (!bb) return;
          bb.getCenter(this._boxCenter).applyMatrix4(m.matrixWorld);
          const along = this._toChild.copy(this._boxCenter).sub(preferRayOrigin).dot(preferRayDir);
          if (along > 0.12 && along < 3.8) {
            this._rayPt.copy(preferRayOrigin).addScaledVector(preferRayDir, along);
            this._invMat.copy(m.matrixWorld).invert();
            this._localPt.copy(this._rayPt).applyMatrix4(this._invMat).clamp(bb.min, bb.max);
            this._worldPt.copy(this._localPt).applyMatrix4(m.matrixWorld);
            const perpSurface = this._rayPt.distanceTo(this._worldPt);
            if (perpSurface <= 0.18) {
              const score = along + perpSurface * 2.5;
              if (score < bestChildRayScore) bestChildRayScore = score;
            }
          }
        });
        if (bestChildRayScore < bestRayScore) {
          bestRayScore = bestChildRayScore;
          bestRay = { prop: p, byRay: true, surfaceDist: bestChildRayScore };
        }
      }
    }

    return bestTouch ?? bestRay;
  }

  public findNearestGrabbable(
    worldPos: THREE.Vector3,
    maxDist: number,
    preferRayOrigin?: THREE.Vector3,
    preferRayDir?: THREE.Vector3,
    callerHand?: 'left' | 'right' | 'mouse',
  ): GrabbableProp | null {
    return (
      this.findGrabbableWithInfo(worldPos, maxDist, preferRayOrigin, preferRayDir, callerHand)?.prop ??
      null
    );
  }

  /**
   * Returns true if the object was physically grabbed into the hand as a loose prop.
   * Room 5 Forge Podium weapons are consumed into the player's RPG equipment/inventory
   * instead and respawn over the podium after 10 seconds, returning false.
   */
  public grabProp(
    prop: GrabbableProp,
    hand: 'left' | 'right' | 'mouse',
    handPos?: THREE.Vector3,
    handQuat?: THREE.Quaternion,
    grabbedViaRay = false,
  ): boolean {
    // Special Room 5 Forge Podium weapon acquisition
    if (prop.kind === 'weapon' && prop.forgeWeaponKind && prop.podiumIndex !== undefined) {
      const handSide: 'left' | 'right' = hand === 'left' ? 'left' : 'right';
      const result = this.onForgeWeaponPickup?.(prop.forgeWeaponKind, handSide);
      if (!result || !result.ok) {
        sfx.playUiError();
        return false;
      }
      const podium = this.forgePodiums[prop.podiumIndex];
      if (podium) {
        podium.respawnTimer = 10.0;
        podium.prop.mesh.visible = false;
      }
      sfx.playGrab();
      sfx.playChime(698.46);
      return false;
    }

    // Picking up a dropped world Loot Capsule -> transfer back into inventory
    if (prop.kind === 'lootCapsule') {
      this.onPickupLootCapsule?.(prop);
      return false;
    }

    // Picking up a dropped physical Skill Book -> transfer back into inventory
    if (prop.kind === 'book') {
      this.onPickupDroppedBook?.(prop);
      return false;
    }

    // Compute barbell shaft anchor point (inner shoulder-width or protruding co-op ends)
    if (prop.isBarbell) {
      const halfLen = prop.barbellHalfLen ?? 0.72;
      const plateY = prop.barbellPlateY ?? 0.21;
      let gx = 0;
      if (handPos && (hand === 'left' || hand === 'right')) {
        prop.mesh.updateMatrixWorld(true);
        this._localPt.copy(handPos);
        prop.mesh.worldToLocal(this._localPt);
        gx = THREE.MathUtils.clamp(this._localPt.x, -halfLen, halfLen);
      }
      const endSide: 'neg' | 'pos' | null =
        Math.abs(gx) >= halfLen - 0.24 ? (gx < 0 ? 'neg' : 'pos') : null;
      const anchor = new THREE.Vector3(gx, plateY, 0);

      // Attach second hand on the SAME barbell (single player holding with both VR hands)
      if (
        prop.isHeld &&
        !prop.secondaryHeldBy &&
        (hand === 'left' || hand === 'right') &&
        prop.heldBy &&
        prop.heldBy !== hand &&
        prop.heldBy !== 'mouse'
      ) {
        prop.secondaryHeldBy = hand;
        prop.secondaryLocalAnchor = anchor;
        prop.coopEndSide = null;
        sfx.playGrab();
        return true;
      }

      prop.primaryLocalAnchor = anchor;
      prop.secondaryHeldBy = null;
      prop.secondaryLocalAnchor = undefined;
      prop.coopEndSide = endSide;
      prop.needsPrimaryRebind = false;
    } else if (
      prop.isHeld &&
      !prop.secondaryHeldBy &&
      (hand === 'left' || hand === 'right') &&
      prop.heldBy &&
      prop.heldBy !== hand &&
      prop.heldBy !== 'mouse'
    ) {
      // Attach second VR hand on any non-barbell prop (e.g. 35 kg kettlebell, 78 kg stone bench)
      prop.secondaryHeldBy = hand;
      prop.dualHandInitialized = false;
      prop.needsPrimaryRebind = false;
      sfx.playGrab();
      return true;
    }

    prop.isHeld = true;
    prop.heldBy = hand;
    prop.awaitingLiftSupport = false;
    prop.dualHandInitialized = false;
    prop.settled = false;
    prop.velocity.set(0, 0, 0);
    prop.angularVel.set(0, 0, 0);
    prop.lastRepY = prop.mesh.position.y;
    prop.lastRepTime = 0;
    if (prop.kind === 'weapon' && prop.rpgWeaponItem) {
      this.fadeOutDroppedWeaponGoldenBeacon(prop, 0.95);
      prop.droppedWeaponState = 'falling';
      prop.groundSettleTimer = undefined;
      prop.floatingRecallTimer = undefined;
    }
    if (prop.kind === 'languageCube') {
      prop.respawnTimer = undefined;
      prop.dockConsumeTimer = undefined;
      prop.respawnAnimTimer = undefined;
      prop.mesh.scale.setScalar(1);
    }

    if ((hand === 'left' || hand === 'right') && handPos && handQuat) {
      const handInv = handQuat.clone().invert();
      prop.holdLocalQuat.copy(handInv).multiply(prop.mesh.quaternion);
      if (!grabbedViaRay) {
        // Direct touch grab: hold the exact part of the object that the user's hand grabbed
        prop.holdLocalPos.copy(prop.mesh.position).sub(handPos).applyQuaternion(handInv);
      } else {
        // Ray grab: pull object's geometric center smoothly into the hand
        prop.mesh.updateMatrixWorld(true);
        this._box.setFromObject(prop.mesh);
        this._box.getCenter(this._boxCenter);
        const worldOffsetToCenter = this._boxCenter.sub(prop.mesh.position);
        prop.holdLocalPos.copy(worldOffsetToCenter).negate().applyQuaternion(handInv);
      }
    } else {
      // Browser mouse hold: center tall/heavy items comfortably at hand target
      prop.mesh.updateMatrixWorld(true);
      this._box.setFromObject(prop.mesh);
      this._box.getCenter(this._boxCenter);
      const localCenterY = this._boxCenter.y - prop.mesh.position.y;
      prop.holdLocalPos.set(0, -localCenterY * 0.45, 0);
      prop.holdLocalQuat.identity();
    }

    sfx.playGrab();
    return true;
  }

  private isLanguageCubeOverTarget(pos: THREE.Vector3): boolean {
    const horiz = Math.hypot(pos.x - this.greenTargetPos.x, pos.z - this.greenTargetPos.z);
    return (
      pos.distanceTo(this.greenTargetPos) < 0.92 ||
      (horiz < 0.72 && pos.y >= 0.72 && pos.y <= 1.85)
    );
  }

  private activateLanguageCubeOnTarget(prop: GrabbableProp) {
    if (!prop.languageCode) return;
    prop.isHeld = false;
    prop.heldBy = null;
    prop.settled = false;
    sfx.playChime(587.33);
    this.onLanguagePicked(prop.languageCode);
    // Absorb into the green target cube, then respawn on pedestal after 10 seconds for other players
    prop.mesh.position.copy(this.greenTargetPos);
    prop.mesh.rotation.set(0, 0, 0);
    prop.velocity.set(0, 0, 0);
    prop.angularVel.set(0, 0, 0);
    prop.dockConsumeTimer = 0.65;
    prop.respawnTimer = 10.0;
  }

  public releaseProp(
    prop: GrabbableProp,
    throwVelocity: THREE.Vector3,
    releasingHand?: 'left' | 'right' | 'mouse',
  ) {
    // If releasing one hand of a two-hand held prop, smoothly keep the remaining hand holding it
    if (prop.secondaryHeldBy && releasingHand) {
      if (releasingHand === prop.secondaryHeldBy) {
        prop.secondaryHeldBy = null;
        prop.secondaryLocalAnchor = undefined;
        prop.dualHandInitialized = false;
        prop.needsPrimaryRebind = true;
        return;
      }
      if (releasingHand === prop.heldBy) {
        prop.heldBy = prop.secondaryHeldBy;
        prop.primaryLocalAnchor = prop.secondaryLocalAnchor;
        prop.secondaryHeldBy = null;
        prop.secondaryLocalAnchor = undefined;
        prop.dualHandInitialized = false;
        prop.needsPrimaryRebind = true;
        return;
      }
    }

    prop.isHeld = false;
    prop.heldBy = null;
    prop.secondaryHeldBy = null;
    prop.secondaryLocalAnchor = undefined;
    prop.primaryLocalAnchor = undefined;
    prop.coopEndSide = null;
    prop.needsPrimaryRebind = false;
    prop.awaitingLiftSupport = false;
    prop.dualHandInitialized = false;
    prop.settled = false;
    prop.velocity.copy(throwVelocity);
    // Heavier objects rotate more slowly when thrown due to rotational inertia
    const spinInertia = THREE.MathUtils.clamp(1.0 / (1 + prop.weightKg * 0.045), 0.15, 1.0);
    prop.angularVel.set(
      (Math.random() - 0.5) * 4 * spinInertia,
      (Math.random() - 0.5) * 4 * spinInertia,
      (Math.random() - 0.5) * 4 * spinInertia,
    );

    // Check Language Drop Pedestal in Room 2 (place on pedestal & release)
    if (prop.kind === 'languageCube' && prop.languageCode) {
      if (this.isLanguageCubeOverTarget(prop.mesh.position)) {
        this.activateLanguageCubeOnTarget(prop);
        return;
      }
      // If dropped or thrown elsewhere in the room, also restore to pedestal after 10 seconds
      prop.respawnTimer = 10.0;
    }

    // Check Customization Portal Cube in Room 4 (contact with any portal face or interior)
    if (prop.kind === 'customPart' && prop.customSlot) {
      if (this.isPropTouchingPortal(prop)) {
        sfx.playWellEquip();
        this.portalCube.triggerFlash(1.0);
        this.onCustomPartEquipped(prop.customSlot, (prop.raceId ?? prop.setId)!);
        if (prop.isConsoleSpawned) {
          const idx = this.props.indexOf(prop);
          if (idx >= 0) this.disposeAndRemovePropAt(idx);
          return;
        }
        // Return museum item cleanly back onto its showcase pedestal
        prop.mesh.position.copy(prop.homePos);
        prop.mesh.rotation.set(0, 0, 0);
        prop.velocity.set(0, 0, 0);
        prop.angularVel.set(0, 0, 0);
        return;
      }
    }

    if (prop.kind === 'vase') {
      this.evaluateRoom1HistoryVases();
    }

    if (prop.kind === 'weapon' && prop.rpgWeaponItem) {
      this.removeDroppedWeaponGoldenBeacon(prop);
      prop.droppedWeaponState = 'falling';
      prop.groundSettleTimer = 3.0;
      prop.floatingRecallTimer = 10.0;
    }

    if (throwVelocity.length() > 1.2) {
      sfx.playThrow();
    }
  }

  public spawnDroppedWeapon(
    item: RpgItem,
    worldPos: THREE.Vector3,
    worldQuat: THREE.Quaternion,
    throwVelocity: THREE.Vector3,
    sourceSlot: 'leftHand' | 'rightHand',
  ): GrabbableProp | null {
    if (!item.weaponKind) return null;
    const mesh = this.createWeaponMesh(item.weaponKind, {
      forHand: true,
      rarity: item.rarity ?? 'white',
    });
    mesh.position.copy(worldPos);
    mesh.quaternion.copy(worldQuat);
    this.group.add(mesh);

    const lb = this.computeLocalBoundsAndTip(mesh);
    const lbSize = lb.bounds.getSize(new THREE.Vector3());
    const estRadius = Math.max(0.28, Math.min(0.65, lbSize.length() * 0.42));
    const isThrow = throwVelocity.length() > 1.2;
    const prop: GrabbableProp = {
      id: `dropped_weapon_${item.uid}_${++this.consoleSpawnSeq}`,
      kind: 'weapon',
      mesh,
      homePos: worldPos.clone(),
      restY: worldPos.y,
      radius: estRadius,
      weightKg: item.weightKg,
      localBounds: lb.bounds,
      tipHeightRatio: lb.tipHeightRatio,
      settled: false,
      damageMin: item.damageMin ?? 22,
      damageMax: item.damageMax ?? 34,
      velocity: throwVelocity.clone(),
      angularVel: isThrow
        ? new THREE.Vector3(
            (Math.random() - 0.5) * 6.5,
            (Math.random() - 0.5) * 6.5,
            (Math.random() - 0.5) * 6.5,
          )
        : new THREE.Vector3(
            (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 2.2,
          ),
      isHeld: false,
      heldBy: null,
      holdLocalPos: new THREE.Vector3(),
      holdLocalQuat: new THREE.Quaternion(),
      lastWorldPos: worldPos.clone(),
      handSpeed: 0,
      hitCooldown: 0,
      impactCooldown: 0,
      rpgWeaponItem: item,
      droppedWeaponState: 'falling',
      groundSettleTimer: 3.0,
      floatingRecallTimer: 10.0,
      preferredBackSide: sourceSlot === 'leftHand' ? 'leftBack' : 'rightBack',
      getLabel: () => item.getName(),
    };

    this.props.push(prop);
    if (isThrow) sfx.playThrow();
    return prop;
  }

  private drawLootCapsuleLabel(
    ref: NonNullable<GrabbableProp['lootCapsuleLabel']>,
    item: RpgItem,
  ) {
    const { ctx, canvas, tex } = ref;
    const rarityHex = RARITY_COLORS[item.rarity ?? 'white'].hex;
    const labelText =
      item.count > 1
        ? `${i18n.lang.loot.worldLootLabel} ×${item.count}`
        : i18n.lang.loot.worldLootLabel;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 16, 36, 0.9)';
    ctx.strokeStyle = rarityHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(12, 10, canvas.width - 24, canvas.height - 20, 18);
    ctx.fill();
    ctx.stroke();

    ctx.font = 'bold 34px Inter, "Segoe UI", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, canvas.width * 0.5, canvas.height * 0.53, canvas.width - 36);
    tex.needsUpdate = true;
  }

  public spawnDroppedLootCapsule(
    item: RpgItem,
    worldPos: THREE.Vector3,
    throwVelocity: THREE.Vector3,
  ): GrabbableProp {
    const rarity = item.rarity ?? 'white';
    const raritySpec = RARITY_COLORS[rarity];

    const grp = new THREE.Group();
    grp.position.copy(worldPos);

    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.25,
      metalness: 0.72,
    });
    const coreGlowMat = new THREE.MeshStandardMaterial({
      color: raritySpec.num,
      emissive: raritySpec.num,
      emissiveIntensity: 0.95,
      roughness: 0.2,
      metalness: 0.35,
    });

    const capsuleBody = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.088, 0.135, 8, 16),
      shellMat,
    );
    const bandRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.092, 0.016, 10, 24),
      coreGlowMat,
    );
    bandRing.rotation.x = Math.PI / 2;
    const capGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), coreGlowMat);
    capGem.position.y = 0.16;

    grp.add(capsuleBody, bandRing, capGem);
    attachRarityOutline(grp, raritySpec.num, 0.006);
    this.group.add(grp);

    // Floating billboard sprite reading "лут" (plus rarity outline)
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 84;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.46, 0.15, 1);
    sprite.position.set(worldPos.x, worldPos.y + 0.3, worldPos.z);
    sprite.xb = { pointerEvents: 'none' };
    this.group.add(sprite);

    const labelRef = { sprite, canvas, ctx, tex, mat };
    this.drawLootCapsuleLabel(labelRef, item);

    const lb = this.computeLocalBoundsAndTip(grp);
    const prop: GrabbableProp = {
      id: `loot_capsule_${item.uid}_${++this.consoleSpawnSeq}`,
      kind: 'lootCapsule',
      mesh: grp,
      homePos: worldPos.clone(),
      restY: worldPos.y,
      radius: 0.24,
      weightKg: Math.max(0.2, item.weightKg),
      localBounds: lb.bounds,
      tipHeightRatio: 0.9,
      settled: false,
      damageMin: 2,
      damageMax: 4,
      velocity: throwVelocity.clone(),
      angularVel: new THREE.Vector3(
        (Math.random() - 0.5) * 2.5,
        1.2,
        (Math.random() - 0.5) * 2.5,
      ),
      isHeld: false,
      heldBy: null,
      holdLocalPos: new THREE.Vector3(),
      holdLocalQuat: new THREE.Quaternion(),
      lastWorldPos: worldPos.clone(),
      handSpeed: 0,
      hitCooldown: 0,
      impactCooldown: 0,
      lootCapsuleItem: item,
      lootCapsuleLabel: labelRef,
      getLabel: () => `${i18n.lang.loot.worldLootLabel} (${item.getName()})`,
    };
    this.props.push(prop);
    sfx.playThrow();
    return prop;
  }

  public consumeDroppedLootCapsule(prop: GrabbableProp) {
    const idx = this.props.indexOf(prop);
    if (prop.lootCapsuleLabel) {
      this.group.remove(prop.lootCapsuleLabel.sprite);
      prop.lootCapsuleLabel.tex.dispose();
      prop.lootCapsuleLabel.mat.dispose();
      prop.lootCapsuleLabel = undefined;
    }
    if (idx >= 0) {
      this.group.remove(prop.mesh);
      this.disposeObjectGroup(prop.mesh);
      this.props.splice(idx, 1);
    }
  }

  public spawnDroppedBook(
    item: RpgItem,
    worldPos: THREE.Vector3,
    worldQuat: THREE.Quaternion,
    throwVelocity: THREE.Vector3,
  ): GrabbableProp {
    const variant: 'aether' | 'summon' =
      item.templateId === 'book_summon_mob' ? 'summon' : 'aether';
    const rarity: ItemRarity = item.rarity ?? (variant === 'summon' ? 'gold' : 'purple');
    const mesh = createSkillBookMesh(variant, rarity, true);
    mesh.position.copy(worldPos);
    mesh.quaternion.copy(worldQuat);
    this.group.add(mesh);

    const lb = this.computeLocalBoundsAndTip(mesh);
    const lbSize = lb.bounds.getSize(new THREE.Vector3());
    const estRadius = Math.max(0.24, Math.min(0.45, lbSize.length() * 0.45));
    const isThrow = throwVelocity.length() > 1.2;
    const prop: GrabbableProp = {
      id: `dropped_book_${item.uid}_${++this.consoleSpawnSeq}`,
      kind: 'book',
      mesh,
      homePos: worldPos.clone(),
      restY: worldPos.y,
      radius: estRadius,
      weightKg: Math.max(0.2, item.weightKg),
      localBounds: lb.bounds,
      tipHeightRatio: lb.tipHeightRatio,
      settled: false,
      damageMin: 2,
      damageMax: 4,
      velocity: throwVelocity.clone(),
      angularVel: isThrow
        ? new THREE.Vector3(
            (Math.random() - 0.5) * 5.2,
            (Math.random() - 0.5) * 5.2,
            (Math.random() - 0.5) * 5.2,
          )
        : new THREE.Vector3(
            (Math.random() - 0.5) * 2.0,
            (Math.random() - 0.5) * 2.0,
            (Math.random() - 0.5) * 2.0,
          ),
      isHeld: false,
      heldBy: null,
      holdLocalPos: new THREE.Vector3(),
      holdLocalQuat: new THREE.Quaternion(),
      lastWorldPos: worldPos.clone(),
      handSpeed: 0,
      hitCooldown: 0,
      impactCooldown: 0,
      rpgBookItem: item,
      droppedBookState: 'falling',
      groundSettleTimer: 3.0,
      getLabel: () => item.getName(),
    };

    this.props.push(prop);
    sfx.playThrow();
    return prop;
  }

  public consumeDroppedBook(prop: GrabbableProp) {
    this.fadeOutDroppedWeaponGoldenBeacon(prop, 0.95);
    const idx = this.props.indexOf(prop);
    if (idx >= 0) {
      this.group.remove(prop.mesh);
      this.disposeObjectGroup(prop.mesh);
      this.props.splice(idx, 1);
    }
  }

  public consumeDroppedWeapon(prop: GrabbableProp) {
    this.fadeOutDroppedWeaponGoldenBeacon(prop, 0.95);
    const idx = this.props.indexOf(prop);
    if (idx >= 0) {
      this.group.remove(prop.mesh);
      this.disposeObjectGroup(prop.mesh);
      this.props.splice(idx, 1);
    }
  }

  public recallAllDroppedWeapons() {
    for (let i = this.props.length - 1; i >= 0; i--) {
      const p = this.props[i];
      if (p.kind === 'weapon' && p.rpgWeaponItem) {
        const item = p.rpgWeaponItem;
        const backSide = p.preferredBackSide ?? 'rightBack';
        const pos = p.mesh.position.clone();
        this.fadeOutDroppedWeaponGoldenBeacon(p, 0.95);
        this.group.remove(p.mesh);
        this.disposeObjectGroup(p.mesh);
        this.props.splice(i, 1);
        this.onDroppedWeaponRecall?.(item, backSide, pos);
      }
    }
  }

  public launchThrownOrb(origin: THREE.Vector3, velocity: THREE.Vector3) {
    const mesh = this.createWeaponMesh('orb', { forHand: true });
    mesh.scale.setScalar(0.88);
    mesh.position.copy(origin);
    this.group.add(mesh);
    this.thrownOrbs.push({
      mesh,
      vel: velocity.clone(),
      age: 0,
    });
    sfx.playThrow();
  }

  public spawnArrowProjectile(origin: THREE.Vector3, velocity: THREE.Vector3) {
    const mesh = this.createArrowMesh();
    mesh.position.copy(origin);
    if (velocity.lengthSq() > 0.01) {
      this._lookTarget.copy(origin).add(velocity);
      mesh.lookAt(this._lookTarget);
    }
    this.group.add(mesh);
    this.arrowProjectiles.push({
      mesh,
      vel: velocity.clone(),
      spawnPos: origin.clone(),
      resolved: false,
      stuck: false,
      age: 0,
      stuckTimer: 2.2,
    });
    sfx.playBowRelease();
  }

  private getFireSparkTex(): THREE.CanvasTexture {
    if (this.fireSparkTex) return this.fireSparkTex;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(255, 250, 210, 1)');
    g.addColorStop(0.35, 'rgba(251, 146, 60, 0.92)');
    g.addColorStop(0.75, 'rgba(220, 38, 38, 0.35)');
    g.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.fireSparkTex = new THREE.CanvasTexture(c);
    this.fireSparkTex.colorSpace = THREE.SRGBColorSpace;
    return this.fireSparkTex;
  }

  /**
   * Spawns a 2m x 2m burning fire pool lasting 4 seconds, dealing 25-35 random damage/s.
   */
  public spawnFirePool(centerPos: THREE.Vector3) {
    const group = new THREE.Group();
    const floorY = this.dungeon.getFloorHeightAt(centerPos.x, centerPos.z);
    group.position.set(centerPos.x, floorY + 0.025, centerPos.z);

    const shaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFade: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uFade;
        varying vec2 vUv;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float boxDist = max(abs(p.x), abs(p.y));
          float n = noise(vUv * 6.5 + vec2(uTime * 1.4, -uTime * 2.3)) * 0.55
                  + noise(vUv * 12.0 + vec2(-uTime * 2.0, uTime * 3.1)) * 0.45;
          float rim = 1.0 - smoothstep(0.62, 1.0, boxDist - (n - 0.5) * 0.24);
          float hotCore = smoothstep(0.35, 0.92, n) * rim;
          vec3 col = mix(vec3(0.85, 0.14, 0.02), vec3(1.0, 0.52, 0.05), n);
          col = mix(col, vec3(1.0, 0.94, 0.55), hotCore * 0.85);
          float alpha = clamp(rim * (0.55 + n * 0.45) * uFade, 0.0, 0.95);
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // Exact 2.0m x 2.0m fire pool area
    const poolPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0), shaderMat);
    poolPlane.rotation.x = -Math.PI / 2;
    group.add(poolPlane);

    // Rising ember flames above the 2x2m pool
    const emberCount = 42;
    const emberPos = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i++) {
      emberPos[i * 3] = (Math.random() - 0.5) * 1.85;
      emberPos[i * 3 + 1] = Math.random() * 1.05;
      emberPos[i * 3 + 2] = (Math.random() - 0.5) * 1.85;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      map: this.getFireSparkTex(),
      size: 0.24,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const embers = new THREE.Points(emberGeo, emberMat);
    embers.userData.seeds = Array.from({ length: emberCount }, () => ({
      x: (Math.random() - 0.5) * 1.85,
      z: (Math.random() - 0.5) * 1.85,
      phase: Math.random(),
      speed: 0.7 + Math.random() * 0.8,
    }));
    group.add(embers);

    const light = new THREE.PointLight(0xff6b1a, 3.8, 5.5, 1.6);
    light.position.y = 0.55;
    group.add(light);

    this.group.add(group);
    sfx.playFirePool();

    this.firePools.push({
      group,
      pos: new THREE.Vector3(centerPos.x, floorY, centerPos.z),
      age: 0,
      maxLife: 4.0,
      nextTickAt: 0.15, // Tick at ~0.15, 1.15, 2.15, 3.15s = 4 full ticks over 4s
      ticksDone: 0,
      shaderMat,
      emberMat,
      light,
    });
  }

  public update(
    elapsed: number,
    dt: number,
    handTargets: {
      left?: { pos: THREE.Vector3; quat: THREE.Quaternion };
      right?: { pos: THREE.Vector3; quat: THREE.Quaternion };
      mouse?: { pos: THREE.Vector3; quat: THREE.Quaternion };
    },
    slimes?: SlimeArenaManager,
    onSkillDamage?: (skill: SkillKey, damageDealt: number) => void,
    coopBarbellLookup?: (
      prop: GrabbableProp,
    ) => { handPos: THREE.Vector3; endSide: 'neg' | 'pos' } | null,
  ) {
    if (this.greenTargetCube) {
      this.greenTargetCube.rotation.y += dt * 0.9;
      this.greenTargetCube.rotation.x = Math.sin(elapsed * 1.4) * 0.15;
    }
    let langCubeHoveringTarget = false;

    if (this.podiumParticleMat) {
      this.podiumParticleMat.uniforms.uTime.value = elapsed;
    }
    if (this.droppedBeaconMat) {
      this.droppedBeaconMat.uniforms.uTime.value = elapsed;
    }
    for (let i = this.fadingBeacons.length - 1; i >= 0; i--) {
      const fb = this.fadingBeacons[i];
      fb.age += dt;
      fb.mat.uniforms.uTime.value = elapsed;
      const t = Math.min(1, fb.age / fb.duration);
      fb.mat.uniforms.uOpacity.value = Math.pow(1 - t, 2);
      if (fb.age >= fb.duration) {
        this.group.remove(fb.pts);
        fb.pts.geometry?.dispose();
        fb.mat.dispose();
        this.fadingBeacons.splice(i, 1);
      }
    }

    this.tickHistoryVaseReset(dt);

    // Update Room 5 Forge Podium hovering weapons & 10-second respawn timers
    for (let i = 0; i < this.forgePodiums.length; i++) {
      const pod = this.forgePodiums[i];
      const m = pod.prop.mesh;
      if (pod.respawnTimer > 0) {
        pod.respawnTimer = Math.max(0, pod.respawnTimer - dt);
        const prog = 1 - pod.respawnTimer / 10.0;
        pod.ringMat.opacity = 0.18 + prog * 0.45;
        pod.ringMesh.scale.setScalar(0.45 + prog * 0.55);
        if (pod.respawnTimer === 0) {
          m.visible = true;
          m.position.copy(pod.prop.homePos);
          m.scale.setScalar(0.12);
          pod.prop.respawnAnimTimer = 0.42;
          pod.ringMat.opacity = 0.8;
          pod.ringMesh.scale.setScalar(1);
        }
      } else {
        pod.ringMat.opacity = 0.62 + Math.sin(elapsed * 3.0 + i) * 0.2;
      }

      if (m.visible) {
        if ((pod.prop.respawnAnimTimer ?? 0) > 0) {
          pod.prop.respawnAnimTimer = Math.max(0, pod.prop.respawnAnimTimer! - dt);
          const t = 1 - pod.prop.respawnAnimTimer / 0.42;
          m.scale.setScalar(0.12 + 0.88 * (1 - Math.pow(1 - t, 3)));
        }
        m.position.y = pod.prop.restY + Math.sin(elapsed * 2.1 + i * 0.85) * 0.065;
        m.rotation.y += dt * 0.85;
        m.rotation.z = Math.sin(elapsed * 1.4 + i) * 0.08;
      }
    }

    for (let i = this.props.length - 1; i >= 0; i--) {
      const p = this.props[i];
      if (p.hitCooldown > 0) p.hitCooldown = Math.max(0, p.hitCooldown - dt);
      if (p.impactCooldown > 0) p.impactCooldown = Math.max(0, p.impactCooldown - dt);

      // Forge podium weapons hover via forgePodiums loop above
      if (p.kind === 'weapon' && p.forgeWeaponKind) {
        continue;
      }

      if (p.isHeld && p.heldBy) {
        if (p.awaitingLiftSupport) {
          // One hand is gripping a heavy object on the ground while waiting for 2nd hand or co-op partner
          continue;
        }
        const target = handTargets[p.heldBy];
        const secTarget = p.secondaryHeldBy ? handTargets[p.secondaryHeldBy] : undefined;
        const coopPartner =
          p.isBarbell && !secTarget && p.coopEndSide && coopBarbellLookup
            ? coopBarbellLookup(p)
            : null;

        if (target && p.isBarbell && secTarget && p.primaryLocalAnchor && p.secondaryLocalAnchor) {
          // Single player holding the same barbell with BOTH VR hands
          const a = p.primaryLocalAnchor;
          const b = p.secondaryLocalAnchor;
          const aIsNeg = a.x <= b.x;
          const negW = aIsNeg ? target.pos : secTarget.pos;
          const posW = aIsNeg ? secTarget.pos : target.pos;
          this._barNegA.copy(aIsNeg ? a : b);
          this._barPosA.copy(aIsNeg ? b : a);

          if (Math.abs(this._barPosA.x - this._barNegA.x) > 0.04 && negW.distanceToSquared(posW) > 0.002) {
            this._barX.copy(posW).sub(negW).normalize();
            this._barY.copy(this._worldUp);
            this._barY.addScaledVector(this._barX, -this._barY.dot(this._barX));
            if (this._barY.lengthSq() < 0.001) this._barY.set(0, 0, 1);
            this._barY.normalize();
            this._barZ.crossVectors(this._barX, this._barY).normalize();
            this._barY.crossVectors(this._barZ, this._barX).normalize();
            this._barBasis.makeBasis(this._barX, this._barY, this._barZ);
            p.mesh.quaternion.setFromRotationMatrix(this._barBasis);

            this._barMidW.copy(negW).add(posW).multiplyScalar(0.5);
            this._barMidL.copy(this._barNegA).add(this._barPosA).multiplyScalar(0.5);
            this._barMidL.applyQuaternion(p.mesh.quaternion);
            p.mesh.position.copy(this._barMidW).sub(this._barMidL);
          } else {
            p.mesh.position.copy(p.holdLocalPos).applyQuaternion(target.quat).add(target.pos);
            p.mesh.quaternion.copy(target.quat).multiply(p.holdLocalQuat);
          }
        } else if (target && !p.isBarbell && secTarget) {
          // Single player carrying a heavy non-barbell prop (e.g., 35 kg kettlebell, 78 kg stone bench) with BOTH VR hands
          const spanSq = this._barX.copy(secTarget.pos).sub(target.pos).lengthSq();
          if (spanSq > 0.002) {
            this._barX.normalize();
            this._dualUp1.set(0, 1, 0).applyQuaternion(target.quat);
            this._dualUp2.set(0, 1, 0).applyQuaternion(secTarget.quat);
            this._barY.copy(this._dualUp1).add(this._dualUp2);
            if (this._barY.lengthSq() < 0.01) this._barY.copy(this._worldUp);
            this._barY.addScaledVector(this._barX, -this._barY.dot(this._barX));
            if (this._barY.lengthSq() < 0.001) this._barY.set(0, 1, 0);
            this._barY.normalize();
            this._barZ.crossVectors(this._barX, this._barY).normalize();
            this._barY.crossVectors(this._barZ, this._barX).normalize();
            this._barBasis.makeBasis(this._barX, this._barY, this._barZ);
            this._dualRigQuat.setFromRotationMatrix(this._barBasis);
          } else {
            this._dualRigQuat.copy(target.quat).slerp(secTarget.quat, 0.5);
          }
          this._barMidW.copy(target.pos).add(secTarget.pos).multiplyScalar(0.5);

          if (!p.dualHandInitialized) {
            if (!p.dualLocalPos) p.dualLocalPos = new THREE.Vector3();
            if (!p.dualLocalQuat) p.dualLocalQuat = new THREE.Quaternion();
            this._dualInvQuat.copy(this._dualRigQuat).invert();
            p.dualLocalPos.copy(p.mesh.position).sub(this._barMidW).applyQuaternion(this._dualInvQuat);
            p.dualLocalQuat.copy(this._dualInvQuat).multiply(p.mesh.quaternion);
            p.dualHandInitialized = true;
          }

          p.mesh.quaternion.copy(this._dualRigQuat).multiply(p.dualLocalQuat!);
          p.mesh.position.copy(p.dualLocalPos!).applyQuaternion(this._dualRigQuat).add(this._barMidW);
        } else if (
          target &&
          p.isBarbell &&
          coopPartner &&
          p.coopEndSide &&
          coopPartner.endSide !== p.coopEndSide
        ) {
          // Two real networked players carrying opposite protruding ends of a barbell together
          const halfLen = p.barbellHalfLen ?? 0.72;
          const plateY = p.barbellPlateY ?? 0.21;
          const localIsNeg = p.coopEndSide === 'neg';
          const negW = localIsNeg ? target.pos : coopPartner.handPos;
          const posW = localIsNeg ? coopPartner.handPos : target.pos;
          this._barNegA.set(-halfLen, plateY, 0);
          this._barPosA.set(halfLen, plateY, 0);

          if (negW.distanceToSquared(posW) > 0.04) {
            this._barX.copy(posW).sub(negW).normalize();
            this._barY.copy(this._worldUp);
            this._barY.addScaledVector(this._barX, -this._barY.dot(this._barX));
            if (this._barY.lengthSq() < 0.001) this._barY.set(0, 0, 1);
            this._barY.normalize();
            this._barZ.crossVectors(this._barX, this._barY).normalize();
            this._barY.crossVectors(this._barZ, this._barX).normalize();
            this._barBasis.makeBasis(this._barX, this._barY, this._barZ);
            p.mesh.quaternion.setFromRotationMatrix(this._barBasis);

            this._barMidW.copy(negW).add(posW).multiplyScalar(0.5);
            this._barMidL.set(0, plateY, 0).applyQuaternion(p.mesh.quaternion);
            p.mesh.position.copy(this._barMidW).sub(this._barMidL);
          }
        } else if (target) {
          if (p.needsPrimaryRebind) {
            const handInv = this._tipQuat.copy(target.quat).invert();
            p.holdLocalQuat.copy(handInv).multiply(p.mesh.quaternion);
            p.holdLocalPos.copy(p.mesh.position).sub(target.pos).applyQuaternion(handInv);
            p.needsPrimaryRebind = false;
          }
          p.mesh.position
            .copy(p.holdLocalPos)
            .applyQuaternion(target.quat)
            .add(target.pos);
          p.mesh.quaternion.copy(target.quat).multiply(p.holdLocalQuat);

          // Highlight target green cube when holding a language cube right over the 25cm pedestal
          if (
            p.kind === 'languageCube' &&
            p.languageCode &&
            this.isLanguageCubeOverTarget(p.mesh.position)
          ) {
            langCubeHoveringTarget = true;
          }

          // Live check for portal contact even while carrying in hand!
          if (p.kind === 'customPart' && p.customSlot && this.isPropTouchingPortal(p)) {
            this.releaseProp(p, new THREE.Vector3());
            continue;
          }
        }
      } else {
        // Language cube 10-second pedestal respawn & consume animation
        if (p.kind === 'languageCube') {
          if ((p.dockConsumeTimer ?? 0) > 0) {
            p.dockConsumeTimer = Math.max(0, p.dockConsumeTimer! - dt);
            const s = Math.max(0.05, p.dockConsumeTimer / 0.65);
            p.mesh.scale.setScalar(s);
            p.mesh.rotation.y += dt * 6.0;
            if (p.dockConsumeTimer === 0) {
              p.mesh.visible = false;
              p.mesh.scale.setScalar(1);
            }
          }
          if ((p.respawnTimer ?? 0) > 0) {
            p.respawnTimer = Math.max(0, p.respawnTimer! - dt);
            if (p.respawnTimer === 0) {
              p.mesh.position.copy(p.homePos);
              p.mesh.rotation.set(0, 0, 0);
              p.velocity.set(0, 0, 0);
              p.angularVel.set(0, 0, 0);
              p.mesh.visible = true;
              p.mesh.scale.setScalar(0.1);
              p.respawnAnimTimer = 0.35;
            }
          }
          if ((p.respawnAnimTimer ?? 0) > 0) {
            p.respawnAnimTimer = Math.max(0, p.respawnAnimTimer! - dt);
            const t = 1 - p.respawnAnimTimer / 0.35;
            const s = t < 1 ? 0.1 + 0.9 * (1 - Math.pow(1 - t, 3)) : 1;
            p.mesh.scale.setScalar(s);
          }
          if (!p.mesh.visible || (p.dockConsumeTimer ?? 0) > 0) {
            continue;
          }
        }

        if ((p.spawnAnimTimer ?? 0) > 0) {
          p.spawnAnimTimer = Math.max(0, p.spawnAnimTimer! - dt);
          const t = 1 - p.spawnAnimTimer / 0.42;
          const ease = 1 - Math.pow(1 - t, 3);
          p.mesh.scale.setScalar(0.14 + 1.21 * ease);
        }

        if ((p.vaseRespawnAnimTimer ?? 0) > 0) {
          p.vaseRespawnAnimTimer = Math.max(0, p.vaseRespawnAnimTimer! - dt);
          const t = 1 - p.vaseRespawnAnimTimer / 0.44;
          const ease = 1 - Math.pow(1 - t, 3);
          const baseScale = p.baseScale ?? 1;
          p.mesh.scale.setScalar(baseScale * (0.12 + 0.88 * ease));
        }

        // Museum / Console Podium display idle spin
        if (
          p.kind === 'customPart' &&
          p.mesh.position.distanceTo(p.homePos) < 0.14 &&
          p.velocity.lengthSq() < 0.001
        ) {
          p.mesh.rotation.y += dt * (p.isConsoleSpawned ? 1.1 : 0.7);
          p.mesh.position.y = p.homePos.y + Math.sin(elapsed * 1.8 + p.homePos.x) * 0.05;
        } else if (
          (p.kind === 'weapon' && p.rpgWeaponItem && p.droppedWeaponState === 'floating') ||
          (p.kind === 'book' && p.rpgBookItem && p.droppedBookState === 'floating')
        ) {
          // Zero-gravity 1.4m floating hover with free multi-axis tumbling & golden dust beacon
          const phase = p.floatPhase ?? 0;
          const dPhase = p.floatDriftPhase ?? 0;
          const baseY = p.floatBaseY ?? this.dungeon.getFloorHeightAt(p.mesh.position.x, p.mesh.position.z) + 1.4;
          const targetY = baseY + Math.sin(elapsed * 2.0 + phase) * 0.055;
          p.mesh.position.y = THREE.MathUtils.lerp(p.mesh.position.y, targetY, Math.min(1, dt * 4.2));

          if (p.floatAnchorX !== undefined && p.floatAnchorZ !== undefined) {
            const wx = p.floatAnchorX + Math.sin(elapsed * 0.85 + dPhase) * 0.045;
            const wz = p.floatAnchorZ + Math.cos(elapsed * 0.72 + dPhase * 1.3) * 0.045;
            if (this.dungeon.isPointWalkable(wx, wz, 0.25)) {
              p.mesh.position.x = THREE.MathUtils.lerp(p.mesh.position.x, wx, Math.min(1, dt * 3.0));
              p.mesh.position.z = THREE.MathUtils.lerp(p.mesh.position.z, wz, Math.min(1, dt * 3.0));
            }
          }

          if (p.floatBeacon) {
            p.floatBeacon.position.x = p.mesh.position.x;
            p.floatBeacon.position.z = p.mesh.position.z;
          }

          p.mesh.rotation.x += p.angularVel.x * dt;
          p.mesh.rotation.y += p.angularVel.y * dt;
          p.mesh.rotation.z += p.angularVel.z * dt;

          if (p.kind === 'weapon' && p.rpgWeaponItem) {
            p.floatingRecallTimer = Math.max(0, (p.floatingRecallTimer ?? 10.0) - dt);
            if (p.floatingRecallTimer <= 0) {
              const item = p.rpgWeaponItem;
              const backSide = p.preferredBackSide ?? 'rightBack';
              const pos = p.mesh.position.clone();
              this.fadeOutDroppedWeaponGoldenBeacon(p, 0.95);
              this.group.remove(p.mesh);
              this.disposeObjectGroup(p.mesh);
              this.props.splice(i, 1);
              this.onDroppedWeaponRecall?.(item, backSide, pos);
              continue;
            }
          }
        } else if (!p.settled) {
          const isFloatingHome =
            (p.kind === 'languageCube' || p.kind === 'customPart') &&
            p.mesh.position.distanceTo(p.homePos) < 0.14 &&
            p.velocity.lengthSq() < 0.001;

          if (!isFloatingHome) {
            p.velocity.y -= 9.81 * dt;
            p.mesh.position.addScaledVector(p.velocity, dt);
            p.mesh.rotation.x += p.angularVel.x * dt;
            p.mesh.rotation.y += p.angularVel.y * dt;
            p.mesh.rotation.z += p.angularVel.z * dt;

            // If an unheld/dropped language cube settles into or hits the green pedestal cube, apply it
            if (
              p.kind === 'languageCube' &&
              p.languageCode &&
              !(p.dockConsumeTimer ?? 0) &&
              p.mesh.position.distanceTo(this.greenTargetPos) < 0.62
            ) {
              this.activateLanguageCubeOnTarget(p);
              continue;
            }

            // Keep inside walkable complex + wall bounce sound BEFORE floor clamp
            if (!this.dungeon.isPointWalkable(p.mesh.position.x, p.mesh.position.z, Math.min(0.45, p.radius))) {
              const wallSpeed = p.velocity.length();
              if (wallSpeed > 1.2 && p.impactCooldown <= 0) {
                sfx.playPropImpact(THREE.MathUtils.clamp(wallSpeed / 8.5, 0.3, 1), 'wall');
                p.impactCooldown = 0.12;
              }
              p.velocity.x *= -0.45;
              p.velocity.z *= -0.45;
              p.mesh.position.addScaledVector(p.velocity, dt * 2.2);
            }

            // Analytical Oriented Bounding Box (OBB) Floor Collision:
            // Zero part of any rotated candlestick, vase, weight, or bench can sink into floor!
            const floorY = this.dungeon.getFloorHeightAt(p.mesh.position.x, p.mesh.position.z);
            let worldMinY = this.computeWorldMinY(p);

            if (worldMinY <= floorY) {
              const impactVy = Math.abs(p.velocity.y);
              const totalSpeed = p.velocity.length();
              p.mesh.position.y += floorY - worldMinY;
              worldMinY = floorY;

              // Mass-coupled restitution & sliding friction: heavy stone/iron settles with low bounce
              const restitution = THREE.MathUtils.clamp(0.36 - p.weightKg * 0.0035, 0.08, 0.34);
              const impactIntensity = THREE.MathUtils.clamp(
                (impactVy / 7.5) * (0.7 + Math.min(0.65, p.weightKg / 60)),
                0.28,
                1,
              );

              if (impactVy > 0.9) {
                if (p.impactCooldown <= 0) {
                  sfx.playPropImpact(impactIntensity, p.kind);
                  p.impactCooldown = 0.09;
                }
                p.velocity.y = -p.velocity.y * restitution;
                const bounceHoriz = THREE.MathUtils.clamp(0.75 - p.weightKg * 0.003, 0.45, 0.72);
                p.velocity.x *= bounceHoriz;
                p.velocity.z *= bounceHoriz;
                p.angularVel.multiplyScalar(0.62);
              } else {
                if (totalSpeed > 0.65 && p.impactCooldown <= 0) {
                  sfx.playPropImpact(0.28, p.kind);
                  p.impactCooldown = 0.12;
                }
                p.velocity.y = 0;
                const frictionRate = 6.8 + Math.min(8.0, p.weightKg * 0.1);
                const slideDamp = Math.max(0, 1 - frictionRate * dt);
                p.velocity.x *= slideDamp;
                p.velocity.z *= slideDamp;
                p.angularVel.multiplyScalar(Math.max(0, 1 - 6.5 * dt));
              }

              // Dropped weapons & books wait 3s on the ground then lift to 1.4m zero-G hover
              if (
                p.kind === 'weapon' &&
                p.rpgWeaponItem &&
                p.droppedWeaponState === 'falling' &&
                p.velocity.lengthSq() < 0.45
              ) {
                p.droppedWeaponState = 'grounded';
                p.groundSettleTimer = 3.0;
              }
              if (
                p.kind === 'book' &&
                p.rpgBookItem &&
                p.droppedBookState === 'falling' &&
                p.velocity.lengthSq() < 0.45
              ) {
                p.droppedBookState = 'grounded';
                p.groundSettleTimer = 3.0;
              }

              // Natural Center-of-Mass Topple / Settle Torque on Floor:
              // Tilted tall candlesticks & vases naturally topple onto their side flush on the floor!
              this._localUp.set(0, 1, 0).applyQuaternion(p.mesh.quaternion).normalize();
              const upY = this._localUp.y;
              let tipping = false;

              if (p.tipHeightRatio > 1.25) {
                if (upY >= 0.88 && p.velocity.lengthSq() < 0.25) {
                  // Stand cleanly upright on flat base
                  if (upY < 0.998) {
                    this._tipQuat.setFromUnitVectors(this._localUp, this._worldUp);
                    this._stepQuat.copy(this._idQuat).slerp(this._tipQuat, Math.min(1, dt * 9.0));
                    p.mesh.quaternion.premultiply(this._stepQuat);
                    tipping = true;
                  }
                } else if (Math.abs(upY) > 0.03) {
                  // Gravity tips angled tall prop flat horizontally onto the floor!
                  this._targetUp.set(this._localUp.x, 0, this._localUp.z);
                  if (this._targetUp.lengthSq() < 0.0001) this._targetUp.set(1, 0, 0);
                  this._targetUp.normalize();
                  this._tipQuat.setFromUnitVectors(this._localUp, this._targetUp);
                  this._stepQuat.copy(this._idQuat).slerp(this._tipQuat, Math.min(1, dt * 8.5));
                  p.mesh.quaternion.premultiply(this._stepQuat);
                  tipping = true;
                }
              } else if (Math.abs(upY) > 0.04 && upY < 0.995) {
                // Wide objects (barbells, dumbbells, benches) settle upright/inverted flat onto floor
                const targetY = upY >= 0 ? 1 : -1;
                this._targetUp.set(0, targetY, 0);
                this._tipQuat.setFromUnitVectors(this._localUp, this._targetUp);
                this._stepQuat.copy(this._idQuat).slerp(this._tipQuat, Math.min(1, dt * 9.0));
                p.mesh.quaternion.premultiply(this._stepQuat);
                tipping = true;
              }

              // Re-clamp bottom strictly to floor after any tip-over rotation!
              const postTipMinY = this.computeWorldMinY(p);
              p.mesh.position.y += floorY - postTipMinY;

              if (
                !tipping &&
                p.velocity.lengthSq() < 0.008 &&
                p.angularVel.lengthSq() < 0.02
              ) {
                p.velocity.set(0, 0, 0);
                p.angularVel.set(0, 0, 0);
                p.settled = true;
                if (p.kind === 'weapon' && p.rpgWeaponItem && p.droppedWeaponState === 'falling') {
                  p.droppedWeaponState = 'grounded';
                  p.groundSettleTimer = 3.0;
                }
                if (p.kind === 'book' && p.rpgBookItem && p.droppedBookState === 'falling') {
                  p.droppedBookState = 'grounded';
                  p.groundSettleTimer = 3.0;
                }
              }
            } else {
              // Airborne: gently damp wild spin
              p.angularVel.multiplyScalar(Math.max(0, 1 - 0.4 * dt));
            }
          }
        }

        // Countdown 3-second ground rest -> lift to 1.4m zero-G floating spin + golden dust beacon
        if (
          (p.kind === 'weapon' && p.rpgWeaponItem && p.droppedWeaponState === 'grounded') ||
          (p.kind === 'book' && p.rpgBookItem && p.droppedBookState === 'grounded')
        ) {
          p.groundSettleTimer = Math.max(0, (p.groundSettleTimer ?? 3.0) - dt);
          if (p.groundSettleTimer <= 0) {
            const fy = this.dungeon.getFloorHeightAt(p.mesh.position.x, p.mesh.position.z);
            if (p.kind === 'weapon') {
              p.droppedWeaponState = 'floating';
              p.floatingRecallTimer = 10.0;
            } else {
              p.droppedBookState = 'floating';
            }
            p.settled = true;
            p.velocity.set(0, 0, 0);
            p.floatPhase = Math.random() * Math.PI * 2;
            p.floatDriftPhase = Math.random() * Math.PI * 2;
            p.floatBaseY = fy + 1.4;
            p.floatAnchorX = p.mesh.position.x;
            p.floatAnchorZ = p.mesh.position.z;
            p.angularVel.set(
              (Math.random() > 0.5 ? 1 : -1) * (0.55 + Math.random() * 0.45),
              (Math.random() > 0.5 ? 1 : -1) * (0.65 + Math.random() * 0.45),
              (Math.random() > 0.5 ? 1 : -1) * (0.45 + Math.random() * 0.4),
            );
            this.attachDroppedWeaponGoldenBeacon(p, fy);
            sfx.playChime(587.33);
          }
        }

        // Equip thrown or airborne custom part as soon as it touches the customization portal cube
        if (
          p.kind === 'customPart' &&
          p.customSlot &&
          p.mesh.position.distanceTo(p.homePos) > 0.3 &&
          this.isPropTouchingPortal(p)
        ) {
          this.releaseProp(p, new THREE.Vector3());
          continue;
        }
      }

      // Keep floating "лут" label hovering upright directly above each Loot Capsule
      if (p.kind === 'lootCapsule' && p.lootCapsuleLabel) {
        p.lootCapsuleLabel.sprite.position.set(
          p.mesh.position.x,
          p.mesh.position.y + 0.3,
          p.mesh.position.z,
        );
      }

      // Track swing / projectile speed for melee & throw hits
      const moved = p.mesh.position.distanceTo(p.lastWorldPos);
      p.handSpeed = dt > 0 ? moved / dt : 0;
      p.lastWorldPos.copy(p.mesh.position);
    }

    if (!this.historySecretUnlocked) {
      this.evaluateRoom1HistoryVases();
    }

    // Update Thrown Fire Orbs -> spawn 2x2m Fire Pool on impact
    for (let i = this.thrownOrbs.length - 1; i >= 0; i--) {
      const orb = this.thrownOrbs[i];
      orb.age += dt;
      orb.vel.y -= 9.81 * dt;
      orb.mesh.position.addScaledVector(orb.vel, dt);
      orb.mesh.rotation.x += dt * 4.5;
      orb.mesh.rotation.y += dt * 6.0;

      const floorY = this.dungeon.getFloorHeightAt(orb.mesh.position.x, orb.mesh.position.z);
      let detonated =
        orb.mesh.position.y <= floorY + 0.16 ||
        !this.dungeon.isPointWalkable(orb.mesh.position.x, orb.mesh.position.z, 0.18) ||
        orb.age > 5.0;

      if (!detonated && slimes) {
        for (const s of slimes.slimes) {
          if (!s.alive) continue;
          const dist = Math.hypot(
            orb.mesh.position.x - s.group.position.x,
            orb.mesh.position.z - s.group.position.z,
          );
          if (dist < 0.85 && orb.mesh.position.y < s.group.position.y + 1.1) {
            detonated = true;
            break;
          }
        }
      }

      if (detonated) {
        this.spawnFirePool(orb.mesh.position);
        this.disposeObjectGroup(orb.mesh);
        this.group.remove(orb.mesh);
        this.thrownOrbs.splice(i, 1);
      }
    }

    // Update Active 2x2m Fire Pools (4 seconds, 25..35 random dmg/s)
    for (let i = this.firePools.length - 1; i >= 0; i--) {
      const pool = this.firePools[i];
      pool.age += dt;
      pool.shaderMat.uniforms.uTime.value = elapsed;
      const fade =
        pool.age < 0.2
          ? pool.age / 0.2
          : pool.age > pool.maxLife - 0.55
            ? Math.max(0, (pool.maxLife - pool.age) / 0.55)
            : 1.0;
      pool.shaderMat.uniforms.uFade.value = fade;
      pool.emberMat.opacity = 0.88 * fade;
      pool.light.intensity = (3.4 + Math.sin(elapsed * 18 + i) * 0.8) * fade;

      const embers = pool.group.children[1] as THREE.Points | undefined;
      if (embers && embers.userData.seeds) {
        const attr = embers.geometry.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const seeds = embers.userData.seeds as { x: number; z: number; phase: number; speed: number }[];
        for (let k = 0; k < seeds.length; k++) {
          const sd = seeds[k];
          const t = (sd.phase + pool.age * sd.speed) % 1;
          arr[k * 3] = sd.x + Math.sin(elapsed * 3.5 + k) * 0.08;
          arr[k * 3 + 1] = t * 1.15;
          arr[k * 3 + 2] = sd.z + Math.cos(elapsed * 3.2 + k) * 0.08;
        }
        attr.needsUpdate = true;
      }

      if (slimes && pool.ticksDone < 4 && pool.age >= pool.nextTickAt) {
        pool.ticksDone += 1;
        pool.nextTickAt += 1.0;
        for (const s of slimes.slimes) {
          if (!s.alive) continue;
          const dx = s.group.position.x - pool.pos.x;
          const dz = s.group.position.z - pool.pos.z;
          // 2m x 2m fire pool footprint (+ slime radius tolerance)
          if (Math.abs(dx) <= 1.15 && Math.abs(dz) <= 1.15) {
            const dmg = 25 + Math.floor(Math.random() * 11); // 25..35 random per second
            this._hitDir.set(dx, 0, dz);
            if (this._hitDir.lengthSq() < 0.001) this._hitDir.set(0, 0, 1);
            const actual = slimes.applyDamage(s, dmg, this._hitDir, 10);
            if (actual > 0) onSkillDamage?.('fireMagic', actual);
          }
        }
      }

      if (pool.age >= pool.maxLife) {
        this.disposeObjectGroup(pool.group);
        this.group.remove(pool.group);
        this.firePools.splice(i, 1);
      }
    }

    // Update Flying Arrows -> 34..50 damage on Slime hit -> awards Bow XP
    for (let i = this.arrowProjectiles.length - 1; i >= 0; i--) {
      const arr = this.arrowProjectiles[i];
      arr.age += dt;
      if (arr.stuck) {
        arr.stuckTimer -= dt;
        if (arr.stuckTimer <= 0) {
          this.disposeObjectGroup(arr.mesh);
          this.group.remove(arr.mesh);
          this.arrowProjectiles.splice(i, 1);
        }
        continue;
      }

      arr.vel.y -= 5.2 * dt;
      arr.mesh.position.addScaledVector(arr.vel, dt);
      if (arr.vel.lengthSq() > 0.01) {
        this._lookTarget.copy(arr.mesh.position).add(arr.vel);
        arr.mesh.lookAt(this._lookTarget);
      }

      if (slimes) {
        let hit = false;
        for (const s of slimes.slimes) {
          if (!s.alive) continue;
          const dx = arr.mesh.position.x - s.group.position.x;
          const dy = arr.mesh.position.y - (s.group.position.y + 0.42);
          const dz = arr.mesh.position.z - s.group.position.z;
          if (dx * dx + dy * dy + dz * dz < 0.72 * 0.72) {
            const dmg = 34 + Math.floor(Math.random() * 17); // 34..50
            this._hitDir.copy(arr.vel).setY(0);
            const actual = slimes.applyDamage(s, dmg, this._hitDir, WEAPON_SPECS.bow.impactForceKg);
            if (actual > 0) onSkillDamage?.('bow', actual);
            if (!arr.resolved) {
              arr.resolved = true;
              const hitDist = arr.mesh.position.distanceTo(arr.spawnPos);
              this.onArrowResolved?.(true, hitDist, arr.mesh.position);
            }
            this.disposeObjectGroup(arr.mesh);
            this.group.remove(arr.mesh);
            this.arrowProjectiles.splice(i, 1);
            hit = true;
            break;
          }
        }
        if (hit) continue;
      }

      const floorY = this.dungeon.getFloorHeightAt(arr.mesh.position.x, arr.mesh.position.z);
      if (
        arr.mesh.position.y <= floorY + 0.06 ||
        !this.dungeon.isPointWalkable(arr.mesh.position.x, arr.mesh.position.z, 0.12) ||
        arr.age > 5.0
      ) {
        if (!arr.resolved) {
          arr.resolved = true;
          const missDist = arr.mesh.position.distanceTo(arr.spawnPos);
          this.onArrowResolved?.(false, missDist, arr.mesh.position);
        }
        arr.stuck = true;
        arr.vel.set(0, 0, 0);
      }
    }

    if (this.greenTargetCube && this.greenTargetMat) {
      if (langCubeHoveringTarget) {
        const s = 1.1 + Math.sin(elapsed * 8.0) * 0.04;
        this.greenTargetCube.scale.setScalar(s);
        this.greenTargetMat.emissiveIntensity = 2.6;
        this.greenTargetMat.opacity = 0.74;
      } else {
        this.greenTargetCube.scale.setScalar(1.0);
        this.greenTargetMat.emissiveIntensity = 1.4;
        this.greenTargetMat.opacity = 0.48;
      }
    }
  }

  public applyRemoteHeldPropPose(pose: {
    id: string;
    px: number;
    py: number;
    pz: number;
    qx: number;
    qy: number;
    qz: number;
    qw: number;
  }) {
    const p = this.props.find((x) => x.id === pose.id);
    if (!p || p.isHeld) return;
    p.mesh.position.set(pose.px, pose.py, pose.pz);
    p.mesh.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);
    p.velocity.set(0, 0, 0);
    p.angularVel.set(0, 0, 0);
    p.settled = false;
  }

  public getThrowVelocityScale(weightKg: number, effectiveStrengthKg: number): number {
    return THREE.MathUtils.clamp(effectiveStrengthKg / Math.max(4, weightKg * 1.65), 0.34, 1.12);
  }

  public computePropImpactForceKg(prop: GrabbableProp, speedMs: number): number {
    const velFactor = THREE.MathUtils.clamp(speedMs / 4.2, 0.75, 2.35);
    return Math.max(6, Math.round(prop.weightKg * velFactor));
  }

  public rollDamage(prop: GrabbableProp): number {
    const base = prop.damageMin + Math.random() * (prop.damageMax - prop.damageMin);
    const weightBonus = prop.weightKg >= 12 ? Math.round(prop.weightKg * 0.28) : 0;
    return Math.round(base + weightBonus);
  }

  private disposeObjectGroup(obj: THREE.Object3D) {
    const sharedMats = new Set<THREE.Material>([
      this.matWhiteMarble,
      this.matDarkMarble,
      this.matGold,
      this.matEnergyBlue,
      this.matCrystalBlade,
      this.matSteelDark,
      this.matFireOrb,
      this.matBowWood,
      this.matShieldFace,
      this.matFeather,
      this.matWhiteVase,
      this.matBlackVase,
    ]);
    obj.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh || (child as THREE.Line).isLine || (child as THREE.Points).isPoints) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && !sharedMats.has(mat)) {
            mat.dispose();
          }
        }
      }
    });
  }

  public dispose() {
    this.portalCube?.dispose();
    this.matWhiteMarble.dispose();
    this.matDarkMarble.dispose();
    this.matGold.dispose();
    this.matEnergyBlue.dispose();
    this.matCrystalBlade.dispose();
    this.matSteelDark.dispose();
    this.matFireOrb.dispose();
    this.matBowWood.dispose();
    this.matShieldFace.dispose();
    this.matFeather.dispose();
    this.matWhiteVase.dispose();
    this.matBlackVase.dispose();
    this.fireSparkTex?.dispose();
    this.droppedBeaconMat?.dispose();
    this.droppedBeaconMat = null;
    for (const fb of this.fadingBeacons) {
      this.group.remove(fb.pts);
      fb.pts.geometry?.dispose();
      fb.mat.dispose();
    }
    this.fadingBeacons.length = 0;
    this.vaseGoldenBurstMat?.dispose();
    this.vaseGoldenBurstMat = null;
    for (const b of this.vaseGoldenBursts) {
      this.group.remove(b.pts);
      b.pts.geometry?.dispose();
      b.mat.dispose();
    }
    this.vaseGoldenBursts.length = 0;
    for (const ref of this.labels) {
      ref.tex.dispose();
      (ref.sprite.material as THREE.Material).dispose();
    }
    this.labels.length = 0;
    const sharedMats = new Set<THREE.Material>([
      this.matWhiteMarble,
      this.matDarkMarble,
      this.matGold,
      this.matEnergyBlue,
      this.matCrystalBlade,
      this.matSteelDark,
      this.matFireOrb,
      this.matBowWood,
      this.matShieldFace,
      this.matFeather,
      this.matWhiteVase,
      this.matBlackVase,
    ]);
    this.group.traverse((child) => {
      if (
        (child as THREE.Mesh).isMesh ||
        (child as THREE.LineSegments).isLineSegments ||
        (child as THREE.Line).isLine ||
        (child as THREE.Points).isPoints
      ) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat && !sharedMats.has(mat)) {
            const std = mat as THREE.MeshStandardMaterial;
            std.map?.dispose?.();
            mat.dispose();
          }
        }
      }
    });
  }
}

function buildSmoothNormalOutlineGeo(sourceGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = sourceGeo.clone();
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const accum = new Map<string, [number, number, number]>();

  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 10000)},${Math.round(pos.getY(i) * 10000)},${Math.round(pos.getZ(i) * 10000)}`;
    const entry = accum.get(key);
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    if (entry) {
      entry[0] += nx;
      entry[1] += ny;
      entry[2] += nz;
    } else {
      accum.set(key, [nx, ny, nz]);
    }
  }

  const smoothArr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 10000)},${Math.round(pos.getY(i) * 10000)},${Math.round(pos.getZ(i) * 10000)}`;
    const entry = accum.get(key);
    if (entry) {
      const len = Math.hypot(entry[0], entry[1], entry[2]) || 1;
      smoothArr[i * 3] = entry[0] / len;
      smoothArr[i * 3 + 1] = entry[1] / len;
      smoothArr[i * 3 + 2] = entry[2] / len;
    } else {
      smoothArr[i * 3] = nrm.getX(i);
      smoothArr[i * 3 + 1] = nrm.getY(i);
      smoothArr[i * 3 + 2] = nrm.getZ(i);
    }
  }
  geo.setAttribute('aSmoothNormal', new THREE.BufferAttribute(smoothArr, 3));
  return geo;
}

export function attachRarityOutline(
  root: THREE.Group,
  colorHex = 0xffffff,
  thickness = 0.008,
) {
  const meshesToOutline: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh || m.userData.isRarityOutline) return;
    meshesToOutline.push(m);
  });

  const outlineMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uThickness: { value: thickness },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aSmoothNormal;
      uniform float uThickness;
      void main() {
        vec3 extruded = position + normalize(aSmoothNormal) * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(extruded, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: true,
  });

  for (const src of meshesToOutline) {
    // Skip any existing outline child if re-called
    const hasExisting = src.children.some((c) => c.userData?.isRarityOutline);
    if (hasExisting) {
      src.children.forEach((c) => {
        if (c.userData?.isRarityOutline) {
          const mat = (c as THREE.Mesh).material as THREE.ShaderMaterial;
          mat?.uniforms?.uColor?.value?.setHex(colorHex);
        }
      });
      continue;
    }
    const outlineGeo = buildSmoothNormalOutlineGeo(src.geometry);
    const outlineMesh = new THREE.Mesh(outlineGeo, outlineMat);
    outlineMesh.name = `${src.name || 'part'}_RarityOutline`;
    outlineMesh.userData.isRarityOutline = true;
    outlineMesh.raycast = () => {};
    src.add(outlineMesh);
  }
}

/**
 * Builds an expressive box-built ancient spellbook mesh (leather covers, ribbed gold spine,
 * recessed parchment pages, clasps, corner plates, ribbon bookmark, and glowing diamond rune)
 * used both in Lyra's outstretched hand and when dropped/floating in the 3D world.
 */
export function createSkillBookMesh(
  variant: 'aether' | 'summon' = 'aether',
  rarity: ItemRarity = variant === 'summon' ? 'gold' : 'purple',
  includeOutline = true,
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = `SkillBookMesh_${variant}`;

  const isSummon = variant === 'summon';
  const coverColor = isSummon ? 0x7c2d12 : 0x3b1d8e;
  const coverEmissive = isSummon ? 0x451a03 : 0x2e1065;
  const gemColor = isSummon ? 0xfde047 : 0xd8b4fe;
  const gemEmissive = isSummon ? 0xf59e0b : 0xa855f7;
  const ribbonColor = isSummon ? 0xfbbf24 : 0x7c3aed;

  const coverMat = new THREE.MeshStandardMaterial({
    color: coverColor,
    emissive: coverEmissive,
    emissiveIntensity: 0.45,
    roughness: 0.42,
    metalness: 0.25,
  });
  const spineMat = new THREE.MeshStandardMaterial({
    color: isSummon ? 0x5c1d0c : 0x2a1468,
    emissive: coverEmissive,
    emissiveIntensity: 0.35,
    roughness: 0.38,
    metalness: 0.35,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.45,
    roughness: 0.24,
    metalness: 0.85,
  });
  const pageMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0x3f2e10,
    emissiveIntensity: 0.18,
    roughness: 0.78,
    metalness: 0.02,
  });
  const gemMat = new THREE.MeshStandardMaterial({
    color: gemColor,
    emissive: gemEmissive,
    emissiveIntensity: 1.35,
    roughness: 0.16,
    metalness: 0.28,
  });
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: ribbonColor,
    emissive: gemEmissive,
    emissiveIntensity: 0.35,
    roughness: 0.55,
    metalness: 0.15,
  });

  // Top & bottom hard covers
  const coverGeo = new THREE.BoxGeometry(0.24, 0.012, 0.32);
  const topCover = new THREE.Mesh(coverGeo, coverMat);
  topCover.position.set(0, 0.028, 0);
  const botCover = new THREE.Mesh(coverGeo, coverMat);
  botCover.position.set(0, -0.028, 0);
  grp.add(topCover, botCover);

  // Solid ribbed spine + 3 gold spine bands
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.068, 0.326), spineMat);
  spine.position.set(-0.112, 0, 0);
  grp.add(spine);

  const bandGeo = new THREE.BoxGeometry(0.042, 0.072, 0.022);
  for (const bz of [-0.095, 0, 0.095]) {
    const band = new THREE.Mesh(bandGeo, goldMat);
    band.position.set(-0.112, 0, bz);
    grp.add(band);
  }

  // Recessed parchment page block clearly visible along 3 open edges
  const pages = new THREE.Mesh(new THREE.BoxGeometry(0.214, 0.044, 0.294), pageMat);
  pages.position.set(0.008, 0, 0);
  grp.add(pages);

  // 4 gold corner trim plates on top cover + 4 on bottom cover
  const cornerGeo = new THREE.BoxGeometry(0.046, 0.015, 0.046);
  const cornerOffsets: [number, number][] = [
    [-0.094, -0.134],
    [0.094, -0.134],
    [-0.094, 0.134],
    [0.094, 0.134],
  ];
  for (const [cx, cz] of cornerOffsets) {
    const cTop = new THREE.Mesh(cornerGeo, goldMat);
    cTop.position.set(cx, 0.029, cz);
    const cBot = new THREE.Mesh(cornerGeo, goldMat);
    cBot.position.set(cx, -0.029, cz);
    grp.add(cTop, cBot);
  }

  // 2 gold fore-edge clasps holding the book shut
  const claspGeo = new THREE.BoxGeometry(0.024, 0.062, 0.034);
  for (const cz of [-0.088, 0.088]) {
    const clasp = new THREE.Mesh(claspGeo, goldMat);
    clasp.position.set(0.118, 0, cz);
    grp.add(clasp);
  }

  // Central box-built diamond emblem & glowing arcane core on front cover (plus smaller crest on back)
  const bezelTop = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.014, 0.084), goldMat);
  bezelTop.position.set(0.012, 0.035, 0);
  bezelTop.rotation.y = Math.PI / 4;
  const coreTop = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.018, 0.052), gemMat);
  coreTop.position.set(0.012, 0.038, 0);
  coreTop.rotation.y = Math.PI / 4;
  coreTop.userData.isBookGem = true;

  const bezelBot = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.012, 0.064), goldMat);
  bezelBot.position.set(0.012, -0.035, 0);
  bezelBot.rotation.y = Math.PI / 4;
  const coreBot = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.014, 0.038), gemMat);
  coreBot.position.set(0.012, -0.037, 0);
  coreBot.rotation.y = Math.PI / 4;
  coreBot.userData.isBookGem = true;

  // Silk bookmark ribbon peeking out from the bottom page edge
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.078), ribbonMat);
  ribbon.position.set(0.038, -0.006, 0.182);
  ribbon.rotation.x = 0.22;

  grp.add(bezelTop, coreTop, bezelBot, coreBot, ribbon);

  if (includeOutline) {
    attachRarityOutline(grp, RARITY_COLORS[rarity].num, 0.006);
  }
  return grp;
}

/**
 * Procedural 3D traveler's Small Bag (15-slot leather & emerald satchel)
 * held out in Lyra's hand when completing the Moon Grass quest.
 */
export function createSmallBagMesh(
  rarity: ItemRarity = 'green',
  includeOutline = true,
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'SmallBagMesh_15';

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x7c3f16,
    emissive: 0x2a1204,
    emissiveIntensity: 0.25,
    roughness: 0.56,
    metalness: 0.12,
  });
  const flapLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x9a4d1a,
    emissive: 0x331605,
    emissiveIntensity: 0.28,
    roughness: 0.5,
    metalness: 0.14,
  });
  const emeraldTrimMat = new THREE.MeshStandardMaterial({
    color: 0x065f46,
    emissive: 0x064e3b,
    emissiveIntensity: 0.3,
    roughness: 0.52,
    metalness: 0.18,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xb45309,
    emissiveIntensity: 0.4,
    roughness: 0.25,
    metalness: 0.85,
  });
  const gemMat = new THREE.MeshStandardMaterial({
    color: 0x6ee7b7,
    emissive: 0x10b981,
    emissiveIntensity: 1.3,
    roughness: 0.18,
    metalness: 0.25,
  });

  // Main rounded pouch body
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.11), leatherMat);
  grp.add(body);

  // Lower emerald-cloth reinforced band
  const trimBand = new THREE.Mesh(new THREE.BoxGeometry(0.246, 0.055, 0.114), emeraldTrimMat);
  trimBand.position.set(0, -0.048, 0);
  grp.add(trimBand);

  // Folded leather top flap
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.248, 0.088, 0.122), flapLeatherMat);
  flap.position.set(0, 0.052, 0.008);
  grp.add(flap);

  // Twin vertical buckle straps & gold clasps on front (+Z) and back (-Z)
  const strapGeo = new THREE.BoxGeometry(0.026, 0.13, 0.128);
  const buckleGeo = new THREE.BoxGeometry(0.034, 0.028, 0.132);
  for (const sx of [-0.068, 0.068]) {
    const strap = new THREE.Mesh(strapGeo, leatherMat);
    strap.position.set(sx, 0.015, 0);
    const buckle = new THREE.Mesh(buckleGeo, goldMat);
    buckle.position.set(sx, -0.02, 0);
    grp.add(strap, buckle);
  }

  // Carry handle strap on top
  const handleTop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.022, 0.026), flapLeatherMat);
  handleTop.position.set(0, 0.128, 0);
  const handlePostGeo = new THREE.BoxGeometry(0.022, 0.044, 0.026);
  const postL = new THREE.Mesh(handlePostGeo, goldMat);
  postL.position.set(-0.068, 0.105, 0);
  const postR = new THREE.Mesh(handlePostGeo, goldMat);
  postR.position.set(0.068, 0.105, 0);
  grp.add(handleTop, postL, postR);

  // Glowing emerald diamond clasp on front flap
  const claspBezel = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.046, 0.018), goldMat);
  claspBezel.position.set(0, 0.018, 0.066);
  claspBezel.rotation.z = Math.PI / 4;
  const claspGem = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.028, 0.024), gemMat);
  claspGem.position.set(0, 0.018, 0.069);
  claspGem.rotation.z = Math.PI / 4;
  claspGem.userData.isBookGem = true;
  grp.add(claspBezel, claspGem);

  if (includeOutline) {
    attachRarityOutline(grp, RARITY_COLORS[rarity].num, 0.006);
  }
  return grp;
}


