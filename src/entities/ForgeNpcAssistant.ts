import * as THREE from 'three';
import { PlayerRigIK } from '../avatar/PlayerRigIK';
import { i18n, LanguageCode, LANGUAGES } from '../i18n/translations';
import type { LyraQuestDefinition, LyraQuestId, LyraQuestStage } from '../inventory/PlayerRpgSystem';
import { createSkillBookMesh, createSmallBagMesh, GrabbableProp } from '../props/GrabbableProps';
import { DungeonComplex, ROOM_CENTERS } from '../world/DungeonLayout';

export type NpcEmotion =
  | 'neutral'
  | 'happy'
  | 'curious'
  | 'surprised'
  | 'concerned'
  | 'proud'
  | 'admiring';

export type NpcSoundEventKind =
  | 'swing'
  | 'pickup'
  | 'throw'
  | 'drop'
  | 'footsteps'
  | 'speech';

export interface NpcRemotePeerInfo {
  id: string;
  pos: THREE.Vector3;
  langCode: LanguageCode;
  hasSoulCrystal?: boolean;
  completedQuests?: string[];
  declinedQuests?: string[];
  activeQuestId?: string | null;
}

export type NpcQuestUiZone = 'accept' | 'decline' | 'ask';
export type NpcChatQuestAction = 'accept' | 'decline' | 'reopen_offer' | 'none';

export interface NpcUpdateInput {
  elapsed: number;
  dt: number;
  dungeon: DungeonComplex;
  playerPos: THREE.Vector3;
  playerVel: THREE.Vector3;
  playerLang: LanguageCode;
  playerName: string;
  playerHasSoulCrystal: boolean;
  playerCompletedQuests?: string[];
  playerDeclinedQuests?: string[];
  playerActiveQuestId?: string | null;
  nextAvailableQuest?: LyraQuestDefinition | null;
  allQuestsDone?: boolean;
  cameraPos?: THREE.Vector3;
  heldItemLabel: string;
  playerActiveInDungeon: boolean;
  remotePeers: NpcRemotePeerInfo[];
  props: GrabbableProp[];
}

interface NpcWaypoint {
  kind: 'weapon' | 'crystal' | 'core' | 'vase' | 'corridor45' | 'corridor56' | 'wander';
  pos: THREE.Vector3;
  lookTarget: THREE.Vector3;
  label?: string;
}

interface EyePartRefs {
  group: THREE.Group;
  iris: THREE.Mesh;
  pupil: THREE.Mesh;
  sparkle: THREE.Mesh;
  upperLid: THREE.Mesh;
  lowerLid: THREE.Mesh;
  brow: THREE.Mesh;
}

interface DialogueTurn {
  speaker: 'player' | 'npc';
  text: string;
}

const ROOM5_CENTER = ROOM_CENTERS.room5;
const WALK_SPEED = 1.65;
const RUN_SPEED = WALK_SPEED * 2.0; // Exact 2x sprint speed when hurrying to warn/greet

const EMOTION_ACCENT: Record<NpcEmotion, string> = {
  neutral: '#f9a8d4',
  happy: '#fda4af',
  curious: '#7dd3fc',
  surprised: '#fde047',
  concerned: '#fca5a5',
  proud: '#c4b5fd',
  admiring: '#f472b6',
};

const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _headPos = new THREE.Vector3();
const _headQuat = new THREE.Quaternion();
const _lhPos = new THREE.Vector3();
const _lhQuat = new THREE.Quaternion();
const _rhPos = new THREE.Vector3();
const _rhQuat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

export class ForgeNpcAssistant {
  public readonly group = new THREE.Group();
  public readonly rig: PlayerRigIK;

  // Position & movement state (starts gracefully in Room 5 Forge facing the West entrance)
  public readonly pos = new THREE.Vector3(ROOM5_CENTER.x + 2.6, 0, ROOM5_CENTER.z - 4.4);
  private yaw = Math.PI * 0.45;
  private headLookYaw = Math.PI * 0.45;
  private headLookPitch = 0;
  private currentSpeed = 0;
  private moveMode: 'idle' | 'walk' | 'run' = 'idle';
  private moveGoal: THREE.Vector3 | null = null;
  private lookAtGoal = new THREE.Vector3(ROOM5_CENTER.x, 1.35, ROOM5_CENTER.z);
  private pauseTimer = 1.8;
  private idleGestureTime = 0;

  // Territory static obstacles inside Room 5 (8 weapon podiums + 4 corner crystal pedestals + 4 tall candlesticks)
  private readonly forgeObstacles: { x: number; z: number; r: number }[] = [];
  private readonly room5Waypoints: NpcWaypoint[] = [];
  private activeWaypoint: NpcWaypoint | null = null;

  // Feminine silhouette attachments
  private skirtGroup = new THREE.Group();
  private sashBackGroup = new THREE.Group();
  private hairBackGroup = new THREE.Group();

  // Expressive face & eyes
  private customHeadGroup = new THREE.Group();
  private eyeL!: EyePartRefs;
  private eyeR!: EyePartRefs;
  private mouthMesh!: THREE.Mesh;
  private blushL!: THREE.Mesh;
  private blushR!: THREE.Mesh;
  private irisMat!: THREE.MeshStandardMaterial;
  private emotion: NpcEmotion = 'neutral';
  private emotionHoldTimer = 0;
  private blinkTimer = 3.2;
  private blinkAmount = 0;

  // Overhead 3D speech bubble
  private bubbleSprite!: THREE.Sprite;
  private bubbleCanvas!: HTMLCanvasElement;
  private bubbleCtx!: CanvasRenderingContext2D;
  private bubbleTex!: THREE.CanvasTexture;
  private bubbleMat!: THREE.SpriteMaterial;
  private bubbleText = '';
  private bubbleLang: LanguageCode = 'ru';
  private bubbleTimer = 0;
  private bubbleDuration = 5.5;
  private bubbleDirty = true;

  // Social / sight / hearing AI state
  private seenPlayers = new Map<string, number>();
  private playerNoticeState = new Map<
    string,
    {
      inHall: boolean;
      inNear8m: boolean;
      nextApproachAt: number; // elapsed time when she may decide to walk over within ~1 min
      glanceUntil: number;
    }
  >();
  private globalApproachCooldown = 0; // Hard >= 60s cooldown so she never dashes between players
  private trialWarningCooldown = 0;
  private mirrorFarewellCooldown = 0;
  private soundCooldown = 0;
  private praiseCooldown = 0;
  private inspectSpeakCooldown = 3.5;
  private crystalWarningCooldown = new Map<string, number>();
  private listeningTimer = 0;
  private loreDatabaseAppend = '';
  private currentActivity = 'exploring the weapons and crystals of the Forge';

  // Mini-Quest & physical Ancient Book hand-off + tag-aware decision UI state
  private questStage: LyraQuestStage = 'none';
  private questKills = 0;
  private questTarget = 5;
  private questOfferCooldown = 2.0;
  private surroundAdviceCooldown = 14.0;
  private offeredBookGroup = new THREE.Group();
  private offeredBookAetherMesh!: THREE.Group;
  private offeredBookSummonMesh!: THREE.Group;
  private offeredBagMesh!: THREE.Group;
  private offeredBookGemMats: THREE.MeshStandardMaterial[] = [];
  public onRequestStartQuest?: (quest: LyraQuestId) => void;
  public onAcceptQuest?: (questId: LyraQuestId) => void;
  public onDeclineQuest?: (questId: string) => void;

  private offeringQuestId: LyraQuestId | null = null;
  private offerTargetId: string | null = null;
  private questOfferWaitTimer = 0;
  private localNextQuestAll: LyraQuestDefinition | null = null;
  private localAllQuestsDone = false;
  private localCompletedQuestsList: string[] = [];
  private localDeclinedQuestsList: string[] = [];
  private localActiveQuestId: string | null = null;
  private localPlayerHasCrystal = false;
  private localPlayerLang: LanguageCode = 'ru';
  private localPlayerDist = 999;
  private scannedPlayerTags = new Map<
    string,
    { completed: string[]; declined: string[]; activeId: string | null; lastScanTime: number }
  >();

  // Floating 3D interactive Quest Decision icons (Yes / No / Ask [!])
  private questUiGroup = new THREE.Group();
  private acceptBtnMesh!: THREE.Mesh;
  private declineBtnMesh!: THREE.Mesh;
  private askBadgeMesh!: THREE.Mesh;
  private acceptCanvas!: HTMLCanvasElement;
  private acceptCtx!: CanvasRenderingContext2D;
  private acceptTex!: THREE.CanvasTexture;
  private declineCanvas!: HTMLCanvasElement;
  private declineCtx!: CanvasRenderingContext2D;
  private declineTex!: THREE.CanvasTexture;
  private askCanvas!: HTMLCanvasElement;
  private askCtx!: CanvasRenderingContext2D;
  private askTex!: THREE.CanvasTexture;
  private questUiHover: NpcQuestUiZone | null = null;
  private questUiLastLang: LanguageCode = 'ru';
  private questUiLastHover: NpcQuestUiZone | null = null;
  private questUiDirty = true;
  private questUiRaycaster = new THREE.Raycaster();
  private lastCamPos = new THREE.Vector3(ROOM5_CENTER.x, 1.7, ROOM5_CENTER.z + 5);

  // AI dialogue state
  private aiBusy = false;
  private aiAbort: AbortController | null = null;
  private conversationHistory: DialogueTurn[] = [];
  public onReplyCallback?: (reply: string, emotion: NpcEmotion, isError: boolean) => void;

  // Tracked geometries/materials for clean disposal
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];

  constructor() {
    this.group.name = 'ForgeNpcLyra';
    this.rig = new PlayerRigIK(
      {
        headRace: 'aurelian',
        torsoSet: 'paladin',
        armsSet: 'paladin',
        legsSet: 'paladin',
      },
      false,
    );
    this.group.add(this.rig.group);

    this.buildObstaclesAndWaypoints();
    this.applyElvenFemaleStyling();
    this.buildPrettyElvenHead();
    this.buildOfferedBookMesh();
    this.buildSpeechBubble();
    this.buildQuestDecisionUi();
    this.snapInitialPose();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.ownedMats.push(m);
    return m;
  }

  private buildOfferedBookMesh() {
    this.offeredBookGroup.name = 'LyraOfferedSkillBook';
    this.offeredBookGroup.visible = false;

    this.offeredBookAetherMesh = createSkillBookMesh('aether', 'purple', true);
    this.offeredBookSummonMesh = createSkillBookMesh('summon', 'gold', true);
    this.offeredBookSummonMesh.visible = false;
    this.offeredBagMesh = createSmallBagMesh('green', true);
    this.offeredBagMesh.visible = false;

    const trackSubtree = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry) this.trackGeo(mesh.geometry);
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => this.trackMat(m));
        } else if (mesh.material) {
          this.trackMat(mesh.material);
          if (mesh.userData.isBookGem && mesh.material instanceof THREE.MeshStandardMaterial) {
            this.offeredBookGemMats.push(mesh.material);
          }
        }
      });
    };
    trackSubtree(this.offeredBookAetherMesh);
    trackSubtree(this.offeredBookSummonMesh);
    trackSubtree(this.offeredBagMesh);

    this.offeredBookGroup.add(
      this.offeredBookAetherMesh,
      this.offeredBookSummonMesh,
      this.offeredBagMesh,
    );
    // Compensate for rig.handR.root scale (0.82) so Lyra's physical book matches world drop scale
    this.offeredBookGroup.scale.setScalar(1.22);
    this.offeredBookGroup.position.set(0.02, 0.025, -0.15);
    this.offeredBookGroup.rotation.set(0.32, 0.14, -0.22);
    this.rig.handR.root.add(this.offeredBookGroup);
  }

  private buildObstaclesAndWaypoints() {
    // 8 Forge weapon podiums arranged at radius 5.8m around Room 5 center
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.22;
      const px = ROOM5_CENTER.x + Math.cos(a) * 5.8;
      const pz = ROOM5_CENTER.z + Math.sin(a) * 5.8;
      this.forgeObstacles.push({ x: px, z: pz, r: 0.95 });

      const standX = ROOM5_CENTER.x + Math.cos(a) * 4.45;
      const standZ = ROOM5_CENTER.z + Math.sin(a) * 4.45;
      this.room5Waypoints.push({
        kind: 'weapon',
        pos: new THREE.Vector3(standX, 0, standZ),
        lookTarget: new THREE.Vector3(px, 1.25, pz),
      });
    }

    // 4 Corner crystal pedestals at ±10.5m
    const cornerOffsets: [number, number][] = [
      [-10.5, -10.5],
      [10.5, -10.5],
      [-10.5, 10.5],
      [10.5, 10.5],
    ];
    for (const [ox, oz] of cornerOffsets) {
      const cx = ROOM5_CENTER.x + ox;
      const cz = ROOM5_CENTER.z + oz;
      this.forgeObstacles.push({ x: cx, z: cz, r: 1.25 });
      const signX = ox > 0 ? -1 : 1;
      const signZ = oz > 0 ? -1 : 1;
      this.room5Waypoints.push({
        kind: 'crystal',
        pos: new THREE.Vector3(cx + signX * 1.9, 0, cz + signZ * 1.9),
        lookTarget: new THREE.Vector3(cx, 1.5, cz),
      });
    }

    // Central First Core ritual dais inspection points (she steps right onto the walkable 8m platform!)
    this.room5Waypoints.push(
      {
        kind: 'core',
        pos: new THREE.Vector3(ROOM5_CENTER.x - 1.5, 0, ROOM5_CENTER.z + 1.2),
        lookTarget: new THREE.Vector3(ROOM5_CENTER.x, 1.25, ROOM5_CENTER.z),
      },
      {
        kind: 'core',
        pos: new THREE.Vector3(ROOM5_CENTER.x + 1.6, 0, ROOM5_CENTER.z - 1.0),
        lookTarget: new THREE.Vector3(ROOM5_CENTER.x, 1.25, ROOM5_CENTER.z),
      },
    );

    // Adjacent corridors so she genuinely strolls slightly into Corridor 4->5 & Corridor 5->6
    this.room5Waypoints.push(
      {
        kind: 'corridor45',
        pos: new THREE.Vector3(44.8, 0, 62.0),
        lookTarget: new THREE.Vector3(38.0, 1.4, 62.0),
      },
      {
        kind: 'corridor56',
        pos: new THREE.Vector3(63.2, 0, 42.5),
        lookTarget: new THREE.Vector3(68.5, 1.4, 34.0),
      },
    );
  }

  private applyElvenFemaleStyling() {
    // Recolor torso & limbs to soft elven ivory, sea-teal silk, and warm astral gold trim
    const tunicMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeaf2fb,
        roughness: 0.48,
        metalness: 0.14,
      }),
    );
    const tealSilkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e4e68,
        roughness: 0.42,
        metalness: 0.22,
      }),
    );
    const trimGoldMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf0cc7a,
        roughness: 0.28,
        metalness: 0.78,
      }),
    );
    const gloveBootMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x263f54,
        roughness: 0.45,
        metalness: 0.25,
      }),
    );
    const skinMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf7e3d4,
        roughness: 0.56,
        metalness: 0.04,
      }),
    );

    // Slim down skeleton blocks subtly for graceful feminine proportions
    this.rig.chest.scale.set(0.84, 0.94, 0.84);
    this.rig.lumbar.scale.set(0.76, 1.0, 0.78);
    this.rig.pelvis.scale.set(0.92, 0.92, 0.88);
    this.rig.upperArmL.scale.set(0.76, 1.0, 0.76);
    this.rig.upperArmR.scale.set(0.76, 1.0, 0.76);
    this.rig.forearmL.scale.set(0.74, 1.0, 0.74);
    this.rig.forearmR.scale.set(0.74, 1.0, 0.74);
    this.rig.handL.root.scale.setScalar(0.82);
    this.rig.handR.root.scale.setScalar(0.82);
    this.rig.thighL.scale.set(0.84, 1.0, 0.84);
    this.rig.thighR.scale.set(0.84, 1.0, 0.84);
    this.rig.shinL.scale.set(0.78, 1.0, 0.78);
    this.rig.shinR.scale.set(0.78, 1.0, 0.78);
    this.rig.footL.scale.set(0.85, 0.85, 0.9);
    this.rig.footR.scale.set(0.85, 0.85, 0.9);

    // Swap base rig mesh materials cleanly
    const recolorGroup = (grp: THREE.Object3D, primary: THREE.Material, trim: THREE.Material) => {
      let idx = 0;
      grp.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.material = idx % 2 === 0 ? primary : trim;
        idx++;
      });
    };
    recolorGroup(this.rig.chest, tunicMat, tealSilkMat);
    recolorGroup(this.rig.lumbar, tunicMat, trimGoldMat);
    recolorGroup(this.rig.pelvis, tealSilkMat, trimGoldMat);
    recolorGroup(this.rig.upperArmL, tunicMat, trimGoldMat);
    recolorGroup(this.rig.upperArmR, tunicMat, trimGoldMat);
    recolorGroup(this.rig.forearmL, skinMat, gloveBootMat);
    recolorGroup(this.rig.forearmR, skinMat, gloveBootMat);
    recolorGroup(this.rig.handL.root, skinMat, trimGoldMat);
    recolorGroup(this.rig.handR.root, skinMat, trimGoldMat);
    recolorGroup(this.rig.thighL, skinMat, gloveBootMat);
    recolorGroup(this.rig.thighR, skinMat, gloveBootMat);
    recolorGroup(this.rig.shinL, gloveBootMat, trimGoldMat);
    recolorGroup(this.rig.shinR, gloveBootMat, trimGoldMat);
    recolorGroup(this.rig.footL, gloveBootMat, trimGoldMat);
    recolorGroup(this.rig.footR, gloveBootMat, trimGoldMat);

    // Hide boxy shoulder pauldrons from base PlayerRigIK (3rd child in populateLimb)
    if (this.rig.upperArmL.children[2]) this.rig.upperArmL.children[2].visible = false;
    if (this.rig.upperArmR.children[2]) this.rig.upperArmR.children[2].visible = false;

    // Gentle feminine chest bust sculpting & filigree collar on chest (-Z is front!)
    const bustGeo = this.trackGeo(new THREE.SphereGeometry(0.072, 16, 12));
    const bustL = new THREE.Mesh(bustGeo, tunicMat);
    bustL.scale.set(1.06, 0.94, 0.88);
    bustL.position.set(-0.076, 0.015, -0.095);
    const bustR = new THREE.Mesh(bustGeo, tunicMat);
    bustR.scale.set(1.06, 0.94, 0.88);
    bustR.position.set(0.076, 0.015, -0.095);

    const collarBrooch = new THREE.Mesh(
      this.trackGeo(new THREE.OctahedronGeometry(0.032, 0)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xf472b6,
          emissive: 0xec4899,
          emissiveIntensity: 0.75,
          roughness: 0.2,
        }),
      ),
    );
    collarBrooch.scale.set(0.9, 1.35, 0.55);
    collarBrooch.position.set(0, 0.088, -0.118);

    // Soft layered shoulder drapes instead of heavy pauldrons
    const drapeGeo = this.trackGeo(new THREE.SphereGeometry(0.056, 12, 10));
    const drapeL = new THREE.Mesh(drapeGeo, tealSilkMat);
    drapeL.scale.set(1.15, 0.55, 1.0);
    drapeL.position.set(-0.195, 0.115, 0);
    const drapeR = drapeL.clone();
    drapeR.position.x = 0.195;

    this.rig.chest.add(bustL, bustR, collarBrooch, drapeL, drapeR);

    // Flared pleated flowing elven skirt attached to rig.pelvis
    this.skirtGroup.name = 'ElvenSkirt';
    const outerSkirtGeo = this.trackGeo(new THREE.CylinderGeometry(0.165, 0.36, 0.49, 24, 1, true));
    const outerSkirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e4e68,
        roughness: 0.45,
        metalness: 0.16,
        side: THREE.DoubleSide,
      }),
    );
    const outerSkirt = new THREE.Mesh(outerSkirtGeo, outerSkirtMat);
    outerSkirt.position.y = -0.22;
    outerSkirt.scale.set(1.04, 1.0, 0.9);

    const innerPleatGeo = this.trackGeo(new THREE.CylinderGeometry(0.15, 0.31, 0.43, 20, 1, true));
    const innerPleatMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeff6ff,
        roughness: 0.5,
        metalness: 0.1,
        side: THREE.DoubleSide,
      }),
    );
    const innerPleat = new THREE.Mesh(innerPleatGeo, innerPleatMat);
    innerPleat.position.y = -0.21;
    innerPleat.scale.set(1.02, 1.0, 0.88);

    const hemTrimGeo = this.trackGeo(new THREE.TorusGeometry(0.355, 0.012, 8, 28));
    const hemTrim = new THREE.Mesh(hemTrimGeo, trimGoldMat);
    hemTrim.rotation.x = Math.PI / 2;
    hemTrim.scale.set(1.04, 0.9, 1);
    hemTrim.position.y = -0.46;

    // Decorative front/back waist sashes
    const sashGeo = this.trackGeo(new THREE.BoxGeometry(0.085, 0.42, 0.016));
    const frontSash = new THREE.Mesh(sashGeo, trimGoldMat);
    frontSash.position.set(0, -0.21, -0.235);
    frontSash.rotation.x = -0.26;

    this.sashBackGroup.position.set(0, -0.02, 0.14);
    const backRibbon = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.14, 0.48, 0.018)),
      tealSilkMat,
    );
    backRibbon.position.set(0, -0.24, 0.06);
    backRibbon.rotation.x = 0.2;
    this.sashBackGroup.add(backRibbon);

    this.skirtGroup.add(outerSkirt, innerPleat, hemTrim, frontSash, this.sashBackGroup);
    this.rig.pelvis.add(this.skirtGroup);
  }

  private buildPrettyElvenHead() {
    // Replace generic PlayerRigIK head mesh with sculpted pretty high-elf living face, silver hair & brows, & emerald-green eyes
    while (this.rig.headContainer.children.length > 0) {
      this.rig.headContainer.remove(this.rig.headContainer.children[0]);
    }
    this.customHeadGroup.name = 'ElvenFaceAndHair';

    const skinMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf7e3d4,
        roughness: 0.52,
        metalness: 0.03,
      }),
    );
    const blushMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf9a8d4,
        transparent: true,
        opacity: 0.36,
      }),
    );
    const lipMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe8799b,
        roughness: 0.38,
        metalness: 0.05,
      }),
    );
    const hairMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xc2cbd8,
        emissive: 0x8b99ad,
        emissiveIntensity: 0.1,
        roughness: 0.34,
        metalness: 0.42,
      }),
    );
    const hairShadowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x9aa6b8,
        roughness: 0.38,
        metalness: 0.36,
      }),
    );
    const scleraMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.2,
      }),
    );
    this.irisMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22c55e,
        emissive: 0x16a34a,
        emissiveIntensity: 0.65,
        roughness: 0.16,
      }),
    );
    const pupilMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x052e16 }));
    const sparkleMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const lashMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.48,
      }),
    );
    const goldMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf6d365,
        roughness: 0.25,
        metalness: 0.85,
      }),
    );
    const gemMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.4,
      }),
    );

    // 1. Soft sculpted face & oval jawline
    const cranium = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.118, 22, 18)), skinMat);
    cranium.scale.set(0.92, 1.04, 0.96);
    this.customHeadGroup.add(cranium);

    const chin = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.068, 16, 12)), skinMat);
    chin.scale.set(0.95, 0.88, 0.9);
    chin.position.set(0, -0.066, -0.024);
    this.customHeadGroup.add(chin);

    // Delicate nose
    const nose = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.013, 0.032, 8)), skinMat);
    nose.position.set(0, -0.008, -0.114);
    nose.rotation.x = -Math.PI * 0.42;
    this.customHeadGroup.add(nose);

    // Rosy cheek blushes
    const blushGeo = this.trackGeo(new THREE.CircleGeometry(0.022, 14));
    this.blushL = new THREE.Mesh(blushGeo, blushMat);
    this.blushL.position.set(-0.062, -0.022, -0.101);
    this.blushL.rotation.y = Math.PI + 0.42;
    this.blushR = new THREE.Mesh(blushGeo, blushMat);
    this.blushR.position.set(0.062, -0.022, -0.101);
    this.blushR.rotation.y = Math.PI - 0.42;
    this.customHeadGroup.add(this.blushL, this.blushR);

    // Expressive smile mouth
    this.mouthMesh = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.016, 12, 8)), lipMat);
    this.mouthMesh.scale.set(1.45, 0.34, 0.45);
    this.mouthMesh.position.set(0, -0.056, -0.102);
    this.customHeadGroup.add(this.mouthMesh);

    // Pointed graceful high-elf ears
    const earGeo = this.trackGeo(new THREE.ConeGeometry(0.02, 0.118, 8));
    const earL = new THREE.Mesh(earGeo, skinMat);
    earL.scale.set(0.65, 1, 0.48);
    earL.position.set(-0.138, 0.01, 0.008);
    earL.rotation.set(-0.12, 0.16, 1.24);
    const earR = new THREE.Mesh(earGeo, skinMat);
    earR.scale.set(0.65, 1, 0.48);
    earR.position.set(0.138, 0.01, 0.008);
    earR.rotation.set(-0.12, -0.16, -1.24);
    this.customHeadGroup.add(earL, earR);

    // 2. Expressive Emerald-Green Eyes (sclera + iris + pupil + sparkle + animated eyelids + silver brow matching hair)
    const buildEye = (sideSign: -1 | 1): EyePartRefs => {
      const eg = new THREE.Group();
      eg.position.set(sideSign * 0.044, 0.018, -0.098);
      eg.rotation.y = -sideSign * 0.22;

      const sclera = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.023, 14, 12)), scleraMat);
      sclera.scale.set(1.12, 0.96, 0.45);
      eg.add(sclera);

      const iris = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(0.0165, 18)), this.irisMat);
      iris.position.set(0, 0, -0.0112);
      iris.rotation.y = Math.PI;
      eg.add(iris);

      const pupil = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(0.0078, 14)), pupilMat);
      pupil.position.set(0, 0, -0.0116);
      pupil.rotation.y = Math.PI;
      eg.add(pupil);

      const sparkle = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(0.0044, 10)), sparkleMat);
      sparkle.position.set(-0.0048, 0.0052, -0.012);
      sparkle.rotation.y = Math.PI;
      eg.add(sparkle);

      const upperLid = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.048, 0.022, 0.014)),
        lashMat,
      );
      upperLid.position.set(0, 0.019, -0.01);
      eg.add(upperLid);

      const lowerLid = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.044, 0.014, 0.012)),
        skinMat,
      );
      lowerLid.position.set(0, -0.022, -0.01);
      eg.add(lowerLid);

      const brow = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.044, 0.0055, 0.01)),
        hairMat,
      );
      brow.position.set(0, 0.036, -0.011);
      eg.add(brow);

      this.customHeadGroup.add(eg);
      return { group: eg, iris, pupil, sparkle, upperLid, lowerLid, brow };
    };

    this.eyeL = buildEye(-1);
    this.eyeR = buildEye(1);

    // 3. Long Silky Silver Hair + Side Locks + Parted Bangs + Hair Ornament
    const hairCrown = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.129, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62)),
      hairMat,
    );
    hairCrown.position.set(0, 0.016, 0.01);
    hairCrown.rotation.x = 0.2;
    this.customHeadGroup.add(hairCrown);

    // Parted forehead bangs framing the brow cleanly without blocking eyes
    const bangGeo = this.trackGeo(new THREE.ConeGeometry(0.034, 0.11, 8));
    const bangSpecs = [
      { x: -0.055, y: 0.088, z: -0.098, rz: -0.45, rx: 0.25 },
      { x: -0.018, y: 0.095, z: -0.108, rz: -0.25, rx: 0.22 },
      { x: 0.02, y: 0.095, z: -0.108, rz: 0.26, rx: 0.22 },
      { x: 0.056, y: 0.088, z: -0.098, rz: 0.45, rx: 0.25 },
    ];
    for (const b of bangSpecs) {
      const m = new THREE.Mesh(bangGeo, hairMat);
      m.scale.set(1.0, 1.0, 0.45);
      m.position.set(b.x, b.y, b.z);
      m.rotation.set(Math.PI + b.rx, 0, b.rz);
      this.customHeadGroup.add(m);
    }

    // Soft silver side locks framing cheeks
    const sideLockGeo = this.trackGeo(new THREE.ConeGeometry(0.029, 0.24, 10));
    const sideLockL = new THREE.Mesh(sideLockGeo, hairShadowMat);
    sideLockL.scale.set(0.85, 1, 0.65);
    sideLockL.position.set(-0.098, -0.045, -0.048);
    sideLockL.rotation.set(Math.PI - 0.12, 0, -0.1);
    const sideLockR = new THREE.Mesh(sideLockGeo, hairShadowMat);
    sideLockR.scale.set(0.85, 1, 0.65);
    sideLockR.position.set(0.098, -0.045, -0.048);
    sideLockR.rotation.set(Math.PI - 0.12, 0, 0.1);
    this.customHeadGroup.add(sideLockL, sideLockR);

    // Long flowing back hair cascade
    this.hairBackGroup.position.set(0, 0.03, 0.085);
    const backCascadeMain = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.115, 0.155, 0.46, 16, 1, false, -Math.PI * 0.48, Math.PI * 0.96)),
      hairMat,
    );
    backCascadeMain.position.set(0, -0.22, 0.012);
    backCascadeMain.rotation.x = 0.12;
    this.hairBackGroup.add(backCascadeMain);

    for (let i = -2; i <= 2; i++) {
      const strand = new THREE.Mesh(
        this.trackGeo(new THREE.ConeGeometry(0.036, 0.22, 8)),
        i % 2 === 0 ? hairMat : hairShadowMat,
      );
      strand.position.set(i * 0.048, -0.45, 0.042 + Math.abs(i) * -0.008);
      strand.rotation.set(Math.PI + 0.12, 0, i * 0.08);
      this.hairBackGroup.add(strand);
    }
    this.customHeadGroup.add(this.hairBackGroup);

    // Delicate astral silver-gold hair clip & jewel on right temple
    const clipBar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.012, 0.02)), goldMat);
    clipBar.position.set(0.088, 0.066, -0.072);
    clipBar.rotation.set(0.1, -0.5, 0.28);
    const clipGem = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.016, 0)), gemMat);
    clipGem.position.set(0.095, 0.068, -0.078);
    this.customHeadGroup.add(clipBar, clipGem);

    this.rig.headContainer.add(this.customHeadGroup);
  }

  private buildSpeechBubble() {
    this.bubbleCanvas = document.createElement('canvas');
    this.bubbleCanvas.width = 920;
    this.bubbleCanvas.height = 290;
    this.bubbleCtx = this.bubbleCanvas.getContext('2d')!;
    this.bubbleTex = new THREE.CanvasTexture(this.bubbleCanvas);
    this.bubbleTex.colorSpace = THREE.SRGBColorSpace;
    this.bubbleTex.anisotropy = 4;

    this.bubbleMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: this.bubbleTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    this.bubbleSprite = new THREE.Sprite(this.bubbleMat);
    this.bubbleSprite.name = 'LyraSpeechBubble';
    this.bubbleSprite.scale.set(1.75, 0.55, 1);
    this.bubbleSprite.position.set(this.pos.x, 2.25, this.pos.z);
    this.bubbleSprite.visible = false;
    this.bubbleSprite.xb = { pointerEvents: 'none' };
    this.group.add(this.bubbleSprite);
  }

  private buildQuestDecisionUi() {
    this.questUiGroup.name = 'LyraQuestDecisionUi';
    this.group.add(this.questUiGroup);

    const makeCard = (
      cw: number,
      ch: number,
      wWorld: number,
      hWorld: number,
      name: string,
    ): {
      mesh: THREE.Mesh;
      canvas: HTMLCanvasElement;
      ctx: CanvasRenderingContext2D;
      tex: THREE.CanvasTexture;
    } => {
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d')!;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const geo = this.trackGeo(new THREE.PlaneGeometry(wWorld, hWorld));
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.visible = false;
      mesh.renderOrder = 14;
      this.questUiGroup.add(mesh);
      return { mesh, canvas, ctx, tex };
    };

    const acc = makeCard(380, 128, 0.46, 0.155, 'LyraQuestAcceptBtn');
    this.acceptBtnMesh = acc.mesh;
    this.acceptCanvas = acc.canvas;
    this.acceptCtx = acc.ctx;
    this.acceptTex = acc.tex;

    const dec = makeCard(380, 128, 0.46, 0.155, 'LyraQuestDeclineBtn');
    this.declineBtnMesh = dec.mesh;
    this.declineCanvas = dec.canvas;
    this.declineCtx = dec.ctx;
    this.declineTex = dec.tex;

    const ask = makeCard(340, 118, 0.40, 0.14, 'LyraQuestAskBadge');
    this.askBadgeMesh = ask.mesh;
    this.askCanvas = ask.canvas;
    this.askCtx = ask.ctx;
    this.askTex = ask.tex;

    this.redrawQuestDecisionUi();
  }

  private redrawQuestDecisionUi() {
    this.questUiDirty = false;
    this.questUiLastLang = this.localPlayerLang;
    this.questUiLastHover = this.questUiHover;
    const npcDict = LANGUAGES[this.localPlayerLang]?.npc ?? i18n.lang.npc;

    const drawBtn = (
      ctx: CanvasRenderingContext2D,
      tex: THREE.CanvasTexture,
      w: number,
      h: number,
      label: string,
      icon: string,
      bgTop: string,
      bgBottom: string,
      border: string,
      iconBg: string,
      hovered: boolean,
    ) => {
      ctx.clearRect(0, 0, w, h);
      const pad = 8;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, 24);
      const grad = ctx.createLinearGradient(0, pad, 0, h - pad);
      grad.addColorStop(0, bgTop);
      grad.addColorStop(1, bgBottom);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = hovered ? 6 : 4;
      ctx.strokeStyle = hovered ? '#ffffff' : border;
      ctx.stroke();

      // Left icon badge
      ctx.beginPath();
      ctx.arc(pad + 44, h * 0.5, 28, 0, Math.PI * 2);
      ctx.fillStyle = iconBg;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = hovered ? '#ffffff' : border;
      ctx.stroke();

      ctx.font = '800 34px "Inter", "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icon, pad + 44, h * 0.5 + 1);

      ctx.font = '700 30px "Inter", "Segoe UI", sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.fillText(label, pad + 86, h * 0.5 + 1, w - pad * 2 - 102);
      ctx.restore();
      tex.needsUpdate = true;
    };

    drawBtn(
      this.acceptCtx,
      this.acceptTex,
      this.acceptCanvas.width,
      this.acceptCanvas.height,
      npcDict.questAcceptBtn,
      '✓',
      this.questUiHover === 'accept' ? 'rgba(20, 83, 45, 0.98)' : 'rgba(6, 78, 59, 0.94)',
      this.questUiHover === 'accept' ? 'rgba(22, 101, 52, 0.98)' : 'rgba(15, 23, 42, 0.94)',
      '#4ade80',
      'rgba(34, 197, 94, 0.85)',
      this.questUiHover === 'accept',
    );

    drawBtn(
      this.declineCtx,
      this.declineTex,
      this.declineCanvas.width,
      this.declineCanvas.height,
      npcDict.questDeclineBtn,
      '✕',
      this.questUiHover === 'decline' ? 'rgba(127, 29, 29, 0.98)' : 'rgba(69, 26, 39, 0.94)',
      this.questUiHover === 'decline' ? 'rgba(153, 27, 27, 0.98)' : 'rgba(15, 23, 42, 0.94)',
      '#fb7185',
      'rgba(225, 29, 72, 0.85)',
      this.questUiHover === 'decline',
    );

    drawBtn(
      this.askCtx,
      this.askTex,
      this.askCanvas.width,
      this.askCanvas.height,
      npcDict.questAskBadge,
      '!',
      this.questUiHover === 'ask' ? 'rgba(120, 53, 15, 0.98)' : 'rgba(30, 41, 59, 0.94)',
      this.questUiHover === 'ask' ? 'rgba(146, 64, 14, 0.98)' : 'rgba(17, 24, 39, 0.94)',
      '#fbbf24',
      'rgba(245, 158, 11, 0.9)',
      this.questUiHover === 'ask',
    );
  }

  private redrawSpeechBubble() {
    this.bubbleDirty = false;
    const ctx = this.bubbleCtx;
    const w = this.bubbleCanvas.width;
    const h = this.bubbleCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!this.bubbleText) return;

    const strings = LANGUAGES[this.bubbleLang] ?? i18n.lang;
    const accent = EMOTION_ACCENT[this.emotion] ?? '#f9a8d4';

    // Glass pill card
    const pad = 16;
    const bw = w - pad * 2;
    const bh = h - pad * 2 - 20;
    const rx = 28;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, pad, bw, bh, rx);
    const bg = ctx.createLinearGradient(0, pad, 0, pad + bh);
    bg.addColorStop(0, 'rgba(13, 21, 44, 0.94)');
    bg.addColorStop(1, 'rgba(22, 16, 46, 0.92)');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = accent;
    ctx.stroke();

    // Pointer tail toward her head
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - 20, pad + bh - 2);
    ctx.lineTo(w * 0.5, pad + bh + 18);
    ctx.lineTo(w * 0.5 + 20, pad + bh - 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(22, 16, 46, 0.94)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = accent;
    ctx.stroke();

    // Speaker header badge
    ctx.font = '700 26px "Inter", "Segoe UI", sans-serif';
    ctx.fillStyle = accent;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`✦ ${strings.npc.name} · ${strings.npc.roleTitle}`, pad + 28, pad + 18);

    // Word-wrap dialogue text cleanly across up to 3 lines
    ctx.font = '500 30px "Inter", "Segoe UI", sans-serif';
    ctx.fillStyle = '#f8fafc';
    const maxLineW = bw - 56;
    const words = this.bubbleText.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxLineW && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);

    const visibleLines = lines.slice(0, 3);
    if (lines.length > 3 && visibleLines[2]) {
      visibleLines[2] = `${visibleLines[2].slice(0, Math.max(0, visibleLines[2].length - 3))}...`;
    }

    const startY = pad + 64 + (visibleLines.length === 1 ? 30 : visibleLines.length === 2 ? 14 : 0);
    for (let i = 0; i < visibleLines.length; i++) {
      ctx.fillText(visibleLines[i], pad + 28, startY + i * 42);
    }
    ctx.restore();

    this.bubbleTex.needsUpdate = true;
  }

  public say(
    text: string,
    lang: LanguageCode,
    emotion: NpcEmotion = 'happy',
    durationSec = 5.8,
  ) {
    this.bubbleText = text.trim();
    this.bubbleLang = lang;
    this.bubbleDuration = durationSec;
    this.bubbleTimer = durationSec;
    this.bubbleDirty = true;
    this.setEmotion(emotion, Math.max(4.0, durationSec));
  }

  public setEmotion(emotion: NpcEmotion, holdSec = 4.2) {
    if (this.emotion !== emotion) {
      this.emotion = emotion;
      this.bubbleDirty = true;
    }
    this.emotionHoldTimer = Math.max(this.emotionHoldTimer, holdSec);
  }

  public getCurrentActivity(): string {
    return this.currentActivity;
  }

  public isThinking(): boolean {
    return this.aiBusy;
  }

  public getDistanceTo(point: THREE.Vector3): number {
    return Math.hypot(point.x - this.pos.x, point.z - this.pos.z);
  }

  public isInNpcTerritory(point: THREE.Vector3): boolean {
    // Room 5 + Corridor 4->5 (from x=34) + Corridor 5->6 (from z=25)
    const inRoom5 =
      Math.abs(point.x - ROOM5_CENTER.x) <= 16.5 && Math.abs(point.z - ROOM5_CENTER.z) <= 16.5;
    const inCorr45 = point.x >= 33 && point.x <= 50 && Math.abs(point.z - 62) <= 5.5;
    const inCorr56 = point.z >= 24 && point.z <= 50 && point.x >= 56 && point.x <= 79;
    return inRoom5 || inCorr45 || inCorr56;
  }

  public notifySoundEvent(
    kind: NpcSoundEventKind,
    sourcePos: THREE.Vector3,
    actorLang: LanguageCode,
  ) {
    if (!this.isInNpcTerritory(sourcePos) && this.getDistanceTo(sourcePos) > 18) return;
    if (this.soundCooldown > 0) return;

    const dist = this.getDistanceTo(sourcePos);
    if (dist > 26) return;

    this.lookAtGoal.set(sourcePos.x, 1.45, sourcePos.z);

    if (kind === 'swing' && dist < 13 && this.praiseCooldown <= 0) {
      this.praiseCooldown = 14.0;
      this.soundCooldown = 5.5;
      const phrases = LANGUAGES[actorLang].npc.praisePlayer;
      this.say(phrases[Math.floor(Math.random() * phrases.length)], actorLang, 'proud', 4.6);
      this.currentActivity = 'watching a player practice with a weapon in the Forge';
      return;
    }

    if (kind === 'pickup' && dist < 15) {
      this.soundCooldown = 6.0;
      const phrases = LANGUAGES[actorLang].npc.admireWeapons;
      this.say(phrases[Math.floor(Math.random() * phrases.length)], actorLang, 'admiring', 4.8);
      this.currentActivity = 'admiring a player picking up a forged weapon';
      return;
    }

    if (kind === 'throw' || kind === 'drop' || kind === 'footsteps') {
      if (this.offeringQuestId !== null || this.isOfferingBook()) return;
      this.soundCooldown = 7.5;
      const target = this.clampToTerritory(sourcePos.x, sourcePos.z);
      if (this.moveGoal) this.moveGoal.copy(target);
      else this.moveGoal = target.clone();
      this.moveMode = dist > 7 ? 'run' : 'walk';
      this.pauseTimer = 0;

      const phrases = LANGUAGES[actorLang].npc.curiousHeard;
      this.say(phrases[Math.floor(Math.random() * phrases.length)], actorLang, 'curious', 4.5);
      this.currentActivity = 'investigating a sound in the Forge';
    }
  }

  public startListeningWindow(
    speakerPos: THREE.Vector3,
    lang: LanguageCode,
    durationSec = 10.0,
    showListeningBubble = true,
  ) {
    this.listeningTimer = Math.max(this.listeningTimer, durationSec);
    this.moveGoal = null;
    this.moveMode = 'idle';
    this.pauseTimer = Math.max(this.pauseTimer, durationSec);
    this.lookAtGoal.set(speakerPos.x, 1.56, speakerPos.z);
    this.setEmotion('curious', durationSec);
    this.currentActivity = 'listening attentively to a traveler';
    if (showListeningBubble && !this.aiBusy) {
      const strings = LANGUAGES[lang] ?? i18n.lang;
      this.say(strings.npc.listeningWindowHint, lang, 'curious', Math.min(durationSec, 4.5));
    }
  }

  public stopListeningWindow() {
    this.listeningTimer = 0;
  }

  public setLoreAppend(loreText: string) {
    this.loreDatabaseAppend = loreText.trim();
  }

  public syncQuestState(stage: LyraQuestStage, kills: number, target: number) {
    const prevStage = this.questStage;
    this.questStage = stage;
    this.questKills = kills;
    this.questTarget = target;
    if (prevStage !== stage) {
      this.questOfferCooldown = 0.2;
    }
    if (this.offeredBookAetherMesh && this.offeredBookSummonMesh && this.offeredBagMesh) {
      this.offeredBookAetherMesh.visible = stage === 'slime5_ready_handin';
      this.offeredBookSummonMesh.visible = stage === 'slime10_ready_handin';
      this.offeredBagMesh.visible = stage === 'herbs5_ready_handin';
    }
  }

  public isOfferingBook(): boolean {
    return (
      this.questStage === 'slime5_ready_handin' ||
      this.questStage === 'herbs5_ready_handin' ||
      this.questStage === 'slime10_ready_handin'
    );
  }

  public getOfferedBookWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.offeredBookGroup.getWorldPosition(out);
    return out;
  }

  public canPlayerClaimOfferedBook(
    playerPos: THREE.Vector3,
    vrRightHandPos?: THREE.Vector3,
    vrLeftHandPos?: THREE.Vector3,
  ): boolean {
    if (!this.isOfferingBook()) return false;
    const bookPos = this.getOfferedBookWorldPosition(_tmpVecA);
    if (vrRightHandPos && vrRightHandPos.y > -100 && vrRightHandPos.distanceTo(bookPos) < 0.56) {
      return true;
    }
    if (vrLeftHandPos && vrLeftHandPos.y > -100 && vrLeftHandPos.distanceTo(bookPos) < 0.56) {
      return true;
    }
    return this.getDistanceTo(playerPos) < 3.4;
  }

  public isOfferingQuestDecision(): boolean {
    return this.offeringQuestId !== null;
  }

  public isShowingAskBadge(): boolean {
    return this.askBadgeMesh?.visible ?? false;
  }

  public getHoveredQuestZone(): NpcQuestUiZone | null {
    return this.questUiHover;
  }

  public setQuestUiHover(zone: NpcQuestUiZone | null) {
    if (this.questUiHover !== zone) {
      this.questUiHover = zone;
      this.questUiDirty = true;
    }
  }

  public raycastQuestUi(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist = 14,
  ): NpcQuestUiZone | null {
    const targets: THREE.Object3D[] = [];
    if (this.acceptBtnMesh.visible) targets.push(this.acceptBtnMesh);
    if (this.declineBtnMesh.visible) targets.push(this.declineBtnMesh);
    if (this.askBadgeMesh.visible) targets.push(this.askBadgeMesh);
    if (targets.length === 0) return null;

    this.questUiRaycaster.set(origin, dir);
    this.questUiRaycaster.near = 0.05;
    this.questUiRaycaster.far = maxDist;
    const hits = this.questUiRaycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    const obj = hits[0].object;
    if (obj === this.acceptBtnMesh) return 'accept';
    if (obj === this.declineBtnMesh) return 'decline';
    if (obj === this.askBadgeMesh) return 'ask';
    return null;
  }

  public touchQuestUi(handPos: THREE.Vector3): NpcQuestUiZone | null {
    if (this.acceptBtnMesh.visible) {
      this.acceptBtnMesh.getWorldPosition(_tmpVecA);
      if (handPos.distanceTo(_tmpVecA) < 0.28) return 'accept';
    }
    if (this.declineBtnMesh.visible) {
      this.declineBtnMesh.getWorldPosition(_tmpVecA);
      if (handPos.distanceTo(_tmpVecA) < 0.28) return 'decline';
    }
    if (this.askBadgeMesh.visible) {
      this.askBadgeMesh.getWorldPosition(_tmpVecA);
      if (handPos.distanceTo(_tmpVecA) < 0.30) return 'ask';
    }
    return null;
  }

  private beginQuestOffer(
    questId: LyraQuestId,
    targetId: string,
    targetPos: THREE.Vector3,
    lang: LanguageCode,
    speakOffer = true,
  ) {
    const npcDict = LANGUAGES[lang]?.npc ?? i18n.lang.npc;
    this.offeringQuestId = questId;
    this.offerTargetId = targetId;
    this.questOfferWaitTimer = 10.0;
    this.questOfferCooldown = 28.0;
    this.questUiHover = null;
    this.questUiDirty = true;

    // Stop all walking/patrolling while waiting 10 seconds facing the player
    this.moveGoal = null;
    this.moveMode = 'idle';
    this.activeWaypoint = null;
    this.pauseTimer = 10.5;
    this.lookAtGoal.set(targetPos.x, 1.56, targetPos.z);

    if (speakOffer) {
      const offerLine =
        questId === 'herbs5'
          ? npcDict.questHerbsOffer
          : questId === 'slime10'
            ? npcDict.quest2Offer
            : npcDict.quest1Offer;
      this.say(`${npcDict.questHasForYou} ${offerLine}`, lang, 'happy', 9.8);
    }
    this.currentActivity =
      questId === 'slime5'
        ? 'offering the Five Slimes mini-quest and waiting 10s for Yes or No'
        : questId === 'herbs5'
          ? 'offering the Five Moon Grass gathering quest (crouch, grab & hold) and waiting 10s for Yes or No'
          : 'offering the Ten Slimes mini-quest and waiting 10s for Yes or No';
  }

  public handleQuestUiSelect(zone: NpcQuestUiZone, lang: LanguageCode): boolean {
    const npcDict = LANGUAGES[lang]?.npc ?? i18n.lang.npc;
    if (zone === 'accept' && this.offeringQuestId) {
      const qId = this.offeringQuestId;
      this.offeringQuestId = null;
      this.offerTargetId = null;
      this.questOfferWaitTimer = 0;
      this.questUiHover = null;
      this.questUiDirty = true;
      this.questOfferCooldown = 10.0;
      this.pauseTimer = 3.2;
      this.say(npcDict.questAcceptedReply, lang, 'happy', 5.8);
      this.currentActivity =
        qId === 'slime5'
          ? 'cheering on the adventurer for the Five Slimes quest'
          : qId === 'herbs5'
            ? 'explaining how to crouch, grab and hold Moon Grass for the gathering quest'
            : 'cheering on the adventurer for the Ten Slimes quest';
      this.onAcceptQuest?.(qId);
      this.onRequestStartQuest?.(qId);
      return true;
    }
    if (zone === 'decline' && this.offeringQuestId) {
      const qId = this.offeringQuestId;
      this.offeringQuestId = null;
      this.offerTargetId = null;
      this.questOfferWaitTimer = 0;
      this.questUiHover = null;
      this.questUiDirty = true;
      this.questOfferCooldown = 6.0;
      this.pauseTimer = 2.6;
      this.onDeclineQuest?.(qId);
      this.say(npcDict.questDeclinedReply, lang, 'curious', 6.8);
      this.currentActivity = 'respecting the traveler’s choice to wait on the quest';
      return true;
    }
    if (zone === 'ask') {
      return this.reopenDeclinedQuestOffer(lang);
    }
    return false;
  }

  public reopenDeclinedQuestOffer(lang: LanguageCode): boolean {
    const npcDict = LANGUAGES[lang]?.npc ?? i18n.lang.npc;
    if (!this.localPlayerHasCrystal) {
      const lines = npcDict.needSoulCrystal;
      this.say(lines[Math.floor(Math.random() * lines.length)], lang, 'concerned', 6.5);
      return false;
    }
    if (this.localActiveQuestId) {
      const msg =
        this.localActiveQuestId === 'herbs5'
          ? npcDict.questHerbsProgress.replace('{count}', String(this.questKills))
          : this.localActiveQuestId === 'slime10'
            ? npcDict.quest2Progress.replace('{kills}', String(this.questKills))
            : npcDict.quest1Progress.replace('{kills}', String(this.questKills));
      this.say(msg, lang, 'curious', 6.0);
      return false;
    }
    if (this.localAllQuestsDone || !this.localNextQuestAll) {
      this.say(npcDict.allQuestsDone, lang, 'proud', 5.8);
      return false;
    }
    const q = this.localNextQuestAll;
    this.beginQuestOffer(q.id, 'local', this.lastCamPos, lang, true);
    return true;
  }

  public announceBookClaimed(lang: LanguageCode, completedQuest: LyraQuestId) {
    const npcDict = LANGUAGES[lang]?.npc ?? i18n.lang.npc;
    const msg =
      completedQuest === 'slime5'
        ? npcDict.quest1CompleteThanks
        : completedQuest === 'herbs5'
          ? npcDict.questHerbsCompleteThanks
          : npcDict.quest2CompleteThanks;
    this.say(msg, lang, 'happy', 6.5);
    this.questOfferCooldown = 10.0;
  }

  public async sendPlayerMessage(
    message: string,
    fallbackLang: LanguageCode,
    playerName: string,
    heldItemLabel: string,
    playerStats = '',
    hasSoulCrystal = true,
  ): Promise<{
    reply: string;
    emotion: NpcEmotion;
    detectedLanguage: string;
    questAction?: NpcChatQuestAction;
  }> {
    const trimmed = message.trim();
    if (!trimmed) {
      throw new Error('Empty message');
    }

    this.listeningTimer = 10.0;
    this.moveGoal = null;
    this.moveMode = 'idle';
    this.pauseTimer = Math.max(this.pauseTimer, 6.0);

    this.aiAbort?.abort();
    const controller = new AbortController();
    this.aiAbort = controller;
    this.aiBusy = true;

    const strings = LANGUAGES[fallbackLang] ?? i18n.lang;
    this.say(strings.npc.thinkingLabel, fallbackLang, 'curious', 10.0);

    try {
      const res = await fetch('/api/npc/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          fallbackLang,
          playerName,
          heldItem: heldItemLabel,
          npcActivity: this.currentActivity,
          playerStats,
          hasSoulCrystal,
          questStage: this.questStage,
          questKills: this.questKills,
          questTarget: this.questTarget,
          completedQuests: this.localCompletedQuestsList,
          declinedQuests: this.localDeclinedQuestsList,
          activeQuestId: this.localActiveQuestId,
          availableQuestId: this.localNextQuestAll?.id ?? null,
          allQuestsDone: this.localAllQuestsDone,
          offeringQuestId: this.offeringQuestId,
          loreAppend: this.loreDatabaseAppend || undefined,
          history: this.conversationHistory.slice(-6),
        }),
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as {
        reply?: string;
        emotion?: NpcEmotion;
        detectedLanguage?: string;
        questAction?: NpcChatQuestAction;
        error?: string;
      };

      if (!res.ok || !payload.reply) {
        const errText = payload.error || `HTTP ${res.status}`;
        const displayErr = `${strings.npc.npcErrorPrefix}: ${errText}`;
        this.say(displayErr, fallbackLang, 'concerned', 6.5);
        this.onReplyCallback?.(displayErr, 'concerned', true);
        throw new Error(errText);
      }

      const validEmotions: readonly NpcEmotion[] = [
        'happy',
        'curious',
        'surprised',
        'concerned',
        'proud',
        'admiring',
      ];
      const validEmotion: NpcEmotion =
        payload.emotion && validEmotions.includes(payload.emotion) ? payload.emotion : 'happy';

      const replyLang =
        payload.detectedLanguage && payload.detectedLanguage in LANGUAGES
          ? (payload.detectedLanguage as LanguageCode)
          : fallbackLang;

      this.conversationHistory.push(
        { speaker: 'player', text: trimmed },
        { speaker: 'npc', text: payload.reply },
      );
      if (this.conversationHistory.length > 10) {
        this.conversationHistory.splice(0, this.conversationHistory.length - 10);
      }

      // Handle quest decision or player-initiated quest request triggered from chat/voice!
      const action: NpcChatQuestAction = payload.questAction ?? 'none';
      if (action === 'accept' && this.offeringQuestId) {
        const qId = this.offeringQuestId;
        this.offeringQuestId = null;
        this.offerTargetId = null;
        this.questOfferWaitTimer = 0;
        this.questUiHover = null;
        this.questUiDirty = true;
        this.questOfferCooldown = 10.0;
        this.onAcceptQuest?.(qId);
        this.onRequestStartQuest?.(qId);
      } else if (action === 'decline' && this.offeringQuestId) {
        const qId = this.offeringQuestId;
        this.offeringQuestId = null;
        this.offerTargetId = null;
        this.questOfferWaitTimer = 0;
        this.questUiHover = null;
        this.questUiDirty = true;
        this.questOfferCooldown = 6.0;
        this.onDeclineQuest?.(qId);
      } else if (
        action === 'reopen_offer' &&
        this.localPlayerHasCrystal &&
        !this.localAllQuestsDone &&
        !this.localActiveQuestId &&
        this.localNextQuestAll
      ) {
        this.beginQuestOffer(
          this.localNextQuestAll.id,
          'local',
          this.lastCamPos,
          replyLang,
          false,
        );
      }

      this.say(payload.reply, replyLang, validEmotion, 7.5);
      this.onReplyCallback?.(payload.reply, validEmotion, false);

      return {
        reply: payload.reply,
        emotion: validEmotion,
        detectedLanguage: payload.detectedLanguage ?? fallbackLang,
        questAction: action,
      };
    } finally {
      if (this.aiAbort === controller) {
        this.aiBusy = false;
      }
    }
  }

  private snapInitialPose() {
    this.updatePoseAndExpression(0.016, 0);
  }

  private clampToTerritory(tx: number, tz: number): THREE.Vector3 {
    let x = tx;
    let z = tz;
    // Do not cross far into Room 6 Trial Arena or far into Room 4
    x = Math.max(36.2, Math.min(ROOM5_CENTER.x + 12.8, x));
    z = Math.max(31.2, Math.min(ROOM5_CENTER.z + 12.8, z));
    return new THREE.Vector3(x, 0, z);
  }

  private chooseNextWaypoint(props: GrabbableProp[], playerLang: LanguageCode) {
    // 25% chance to inspect a nearby vase near Room 5 / Corridor 4->5 / Corridor 5->6
    const nearbyVases = props.filter(
      (p) =>
        p.kind === 'vase' &&
        !p.isHeld &&
        p.mesh.position.x >= 36 &&
        p.mesh.position.z >= 30 &&
        p.mesh.position.z <= 77,
    );

    const roll = Math.random();
    if (nearbyVases.length > 0 && roll < 0.22) {
      const vase = nearbyVases[Math.floor(Math.random() * nearbyVases.length)];
      _tmpDir.copy(ROOM5_CENTER).sub(vase.mesh.position);
      _tmpDir.y = 0;
      if (_tmpDir.lengthSq() < 0.01) _tmpDir.set(1, 0, 0);
      _tmpDir.normalize();
      const stand = this.clampToTerritory(
        vase.mesh.position.x + _tmpDir.x * 1.15,
        vase.mesh.position.z + _tmpDir.z * 1.15,
      );
      this.activeWaypoint = {
        kind: 'vase',
        pos: stand,
        lookTarget: new THREE.Vector3(vase.mesh.position.x, 0.75, vase.mesh.position.z),
      };
      this.moveGoal = stand;
      this.moveMode = 'walk';
      this.currentActivity = 'inspecting an ancient clay vase near the corridor';
      return;
    }

    if (roll < 0.36) {
      // Wander softly around Room 5
      const ang = Math.random() * Math.PI * 2;
      const rad = 2.0 + Math.random() * 8.2;
      const target = this.clampToTerritory(
        ROOM5_CENTER.x + Math.cos(ang) * rad,
        ROOM5_CENTER.z + Math.sin(ang) * rad,
      );
      this.activeWaypoint = {
        kind: 'wander',
        pos: target,
        lookTarget: new THREE.Vector3(ROOM5_CENTER.x, 1.4, ROOM5_CENTER.z),
      };
      this.moveGoal = target;
      this.moveMode = 'walk';
      this.currentActivity = 'strolling through the Forge of the First Core';
      return;
    }

    const wp = this.room5Waypoints[Math.floor(Math.random() * this.room5Waypoints.length)];
    this.activeWaypoint = wp;
    this.moveGoal = wp.pos.clone();
    // Calm natural stroll through the Forge
    this.moveMode = 'walk';
    this.currentActivity =
      wp.kind === 'weapon'
        ? 'examining one of the forged weapons on its pedestal'
        : wp.kind === 'crystal'
          ? 'observing the violet crystals in the corner of the Forge'
          : wp.kind === 'core'
            ? 'standing on the central First Core ritual platform'
            : wp.kind === 'corridor56'
              ? 'watching the passage toward the Slime Trial Hall'
              : 'checking the western corridor toward the Mirror Hall';
    void playerLang;
  }

  public update(input: NpcUpdateInput) {
    const {
      elapsed,
      dt,
      dungeon,
      playerPos,
      playerLang,
      playerHasSoulCrystal,
      playerCompletedQuests = [],
      playerDeclinedQuests = [],
      playerActiveQuestId = null,
      nextAvailableQuest = null,
      allQuestsDone = false,
      cameraPos,
      playerActiveInDungeon,
      remotePeers,
      props,
    } = input;

    this.localCompletedQuestsList = playerCompletedQuests;
    this.localDeclinedQuestsList = playerDeclinedQuests;
    this.localActiveQuestId = playerActiveQuestId;
    this.localNextQuestAll = nextAvailableQuest;
    this.localAllQuestsDone = allQuestsDone;
    this.localPlayerHasCrystal = playerHasSoulCrystal;
    this.localPlayerLang = playerLang;
    if (cameraPos) {
      this.lastCamPos.copy(cameraPos);
    } else {
      this.lastCamPos.set(playerPos.x, playerPos.y + 1.65, playerPos.z);
    }

    // If active quest started or all quests finished or offering book, close Yes/No prompt
    if (
      this.offeringQuestId &&
      (allQuestsDone ||
        playerActiveQuestId !== null ||
        !nextAvailableQuest ||
        nextAvailableQuest.id !== this.offeringQuestId ||
        this.isOfferingBook())
    ) {
      this.offeringQuestId = null;
      this.offerTargetId = null;
      this.questOfferWaitTimer = 0;
      this.questUiHover = null;
      this.questUiDirty = true;
    }

    // Strict 10-second offer wait countdown: if not accepted within 10s, hide marks & walk away!
    if (this.offeringQuestId !== null) {
      this.questOfferWaitTimer = Math.max(0, this.questOfferWaitTimer - dt);
      if (this.questOfferWaitTimer <= 0) {
        this.offeringQuestId = null;
        this.offerTargetId = null;
        this.questUiHover = null;
        this.questUiDirty = true;
        this.questOfferCooldown = 40.0;
        this.moveGoal = null;
        this.pauseTimer = 0;
        this.chooseNextWaypoint(props, playerLang);
      }
    }

    this.globalApproachCooldown = Math.max(0, this.globalApproachCooldown - dt);
    this.trialWarningCooldown = Math.max(0, this.trialWarningCooldown - dt);
    this.mirrorFarewellCooldown = Math.max(0, this.mirrorFarewellCooldown - dt);
    this.soundCooldown = Math.max(0, this.soundCooldown - dt);
    this.praiseCooldown = Math.max(0, this.praiseCooldown - dt);
    this.inspectSpeakCooldown = Math.max(0, this.inspectSpeakCooldown - dt);
    this.listeningTimer = Math.max(0, this.listeningTimer - dt);
    this.emotionHoldTimer = Math.max(0, this.emotionHoldTimer - dt);
    this.questOfferCooldown = Math.max(0, this.questOfferCooldown - dt);
    this.surroundAdviceCooldown = Math.max(0, this.surroundAdviceCooldown - dt);
    if (this.emotionHoldTimer <= 0 && !this.aiBusy) {
      this.emotion = 'neutral';
    }

    if (this.bubbleTimer > 0) {
      this.bubbleTimer = Math.max(0, this.bubbleTimer - dt);
    }

    // Collect all live players visible in Room 5 / nearby corridors, each carrying their own language & quest tags
    const visiblePlayers: {
      id: string;
      pos: THREE.Vector3;
      lang: LanguageCode;
      dist: number;
      hasSoulCrystal: boolean;
      completedQuests: string[];
      declinedQuests: string[];
      activeQuestId: string | null;
    }[] = [];
    if (playerActiveInDungeon) {
      const d = this.getDistanceTo(playerPos);
      this.localPlayerDist = d;
      if (d < 22 && this.isInNpcTerritory(playerPos)) {
        visiblePlayers.push({
          id: 'local',
          pos: playerPos,
          lang: playerLang,
          dist: d,
          hasSoulCrystal: playerHasSoulCrystal,
          completedQuests: playerCompletedQuests,
          declinedQuests: playerDeclinedQuests,
          activeQuestId: playerActiveQuestId,
        });
      }
    } else {
      this.localPlayerDist = 999;
    }
    for (const peer of remotePeers) {
      const d = this.getDistanceTo(peer.pos);
      if (d < 22 && this.isInNpcTerritory(peer.pos)) {
        visiblePlayers.push({
          id: peer.id,
          pos: peer.pos,
          lang: peer.langCode,
          dist: d,
          hasSoulCrystal: peer.hasSoulCrystal !== false,
          completedQuests: peer.completedQuests ?? [],
          declinedQuests: peer.declinedQuests ?? [],
          activeQuestId: peer.activeQuestId ?? null,
        });
      }
    }
    visiblePlayers.sort((a, b) => a.dist - b.dist);
    const closestPlayer = visiblePlayers[0] ?? null;

    // Proximity Tag Scanner: read & remember each nearby player's completed/declined/active quest tags
    for (const p of visiblePlayers) {
      if (p.dist < 9.5) {
        this.scannedPlayerTags.set(p.id, {
          completed: p.completedQuests,
          declined: p.declinedQuests,
          activeId: p.activeQuestId,
          lastScanTime: elapsed,
        });
      }
    }

    // Update hall-entry & 8-meter proximity notice states for all visible players
    for (const p of visiblePlayers) {
      let ns = this.playerNoticeState.get(p.id);
      if (!ns) {
        ns = { inHall: false, inNear8m: false, nextApproachAt: 0, glanceUntil: 0 };
        this.playerNoticeState.set(p.id, ns);
      }

      // Player newly entered the Forge area (<= 20m)
      if (!ns.inHall && p.dist < 20) {
        ns.inHall = true;
        // Only 10% chance to rush over immediately (and strictly no more than once per 60 seconds!)
        if (this.globalApproachCooldown <= 0 && !this.aiBusy && this.listeningTimer <= 0 && Math.random() < 0.1) {
          this.globalApproachCooldown = 60.0;
          ns.nextApproachAt = elapsed + 60.0;
          ns.glanceUntil = elapsed + 4.5;
          this.lookAtGoal.set(p.pos.x, 1.56, p.pos.z);

          if (p.dist > 2.6) {
            _tmpDir.copy(this.pos).sub(p.pos).setY(0);
            if (_tmpDir.lengthSq() < 0.01) _tmpDir.set(0, 0, 1);
            _tmpDir.normalize();
            this.moveGoal = this.clampToTerritory(p.pos.x + _tmpDir.x * 2.3, p.pos.z + _tmpDir.z * 2.3);
            this.moveMode = 'run';
            this.pauseTimer = 0;
          }
          if (!p.hasSoulCrystal) {
            const lines = LANGUAGES[p.lang].npc.needSoulCrystal;
            this.say(lines[Math.floor(Math.random() * lines.length)], p.lang, 'concerned', 6.5);
            this.crystalWarningCooldown.set(p.id, elapsed);
          } else {
            const greetList = LANGUAGES[p.lang].npc.greetings;
            this.say(greetList[Math.floor(Math.random() * greetList.length)], p.lang, 'happy', 5.2);
          }
          this.seenPlayers.set(p.id, elapsed);
        } else {
          // 90% of the time: remain poised, inspect the forge, and wait 15–52s before possibly approaching
          ns.nextApproachAt = elapsed + 15.0 + Math.random() * 37.0;
        }
      } else if (ns.inHall && p.dist > 23) {
        ns.inHall = false;
        ns.inNear8m = false;
      }

      // Player enters Lyra's 8-meter attention circle
      if (p.dist <= 8.0 && !ns.inNear8m) {
        ns.inNear8m = true;
        ns.glanceUntil = elapsed + 4.5;
        this.lookAtGoal.set(p.pos.x, 1.56, p.pos.z);

        // 50% chance to calmly walk over and say something (if 60s approach cooldown allows), 50% just looks!
        const canMoveToTalk =
          this.globalApproachCooldown <= 0 &&
          !this.aiBusy &&
          this.listeningTimer <= 0 &&
          p.dist > 3.6 &&
          Math.random() < 0.5;
        if (canMoveToTalk) {
          this.globalApproachCooldown = 60.0;
          ns.nextApproachAt = elapsed + 60.0;
          _tmpDir.copy(this.pos).sub(p.pos).setY(0);
          if (_tmpDir.lengthSq() < 0.01) _tmpDir.set(0, 0, 1);
          _tmpDir.normalize();
          this.moveGoal = this.clampToTerritory(p.pos.x + _tmpDir.x * 2.2, p.pos.z + _tmpDir.z * 2.2);
          this.moveMode = 'walk';
          this.pauseTimer = 0;

          if (p.id === 'local' && !p.hasSoulCrystal) {
            const lines = LANGUAGES[p.lang].npc.needSoulCrystal;
            this.say(lines[Math.floor(Math.random() * lines.length)], p.lang, 'concerned', 6.8);
            this.crystalWarningCooldown.set(p.id, elapsed);
          } else if (
            p.id === 'local' &&
            p.hasSoulCrystal &&
            !allQuestsDone &&
            nextAvailableQuest !== null &&
            !playerActiveQuestId &&
            !playerDeclinedQuests.includes(nextAvailableQuest.id) &&
            this.questOfferCooldown <= 0
          ) {
            if (p.dist <= 4.5) {
              this.beginQuestOffer(nextAvailableQuest.id, p.id, p.pos, p.lang, true);
            } else if (elapsed - (this.seenPlayers.get(p.id) ?? -999) > 55) {
              // Walk over first; once within 4.5m she stops, faces the player, and opens the 10s offer!
              const greetList = LANGUAGES[p.lang].npc.greetings;
              this.say(greetList[Math.floor(Math.random() * greetList.length)], p.lang, 'happy', 4.5);
              this.seenPlayers.set(p.id, elapsed);
            }
          } else if (elapsed - (this.seenPlayers.get(p.id) ?? -999) > 55) {
            const greetList = LANGUAGES[p.lang].npc.greetings;
            this.say(greetList[Math.floor(Math.random() * greetList.length)], p.lang, 'happy', 5.2);
            this.seenPlayers.set(p.id, elapsed);
          }
        }
      } else if (ns.inNear8m && p.dist > 9.4) {
        ns.inNear8m = false;
      }
    }

    // 1. Sight, Missing Soul Crystal Check, Tag-Aware Mini-Quests & Tactical Advice
    if (closestPlayer) {
      const nowMs = elapsed;
      const lastSeen = this.seenPlayers.get(closestPlayer.id) ?? -999;
      const closestNotice = this.playerNoticeState.get(closestPlayer.id);

      // Missing Soul Crystal check: reacts within 8m without frantic chasing across the hall
      const lastCrystalWarn = this.crystalWarningCooldown.get(closestPlayer.id) ?? -999;
      if (
        !closestPlayer.hasSoulCrystal &&
        nowMs - lastCrystalWarn > 28 &&
        closestPlayer.dist < 8.0 &&
        !this.aiBusy &&
        this.listeningTimer <= 0
      ) {
        this.crystalWarningCooldown.set(closestPlayer.id, nowMs);
        const lines = LANGUAGES[closestPlayer.lang].npc.needSoulCrystal;
        this.say(lines[Math.floor(Math.random() * lines.length)], closestPlayer.lang, 'concerned', 7.0);
        this.lookAtGoal.set(closestPlayer.pos.x, 1.56, closestPlayer.pos.z);
        this.currentActivity = 'guiding a traveler back to the Language Archive for their Soul Crystal';

        if (closestPlayer.dist > 2.8 && this.globalApproachCooldown <= 0) {
          this.globalApproachCooldown = 60.0;
          _tmpDir.copy(this.pos).sub(closestPlayer.pos).setY(0);
          if (_tmpDir.lengthSq() < 0.01) _tmpDir.set(0, 0, 1);
          _tmpDir.normalize();
          this.moveGoal = this.clampToTerritory(
            closestPlayer.pos.x + _tmpDir.x * 2.1,
            closestPlayer.pos.z + _tmpDir.z * 2.1,
          );
          this.moveMode = 'walk';
          this.pauseTimer = 0;
        }
      } else if (
        closestPlayer.id === 'local' &&
        closestPlayer.hasSoulCrystal &&
        this.isOfferingBook() &&
        closestPlayer.dist < 8.0 &&
        !this.aiBusy &&
        this.listeningTimer <= 0
      ) {
        // Player came close (<8m) to claim their completed-quest reward!
        this.lookAtGoal.set(closestPlayer.pos.x, 1.56, closestPlayer.pos.z);
        this.currentActivity =
          this.questStage === 'herbs5_ready_handin'
            ? 'extending a 15-slot leather satchel bag to reward the adventurer'
            : 'extending an ancient skill book to reward the adventurer';
        if (this.questOfferCooldown <= 0) {
          this.questOfferCooldown = 9.0;
          const npcDict = LANGUAGES[closestPlayer.lang].npc;
          const handoffLine =
            this.questStage === 'herbs5_ready_handin'
              ? npcDict.questHerbsReadyHandoff
              : this.questStage === 'slime10_ready_handin'
                ? npcDict.quest2ReadyHandoff
                : npcDict.quest1ReadyHandoff;
          this.say(handoffLine, closestPlayer.lang, 'proud', 7.2);
        }
        if (closestPlayer.dist > 2.2 && closestPlayer.dist < 6.0 && this.globalApproachCooldown <= 0) {
          this.globalApproachCooldown = 60.0;
          _tmpDir.copy(this.pos).sub(closestPlayer.pos).setY(0);
          if (_tmpDir.lengthSq() < 0.01) _tmpDir.set(0, 0, 1);
          _tmpDir.normalize();
          this.moveGoal = this.clampToTerritory(
            closestPlayer.pos.x + _tmpDir.x * 1.85,
            closestPlayer.pos.z + _tmpDir.z * 1.85,
          );
          this.moveMode = 'walk';
          this.pauseTimer = 0;
        } else if (closestPlayer.dist <= 2.5) {
          this.moveGoal = null;
          this.moveMode = 'idle';
          this.pauseTimer = 1.5;
        }
      } else if (
        closestPlayer.id === 'local' &&
        closestPlayer.hasSoulCrystal &&
        !allQuestsDone &&
        nextAvailableQuest !== null &&
        !playerActiveQuestId &&
        !playerDeclinedQuests.includes(nextAvailableQuest.id) &&
        closestPlayer.dist < 4.5 &&
        this.questOfferCooldown <= 0 &&
        !this.aiBusy &&
        this.listeningTimer <= 0
      ) {
        // Player walked right up to Lyra (<4.5m): stop, turn to face player, offer quest & wait 10s
        this.beginQuestOffer(
          nextAvailableQuest.id,
          closestPlayer.id,
          closestPlayer.pos,
          closestPlayer.lang,
          true,
        );
      } else if (
        closestNotice &&
        nowMs >= closestNotice.nextApproachAt &&
        closestPlayer.dist <= 13.5 &&
        this.globalApproachCooldown <= 0 &&
        !this.aiBusy &&
        this.listeningTimer <= 0
      ) {
        // Deferred ~1-minute check-in: calmly walk over to a visitor she hadn't approached yet
        this.globalApproachCooldown = 60.0;
        closestNotice.nextApproachAt = nowMs + 60.0;
        this.seenPlayers.set(closestPlayer.id, nowMs);
        this.lookAtGoal.set(closestPlayer.pos.x, 1.55, closestPlayer.pos.z);

        if (closestPlayer.dist > 2.6) {
          _tmpDir.copy(this.pos).sub(closestPlayer.pos).setY(0);
          if (_tmpDir.lengthSq() < 0.01) _tmpDir.set(0, 0, 1);
          _tmpDir.normalize();
          this.moveGoal = this.clampToTerritory(
            closestPlayer.pos.x + _tmpDir.x * 2.3,
            closestPlayer.pos.z + _tmpDir.z * 2.3,
          );
          this.moveMode = 'walk';
          this.pauseTimer = 0;
        }

        if (
          closestPlayer.id === 'local' &&
          closestPlayer.hasSoulCrystal &&
          !allQuestsDone &&
          nextAvailableQuest !== null &&
          !playerActiveQuestId &&
          !playerDeclinedQuests.includes(nextAvailableQuest.id) &&
          this.questOfferCooldown <= 0 &&
          closestPlayer.dist <= 4.5
        ) {
          this.beginQuestOffer(
            nextAvailableQuest.id,
            closestPlayer.id,
            closestPlayer.pos,
            closestPlayer.lang,
            true,
          );
        } else if (nowMs - lastSeen > 50) {
          const greetList = LANGUAGES[closestPlayer.lang].npc.greetings;
          this.say(greetList[Math.floor(Math.random() * greetList.length)], closestPlayer.lang, 'happy', 5.4);
        }
      }

      // Leaving north toward Room 6 Trial Hall -> verbal advice; only approaches if 60s cooldown is free (10% run)
      const headingNorthToTrial =
        closestPlayer.pos.z < 49.5 &&
        closestPlayer.pos.z > 27.5 &&
        closestPlayer.pos.x >= 57 &&
        closestPlayer.pos.x <= 78;

      if (headingNorthToTrial && this.trialWarningCooldown <= 0 && !this.aiBusy && this.listeningTimer <= 0) {
        this.trialWarningCooldown = 36.0;
        if (Math.random() < 0.75) {
          const npcDict = LANGUAGES[closestPlayer.lang].npc;
          const useSurroundTip = Math.random() < 0.55 || this.surroundAdviceCooldown <= 0;
          const warnList = useSurroundTip ? npcDict.surroundWarnings : npcDict.warnTrialHall;
          const warnLine = warnList[Math.floor(Math.random() * warnList.length)];
          if (useSurroundTip) this.surroundAdviceCooldown = 32.0;
          this.say(warnLine, closestPlayer.lang, 'concerned', 6.4);
          this.lookAtGoal.set(closestPlayer.pos.x, 1.55, closestPlayer.pos.z);
          this.currentActivity = 'giving combat advice about not getting surrounded by slimes';

          if (this.globalApproachCooldown <= 0 && Math.random() < 0.5) {
            this.globalApproachCooldown = 60.0;
            const intercept = this.clampToTerritory(
              closestPlayer.pos.x,
              Math.min(48.5, closestPlayer.pos.z + 2.3),
            );
            this.moveGoal = intercept;
            this.moveMode = Math.random() < 0.1 ? 'run' : 'walk';
            this.pauseTimer = 0;
          }
        }
      } else if (
        this.surroundAdviceCooldown <= 0 &&
        closestPlayer.dist < 8.0 &&
        !this.isOfferingBook() &&
        !this.aiBusy &&
        this.listeningTimer <= 0
      ) {
        this.surroundAdviceCooldown = 48.0;
        const tips = LANGUAGES[closestPlayer.lang].npc.surroundWarnings;
        this.say(tips[Math.floor(Math.random() * tips.length)], closestPlayer.lang, 'concerned', 6.2);
      }

      // Heading back west toward Room 4 Mirror Workshop -> occasional warm farewell
      const headingWestToMirrors =
        closestPlayer.pos.x < 47.8 &&
        closestPlayer.pos.x > 34.5 &&
        Math.abs(closestPlayer.pos.z - 62) < 4.5;
      if (headingWestToMirrors && this.mirrorFarewellCooldown <= 0 && !this.aiBusy && this.listeningTimer <= 0) {
        this.mirrorFarewellCooldown = 42.0;
        if (Math.random() < 0.45) {
          const fareList = LANGUAGES[closestPlayer.lang].npc.farewellMirrorHall;
          this.say(fareList[Math.floor(Math.random() * fareList.length)], closestPlayer.lang, 'happy', 4.6);
          this.lookAtGoal.set(closestPlayer.pos.x, 1.55, closestPlayer.pos.z);
        }
      }
    }

    // 2. Movement & Territory AI
    if (this.offeringQuestId !== null) {
      // Strictly stand still and face the player for the full 10-second quest offer window!
      this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, 0, Math.min(1, dt * 8));
      this.moveGoal = null;
      this.moveMode = 'idle';
      const offerTarget =
        (this.offerTargetId ? visiblePlayers.find((v) => v.id === this.offerTargetId) : undefined) ??
        closestPlayer;
      if (offerTarget) {
        this.lookAtGoal.set(offerTarget.pos.x, 1.56, offerTarget.pos.z);
        const faceYaw = Math.atan2(-(offerTarget.pos.x - this.pos.x), -(offerTarget.pos.z - this.pos.z));
        this.yaw = this.lerpAngle(this.yaw, faceYaw, Math.min(1, dt * 6.5));
      }
    } else if ((this.aiBusy || this.listeningTimer > 0) && closestPlayer && closestPlayer.dist < 14.0) {
      // Stop patrol, turn toward speaker, and listen attentively during the 10-second dialogue window
      this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, 0, Math.min(1, dt * 8));
      this.lookAtGoal.set(closestPlayer.pos.x, 1.56, closestPlayer.pos.z);
      const faceYaw = Math.atan2(-(closestPlayer.pos.x - this.pos.x), -(closestPlayer.pos.z - this.pos.z));
      this.yaw = this.lerpAngle(this.yaw, faceYaw, Math.min(1, dt * 6.5));
    } else if (this.isOfferingBook() && closestPlayer && closestPlayer.dist < 3.6) {
      // Hold position steadily while offering the physical reward book face-to-face
      this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, 0, Math.min(1, dt * 8));
      this.moveGoal = null;
      this.moveMode = 'idle';
      this.lookAtGoal.set(closestPlayer.pos.x, 1.56, closestPlayer.pos.z);
      const faceYaw = Math.atan2(-(closestPlayer.pos.x - this.pos.x), -(closestPlayer.pos.z - this.pos.z));
      this.yaw = this.lerpAngle(this.yaw, faceYaw, Math.min(1, dt * 6.5));
    } else if (this.moveGoal) {
      const dx = this.moveGoal.x - this.pos.x;
      const dz = this.moveGoal.z - this.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.45) {
        this.moveGoal = null;
        this.moveMode = 'idle';
        this.pauseTimer = 2.6 + Math.random() * 2.8;
        if (this.activeWaypoint) {
          this.lookAtGoal.copy(this.activeWaypoint.lookTarget);
          // Spontaneous inspection remark when arriving at weapon/crystal/vase
          if (this.inspectSpeakCooldown <= 0 && !this.aiBusy && closestPlayer && closestPlayer.dist < 15) {
            const targetLang = closestPlayer.lang;
            const npcDict = LANGUAGES[targetLang].npc;
            if (this.activeWaypoint.kind === 'weapon' && Math.random() < 0.55) {
              this.inspectSpeakCooldown = 14.0;
              this.say(
                npcDict.admireWeapons[Math.floor(Math.random() * npcDict.admireWeapons.length)],
                targetLang,
                'admiring',
                4.8,
              );
            } else if (
              (this.activeWaypoint.kind === 'crystal' || this.activeWaypoint.kind === 'core') &&
              Math.random() < 0.55
            ) {
              this.inspectSpeakCooldown = 15.0;
              this.say(
                npcDict.admireCrystals[Math.floor(Math.random() * npcDict.admireCrystals.length)],
                targetLang,
                'happy',
                4.8,
              );
            } else if (this.activeWaypoint.kind === 'vase' && Math.random() < 0.65) {
              this.inspectSpeakCooldown = 14.0;
              this.say(
                npcDict.admireVases[Math.floor(Math.random() * npcDict.admireVases.length)],
                targetLang,
                'curious',
                4.6,
              );
            }
          }
        }
      } else {
        const targetSpeed = this.moveMode === 'run' ? RUN_SPEED : WALK_SPEED;
        this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, targetSpeed, Math.min(1, dt * 6));
        const dirX = dx / dist;
        const dirZ = dz / dist;

        // Smooth obstacle avoidance around the 8 Forge weapon podiums & 4 corner crystal pedestals
        let steerX = dirX;
        let steerZ = dirZ;
        for (const obs of this.forgeObstacles) {
          const ox = this.pos.x - obs.x;
          const oz = this.pos.z - obs.z;
          const od = Math.hypot(ox, oz);
          const avoidR = obs.r + 0.65;
          if (od < avoidR && od > 0.001) {
            const push = ((avoidR - od) / avoidR) * 2.1;
            steerX += (ox / od) * push;
            steerZ += (oz / od) * push;
          }
        }
        const sLen = Math.hypot(steerX, steerZ) || 1;
        steerX /= sLen;
        steerZ /= sLen;

        const nextX = this.pos.x + steerX * this.currentSpeed * dt;
        const nextZ = this.pos.z + steerZ * this.currentSpeed * dt;
        const resolved = dungeon.resolvePlayerMovement(this.pos.x, this.pos.z, nextX, nextZ, 0.42);
        const clamped = this.clampToTerritory(resolved.x, resolved.z);
        const moved = Math.hypot(clamped.x - this.pos.x, clamped.z - this.pos.z);
        this.pos.x = clamped.x;
        this.pos.z = clamped.z;

        // Hard push outside Room 5 obstacle rings just in case
        for (const obs of this.forgeObstacles) {
          const ox = this.pos.x - obs.x;
          const oz = this.pos.z - obs.z;
          const od = Math.hypot(ox, oz);
          if (od < obs.r && od > 0.001) {
            this.pos.x = obs.x + (ox / od) * obs.r;
            this.pos.z = obs.z + (oz / od) * obs.r;
          }
        }

        if (moved < this.currentSpeed * dt * 0.15) {
          // Blocked by wall edge -> pick another fresh point smoothly
          this.moveGoal = null;
          this.pauseTimer = 0.6;
        } else {
          const moveYaw = Math.atan2(-steerX, -steerZ);
          this.yaw = this.lerpAngle(this.yaw, moveYaw, Math.min(1, dt * 7.5));
          const ns = closestPlayer ? this.playerNoticeState.get(closestPlayer.id) : undefined;
          if (closestPlayer && closestPlayer.dist <= 8.0 && ns && elapsed < ns.glanceUntil) {
            this.lookAtGoal.set(closestPlayer.pos.x, 1.56, closestPlayer.pos.z);
          } else {
            this.lookAtGoal.set(
              this.pos.x + steerX * 3.0,
              1.45,
              this.pos.z + steerZ * 3.0,
            );
          }
        }
      }
    } else {
      this.currentSpeed = THREE.MathUtils.lerp(this.currentSpeed, 0, Math.min(1, dt * 7));
      this.pauseTimer -= dt;

      // While idle near a player within 8m, look warmly toward the player
      if (closestPlayer && closestPlayer.dist <= 8.0) {
        this.lookAtGoal.set(closestPlayer.pos.x, 1.56, closestPlayer.pos.z);
        const faceYaw = Math.atan2(-(closestPlayer.pos.x - this.pos.x), -(closestPlayer.pos.z - this.pos.z));
        this.yaw = this.lerpAngle(this.yaw, faceYaw, Math.min(1, dt * 3.2));
      }

      if (this.pauseTimer <= 0) {
        this.chooseNextWaypoint(props, playerLang);
      }
    }

    const floorY = dungeon.getFloorHeightAt(this.pos.x, this.pos.z);
    this.pos.y = floorY;

    this.updatePoseAndExpression(dt, elapsed);
    this.updateQuestDecisionUi(dt, elapsed);
    this.updateSpeechBubble(dt);
  }

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  private updatePoseAndExpression(dt: number, elapsed: number) {
    const floorY = this.pos.y;
    const isMoving = this.currentSpeed > 0.15;
    this.idleGestureTime += dt;

    // Gentle vertical bob while strolling / running, soft breathing while standing
    const bob = isMoving
      ? Math.abs(Math.sin(elapsed * (this.moveMode === 'run' ? 11.5 : 6.2))) * 0.04
      : Math.sin(elapsed * 2.1) * 0.012;

    // Head look toward lookAtGoal (clamped so neck never snaps unrealistically)
    _tmpVecA.copy(this.lookAtGoal).sub(
      _tmpVecB.set(this.pos.x, floorY + 1.54, this.pos.z),
    );
    const flatDist = Math.hypot(_tmpVecA.x, _tmpVecA.z) || 0.001;
    const desiredHeadYaw = Math.atan2(-_tmpVecA.x, -_tmpVecA.z);
    const desiredPitch = THREE.MathUtils.clamp(Math.atan2(_tmpVecA.y, flatDist), -0.35, 0.35);

    this.headLookYaw = this.lerpAngle(this.headLookYaw, desiredHeadYaw, Math.min(1, dt * 6));
    this.headLookPitch = THREE.MathUtils.lerp(this.headLookPitch, desiredPitch, Math.min(1, dt * 6));

    // Gentle head tilt for curious / admiring emotions
    const emotionRoll =
      this.emotion === 'curious'
        ? 0.13
        : this.emotion === 'admiring'
          ? -0.09
          : this.emotion === 'happy'
            ? Math.sin(elapsed * 2.4) * 0.04
            : 0;

    _headPos.set(this.pos.x, floorY + 1.54 + bob, this.pos.z);
    _euler.set(this.headLookPitch, this.headLookYaw, emotionRoll, 'YXZ');
    _headQuat.setFromEuler(_euler);

    // Expressive natural arm & hand IK targets (swing while walking/running, graceful gestures while inspecting/speaking)
    const bodyQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const stride = isMoving ? Math.sin(elapsed * (this.moveMode === 'run' ? 11.5 : 6.2)) : 0;
    const swingAmp = this.moveMode === 'run' ? 0.24 : 0.13;

    let lhLocalX = -0.24;
    let lhLocalY = 0.94;
    let lhLocalZ = isMoving ? -stride * swingAmp : -0.08;

    let rhLocalX = 0.24;
    let rhLocalY = 0.94;
    let rhLocalZ = isMoving ? stride * swingAmp : -0.08;

    if (this.isOfferingBook()) {
      this.offeredBookGroup.visible = true;
      const gemPulse = 1.15 + Math.sin(elapsed * 4.5) * 0.4;
      for (const gm of this.offeredBookGemMats) {
        gm.emissiveIntensity = gemPulse;
      }
      // Extend right hand forward presenting the ancient physical book cleanly to the adventurer!
      rhLocalX = 0.24;
      rhLocalY = 1.24 + Math.sin(elapsed * 2.4) * 0.024;
      rhLocalZ = -0.54;
      if (!isMoving) {
        lhLocalX = -0.22;
        lhLocalY = 0.98;
        lhLocalZ = -0.14;
      }
    } else {
      this.offeredBookGroup.visible = false;
      if (!isMoving) {
        if (this.emotion === 'concerned' || this.bubbleTimer > 0.2) {
          // Gentle expressive talking hand gesture
          rhLocalX = 0.26 + Math.sin(elapsed * 3.1) * 0.03;
          rhLocalY = 1.09 + Math.sin(elapsed * 2.4) * 0.035;
          rhLocalZ = -0.26;
          lhLocalX = -0.23;
          lhLocalY = 0.98 + Math.cos(elapsed * 2.0) * 0.02;
          lhLocalZ = -0.14;
        } else if (this.activeWaypoint?.kind === 'weapon' || this.activeWaypoint?.kind === 'crystal' || this.activeWaypoint?.kind === 'vase') {
          // Reaches softly toward inspected relic
          rhLocalX = 0.2;
          rhLocalY = 1.12 + Math.sin(elapsed * 1.9) * 0.025;
          rhLocalZ = -0.32;
        }
      }
    }

    _lhPos.set(lhLocalX, lhLocalY - 1.54, lhLocalZ).applyQuaternion(bodyQuat).add(_headPos);
    _rhPos.set(rhLocalX, rhLocalY - 1.54, rhLocalZ).applyQuaternion(bodyQuat).add(_headPos);
    _lhQuat.copy(bodyQuat);
    _rhQuat.copy(bodyQuat);

    this.rig.setHandCurl('left', isMoving ? 0.22 : 0.12);
    this.rig.setHandCurl('right', this.isOfferingBook() ? 0.22 : this.emotion === 'concerned' ? 0.28 : 0.14);

    this.rig.updateKinematics(
      _headPos,
      _headQuat,
      _lhPos,
      _lhQuat,
      _rhPos,
      _rhQuat,
      this.currentSpeed,
      floorY,
      dt,
    );

    // Skirt, back sash & long silver hair graceful sway
    const swaySpeed = this.moveMode === 'run' ? 11.5 : 6.0;
    const moveRatio = THREE.MathUtils.clamp(this.currentSpeed / RUN_SPEED, 0, 1);
    this.skirtGroup.rotation.x = THREE.MathUtils.lerp(
      this.skirtGroup.rotation.x,
      moveRatio * 0.14 + Math.sin(elapsed * swaySpeed) * moveRatio * 0.06,
      Math.min(1, dt * 8),
    );
    this.skirtGroup.rotation.z = Math.cos(elapsed * swaySpeed) * moveRatio * 0.04;
    this.sashBackGroup.rotation.x = moveRatio * 0.32 + Math.sin(elapsed * 2.2) * 0.04;
    this.hairBackGroup.rotation.x = moveRatio * 0.26 + Math.sin(elapsed * 2.0) * 0.03;

    // Emerald-green eye expressions + natural blinking
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1.0;
      this.blinkTimer = 3.2 + Math.random() * 2.4;
    } else {
      this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7.5);
    }

    this.applyEmotionToFace(dt);
  }

  private applyEmotionToFace(dt: number) {
    const s = Math.min(1, dt * 10);

    let eyeScaleY = 1.0;
    let upperLidY = 0.019;
    let lowerLidY = -0.022;
    let browY = 0.036;
    let browTilt = 0.0; // inner angle
    let pupilScale = 1.0;
    let sparkleScale = 1.0;
    let mouthScaleX = 1.45;
    let mouthScaleY = 0.34;
    let blushOpacity = 0.36;
    let irisEmissive = 0.72;

    switch (this.emotion) {
      case 'happy':
        eyeScaleY = 0.88;
        upperLidY = 0.014;
        lowerLidY = -0.011; // smiling ^_^ lift from lower cheeks
        browY = 0.04;
        browTilt = 0.08;
        sparkleScale = 1.35;
        mouthScaleX = 1.85;
        mouthScaleY = 0.56;
        blushOpacity = 0.58;
        irisEmissive = 0.95;
        break;
      case 'curious':
        eyeScaleY = 1.12;
        upperLidY = 0.022;
        lowerLidY = -0.024;
        browY = 0.042;
        browTilt = -0.14;
        sparkleScale = 1.25;
        mouthScaleX = 1.05;
        mouthScaleY = 0.52;
        irisEmissive = 0.88;
        break;
      case 'surprised':
        eyeScaleY = 1.24;
        upperLidY = 0.025;
        lowerLidY = -0.025;
        browY = 0.047;
        pupilScale = 0.78;
        sparkleScale = 1.4;
        mouthScaleX = 0.82;
        mouthScaleY = 0.92;
        irisEmissive = 1.05;
        break;
      case 'concerned':
        eyeScaleY = 0.95;
        upperLidY = 0.012;
        lowerLidY = -0.018;
        browY = 0.036;
        browTilt = 0.24; // raised inner brows = worried empathy
        mouthScaleX = 1.15;
        mouthScaleY = 0.28;
        blushOpacity = 0.24;
        irisEmissive = 0.65;
        break;
      case 'proud':
        eyeScaleY = 0.9;
        upperLidY = 0.015;
        lowerLidY = -0.014;
        browY = 0.039;
        browTilt = -0.08;
        mouthScaleX = 1.75;
        mouthScaleY = 0.48;
        blushOpacity = 0.48;
        irisEmissive = 0.92;
        break;
      case 'admiring':
        eyeScaleY = 1.14;
        upperLidY = 0.02;
        lowerLidY = -0.018;
        browY = 0.041;
        sparkleScale = 1.55;
        mouthScaleX = 1.55;
        mouthScaleY = 0.5;
        blushOpacity = 0.6;
        irisEmissive = 1.15;
        break;
      case 'neutral':
      default:
        break;
    }

    // Apply blink closure smoothly
    const blinkPull = this.blinkAmount * 0.022;
    upperLidY -= blinkPull;
    lowerLidY += blinkPull * 0.45;

    const applyEye = (eye: EyePartRefs, sideSign: -1 | 1) => {
      eye.group.scale.y = THREE.MathUtils.lerp(eye.group.scale.y, eyeScaleY, s);
      eye.upperLid.position.y = THREE.MathUtils.lerp(eye.upperLid.position.y, upperLidY, s);
      eye.lowerLid.position.y = THREE.MathUtils.lerp(eye.lowerLid.position.y, lowerLidY, s);
      eye.brow.position.y = THREE.MathUtils.lerp(eye.brow.position.y, browY, s);
      const targetBrowRotZ =
        this.emotion === 'curious' && sideSign === 1
          ? 0.16
          : browTilt * -sideSign;
      eye.brow.rotation.z = THREE.MathUtils.lerp(eye.brow.rotation.z, targetBrowRotZ, s);
      eye.pupil.scale.setScalar(THREE.MathUtils.lerp(eye.pupil.scale.x, pupilScale, s));
      eye.sparkle.scale.setScalar(THREE.MathUtils.lerp(eye.sparkle.scale.x, sparkleScale, s));
    };

    applyEye(this.eyeL, -1);
    applyEye(this.eyeR, 1);

    this.mouthMesh.scale.x = THREE.MathUtils.lerp(this.mouthMesh.scale.x, mouthScaleX, s);
    this.mouthMesh.scale.y = THREE.MathUtils.lerp(this.mouthMesh.scale.y, mouthScaleY, s);
    this.irisMat.emissiveIntensity = THREE.MathUtils.lerp(
      this.irisMat.emissiveIntensity,
      irisEmissive,
      s,
    );
    (this.blushL.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.lerp(
      (this.blushL.material as THREE.MeshBasicMaterial).opacity,
      blushOpacity,
      s,
    );
  }

  private updateQuestDecisionUi(dt: number, elapsed: number) {
    if (
      this.questUiDirty ||
      this.questUiLastLang !== this.localPlayerLang ||
      this.questUiLastHover !== this.questUiHover
    ) {
      this.redrawQuestDecisionUi();
    }

    // Dismiss offer automatically if player walked far away (>13m) without deciding
    if (this.offeringQuestId && this.localPlayerDist > 13.0) {
      this.offeringQuestId = null;
      this.offerTargetId = null;
      this.questOfferWaitTimer = 0;
      this.questUiHover = null;
      this.questUiDirty = true;
    }

    const headTopY = this.rig.headContainer.position.y + 0.38;
    const faceCamYaw = Math.atan2(this.lastCamPos.x - this.pos.x, this.lastCamPos.z - this.pos.z);
    const rightX = Math.cos(faceCamYaw);
    const rightZ = -Math.sin(faceCamYaw);

    const showDecision = Boolean(this.offeringQuestId && this.localPlayerDist < 13.0);
    const declinedAvailable =
      !showDecision &&
      !this.localAllQuestsDone &&
      this.localPlayerHasCrystal &&
      !this.localActiveQuestId &&
      !this.isOfferingBook() &&
      this.localNextQuestAll !== null &&
      this.localDeclinedQuestsList.includes(this.localNextQuestAll.id) &&
      this.localPlayerDist < 14.0;

    if (showDecision) {
      this.acceptBtnMesh.visible = true;
      this.declineBtnMesh.visible = true;
      this.askBadgeMesh.visible = false;

      const hoverBob = Math.sin(elapsed * 2.6) * 0.015;
      const spread = 0.255;
      this.acceptBtnMesh.position.set(
        this.pos.x - rightX * spread,
        headTopY + hoverBob,
        this.pos.z - rightZ * spread,
      );
      this.declineBtnMesh.position.set(
        this.pos.x + rightX * spread,
        headTopY - hoverBob * 0.5,
        this.pos.z + rightZ * spread,
      );
      this.acceptBtnMesh.lookAt(this.lastCamPos.x, this.acceptBtnMesh.position.y, this.lastCamPos.z);
      this.declineBtnMesh.lookAt(this.lastCamPos.x, this.declineBtnMesh.position.y, this.lastCamPos.z);

      const accScale = this.questUiHover === 'accept' ? 1.12 : 1.0;
      const decScale = this.questUiHover === 'decline' ? 1.12 : 1.0;
      this.acceptBtnMesh.scale.lerp(_tmpVecA.set(accScale, accScale, 1), Math.min(1, dt * 14));
      this.declineBtnMesh.scale.lerp(_tmpVecB.set(decScale, decScale, 1), Math.min(1, dt * 14));
    } else if (declinedAvailable) {
      this.acceptBtnMesh.visible = false;
      this.declineBtnMesh.visible = false;
      this.askBadgeMesh.visible = true;

      const pulseY = Math.sin(elapsed * 3.0) * 0.022;
      this.askBadgeMesh.position.set(this.pos.x, headTopY + 0.02 + pulseY, this.pos.z);
      this.askBadgeMesh.lookAt(this.lastCamPos.x, this.askBadgeMesh.position.y, this.lastCamPos.z);
      const askScale =
        this.questUiHover === 'ask' ? 1.14 : 1.0 + Math.sin(elapsed * 3.8) * 0.035;
      this.askBadgeMesh.scale.lerp(_tmpVecA.set(askScale, askScale, 1), Math.min(1, dt * 14));
    } else {
      this.acceptBtnMesh.visible = false;
      this.declineBtnMesh.visible = false;
      this.askBadgeMesh.visible = false;
    }
  }

  private updateSpeechBubble(dt: number) {
    if (this.bubbleDirty) {
      this.redrawSpeechBubble();
    }
    if (this.bubbleTimer > 0 && this.bubbleText) {
      this.bubbleSprite.visible = true;
      const fade =
        this.bubbleTimer < 0.7 ? this.bubbleTimer / 0.7 : Math.min(1, (this.bubbleDuration - this.bubbleTimer) * 4 + 0.35);
      this.bubbleMat.opacity = THREE.MathUtils.lerp(this.bubbleMat.opacity, fade, Math.min(1, dt * 12));
    } else {
      this.bubbleMat.opacity = THREE.MathUtils.lerp(this.bubbleMat.opacity, 0, Math.min(1, dt * 9));
      if (this.bubbleMat.opacity < 0.02) {
        this.bubbleSprite.visible = false;
      }
    }
    const questUiUp = this.acceptBtnMesh?.visible || this.askBadgeMesh?.visible;
    const bubbleOffsetY = questUiUp ? 0.78 : 0.56;
    this.bubbleSprite.position.set(
      this.pos.x,
      this.rig.headContainer.position.y + bubbleOffsetY,
      this.pos.z,
    );
  }

  public dispose() {
    this.aiAbort?.abort();
    this.bubbleTex?.dispose();
    this.acceptTex?.dispose();
    this.declineTex?.dispose();
    this.askTex?.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
  }
}
