import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import { bgm } from '../audio/backgroundMusic';
import { sfx } from '../audio/soundEffects';
import { BODY_SETS, BodySetId, BodySlot, HEAD_RACES, HeadRaceId } from '../avatar/AvatarCatalog';
import {
  MultiplayerRoomManager,
  SharedHomePortalPayload,
  SharedLootCardPayload,
  SharedUiPanelPayload,
} from '../avatar/MultiplayerManager';
import { AvatarCustomization, PlayerRigIK } from '../avatar/PlayerRigIK';
import { CoinFlightManager } from '../entities/CoinFlightManager';
import { LootCardInstance, LootCardManager } from '../entities/LootCardManager';
import { MoonGrassHealingSystem } from '../entities/MoonGrassHealingSystem';
import { MoonGrassManager } from '../entities/MoonGrassManager';
import { SlimeArenaManager } from '../entities/SlimeEnemy';
import { i18n, LanguageCode, LANGUAGES } from '../i18n/translations';
import {
  ForgeNpcAssistant,
  NpcRemotePeerInfo,
  NpcSoundEventKind,
} from '../entities/ForgeNpcAssistant';
import { GrabbableProp, PropsManager } from '../props/GrabbableProps';
import {
  createProceduralTextures,
  ProceduralTexturePack,
} from '../textures/proceduralTextures';
import { CityWorld } from '../world/CityWorld';
import { CustomizationConsolesManager } from '../world/CustomizationConsoles';
import {
  DungeonComplex,
  ROOM_CENTERS,
  rollSecretPortalRarity,
} from '../world/DungeonLayout';
import { Room4Mirrors } from '../world/Room4Mirrors';
import {
  ChestInteractionResult,
  SECRET_VAULT_DURATION_SEC,
  SecretVaultRoom,
} from '../world/SecretVaultRoom';
import { HistoryRoom } from '../world/HistoryRoom';
import {
  HOME_MAX_PORTALS_IN_RADIUS,
  HOME_PORTAL_LIMIT_RADIUS,
  PlayerHomeWorld,
} from '../world/PlayerHomeWorld';
import { PlayerVitalsHUD } from '../ui/PlayerVitalsHUD';
import { SoulCrystalSystem, VRHandPoseInput } from '../entities/SoulCrystalSystem';
import { GreenCoreCrystalSystem } from '../entities/GreenCoreCrystalSystem';
import {
  AchievementId,
  BodyHolsterSlotId,
  getAchievementDefinition,
  isWaistWeaponKind,
  ItemRarity,
  PickupForgeResult,
  PlayerRpgSystem,
  SecretRarity,
  SHIELD_BASH_IMPACT_KG,
  SkillKey,
  WEAPON_SPECS,
  WeaponKind,
} from '../inventory/PlayerRpgSystem';

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _up = new THREE.Vector3(0, 1, 0);
const _playerXZ = new THREE.Vector3();
const _handAnchor = new THREE.Vector3();
const _throwVel = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _toHand = new THREE.Vector3();
const _slimeCenter = new THREE.Vector3();
const _hitDir = new THREE.Vector3();
const _headPos = new THREE.Vector3();
const _headQuat = new THREE.Quaternion();
const _lhPos = new THREE.Vector3();
const _lhQuat = new THREE.Quaternion();
const _rhPos = new THREE.Vector3();
const _rhQuat = new THREE.Quaternion();
const _gasBgFrom = new THREE.Color(0x060d1f);
const _gasBgTo = new THREE.Color(0x072612);
const _gasFogFrom = new THREE.Color(0x09142c);
const _gasFogTo = new THREE.Color(0x14532d);
const _histBgFrom = new THREE.Color(0x050b1b);
const _histBgTo = new THREE.Color(0x010308);
const _histFogFrom = new THREE.Color(0x071024);
const _histFogTo = new THREE.Color(0x02040a);

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
const _mouseHoldPos = new THREE.Vector3();
const _syncPos = new THREE.Vector3();
const _syncQuat = new THREE.Quaternion();
const _mouseHoldQuat = new THREE.Quaternion();
const _cardMousePos = new THREE.Vector3();
const _cardMouseQuat = new THREE.Quaternion();
const _vecD = new THREE.Vector3();
const _swingEuler = new THREE.Euler();
const _swingQuat = new THREE.Quaternion();
const _xrInvQuat = new THREE.Quaternion();
const _xrOffsetPos = new THREE.Vector3();
const _zeroVec = new THREE.Vector3();
const _backSlotPos = new THREE.Vector3();
const _backSlotQuat = new THREE.Quaternion();
const _backHeadPos = new THREE.Vector3();
const _backHeadQuat = new THREE.Quaternion();
const _backEuler = new THREE.Euler();
const _bowAimX = new THREE.Vector3();
const _bowAimY = new THREE.Vector3();
const _bowAimZ = new THREE.Vector3();
const _bowAimUp = new THREE.Vector3();
const _bowBasisMat = new THREE.Matrix4();

// Quest 3 / WebXR gripSpace: -Z tilts ~36° upward along grip handle relative to straight aim/forearm, +Y along buttons, +X right.
// PlayerRigIK hand mesh: -Z fingers, +Y back-of-hand, -Y palm.
// Pitch down -36° around grip +X first, then roll ±90° around Z so fingers point straight forward when holding controllers naturally.
const _gripPitchFix = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.63);
const _gripToHandQuat: Record<'left' | 'right', THREE.Quaternion> = {
  left: _gripPitchFix
    .clone()
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)),
  right: _gripPitchFix
    .clone()
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2)),
};

interface SampledSourceHand {
  active: boolean;
  isHandTracking: boolean;
  hasRay: boolean;
  curl: number;
  fistCurl: number;
  nativeGrab: boolean;
  palmPos: THREE.Vector3;
  wristPos: THREE.Vector3;
  handQuat: THREE.Quaternion;
  rayPos: THREE.Vector3;
  rayQuat: THREE.Quaternion;
}

const _relHandPos = new THREE.Vector3();
const _relHandVel = new THREE.Vector3();

interface HeldHandState {
  prop: GrabbableProp | null;
  card: LootCardInstance | null;
  lastPos: THREE.Vector3;
  vel: THREE.Vector3;
  lastRelPos: THREE.Vector3;
  prevRelVel: THREE.Vector3;
  prevSpeed: number;
  agilityCooldown: number;
  strikeArmed: boolean;
  wasGrabbing: boolean;
}

interface VRFrameHandData {
  active: boolean;
  isHandTracking: boolean;
  hasRay: boolean;
  palmPos: THREE.Vector3;
  wristPos: THREE.Vector3;
  handQuat: THREE.Quaternion;
  rayPos: THREE.Vector3;
  rayQuat: THREE.Quaternion;
}

export class VRAetherGame extends xb.Script {
  private textures!: ProceduralTexturePack;
  private dungeon!: DungeonComplex;
  private city!: CityWorld;
  private secretVault!: SecretVaultRoom;
  private historyRoom!: HistoryRoom;
  private playerHome!: PlayerHomeWorld;
  private hemiLight!: THREE.HemisphereLight;
  private dirLight!: THREE.DirectionalLight;
  private propsManager!: PropsManager;
  private consoles!: CustomizationConsolesManager;
  private mirrors!: Room4Mirrors;
  private slimes!: SlimeArenaManager;
  private moonGrass!: MoonGrassManager;
  private moonGrassHealing!: MoonGrassHealingSystem;
  private coinFlight!: CoinFlightManager;
  private lootCards!: LootCardManager;
  private multiplayer!: MultiplayerRoomManager;
  private vitalsHud!: PlayerVitalsHUD;
  private soulCrystal!: SoulCrystalSystem;
  private greenCrystal!: GreenCoreCrystalSystem;
  private forgeNpc!: ForgeNpcAssistant;
  private rpg!: PlayerRpgSystem;

  // Player Identity, Vitals (HP & Aether) & Base Natural Regeneration
  private playerName = '';
  private playerHp = 120;
  private readonly playerMaxHp = 120;
  private readonly baseHpRegen = 2;
  private playerAether = 10;
  private playerMaxAether = 10;
  private readonly baseAetherRegen = 1;

  // Local Player IK Rig (15+ anatomical parts + 5-finger articulated hands)
  private localRig!: PlayerRigIK;
  private customization: AvatarCustomization = {
    headRace: 'aurelian',
    torsoSet: 'paladin',
    armsSet: 'paladin',
    legsSet: 'paladin',
  };

  // Spatial UI cards & Room 1 Overhead Welcome Plaque
  private room1Card!: THREE.Group;
  private room1WelcomeCanvas!: HTMLCanvasElement;
  private room1WelcomeCtx!: CanvasRenderingContext2D;
  private room1WelcomeTex!: THREE.CanvasTexture;
  private room1ControlsDrawn = '';

  private room7Card!: xb.UICard;
  private room7Title!: xb.UIText;
  private room7Btn!: xb.UIButton;

  private cityCard!: xb.UICard;
  private cityTitle!: xb.UIText;
  private cityBtn!: xb.UIButton;

  // World State
  private languageChosen = false;
  private inCity = false;
  private inSecretRoom = false;
  private inHistoryRoom = false;
  private inPlayerHome = false;
  private homeReturnRealm: 'dungeon' | 'city' = 'dungeon';
  private homeReturnPos = new THREE.Vector3(ROOM_CENTERS.room1.x, 0, ROOM_CENTERS.room1.z + 4.5);
  private homeReturnYaw = 0;
  private homePortalGestureHold = 0;
  private homePortalGestureCooldown = 0;
  private historySeatedIdx: number | null = null;
  private secretFreeProgress: LanguageCode[] = [];
  private portalCooldown = 0;
  private elapsed = 0;
  private browserActive = false;
  private inVR = false;
  private footstepDist = 0;
  private vrSwingCooldown = 0;
  private lastCarryOverloaded = false;
  private combatCooldownTimer = 0;
  private peaceRecoveryTimer = 0;
  private currentFloorY = 0;
  private playerPhysicsVel = new THREE.Vector3();
  private playerAirY = 0;
  private portalDwellTime = 0;
  private portalRandomizedThisVisit = false;
  private portalResetThisVisit = false;
  private initialSpawnPos = new THREE.Vector3(ROOM_CENTERS.room1.x, 0, ROOM_CENTERS.room1.z + 4.5);

  // Browser Mode FPS Camera / Locomotion State
  private browserPos = new THREE.Vector3(
    ROOM_CENTERS.room1.x,
    1.68,
    ROOM_CENTERS.room1.z + 4.5,
  );
  private browserYaw = 0; // Looking North (-Z) toward Room 2 corridor
  private browserPitch = -0.04;
  private keys = new Set<string>();
  private isRightDragging = false;
  private isLeftDragging = false;
  private pointerLockDisabled = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private browserGrabHeld: GrabbableProp | null = null;
  private browserGrabHands: 1 | 2 = 1;
  private browserGrabCard: LootCardInstance | null = null;
  private browserActivateCard: LootCardInstance | null = null;
  private browserPointerX = window.innerWidth * 0.5;
  private browserPointerY = window.innerHeight * 0.5;
  private browserCardDragLastX = 0;
  private browserCardDragLastY = 0;
  private browserCardDragLastMs = 0;
  private browserCardSwipeVx = 0;
  private browserCardSwipeVy = 0;
  private browserSwingTimer = 0;
  private browserPunchCooldown = 0;
  private browserGatherMouseHeld = false;
  private vrActivateCards: Record<'left' | 'right', LootCardInstance | null> = {
    left: null,
    right: null,
  };
  private vrTouchHoverByHand: Record<'left' | 'right', LootCardInstance | null> = {
    left: null,
    right: null,
  };
  private readonly _heartPos = new THREE.Vector3();

  // VR Reference Space Locomotion State
  private baseReferenceSpace: XRReferenceSpace | null = null;
  private vrAnchorPos = new THREE.Vector3(
    ROOM_CENTERS.room1.x,
    0,
    ROOM_CENTERS.room1.z + 4.5,
  );
  private vrYawOffset = 0;
  private lastVRHeadX = ROOM_CENTERS.room1.x;
  private lastVRHeadZ = ROOM_CENTERS.room1.z + 4.5;
  private hasLastVRHead = false;
  private vrHands: Record<'left' | 'right', HeldHandState> = {
    left: {
      prop: null,
      card: null,
      lastPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      lastRelPos: new THREE.Vector3(),
      prevRelVel: new THREE.Vector3(),
      prevSpeed: 0,
      agilityCooldown: 0,
      strikeArmed: true,
      wasGrabbing: false,
    },
    right: {
      prop: null,
      card: null,
      lastPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      lastRelPos: new THREE.Vector3(),
      prevRelVel: new THREE.Vector3(),
      prevSpeed: 0,
      agilityCooldown: 0,
      strikeArmed: true,
      wasGrabbing: false,
    },
  };
  private vrHandPoses: Record<'left' | 'right', VRHandPoseInput> = {
    left: { pos: new THREE.Vector3(), palmUp: false, palmDownFist: false, triggerPressed: false },
    right: { pos: new THREE.Vector3(), palmUp: false, palmDownFist: false, triggerPressed: false },
  };
  private vrPalmsUpFistPose: Record<'left' | 'right', boolean> = { left: false, right: false };
  private vrFrameHands: Record<'left' | 'right', VRFrameHandData> = {
    left: {
      active: false,
      isHandTracking: false,
      hasRay: false,
      palmPos: new THREE.Vector3(),
      wristPos: new THREE.Vector3(),
      handQuat: new THREE.Quaternion(),
      rayPos: new THREE.Vector3(),
      rayQuat: new THREE.Quaternion(),
    },
    right: {
      active: false,
      isHandTracking: false,
      hasRay: false,
      palmPos: new THREE.Vector3(),
      wristPos: new THREE.Vector3(),
      handQuat: new THREE.Quaternion(),
      rayPos: new THREE.Vector3(),
      rayQuat: new THREE.Quaternion(),
    },
  };
  private activeSelectSources = new Set<XRInputSource>();
  private activeSqueezeSources = new Set<XRInputSource>();
  private vrLaserRays!: Record<'left' | 'right', THREE.Line>;

  // Browser HUD DOM Elements
  private hudRoot = document.getElementById('browser-hud');
  private hudLocation = document.getElementById('hud-location');
  private hudGoldVal = document.getElementById('hud-gold-val');
  private hudSilverVal = document.getElementById('hud-silver-val');
  private hudLockpicksWrap = document.getElementById('hud-lockpicks-wrap');
  private hudLockpicksVal = document.getElementById('hud-lockpicks-val');
  private hudLang = document.getElementById('hud-lang');
  private hudPlayers = document.getElementById('hud-players');
  private hudPrompt = document.getElementById('hud-prompt');
  private hudControls = document.getElementById('hud-controls-text');
  private hudLockBtn = document.getElementById('hud-lock-pointer');
  private npcChatBar = document.getElementById('npc-chat-bar') as HTMLFormElement | null;
  private npcChatInput = document.getElementById('npc-chat-input') as HTMLInputElement | null;
  private npcMicBtn = document.getElementById('npc-mic-btn') as HTMLButtonElement | null;
  private npcSendBtn = document.getElementById('npc-send-btn') as HTMLButtonElement | null;
  private npcChatOpen = false;
  private npcListening = false;
  private speechRecognition: SpeechRecognition | null = null;
  private promptFlashMsg = '';
  private promptFlashTimer = 0;

  // Equipped Weapon Visuals, Skill XP & Bow / Orb Combat State
  private equippedVisuals: Record<
    'leftHand' | 'rightHand',
    {
      kind: WeaponKind | null;
      mesh: THREE.Group | null;
      lastWorldPos: THREE.Vector3;
      speed: number;
      hitCooldown: number;
    }
  > = {
    leftHand: { kind: null, mesh: null, lastWorldPos: new THREE.Vector3(), speed: 0, hitCooldown: 0 },
    rightHand: { kind: null, mesh: null, lastWorldPos: new THREE.Vector3(), speed: 0, hitCooldown: 0 },
  };
  private backVisuals: Record<
    'leftBack' | 'rightBack',
    {
      kind: WeaponKind | null;
      mesh: THREE.Group | null;
    }
  > = {
    leftBack: { kind: null, mesh: null },
    rightBack: { kind: null, mesh: null },
  };
  private waistVisuals: Record<
    'leftWaist' | 'rightWaist',
    {
      kind: WeaponKind | null;
      count: number;
      mesh: THREE.Group | null;
    }
  > = {
    leftWaist: { kind: null, count: 0, mesh: null },
    rightWaist: { kind: null, count: 0, mesh: null },
  };
  private vrBowDraw: {
    active: boolean;
    bowSide: 'left' | 'right';
    drawSide: 'left' | 'right';
    pullDist: number;
    nockedArrow: THREE.Group | null;
  } = {
    active: false,
    bowSide: 'left',
    drawSide: 'right',
    pullDist: 0,
    nockedArrow: null,
  };
  private vrOrbPrimed: Record<'left' | 'right', boolean> = { left: false, right: false };
  private coopPullPropId: string | null = null;
  private coopPullTimer = 0;
  private coopBarbellJoinedId: string | null = null;
  private activeSkillCooldown = 0;
  private masterySurgeTimer = 0;
  private _cardBurstPos = new THREE.Vector3();
  private _sharedPoseScratch = {
    id: '',
    px: 0,
    py: 0,
    pz: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    barbellEnd: null as 'neg' | 'pos' | null,
    handX: 0,
    handY: 0,
    handZ: 0,
    heldHands: 1 as 1 | 2,
  };
  private _panelRaycaster = new THREE.Raycaster();
  private _ndc = new THREE.Vector2();
  private _bowAimDir = new THREE.Vector3();
  private _bowOrigin = new THREE.Vector3();
  private _panelEncodeCanvas: HTMLCanvasElement | null = null;
  private _panelEncodeCache = new Map<
    string,
    { rev: number; url: string; lastEncodeMs: number; lastSentMs: number }
  >();

  // Listeners for cleanup
  private unsubI18n: (() => void) | null = null;
  private unsubRpg: (() => void) | null = null;
  private pmremRT: THREE.WebGLRenderTarget | null = null;

  // Pre-allocated frame scratch containers (zero per-frame GC)
  private handTargetsScratch: {
    left?: { pos: THREE.Vector3; quat: THREE.Quaternion };
    right?: { pos: THREE.Vector3; quat: THREE.Quaternion };
    mouse?: { pos: THREE.Vector3; quat: THREE.Quaternion };
  } = {};
  private handSlotLeft = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  private handSlotRight = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  private handSlotMouse = { pos: _mouseHoldPos, quat: _mouseHoldQuat };
  private lootHandTargetsScratch: {
    left?: { pos: THREE.Vector3; quat: THREE.Quaternion };
    right?: { pos: THREE.Vector3; quat: THREE.Quaternion };
    mouse?: { pos: THREE.Vector3; quat: THREE.Quaternion };
  } = {};
  private lootCardMouseTarget = { pos: _cardMousePos, quat: _cardMouseQuat };
  private vrConsoleHandsScratch = { left: new THREE.Vector3(), right: new THREE.Vector3() };
  private sampledVrHands: Record<'left' | 'right', SampledSourceHand> = {
    left: {
      active: false,
      isHandTracking: false,
      hasRay: false,
      curl: 0,
      fistCurl: 0,
      nativeGrab: false,
      palmPos: new THREE.Vector3(),
      wristPos: new THREE.Vector3(),
      handQuat: new THREE.Quaternion(),
      rayPos: new THREE.Vector3(),
      rayQuat: new THREE.Quaternion(),
    },
    right: {
      active: false,
      isHandTracking: false,
      hasRay: false,
      curl: 0,
      fistCurl: 0,
      nativeGrab: false,
      palmPos: new THREE.Vector3(),
      wristPos: new THREE.Vector3(),
      handQuat: new THREE.Quaternion(),
      rayPos: new THREE.Vector3(),
      rayQuat: new THREE.Quaternion(),
    },
  };
  private hudCache: {
    location: string;
    gold: number;
    silver: number;
    lockpicks: number;
    lockpicksVisible: boolean | null;
    lang: string;
    players: string;
    prompt: string;
    promptVisible: boolean | null;
  } = {
    location: '',
    gold: -1,
    silver: -1,
    lockpicks: -1,
    lockpicksVisible: null,
    lang: '',
    players: '',
    prompt: '',
    promptVisible: null,
  };

  public init() {
    const renderer = xb.core.renderer;
    this.textures = createProceduralTextures(
      renderer instanceof THREE.WebGLRenderer ? renderer : undefined,
    );

    // Bright VR & Desktop Lighting + Studio PMREM Reflections
    if (renderer instanceof THREE.WebGLRenderer) {
      if (!renderer.xr.isPresenting) {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      }
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.pmremRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      xb.core.scene.environment = this.pmremRT.texture;
      pmrem.dispose();
    }

    xb.core.scene.background = new THREE.Color(0x070d1e);
    xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);

    const hemi = new THREE.HemisphereLight(0xcce4ff, 0x26324d, 1.35);
    this.hemiLight = hemi;
    this.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xfff4e0, 1.15);
    dirLight.position.set(28, 60, 22);
    this.dirLight = dirLight;
    this.add(dirLight);

    // 1. 7-Hall Starting Complex
    this.dungeon = new DungeonComplex(this.textures);
    this.add(this.dungeon.group);

    this.initialSpawnPos.copy(this.dungeon.getRandomSpawnPosition());
    this.currentFloorY = this.initialSpawnPos.y;
    this.browserPos.set(this.initialSpawnPos.x, 1.68 + this.currentFloorY, this.initialSpawnPos.z);
    this.vrAnchorPos.set(this.initialSpawnPos.x, this.currentFloorY, this.initialSpawnPos.z);
    this.lastVRHeadX = this.initialSpawnPos.x;
    this.lastVRHeadZ = this.initialSpawnPos.z;

    // 2. Eliar City (Floating Island), Secret Vault Room (15x15m) & Game History Room
    this.city = new CityWorld(this.textures);
    this.add(this.city.group);

    this.secretVault = new SecretVaultRoom(this.textures);
    this.add(this.secretVault.group);

    this.historyRoom = new HistoryRoom(this.textures);
    this.add(this.historyRoom.group);

    this.playerHome = new PlayerHomeWorld(this.textures);
    this.add(this.playerHome.group);
    this.add(this.playerHome.worldPortalGroup);
    this.add(this.playerHome.returnAnchorGroup);

    // 2b. RPG Inventory, Equipment (Clothing/Armor + 5 Rings + Belt) & Weapon Skills Store
    this.rpg = new PlayerRpgSystem();
    this.rpg.syncCustomization(this.customization);
    this.playerHome.setRpgSystem(this.rpg);
    this.playerHome.onSkillPanelAction = (action, targetId) => {
      if (action === 'skillSelected') {
        const name =
          targetId === 'aether_gather'
            ? i18n.lang.rpg.aetherGatherName
            : targetId === 'mob_summon'
              ? i18n.lang.rpg.summonMobName
              : (this.rpg.skills[targetId as SkillKey]?.getName() ?? targetId);
        this.showFlashPrompt(i18n.lang.home.activeSkillBoundFlash.replace('{name}', name), 2.8);
      } else if (action === 'mobBound') {
        const mName = targetId === 'slime' ? i18n.lang.codex.slimeName : targetId;
        this.showFlashPrompt(i18n.lang.home.summonMobBoundFlash.replace('{name}', mName), 2.8);
      } else if (action === 'mobNotReady') {
        const mName = targetId === 'slime' ? i18n.lang.codex.slimeName : targetId;
        this.showFlashPrompt(i18n.lang.home.mobNotReadyFlash.replace('{name}', mName), 3.0);
      }
      if (this.inVR) this.triggerVRHaptics(0.38, 55);
    };
    this.playerHome.onShelfAchievementAction = (action, achId) => {
      if (action === 'placed' && achId) {
        this.showFlashPrompt(
          i18n.lang.achievements.shelfPlacedFlash.replace(
            '{title}',
            getAchievementDefinition(achId).getTitle(),
          ),
          2.6,
        );
      } else if (action === 'cleared') {
        this.showFlashPrompt(i18n.lang.achievements.shelfClearedFlash, 2.2);
      }
      if (this.inVR) this.triggerVRHaptics(0.32, 45);
    };

    // 3. Props (Language cubes, Room 4 customization & portal, Room 5 8-podium Forge, vases, candlesticks)
    this.propsManager = new PropsManager(
      this.textures,
      this.dungeon,
      (code) => this.handleLanguageChanged(code),
      (slot, value) => this.handleCustomPartEquipped(slot, value),
      (kind, hand) => this.handleForgeWeaponPickup(kind, hand),
      () => {
        this.dungeon.activateRoom1HistoryBeam();
        sfx.playSecretBeamAppear();
        this.showFlashPrompt(i18n.lang.secret.historyBeamAppear, 4.2);
      },
    );
    this.propsManager.onDroppedWeaponRecall = (item, preferredBack) => {
      const side = preferredBack === 'leftBack' ? 'left' : 'right';
      const target = this.rpg.storeWeaponInBodySlot(item, side);
      if (target) {
        sfx.playChime(659.25);
        this.showFlashPrompt(
          i18n.lang.rpg.weaponRecalledFlash.replace('{weapon}', item.getName()),
          2.6,
        );
      }
    };
    this.propsManager.onPickupLootCapsule = (prop) => {
      const item = prop.lootCapsuleItem;
      if (!item) return;
      if (this.rpg.addLootToInventory(item)) {
        this.propsManager.consumeDroppedLootCapsule(prop);
        sfx.playGrab();
        this.showFlashPrompt(
          i18n.lang.loot.lootCollectedFlash.replace('{items}', item.getName()),
          2.2,
        );
        if (this.inVR) this.triggerVRHaptics(0.42, 60);
        this.updateHUD();
      } else {
        sfx.playUiError();
        this.showFlashPrompt(i18n.lang.loot.inventoryFullLootFlash, 2.5);
      }
    };
    this.propsManager.onPickupDroppedBook = (prop) => {
      const item = prop.rpgBookItem;
      if (!item) return;
      if (this.rpg.addLootToInventory(item)) {
        this.propsManager.consumeDroppedBook(prop);
        sfx.playGrab();
        this.showFlashPrompt(
          i18n.lang.loot.lootCollectedFlash.replace('{items}', item.getName()),
          2.2,
        );
        if (this.inVR) this.triggerVRHaptics(0.42, 60);
        this.updateHUD();
      } else {
        sfx.playUiError();
        this.showFlashPrompt(i18n.lang.loot.inventoryFullLootFlash, 2.5);
      }
    };
    this.propsManager.onArrowResolved = (hit, dist) => this.handleBowArrowResolved(hit, dist);
    this.add(this.propsManager.group);

    // 3b. 8 Circular Customization Consoles + Side Materialization Podiums in Room 4
    this.consoles = new CustomizationConsolesManager(
      this.textures,
      this.dungeon,
      this.propsManager,
      () => this.showFlashPrompt(i18n.lang.console.accessDeniedShort, 3.2),
    );
    this.add(this.consoles.group);

    // 4. Room 6 Slime Trial Arena (5 animated slimes with 4-stage crystal health bars) + Moon Grass + Flying Coins
    this.slimes = new SlimeArenaManager();
    this.add(this.slimes.group);

    this.moonGrass = new MoonGrassManager(this.dungeon);
    this.add(this.moonGrass.group);

    this.coinFlight = new CoinFlightManager();
    this.add(this.coinFlight.group);

    const maxAniso =
      renderer instanceof THREE.WebGLRenderer
        ? Math.min(8, renderer.capabilities.getMaxAnisotropy())
        : 4;
    this.moonGrassHealing = new MoonGrassHealingSystem();
    this.add(this.moonGrassHealing.group);

    this.lootCards = new LootCardManager(this.rpg, maxAniso);
    this.lootCards.onConsumeCard = (card) => this.consumeConsumableFromCard(card);
    this.lootCards.onDropCard = (card) => this.dropLootFromCard(card);
    this.add(this.lootCards.group);

    this.slimes.setOnSlimeDamaged(() => {
      const codexRes = this.rpg.recordMobInteraction('slime', 'hit');
      if (codexRes.newlyDiscovered) {
        this.showFlashPrompt(
          i18n.lang.codex.discoveredFlash.replace('{name}', i18n.lang.codex.slimeName),
          3.2,
        );
      }
    });

    this.slimes.setOnSlimeKilled((killPos, slimeLevel) => {
      this.rpg.addCoins(1, 12);
      this.coinFlight.spawnCoinBurst(killPos, 3, 3);
      const codexRes = this.rpg.recordMobKill('slime');
      const questRes = this.rpg.recordSlimeQuestKill();
      const { droppedCards, inventoryFull } = this.rpg.rollAndCollectSlimeLoot(
        slimeLevel,
        'strength',
      );
      if (droppedCards.length > 0) {
        xb.core.camera.getWorldPosition(_vecC);
        this.lootCards.spawnSlimeLootCards(killPos, _vecC, droppedCards);
        const summary = droppedCards
          .map((d) => `${d.getName()} ×${d.count}`)
          .join(', ');
        this.showFlashPrompt(
          i18n.lang.loot.lootCollectedFlash.replace('{items}', summary),
          2.6,
        );
      }
      if (questRes.justCompleted) {
        this.showFlashPrompt(
          questRes.stage === 'slime5_ready_handin'
            ? i18n.lang.npc.quest1ReadyHandoff
            : i18n.lang.npc.quest2ReadyHandoff,
          4.2,
        );
      } else if (codexRes.newlyFullyStudied) {
        this.showFlashPrompt(
          i18n.lang.codex.fullyStudiedFlash.replace('{name}', i18n.lang.codex.slimeName),
          3.8,
        );
      } else if (
        questRes.stage === 'slime5_active' ||
        questRes.stage === 'slime10_active'
      ) {
        const tpl =
          questRes.stage === 'slime5_active'
            ? i18n.lang.npc.quest1Progress
            : i18n.lang.npc.quest2Progress;
        this.showFlashPrompt(
          tpl
            .replace('{kills}', String(questRes.kills))
            .replace('{target}', String(questRes.target)),
          2.6,
        );
      }
      if (inventoryFull) {
        this.showFlashPrompt(i18n.lang.loot.inventoryFullLootFlash, 3.0);
      }
      if (codexRes.unlockedAchievements.length > 0) {
        this.handleUnlockedAchievements(codexRes.unlockedAchievements);
      }
      this.updateHUD();
    });

    // 5. Local 15-Part IK Player Rig + Room 4 Full-Height Real Mirrors
    this.localRig = new PlayerRigIK(this.customization, true);
    this.add(this.localRig.group);

    this.mirrors = new Room4Mirrors(
      this.textures,
      this.dungeon,
      () => this.localRig.setHeadTemporarilyVisible(true),
      (prev) => {
        this.localRig.setHeadTemporarilyVisible(prev);
      },
    );
    this.add(this.mirrors.group);

    // 6. 30-Player MMORPG Room Manager
    this.multiplayer = new MultiplayerRoomManager();
    this.add(this.multiplayer.group);

    // 6b. Living High-Elf Forge Companion (Lyra) in Room 5 & adjacent corridors
    this.forgeNpc = new ForgeNpcAssistant();
    this.forgeNpc.onAcceptQuest = (quest) => {
      this.rpg.acceptLyraQuest(quest);
      sfx.playChime(659.25);
      if (quest === 'herbs5' && this.rpg.lyraQuestStage === 'herbs5_ready_handin') {
        this.forgeNpc.syncQuestState(
          this.rpg.lyraQuestStage,
          this.rpg.slimeQuestKills,
          this.rpg.slimeQuestTarget,
        );
        this.forgeNpc.say(i18n.lang.npc.questHerbsReadyHandoff, i18n.code, 'proud', 7.2);
        this.showFlashPrompt(i18n.lang.npc.questHerbsReadyHandoff, 3.8);
      } else {
        this.showFlashPrompt(i18n.lang.npc.questAcceptedReply, 3.0);
      }
      this.updateHUD();
    };
    this.forgeNpc.onDeclineQuest = (questId) => {
      this.rpg.declineLyraQuest(questId);
      sfx.playGrab();
    };
    this.forgeNpc.onRequestStartQuest = (quest) => {
      this.rpg.acceptLyraQuest(quest);
    };
    this.add(this.forgeNpc.group);

    // 7. Spatial UI Cards (Room 1, Room 4, Room 7, City)
    this.buildSpatialCards();

    // 8. Smooth Head-Following Spatial Vitals HUD (Top-center: HP 120 left, Aether 100 right)
    this.vitalsHud = new PlayerVitalsHUD();
    this.vitalsHud.setVitals(this.playerHp, this.playerAether, this.playerMaxHp, this.playerMaxAether);
    this.vitalsHud.setVisible(false);
    this.add(this.vitalsHud.group);

    // 9. Golden Soul Crystal & 3-Window Floating RPG Interface
    this.soulCrystal = new SoulCrystalSystem({
      dungeon: this.dungeon,
      rpg: this.rpg,
      onClaimed: () => {
        this.syncConsoleAccess();
        this.showFlashPrompt(i18n.lang.stats.crystalClaimedHint, 4.5);
      },
    });
    this.soulCrystal.setPlayerName(this.playerName);
    this.soulCrystal.triPanel.onHandGripModeChanged = (slot, mode) => {
      const side: 'left' | 'right' = slot === 'leftHand' ? 'left' : 'right';
      if (mode === 'gripHold') {
        if (this.rpg.handSlots[slot] && (!this.inVR || !this.isVRHandGripping(side))) {
          this.dropEquippedWeaponToWorld(slot, _zeroVec);
        }
        this.showFlashPrompt(i18n.lang.rpg.handModeHoldHint, 2.8);
      } else {
        this.showFlashPrompt(i18n.lang.rpg.handModeMagnetHint, 2.2);
      }
    };
    this.soulCrystal.triPanel.onWeaponAssignedToHolster = (item, holsterSlot) => {
      const tpl =
        holsterSlot === 'leftWaist' || holsterSlot === 'rightWaist'
          ? i18n.lang.rpg.weaponHolsteredWaistFlash
          : i18n.lang.rpg.weaponHolsteredBackFlash;
      this.showFlashPrompt(tpl.replace('{weapon}', item.getName()), 2.2);
      this.triggerVRHaptics(0.4, 55);
    };
    this.soulCrystal.triPanel.onBagEquipped = (bagItem, bagIdx, replacedBag) => {
      this.triggerVRHaptics(0.55, 75);
      const msgTpl = replacedBag
        ? i18n.lang.rpg.bagReplacedFlash
        : i18n.lang.rpg.bagEquippedFlash;
      this.showFlashPrompt(
        msgTpl
          .replace('{bag}', bagItem.getName())
          .replace('{n}', String(bagIdx + 1)),
        3.2,
      );
      this.updateHUD();
    };
    this.soulCrystal.triPanel.onItemSelected = (item) => {
      if (!item) return;
      _vecD.set(1.62, 0.02, 0.46);
      this.soulCrystal.triPanel.group.updateMatrixWorld(true);
      this.soulCrystal.triPanel.group.localToWorld(_vecD);
      xb.core.camera.getWorldPosition(_vecC);
      this.lootCards.spawnInspectCard(item, _vecD, _vecC);
    };
    this.soulCrystal.triPanel.onPanelVisibilityChanged = (panelId, isPublic) => {
      this.triggerVRHaptics(0.35, 45);
      if (panelId === 'inv') {
        this.showFlashPrompt(
          isPublic ? i18n.lang.rpg.invPublicLootHint : i18n.lang.rpg.invPrivateLootHint,
          2.6,
        );
      } else {
        this.showFlashPrompt(
          isPublic ? i18n.lang.rpg.visibilityPublicHint : i18n.lang.rpg.visibilityPrivateHint,
          2.2,
        );
      }
    };
    this.add(this.soulCrystal.group);

    // 9b. Green Core Crystal (Room 5 First Core Forge chamber ritual & strictly left-hand summon)
    this.greenCrystal = new GreenCoreCrystalSystem({
      dungeon: this.dungeon,
      onRitualStarted: () => {
        this.triggerVRHaptics(0.55, 220);
      },
      onRitualCompleted: () => {
        this.triggerVRHaptics(0.75, 280);
        this.showFlashPrompt(i18n.lang.cores.ritualCompleteFlash, 4.2);
      },
      onClaimed: () => {
        this.playerMaxAether = 110;
        this.playerAether = Math.min(this.playerMaxAether, this.playerAether + 100);
        this.vitalsHud.setVitals(this.playerHp, this.playerAether, this.playerMaxHp, this.playerMaxAether);
        this.soulCrystal.setVitals(
          this.playerHp,
          this.playerMaxHp,
          this.baseHpRegen,
          this.playerAether,
          this.playerMaxAether,
          this.baseAetherRegen,
        );
        this.triggerVRHaptics(0.5, 140);
        this.showFlashPrompt(
          `${i18n.lang.cores.crystalClaimedHint} (+100 ${i18n.lang.stats.aetherLabel})`,
          4.8,
        );
      },
    });
    this.greenCrystal.corePanel.onVisibilityChanged = (isPublic) => {
      this.triggerVRHaptics(0.35, 45);
      this.showFlashPrompt(
        isPublic ? i18n.lang.rpg.visibilityPublicHint : i18n.lang.rpg.visibilityPrivateHint,
        2.2,
      );
    };
    this.greenCrystal.setPlayerName(this.playerName);
    this.greenCrystal.setRpgSystem(this.rpg);
    this.add(this.greenCrystal.group);
    this.syncConsoleAccess();

    this.unsubRpg = this.rpg.subscribe(() => this.syncEquippedHandVisuals());
    this.syncEquippedHandVisuals();

    // 10. Subtle VR controller pointer rays (shown only in immersive VR when hand is empty)
    const makeRay = () => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -3.8),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.xb = { pointerEvents: 'none' };
      this.add(line);
      return line;
    };
    this.vrLaserRays = { left: makeRay(), right: makeRay() };

    // Initial camera pose for desktop preview
    xb.core.camera.position.copy(this.browserPos);
    xb.core.camera.rotation.order = 'YXZ';
    xb.core.camera.rotation.set(this.browserPitch, this.browserYaw, 0);

    this.bindBrowserInputs();
    this.unsubI18n = i18n.subscribe(() => this.onLanguageUpdated());
    this.onLanguageUpdated();
  }

  public isBrowserModeActive(): boolean {
    return this.browserActive;
  }

  public setPlayerName(name: string) {
    this.playerName = name.trim();
    this.soulCrystal?.setPlayerName(this.playerName);
    this.greenCrystal?.setPlayerName(this.playerName);
  }

  public activateBrowserMode() {
    this.browserActive = true;
    this.inVR = false;
    if (xb.core.renderer instanceof THREE.WebGLRenderer && !xb.core.renderer.xr.isPresenting) {
      xb.core.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    }
    this.hudRoot?.classList.remove('hidden');
    xb.core.camera.position.copy(this.browserPos);
    xb.core.camera.rotation.order = 'YXZ';
    xb.core.camera.rotation.set(this.browserPitch, this.browserYaw, 0);
    this.vitalsHud.setVisible(true);
    this.vitalsHud.snapToCamera(xb.core.camera);
    bgm.unlock();
    bgm.setActive(true);
    this.updateHUD();
  }

  public override onXRSessionStarted(session: XRSession) {
    sfx.unlock();
    bgm.unlock();
    bgm.setActive(true);
    this.inVR = true;
    this.browserActive = false;
    this.hudRoot?.classList.add('hidden');
    document.getElementById('entry-screen')?.classList.add('hidden');

    if (xb.core.renderer instanceof THREE.WebGLRenderer) {
      this.baseReferenceSpace = xb.core.renderer.xr.getReferenceSpace();
    }
    const startPos = this.inPlayerHome
      ? this.playerHome.arrivalPos
      : this.inHistoryRoom
        ? this.historyRoom.arrivalPos
        : this.inSecretRoom
          ? this.secretVault.arrivalPos
          : this.inCity
            ? this.city.arrivalPos
            : this.initialSpawnPos;
    this.currentFloorY = startPos.y;
    this.vrAnchorPos.set(startPos.x, startPos.y, startPos.z);
    this.vrYawOffset = 0;
    this.lastVRHeadX = startPos.x;
    this.lastVRHeadZ = startPos.z;
    this.hasLastVRHead = false;
    this.applyVRReferenceSpaceOffset();
    this.vitalsHud.setVisible(true);
    this.vitalsHud.snapToCamera(xb.core.camera);

    this.activeSelectSources.clear();
    this.activeSqueezeSources.clear();

    const onSelectStart = (ev: XRInputSourceEvent) => {
      this.activeSelectSources.add(ev.inputSource);
    };
    const onSelectEnd = (ev: XRInputSourceEvent) => {
      this.activeSelectSources.delete(ev.inputSource);
    };
    const onSqueezeStart = (ev: XRInputSourceEvent) => {
      this.activeSqueezeSources.add(ev.inputSource);
    };
    const onSqueezeEnd = (ev: XRInputSourceEvent) => {
      this.activeSqueezeSources.delete(ev.inputSource);
    };
    const onSourcesChange = (ev: XRInputSourcesChangeEvent) => {
      for (const removed of ev.removed) {
        this.activeSelectSources.delete(removed);
        this.activeSqueezeSources.delete(removed);
      }
    };
    session.addEventListener('selectstart', onSelectStart);
    session.addEventListener('selectend', onSelectEnd);
    session.addEventListener('squeezestart', onSqueezeStart);
    session.addEventListener('squeezeend', onSqueezeEnd);
    session.addEventListener('inputsourceschange', onSourcesChange);

    session.addEventListener('end', () => {
      this.inVR = false;
      this.baseReferenceSpace = null;
      this.hasLastVRHead = false;
      this.vitalsHud.setVisible(false);
      this.vrLaserRays.left.visible = false;
      this.vrLaserRays.right.visible = false;
      this.vrFrameHands.left.active = false;
      this.vrFrameHands.right.active = false;
      this.activeSelectSources.clear();
      this.activeSqueezeSources.clear();
      this.releaseAllHeldVR();
    });
  }

  private buildSpatialCards() {
    // Room 1 Large Overhead Welcome Plaque before the first corridor (international English on entry)
    this.room1WelcomeCanvas = document.createElement('canvas');
    this.room1WelcomeCanvas.width = 1760;
    this.room1WelcomeCanvas.height = 820;
    this.room1WelcomeCtx = this.room1WelcomeCanvas.getContext('2d')!;
    this.room1WelcomeTex = new THREE.CanvasTexture(this.room1WelcomeCanvas);
    this.room1WelcomeTex.colorSpace = THREE.SRGBColorSpace;
    this.room1WelcomeTex.anisotropy = 4;

    this.room1Card = new THREE.Group();
    this.room1Card.name = 'Room1WelcomeSign';
    this.room1Card.xb = { pointerEvents: 'none' };

    const boardW = 4.4;
    const boardH = 2.05;
    const borderT = 0.095;
    const depth = 0.08;

    const backMat = new THREE.MeshStandardMaterial({
      color: 0x0b1224,
      roughness: 0.42,
      metalness: 0.55,
    });
    const backSlab = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + 0.04, boardH + 0.04, depth),
      backMat,
    );
    backSlab.xb = { pointerEvents: 'none' };
    this.room1Card.add(backSlab);

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xf4dc9c,
      map: this.textures.goldTex,
      roughness: 0.24,
      metalness: 0.88,
    });
    this.textures.bindMaterialTex(frameMat, 'goldTex', ['map']);

    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + borderT * 2, borderT, depth + 0.04),
      frameMat,
    );
    topBar.position.y = boardH * 0.5 + borderT * 0.5;
    const botBar = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + borderT * 2, borderT, depth + 0.04),
      frameMat,
    );
    botBar.position.y = -(boardH * 0.5 + borderT * 0.5);
    const leftBar = new THREE.Mesh(
      new THREE.BoxGeometry(borderT, boardH, depth + 0.04),
      frameMat,
    );
    leftBar.position.x = -(boardW * 0.5 + borderT * 0.5);
    const rightBar = new THREE.Mesh(
      new THREE.BoxGeometry(borderT, boardH, depth + 0.04),
      frameMat,
    );
    rightBar.position.x = boardW * 0.5 + borderT * 0.5;
    this.room1Card.add(topBar, botBar, leftBar, rightBar);

    // Ornate Gold 11 side brackets anchoring the scaled frame edges seamlessly into the corridor wall jambs
    const armGeo = new THREE.BoxGeometry(1.12, 0.11, 0.11);
    for (const sideSign of [-1, 1] as const) {
      for (const armY of [boardH * 0.34, -boardH * 0.34]) {
        const arm = new THREE.Mesh(armGeo, frameMat);
        arm.position.set(sideSign * (boardW * 0.5 + borderT + 0.44), armY, -0.14);
        arm.rotation.y = sideSign * 0.24;
        arm.xb = { pointerEvents: 'none' };
        this.room1Card.add(arm);
      }
    }

    const gemGeo = new THREE.OctahedronGeometry(0.11, 0);
    const gemMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.4,
      roughness: 0.15,
      metalness: 0.35,
    });
    const corners = [
      [-boardW * 0.5 - borderT * 0.48, boardH * 0.5 + borderT * 0.48],
      [boardW * 0.5 + borderT * 0.48, boardH * 0.5 + borderT * 0.48],
      [-boardW * 0.5 - borderT * 0.48, -boardH * 0.5 - borderT * 0.48],
      [boardW * 0.5 + borderT * 0.48, -boardH * 0.5 - borderT * 0.48],
    ];
    for (const [cx, cy] of corners) {
      const gem = new THREE.Mesh(gemGeo, gemMat);
      gem.scale.set(0.72, 1.32, 0.72);
      gem.position.set(cx, cy, depth * 0.35);
      gem.xb = { pointerEvents: 'none' };
      this.room1Card.add(gem);
    }

    const faceMat = new THREE.MeshBasicMaterial({
      map: this.room1WelcomeTex,
      toneMapped: false,
    });
    const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(boardW, boardH), faceMat);
    frontFace.position.z = depth * 0.5 + 0.008;
    frontFace.xb = { pointerEvents: 'none' };
    this.room1Card.add(frontFace);

    // Compact scaled plaque (+30cm higher, flush at doorway wall with side brackets touching wall jambs)
    this.room1Card.scale.setScalar(0.76);
    this.room1Card.position.set(ROOM_CENTERS.room1.x, 4.68, ROOM_CENTERS.room1.z - 10.22);
    this.room1Card.rotation.y = 0;
    this.add(this.room1Card);

    this.redrawRoom1WelcomeSign(LANGUAGES.en.ui.controlsHint);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (this.room1WelcomeCanvas) {
          this.redrawRoom1WelcomeSign(this.room1ControlsDrawn || LANGUAGES.en.ui.controlsHint);
        }
      });
    }

    // Room 7 Portal Action Card
    this.room7Title = new xb.UIText({
      text: i18n.lang.ui.portalTitle,
      style: { fontSize: 26, fontWeight: 'bold', textAlign: 'center' },
    });
    this.room7Btn = new xb.UIButton({
      label: i18n.lang.ui.enterCity,
      icon: 'auto_awesome',
      style: { width: '100%' },
      onClick: () => this.teleportToCity(),
    });
    this.room7Card = new xb.UICard({
      size: { width: 0.72, height: 'auto' },
      style: { flexDirection: 'column', gap: 12, padding: 16 },
      children: [this.room7Title, this.room7Btn],
    });
    const portalWorld = this.dungeon.getPortalWorldPosition();
    const r7Center = this.dungeon.getRoom7Center();
    const toCenter = r7Center.clone().sub(portalWorld).setY(0).normalize();
    this.room7Card.position.copy(portalWorld).addScaledVector(toCenter, 3.2);
    this.room7Card.position.y = 1.95;
    this.room7Card.lookAt(r7Center.x, 1.95, r7Center.z);
    this.add(this.room7Card);

    // City Return Card
    this.cityTitle = new xb.UIText({
      text: i18n.lang.ui.cityTitle,
      style: { fontSize: 26, fontWeight: 'bold', textAlign: 'center' },
    });
    this.cityBtn = new xb.UIButton({
      label: i18n.lang.ui.returnComplex,
      icon: 'door_back',
      style: { width: '100%' },
      onClick: () => this.teleportToComplex(),
    });
    this.cityCard = new xb.UICard({
      size: { width: 0.72, height: 'auto' },
      style: { flexDirection: 'column', gap: 12, padding: 16 },
      children: [this.cityTitle, this.cityBtn],
    });
    this.cityCard.position.set(this.city.returnPortalPos.x + 2.4, 1.9, this.city.returnPortalPos.z - 0.5);
    this.cityCard.rotation.y = -0.3;
    this.cityCard.visible = false;
    this.add(this.cityCard);
  }

  private redrawRoom1WelcomeSign(controlsText: string) {
    if (!this.room1WelcomeCanvas || !this.room1WelcomeCtx) return;
    this.room1ControlsDrawn = controlsText;

    const ctx = this.room1WelcomeCtx;
    const w = this.room1WelcomeCanvas.width;
    const h = this.room1WelcomeCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // 1. Deep sapphire-obsidian background with central arcane radiance
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.44, 40, w * 0.5, h * 0.5, w * 0.62);
    bg.addColorStop(0, '#122654');
    bg.addColorStop(0.52, '#0a142e');
    bg.addColorStop(1, '#050914');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle horizontal ambient energy band behind hero title
    const band = ctx.createLinearGradient(0, 160, 0, 500);
    band.addColorStop(0, 'rgba(56, 189, 248, 0)');
    band.addColorStop(0.5, 'rgba(56, 189, 248, 0.11)');
    band.addColorStop(1, 'rgba(212, 175, 95, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(40, 160, w - 80, 340);

    // 2. Inner gold & cyan architectural hairline frames + corner ornaments
    ctx.strokeStyle = 'rgba(212, 175, 95, 0.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(26, 26, w - 52, h - 52);

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.34)';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 42, w - 84, h - 84);

    // Corner filigree brackets
    const cornerLen = 48;
    const pad = 42;
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 5;
    const drawCorner = (x: number, y: number, sx: number, sy: number) => {
      ctx.beginPath();
      ctx.moveTo(x + sx * cornerLen, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * cornerLen);
      ctx.stroke();
    };
    drawCorner(pad, pad, 1, 1);
    drawCorner(w - pad, pad, -1, 1);
    drawCorner(pad, h - pad, 1, -1);
    drawCorner(w - pad, h - pad, -1, -1);

    // 3. Top Crest Eyebrow: "✦ WELCOME ✦"
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 50px "Cinzel", Georgia, serif';
    ctx.shadowColor = 'rgba(125, 211, 252, 0.65)';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('✦   W E L C O M E   ✦', w * 0.5, 162);
    ctx.restore();

    // 4. Main Monumental Ornate Title: "TO THE WORLD OF ELIAR"
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 94px "Cinzel", Georgia, serif';
    ctx.lineJoin = 'round';

    const titleY = 308;
    const titleStr = 'TO THE WORLD OF ELIAR';

    // Outer ambient aura
    ctx.shadowColor = 'rgba(245, 198, 92, 0.55)';
    ctx.shadowBlur = 28;
    ctx.strokeStyle = 'rgba(8, 13, 30, 0.96)';
    ctx.lineWidth = 14;
    ctx.strokeText(titleStr, w * 0.5, titleY, w - 130);

    // Royal ivory-sapphire-gold metallic gradient
    const titleGrad = ctx.createLinearGradient(0, titleY - 56, 0, titleY + 56);
    titleGrad.addColorStop(0.0, '#ffffff');
    titleGrad.addColorStop(0.38, '#dce8ff');
    titleGrad.addColorStop(0.68, '#f5d27a');
    titleGrad.addColorStop(1.0, '#c48f31');

    ctx.shadowColor = 'rgba(56, 189, 248, 0.42)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = titleGrad;
    ctx.fillText(titleStr, w * 0.5, titleY, w - 130);
    ctx.restore();

    // 5. Central Ornamental Gold & Sapphire Divider
    const divY = 442;
    const divGrad = ctx.createLinearGradient(180, divY, w - 180, divY);
    divGrad.addColorStop(0, 'rgba(212, 175, 95, 0)');
    divGrad.addColorStop(0.25, 'rgba(212, 175, 95, 0.85)');
    divGrad.addColorStop(0.5, 'rgba(125, 211, 252, 0.95)');
    divGrad.addColorStop(0.75, 'rgba(212, 175, 95, 0.85)');
    divGrad.addColorStop(1, 'rgba(212, 175, 95, 0)');
    ctx.strokeStyle = divGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(180, divY);
    ctx.lineTo(w * 0.5 - 30, divY);
    ctx.moveTo(w * 0.5 + 30, divY);
    ctx.lineTo(w - 180, divY);
    ctx.stroke();

    // Central diamond emblem on divider
    ctx.save();
    ctx.fillStyle = '#7dd3fc';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, divY - 14);
    ctx.lineTo(w * 0.5 + 14, divY);
    ctx.lineTo(w * 0.5, divY + 14);
    ctx.lineTo(w * 0.5 - 14, divY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 6. Controls Hint Lines (English on entry; switches only after player picks language in Room 2)
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = '600 33px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#f1f5f9';
    ctx.fillText(controlsText, w * 0.5, 554, w - 160);

    ctx.font = '500 26px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(
      'VR: Left Stick Move  ·  Right Stick Turn  ·  Trigger / Grip Grab  ·  Palms Up 2s: Crystals',
      w * 0.5,
      638,
      w - 160,
    );
    ctx.restore();

    this.room1WelcomeTex.needsUpdate = true;
  }

  private syncConsoleAccess() {
    this.consoles?.setAccessGranted(this.languageChosen && Boolean(this.soulCrystal?.owned));
  }

  private handleLanguageChanged(code: LanguageCode) {
    this.languageChosen = true;
    i18n.setLanguage(code);
    this.redrawRoom1WelcomeSign(i18n.lang.ui.controlsHint);
    this.showFlashPrompt(i18n.lang.ui.langSelected, 2.5);
    const playerPos = xb.core.camera.getWorldPosition(_vecB);
    this.soulCrystal.onLanguageSelected(this.propsManager.greenTargetPos, playerPos);
    this.syncConsoleAccess();

    // Unspoiled secret progression only activates after language selection + Golden Soul Crystal claim
    if (this.soulCrystal.owned) {
      this.trackSecretFreeSequence(code);
    }
  }

  private trackSecretFreeSequence(code: LanguageCode) {
    const seq = this.secretFreeProgress;
    if (seq.length === 0) {
      if (code === 'fr') seq.push('fr');
      return;
    }
    if (seq.length === 1) {
      if (code === 'ru') seq.push('ru');
      else this.secretFreeProgress = code === 'fr' ? ['fr'] : [];
      return;
    }
    if (seq.length === 2) {
      if (code === 'en' || code === 'es') seq.push(code);
      else this.secretFreeProgress = code === 'fr' ? ['fr'] : [];
      return;
    }
    if (seq.length === 3) {
      const neededThirdOrFourth: LanguageCode = seq[2] === 'en' ? 'es' : 'en';
      if (code === neededThirdOrFourth) {
        this.secretFreeProgress = [];
        const rarity = rollSecretPortalRarity();
        this.dungeon.activateSecretBeam(rarity);
        sfx.playSecretBeamAppear();
      } else {
        this.secretFreeProgress = code === 'fr' ? ['fr'] : [];
      }
    }
  }

  private handleCustomPartEquipped(slot: BodySlot, raceOrSet: string) {
    if (slot === 'head') {
      this.customization.headRace = raceOrSet as HeadRaceId;
    } else if (slot === 'torso') {
      const s = raceOrSet as BodySetId;
      this.customization.torsoSet = s;
      this.customization.chestSet = s;
      this.customization.lumbarSet = s;
      this.customization.pelvisSet = s;
    } else if (slot === 'arms') {
      const s = raceOrSet as BodySetId;
      this.customization.armsSet = s;
      this.customization.shouldersSet = s;
      this.customization.forearmsSet = s;
      this.customization.handsSet = s;
    } else if (slot === 'legs') {
      const s = raceOrSet as BodySetId;
      this.customization.legsSet = s;
      this.customization.thighsSet = s;
      this.customization.shinsSet = s;
    } else if (slot === 'chest') {
      this.customization.chestSet = raceOrSet as BodySetId;
    } else if (slot === 'lumbar') {
      this.customization.lumbarSet = raceOrSet as BodySetId;
    } else if (slot === 'pelvis') {
      this.customization.pelvisSet = raceOrSet as BodySetId;
    } else if (slot === 'shoulders') {
      this.customization.shouldersSet = raceOrSet as BodySetId;
    } else if (slot === 'forearms') {
      this.customization.forearmsSet = raceOrSet as BodySetId;
    } else if (slot === 'hands') {
      this.customization.handsSet = raceOrSet as BodySetId;
    } else if (slot === 'thighs') {
      this.customization.thighsSet = raceOrSet as BodySetId;
    } else if (slot === 'shins') {
      this.customization.shinsSet = raceOrSet as BodySetId;
    }

    this.localRig.applyCustomization(this.customization);
    this.rpg?.syncCustomization(this.customization);
    this.showFlashPrompt(i18n.lang.ui.wellEquipped, 2.0);
  }

  private handleForgeWeaponPickup(
    kind: WeaponKind,
    hand: 'left' | 'right',
  ): PickupForgeResult {
    const res = this.rpg.tryPickupForgeWeapon(kind, hand);
    if (!res.ok) {
      if (res.reason === 'alreadyOwned') {
        this.showFlashPrompt(i18n.lang.rpg.alreadyOwnedWeapon, 2.2);
      } else if (res.reason === 'orbLimit') {
        this.showFlashPrompt(i18n.lang.rpg.orbLimitReached, 2.2);
      } else {
        this.showFlashPrompt(i18n.lang.rpg.invalidSlotFlash, 2.0);
      }
      return res;
    }

    if (res.addedArrows && !res.item) {
      this.showFlashPrompt(i18n.lang.rpg.addedArrowsFlash, 2.4);
    } else if (res.addedArrows && res.item) {
      this.showFlashPrompt(
        `${i18n.lang.rpg.weaponAcquiredFlash.replace('{weapon}', res.item.getName())} (+25 ${i18n.lang.items.arrows})`,
        2.8,
      );
    } else if (res.item) {
      this.showFlashPrompt(
        i18n.lang.rpg.weaponAcquiredFlash.replace('{weapon}', res.item.getName()),
        2.5,
      );
    }
    this.notifyForgeNpcSound('pickup');
    return res;
  }

  private notifyForgeNpcSound(kind: NpcSoundEventKind, pos?: THREE.Vector3) {
    if (
      !this.forgeNpc ||
      this.inCity ||
      this.inSecretRoom ||
      this.inHistoryRoom ||
      this.inPlayerHome
    ) {
      return;
    }
    const source = pos ?? xb.core.camera.getWorldPosition(_vecB);
    this.forgeNpc.notifySoundEvent(kind, source, i18n.code);
  }

  private awardSkillDamage(skillKey: SkillKey, damageDealt: number) {
    if (damageDealt <= 0) return;
    const res = this.rpg.addSkillXp(skillKey, damageDealt);
    if (res.leveledUp) {
      sfx.playLevelUp();
      if (res.unlockedSanctuary) {
        this.showFlashPrompt(
          i18n.lang.home.skillSanctuaryAddedFlash.replace('{skill}', res.skillName),
          3.8,
        );
      } else {
        this.showFlashPrompt(
          i18n.lang.rpg.skillLevelUpFlash
            .replace('{skill}', res.skillName)
            .replace('{lvl}', String(res.newLevel)),
          3.0,
        );
      }
    }
  }

  private awardStrengthWork(kgWork: number) {
    if (kgWork <= 0) return;
    const res = this.rpg.addStrengthWork(kgWork);
    if (res.leveledUp) {
      sfx.playLevelUp();
      this.showFlashPrompt(
        i18n.lang.rpg.strengthUpFlash.replace('{val}', String(res.newStrength)),
        3.2,
      );
    }
    if (res.unlockedAchievements.length > 0) {
      this.handleUnlockedAchievements(res.unlockedAchievements);
    }
  }

  private getCardAnchorVectors() {
    const cam = xb.core.camera;
    cam.getWorldPosition(_headPos);
    _forward.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
    if (_forward.lengthSq() < 0.0001) _forward.set(0, 0, -1);
    _forward.normalize();
    _right.set(1, 0, 0).applyQuaternion(cam.quaternion).setY(0);
    if (_right.lengthSq() < 0.0001) _right.set(1, 0, 0);
    _right.normalize();
  }

  private handleUnlockedAchievements(
    ids: AchievementId[],
    baseStackIndex = 0,
    spawnVortex = true,
  ) {
    if (ids.length === 0) return;
    this.getCardAnchorVectors();
    if (spawnVortex) {
      const playerPos = this.getCurrentPlayerXZ(_playerXZ);
      this.moonGrassHealing.spawnAchievementVortex(playerPos, 68);
    }
    for (let i = 0; i < ids.length; i++) {
      this.lootCards.spawnAchievementCard(
        { achievementId: ids[i] },
        _headPos,
        _forward,
        _right,
        baseStackIndex + i,
      );
    }
    sfx.playChime(880);
    sfx.playChime(1174.66);
    const title = getAchievementDefinition(ids[0]).getTitle();
    this.showFlashPrompt(
      i18n.lang.achievements.unlockedFlash.replace('{title}', title),
      3.8,
    );
    if (this.inVR) {
      this.triggerVRHaptics(0.75, 110);
    }
    this.updateHUD();
  }

  private handleBowArrowResolved(hit: boolean, distanceMeters: number) {
    const res = this.rpg.recordBowArrowResult(hit, distanceMeters);
    if (!res.isNewRecord && res.unlocked.length === 0) {
      return;
    }
    this.getCardAnchorVectors();
    const playerPos = this.getCurrentPlayerXZ(_playerXZ);
    this.moonGrassHealing.spawnAchievementVortex(playerPos, 68);
    if (res.isNewRecord) {
      this.lootCards.spawnAchievementCard(
        { isRecord: true, recordMeters: res.bestMeters },
        _headPos,
        _forward,
        _right,
        0,
      );
      sfx.playChime(783.99);
      sfx.playChime(1046.5);
      this.showFlashPrompt(
        i18n.lang.achievements.recordBeatenFlash.replace('{dist}', res.bestMeters.toFixed(1)),
        3.6,
      );
      if (this.inVR) {
        this.triggerVRHaptics(0.65, 90);
      }
    }
    if (res.unlocked.length > 0) {
      this.handleUnlockedAchievements(res.unlocked, res.isNewRecord ? 1 : 0, false);
    } else {
      this.updateHUD();
    }
  }

  private awardAgilityStrike(armedOrHoldingItem: boolean) {
    this.notifyForgeNpcSound('swing');
    const res = this.rpg.addAgilityStrike(armedOrHoldingItem);
    if (res.leveledUp) {
      sfx.playLevelUp();
      const baseChance = this.rpg.getDodgeChancePct().toFixed(1);
      this.showFlashPrompt(
        i18n.lang.rpg.agilityUpFlash
          .replace('{val}', String(res.newAgility))
          .replace('{chance}', baseChance),
        3.2,
      );
    }
  }

  private tryGrabPropWithStrengthCheck(
    candidate: GrabbableProp,
    hand: 'left' | 'right' | 'mouse',
    handPos?: THREE.Vector3,
    handQuat?: THREE.Quaternion,
    grabbedViaRay = false,
    browserTwoHand = false,
  ): { handled: boolean; looseHeld: boolean } {
    const isForgeWeapon = candidate.kind === 'weapon' && candidate.forgeWeaponKind !== undefined;
    const singleHandCap = this.rpg.getSingleHandStrengthKg();
    let vrPendingSupport = false;
    let isSecondHandJoin = false;
    let prePartnersStr = 0;

    if (!isForgeWeapon) {
      prePartnersStr = this.multiplayer.getCoopStrengthForProp(
        candidate.id,
        candidate.mesh.position,
      );

      if (hand === 'mouse') {
        const hasFreeLeftHand = this.rpg.handSlots.leftHand === null;
        if (browserTwoHand && !hasFreeLeftHand) {
          this.coopPullPropId = candidate.id;
          this.coopPullTimer = 0.75;
          sfx.playUiError();
          this.showFlashPrompt(
            i18n.lang.rpg.leftHandBusyFlash
              .replace('{weight}', String(candidate.weightKg))
              .replace('{handStr}', String(singleHandCap)),
            2.6,
          );
          return { handled: true, looseHeld: false };
        }

        const localCap = browserTwoHand ? this.rpg.strengthKg : singleHandCap;
        const totalStr = localCap + prePartnersStr;
        if (candidate.weightKg > totalStr) {
          this.coopPullPropId = candidate.id;
          this.coopPullTimer = 0.75;
          sfx.playUiError();
          if (!browserTwoHand && hasFreeLeftHand && candidate.weightKg <= this.rpg.strengthKg + prePartnersStr) {
            this.showFlashPrompt(
              i18n.lang.rpg.needTwoHandsBrowserFlash
                .replace('{weight}', String(candidate.weightKg))
                .replace('{handStr}', String(singleHandCap))
                .replace('{str}', String(this.rpg.strengthKg)),
              2.8,
            );
          } else if (!hasFreeLeftHand && candidate.weightKg <= this.rpg.strengthKg + prePartnersStr) {
            this.showFlashPrompt(
              i18n.lang.rpg.leftHandBusyFlash
                .replace('{weight}', String(candidate.weightKg))
                .replace('{handStr}', String(singleHandCap)),
              2.6,
            );
          } else {
            this.showFlashPrompt(
              i18n.lang.rpg.tooHeavyFlash
                .replace('{weight}', String(candidate.weightKg))
                .replace('{handStr}', String(singleHandCap))
                .replace('{str}', String(this.rpg.strengthKg)),
              2.6,
            );
          }
          return { handled: true, looseHeld: false };
        }
        if (prePartnersStr > 0 && candidate.weightKg > localCap) {
          this.showFlashPrompt(
            i18n.lang.rpg.coopLiftingFlash
              .replace('{weight}', String(candidate.weightKg))
              .replace('{total}', String(totalStr)),
            2.4,
          );
        }
      } else {
        isSecondHandJoin = Boolean(
          candidate.isHeld &&
            !candidate.secondaryHeldBy &&
            candidate.heldBy &&
            candidate.heldBy !== hand &&
            candidate.heldBy !== 'mouse',
        );
        const handsAfter: 1 | 2 = isSecondHandJoin ? 2 : 1;
        const localCap = this.rpg.getLiftCapacityKg(handsAfter);
        const totalStr = localCap + prePartnersStr;
        if (candidate.weightKg > totalStr) {
          vrPendingSupport = true;
        }
      }
      this.coopPullPropId = candidate.id;
      this.coopPullTimer = 0.75;
    }

    // Picking up a dropped/floating physical weapon re-equips it directly into hand
    if (candidate.kind === 'weapon' && candidate.rpgWeaponItem) {
      const targetHand: 'leftHand' | 'rightHand' = hand === 'left' ? 'leftHand' : 'rightHand';
      const picked = candidate.rpgWeaponItem;
      if (this.rpg.handSlots[targetHand]) {
        const cur = this.rpg.handSlots[targetHand]!;
        if (picked.weaponKind === 'orb' && cur.weaponKind === 'orb') {
          // Put newly grabbed orb into matching waist reserve if hand already has an orb
          const stored = this.rpg.storeWeaponInBodySlot(picked, hand === 'left' ? 'left' : 'right');
          if (stored) {
            this.propsManager.consumeDroppedWeapon(candidate);
            this.syncEquippedHandVisuals();
            sfx.playGrab();
            return { handled: true, looseHeld: false };
          }
        }
        if (!this.rpg.holsterToBodySlot(targetHand)) {
          this.dropEquippedWeaponToWorld(targetHand, _zeroVec);
        }
      }
      this.rpg.handSlots[targetHand] = picked;
      this.propsManager.consumeDroppedWeapon(candidate);
      this.rpg.notifyChanged();
      this.syncEquippedHandVisuals();
      sfx.playGrab();
      return { handled: true, looseHeld: false };
    }

    const grabbedAsLoose = this.propsManager.grabProp(
      candidate,
      hand,
      handPos,
      handQuat,
      grabbedViaRay,
    );
    if (grabbedAsLoose && hand !== 'mouse' && !isForgeWeapon) {
      if (vrPendingSupport) {
        candidate.awaitingLiftSupport = true;
        sfx.playUiError();
        this.triggerVRHaptics(0.24, 38);
        if (!isSecondHandJoin && candidate.weightKg <= this.rpg.strengthKg + prePartnersStr) {
          this.showFlashPrompt(
            i18n.lang.rpg.needSecondHandVrFlash
              .replace('{weight}', String(candidate.weightKg))
              .replace('{handStr}', String(singleHandCap))
              .replace('{str}', String(this.rpg.strengthKg)),
            2.4,
          );
        } else {
          this.showFlashPrompt(
            i18n.lang.rpg.tooHeavyFlash
              .replace('{weight}', String(candidate.weightKg))
              .replace('{handStr}', String(singleHandCap))
              .replace('{str}', String(this.rpg.strengthKg)),
            2.6,
          );
        }
      } else {
        candidate.awaitingLiftSupport = false;
        candidate.lastRepY = candidate.mesh.position.y;
        const activeCap = this.rpg.getLiftCapacityKg(isSecondHandJoin ? 2 : 1);
        if (isSecondHandJoin) {
          this.triggerVRHaptics(0.45, 50);
        }
        if (prePartnersStr > 0 && candidate.weightKg > activeCap) {
          this.showFlashPrompt(
            i18n.lang.rpg.coopLiftingFlash
              .replace('{weight}', String(candidate.weightKg))
              .replace('{total}', String(activeCap + prePartnersStr)),
            2.4,
          );
        }
      }
    }
    return { handled: true, looseHeld: grabbedAsLoose };
  }

  private isVRHandGripping(side: 'left' | 'right'): boolean {
    const fh = this.vrFrameHands[side];
    if (!fh.active) return false;
    return this.vrHands[side].wasGrabbing || this.vrHandPoses[side].triggerPressed;
  }

  private getBackSlotWorldPose(
    slot: 'leftBack' | 'rightBack',
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
  ) {
    const cam = xb.core.camera;
    cam.getWorldPosition(_backHeadPos);
    cam.getWorldQuaternion(_backHeadQuat);
    _backEuler.setFromQuaternion(_backHeadQuat, 'YXZ');
    _backEuler.x = 0;
    _backEuler.z = 0;
    outQuat.setFromEuler(_backEuler);

    const xSign = slot === 'leftBack' ? -1 : 1;
    // Behind left/right shoulder blade (+Z is behind player)
    outPos
      .set(xSign * 0.16, -0.20, 0.21)
      .applyQuaternion(outQuat)
      .add(_backHeadPos);

    // Witcher-style diagonal cant behind shoulder blade with hilt rising over shoulder
    _swingEuler.set(0.20, Math.PI, xSign * -0.58);
    _swingQuat.setFromEuler(_swingEuler);
    outQuat.multiply(_swingQuat);
  }

  private getWaistSlotWorldPose(
    slot: 'leftWaist' | 'rightWaist',
    kind: WeaponKind | null,
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
  ) {
    const cam = xb.core.camera;
    cam.getWorldPosition(_backHeadPos);
    cam.getWorldQuaternion(_backHeadQuat);
    _backEuler.setFromQuaternion(_backHeadQuat, 'YXZ');
    _backEuler.x = 0;
    _backEuler.z = 0;
    outQuat.setFromEuler(_backEuler);

    const xSign = slot === 'leftWaist' ? -1 : 1;
    // Lower rear belt height matching PlayerRigIK lumbar belt (~0.62m below eyes)
    const waistLocalY = Math.max(this.currentFloorY + 0.68 - _backHeadPos.y, -0.62);
    outPos
      .set(xSign * 0.15, waistLocalY, 0.165)
      .applyQuaternion(outQuat)
      .add(_backHeadPos);

    if (kind === 'orb') {
      _swingEuler.set(0, this.elapsed * 1.45 * xSign, 0);
    } else {
      // Dagger: hilt sits at rear belt corner, blade angles inward-downward across lower back
      _swingEuler.set(0.14, 0, xSign * 2.25);
    }
    _swingQuat.setFromEuler(_swingEuler);
    outQuat.multiply(_swingQuat);
  }

  private dropEquippedWeaponToWorld(
    slot: 'leftHand' | 'rightHand',
    throwVelocity: THREE.Vector3,
    fallbackPos?: THREE.Vector3,
    fallbackQuat?: THREE.Quaternion,
  ) {
    const curHandItem = this.rpg.handSlots[slot];
    if (!curHandItem || !curHandItem.weaponKind) return;

    const side: 'left' | 'right' = slot === 'leftHand' ? 'left' : 'right';
    if (this.vrBowDraw.active && this.vrBowDraw.bowSide === side) {
      this.vrBowDraw.active = false;
      this.vrBowDraw.pullDist = 0;
    }

    const ev = this.equippedVisuals[slot];
    const spawnPos = _vecA;
    const spawnQuat = _quatA;
    if (ev.mesh && ev.mesh.visible) {
      spawnPos.copy(ev.mesh.position);
      spawnQuat.copy(ev.mesh.quaternion);
    } else if (fallbackPos && fallbackQuat) {
      spawnPos.copy(fallbackPos);
      spawnQuat.copy(fallbackQuat);
    } else {
      const cam = xb.core.camera;
      _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
      spawnPos
        .copy(cam.position)
        .addScaledVector(_rayDir, 0.72)
        .add(new THREE.Vector3(slot === 'leftHand' ? -0.18 : 0.18, -0.15, 0));
      spawnQuat.copy(cam.quaternion);
    }

    if (!this.propsManager.group.visible) {
      this.rpg.handSlots[slot] = null;
      const stored = this.rpg.storeWeaponInBodySlot(curHandItem, side);
      if (!stored) {
        this.rpg.handSlots[slot] = curHandItem;
        return;
      }
      sfx.playChime(523.25);
      const msgTpl =
        stored === 'leftWaist' || stored === 'rightWaist'
          ? i18n.lang.rpg.weaponHolsteredWaistFlash
          : i18n.lang.rpg.weaponHolsteredBackFlash;
      this.showFlashPrompt(msgTpl.replace('{weapon}', curHandItem.getName()), 1.8);
      this.syncEquippedHandVisuals();
      return;
    }

    const droppedItem = this.rpg.takeSingleWeaponForDrop(slot);
    if (!droppedItem) return;
    this.propsManager.spawnDroppedWeapon(droppedItem, spawnPos, spawnQuat, throwVelocity, slot);
    this.syncEquippedHandVisuals();
  }

  private tryDrawOrHolsterBodySlotVR(
    side: 'left' | 'right',
    palmPos: THREE.Vector3,
    action: 'draw' | 'holster',
  ): { handled: boolean; drawnOrb: boolean } {
    const thisHandSlot: 'leftHand' | 'rightHand' = side === 'left' ? 'leftHand' : 'rightHand';
    const prefWaist: 'leftWaist' | 'rightWaist' = side === 'left' ? 'leftWaist' : 'rightWaist';
    const otherWaist: 'leftWaist' | 'rightWaist' = side === 'left' ? 'rightWaist' : 'leftWaist';
    const prefBack: 'leftBack' | 'rightBack' = side === 'left' ? 'leftBack' : 'rightBack';
    const otherBack: 'leftBack' | 'rightBack' = side === 'left' ? 'rightBack' : 'leftBack';

    // Strict vertical split between lower lumbar belt (daggers/orbs) and upper shoulder blades (main weapons)
    const camY = xb.core.camera.getWorldPosition(_backHeadPos).y;
    const waistAnchorLocalY = Math.max(this.currentFloorY + 0.68 - camY, -0.62);
    const waistSplitY = camY + Math.max(-0.38, waistAnchorLocalY + 0.14);

    if (action === 'draw') {
      if (this.rpg.handSlots[thisHandSlot]) return { handled: false, drawnOrb: false };

      let bestSlot: 'leftBack' | 'rightBack' | 'leftWaist' | 'rightWaist' | null = null;
      let bestScore = Infinity;
      let bestIsWaist = false;

      // 1. Check Upper Shoulder-Blade Slots (swords, axes, maces, staves, bows, shields)
      if (palmPos.y >= waistSplitY - 0.04) {
        for (const bSlot of [prefBack, otherBack]) {
          if (!this.rpg.backSlots[bSlot]) continue;
          this.getBackSlotWorldPose(bSlot, _backSlotPos, _backSlotQuat);
          const distLow = palmPos.distanceTo(_backSlotPos);
          _vecB.copy(_backSlotPos);
          _vecB.y += 0.16; // Hilt / top reach behind ear/shoulder
          const distHigh = palmPos.distanceTo(_vecB);
          const dist = Math.min(distLow, distHigh);
          if (dist <= 0.35) {
            const score = dist - (bSlot === prefBack ? 0.04 : 0);
            if (score < bestScore) {
              bestScore = score;
              bestSlot = bSlot;
              bestIsWaist = false;
            }
          }
        }
      }

      // 2. Check Lower Rear-Belt Slots (daggers & magic orbs) with compact waist-only capture sphere
      if (palmPos.y <= waistSplitY) {
        for (const wSlot of [prefWaist, otherWaist]) {
          const wItem = this.rpg.waistSlots[wSlot];
          if (!wItem) continue;
          this.getWaistSlotWorldPose(wSlot, wItem.weaponKind ?? null, _backSlotPos, _backSlotQuat);
          const dist = palmPos.distanceTo(_backSlotPos);
          if (dist <= 0.22) {
            const score = dist - (wSlot === prefWaist ? 0.04 : 0);
            if (score < bestScore) {
              bestScore = score;
              bestSlot = wSlot;
              bestIsWaist = true;
            }
          }
        }
      }

      if (bestSlot) {
        const drawn = this.rpg.drawFromBodySlot(bestSlot, thisHandSlot);
        if (drawn) {
          sfx.playGrab();
          sfx.playChime(698.46);
          this.triggerVRHaptics(0.55, 75);
          const msgTpl = bestIsWaist
            ? i18n.lang.rpg.weaponDrawnWaistFlash
            : i18n.lang.rpg.weaponDrawnBackFlash;
          this.showFlashPrompt(msgTpl.replace('{weapon}', drawn.getName()), 1.8);
          return { handled: true, drawnOrb: bestIsWaist && drawn.weaponKind === 'orb' };
        }
      }
      return { handled: false, drawnOrb: false };
    }

    const held = this.rpg.handSlots[thisHandSlot];
    if (!held) return { handled: false, drawnOrb: false };

    if (isWaistWeaponKind(held.weaponKind)) {
      if (palmPos.y > waistSplitY + 0.04) return { handled: false, drawnOrb: false };
      let bestWaist: 'leftWaist' | 'rightWaist' | null = null;
      let bestDist = Infinity;
      for (const wSlot of [prefWaist, otherWaist]) {
        const cur = this.rpg.waistSlots[wSlot];
        const canAccept =
          !cur ||
          (held.weaponKind === 'orb' && cur.weaponKind === 'orb' && cur.count < cur.maxStack);
        if (!canAccept) continue;
        this.getWaistSlotWorldPose(wSlot, held.weaponKind ?? null, _backSlotPos, _backSlotQuat);
        const dist = palmPos.distanceTo(_backSlotPos);
        if (dist <= 0.26) {
          const score = dist - (wSlot === prefWaist ? 0.04 : 0);
          if (score < bestDist) {
            bestDist = score;
            bestWaist = wSlot;
          }
        }
      }
      if (bestWaist) {
        const wName = held.getName();
        const used = this.rpg.holsterToBodySlot(thisHandSlot, bestWaist);
        if (used) {
          sfx.playGrab();
          sfx.playChime(523.25);
          this.triggerVRHaptics(0.45, 65);
          this.showFlashPrompt(
            i18n.lang.rpg.weaponHolsteredWaistFlash.replace('{weapon}', wName),
            1.8,
          );
          return { handled: true, drawnOrb: false };
        }
      }
      return { handled: false, drawnOrb: false };
    }

    if (palmPos.y < waistSplitY - 0.06) return { handled: false, drawnOrb: false };
    let bestBack: 'leftBack' | 'rightBack' | null = null;
    let bestBackScore = Infinity;
    for (const bSlot of [prefBack, otherBack]) {
      if (this.rpg.backSlots[bSlot]) continue;
      this.getBackSlotWorldPose(bSlot, _backSlotPos, _backSlotQuat);
      const distLow = palmPos.distanceTo(_backSlotPos);
      _vecB.copy(_backSlotPos);
      _vecB.y += 0.16;
      const distHigh = palmPos.distanceTo(_vecB);
      const dist = Math.min(distLow, distHigh);
      if (dist <= 0.36) {
        const score = dist - (bSlot === prefBack ? 0.04 : 0);
        if (score < bestBackScore) {
          bestBackScore = score;
          bestBack = bSlot;
        }
      }
    }
    if (bestBack) {
      const wName = held.getName();
      const used = this.rpg.holsterToBodySlot(thisHandSlot, bestBack);
      if (used) {
        sfx.playGrab();
        sfx.playChime(523.25);
        this.triggerVRHaptics(0.45, 65);
        this.showFlashPrompt(
          i18n.lang.rpg.weaponHolsteredBackFlash.replace('{weapon}', wName),
          1.8,
        );
        return { handled: true, drawnOrb: false };
      }
    }
    return { handled: false, drawnOrb: false };
  }

  private buildWaistHolsterGroup(
    kind: WeaponKind,
    count: number,
    rarity: ItemRarity = 'white',
  ): THREE.Group {
    if (kind !== 'orb') {
      const mesh = this.propsManager.createWeaponMesh(kind, { forHand: true, rarity });
      mesh.xb = { pointerEvents: 'none' };
      return mesh;
    }
    const cluster = new THREE.Group();
    cluster.xb = { pointerEvents: 'none' };
    const n = Math.min(3, Math.max(1, count));
    const offsets: [number, number, number][] =
      n === 1
        ? [[0, 0, 0]]
        : n === 2
          ? [
              [-0.048, 0.015, 0],
              [0.048, -0.015, 0.02],
            ]
          : [
              [-0.052, 0.025, 0],
              [0.052, 0.025, 0],
              [0, -0.048, 0.025],
            ];
    const scaleVal = n === 1 ? 0.56 : n === 2 ? 0.43 : 0.37;
    for (const [ox, oy, oz] of offsets) {
      const sub = this.propsManager.createWeaponMesh('orb', { forHand: true, rarity });
      sub.position.set(ox, oy, oz);
      sub.scale.setScalar(scaleVal);
      sub.xb = { pointerEvents: 'none' };
      cluster.add(sub);
    }
    return cluster;
  }

  private syncEquippedHandVisuals() {
    for (const slot of ['leftHand', 'rightHand'] as const) {
      const handItem = this.rpg.handSlots[slot];
      const targetKind = handItem?.weaponKind ?? null;
      const cur = this.equippedVisuals[slot];
      if (cur.kind === targetKind) continue;

      if (cur.mesh) {
        this.disposeWeaponGroup(cur.mesh);
        this.remove(cur.mesh);
        cur.mesh = null;
      }
      cur.kind = targetKind;
      if (targetKind) {
        const mesh = this.propsManager.createWeaponMesh(targetKind, {
          forHand: true,
          rarity: handItem?.rarity ?? 'white',
        });
        mesh.xb = { pointerEvents: 'none' };
        this.add(mesh);
        cur.mesh = mesh;
      }
    }

    for (const bSlot of ['leftBack', 'rightBack'] as const) {
      const backItem = this.rpg.backSlots[bSlot];
      const targetKind = backItem?.weaponKind ?? null;
      const cur = this.backVisuals[bSlot];
      if (cur.kind === targetKind) continue;

      if (cur.mesh) {
        this.disposeWeaponGroup(cur.mesh);
        this.remove(cur.mesh);
        cur.mesh = null;
      }
      cur.kind = targetKind;
      if (targetKind) {
        const mesh = this.propsManager.createWeaponMesh(targetKind, {
          forHand: true,
          rarity: backItem?.rarity ?? 'white',
        });
        mesh.xb = { pointerEvents: 'none' };
        this.add(mesh);
        cur.mesh = mesh;
      }
    }

    for (const wSlot of ['leftWaist', 'rightWaist'] as const) {
      const wItem = this.rpg.waistSlots[wSlot];
      const targetKind = wItem?.weaponKind ?? null;
      const targetCount = wItem ? Math.max(1, wItem.count) : 0;
      const cur = this.waistVisuals[wSlot];
      if (cur.kind === targetKind && cur.count === targetCount) continue;

      if (cur.mesh) {
        this.disposeWeaponGroup(cur.mesh);
        this.remove(cur.mesh);
        cur.mesh = null;
      }
      cur.kind = targetKind;
      cur.count = targetCount;
      if (targetKind) {
        const mesh = this.buildWaistHolsterGroup(targetKind, targetCount, wItem?.rarity ?? 'white');
        this.add(mesh);
        cur.mesh = mesh;
      }
    }
  }

  private disposeWeaponGroup(group: THREE.Group) {
    group.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh || (child as THREE.Line).isLine) {
        m.geometry?.dispose();
      }
    });
  }

  private getPortalStatusPrompt(): string {
    if (this.portalResetThisVisit) {
      return i18n.lang.ui.portalResetDone;
    }
    if (!this.portalRandomizedThisVisit) {
      const rem = Math.max(0.1, 3.0 - this.portalDwellTime).toFixed(1);
      return i18n.lang.ui.portalRandomizePrompt.replace('{sec}', rem);
    }
    const remReset = Math.max(0.1, 10.0 - this.portalDwellTime).toFixed(1);
    return i18n.lang.ui.portalResetCountdown.replace('{sec}', remReset);
  }

  private randomizeAllCustomization() {
    const pickRandom = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const prevSignature = JSON.stringify(this.customization);

    for (let attempt = 0; attempt < 5; attempt++) {
      const chestSet = pickRandom(BODY_SETS).id;
      const shouldersSet = pickRandom(BODY_SETS).id;
      const thighsSet = pickRandom(BODY_SETS).id;
      this.customization = {
        headRace: pickRandom(HEAD_RACES).id,
        torsoSet: chestSet,
        armsSet: shouldersSet,
        legsSet: thighsSet,
        chestSet,
        lumbarSet: pickRandom(BODY_SETS).id,
        pelvisSet: pickRandom(BODY_SETS).id,
        shouldersSet,
        forearmsSet: pickRandom(BODY_SETS).id,
        handsSet: pickRandom(BODY_SETS).id,
        thighsSet,
        shinsSet: pickRandom(BODY_SETS).id,
      };
      if (JSON.stringify(this.customization) !== prevSignature) break;
    }

    this.localRig.applyCustomization(this.customization);
    this.rpg?.syncCustomization(this.customization);
  }

  private resetCustomizationToInitial() {
    this.customization = {
      headRace: 'aurelian',
      torsoSet: 'paladin',
      armsSet: 'paladin',
      legsSet: 'paladin',
      chestSet: 'paladin',
      lumbarSet: 'paladin',
      pelvisSet: 'paladin',
      shouldersSet: 'paladin',
      forearmsSet: 'paladin',
      handsSet: 'paladin',
      thighsSet: 'paladin',
      shinsSet: 'paladin',
    };
    this.localRig.applyCustomization(this.customization);
    this.rpg?.syncCustomization(this.customization);
  }

  private onLanguageUpdated() {
    this.dungeon.refreshLanguage();
    this.propsManager.refreshLabels();
    this.consoles?.refreshLocalization();

    this.redrawRoom1WelcomeSign(
      this.languageChosen ? i18n.lang.ui.controlsHint : LANGUAGES.en.ui.controlsHint,
    );
    this.room7Title.text = i18n.lang.ui.portalTitle;
    this.room7Btn.label = i18n.lang.ui.enterCity;
    this.cityTitle.text = i18n.lang.ui.cityTitle;
    this.cityBtn.label = i18n.lang.ui.returnComplex;

    if (this.hudControls) this.hudControls.textContent = i18n.lang.ui.controlsHint;
    if (this.hudLockBtn) this.hudLockBtn.textContent = i18n.lang.ui.pointerLock;
    this.soulCrystal?.refreshLocalization();
    this.greenCrystal?.refreshLocalization();
    this.lootCards?.refreshLocalization();
    this.secretVault?.refreshLanguage();
    this.historyRoom?.refreshLanguage();
    this.playerHome?.refreshLanguage();
    this.updateHUD();
  }

  private enterHistoryRoom() {
    if (this.inHistoryRoom || this.inSecretRoom || this.portalCooldown > 0) return;
    if (this.browserGrabHeld) {
      this.propsManager.releaseProp(this.browserGrabHeld, _zeroVec);
      this.browserGrabHeld = null;
      this.browserGrabHands = 1;
      this.localRig.setHandCurl('left', 0);
      this.localRig.setHandCurl('right', 0);
    }
    this.releaseAllHeldVR();

    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    this.inHistoryRoom = true;
    this.inSecretRoom = false;
    this.inCity = false;
    this.portalCooldown = 1.6;

    this.dungeon.group.visible = false;
    this.propsManager.group.visible = false;
    this.consoles.group.visible = false;
    this.slimes.group.visible = false;
    this.moonGrass.group.visible = false;
    this.mirrors.group.visible = false;
    this.room1Card.visible = false;
    this.room7Card.visible = false;
    this.city.group.visible = false;
    this.cityCard.visible = false;
    this.secretVault.group.visible = false;
    this.multiplayer.group.visible = false;
    this.forgeNpc.group.visible = false;

    this.historySeatedIdx = null;
    this.localRig.setSeated(false);
    this.historyRoom.resetState();
    this.historyRoom.setVideoSource(null);
    this.historyRoom.group.visible = true;

    xb.core.scene.background = new THREE.Color(0x050b1b);
    xb.core.scene.fog = new THREE.FogExp2(0x071024, 0.008);

    this.currentFloorY = 0;
    const arr = this.historyRoom.arrivalPos;
    if (this.inVR) {
      this.vrAnchorPos.set(arr.x, 0, arr.z);
      this.vrYawOffset = 0;
      this.lastVRHeadX = arr.x;
      this.lastVRHeadZ = arr.z;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(arr.x, 1.68, arr.z);
      this.browserYaw = 0; // Looking North toward sofa crystal, console & big screen
      this.browserPitch = -0.02;
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private seatPlayerInHistoryRoom(seatIdx: number) {
    if (!this.inHistoryRoom) return;
    if (this.historySeatedIdx === seatIdx) {
      this.standUpFromHistorySofa();
      return;
    }
    const seatPos = this.historyRoom.sofaSeatPositions[seatIdx];
    if (!seatPos) return;

    this.historySeatedIdx = seatIdx;
    this.historyRoom.setOccupiedSeat(seatIdx);
    this.localRig.setSeated(true);
    this.playerPhysicsVel.set(0, 0, 0);
    this.playerAirY = 0;
    sfx.playChime(523.25);

    if (this.inVR) {
      const headWorld = xb.core.camera.getWorldPosition(_vecA);
      xb.core.camera.getWorldQuaternion(_quatA);
      _euler.setFromQuaternion(_quatA, 'YXZ');
      let deltaYaw = -_euler.y;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;

      const dx = headWorld.x - this.vrAnchorPos.x;
      const dz = headWorld.z - this.vrAnchorPos.z;
      const cos = Math.cos(deltaYaw);
      const sin = Math.sin(deltaYaw);
      const rotDx = dx * cos + dz * sin;
      const rotDz = -dx * sin + dz * cos;
      const headLocalY = THREE.MathUtils.clamp(headWorld.y - this.vrAnchorPos.y, 0.75, 1.95);

      this.vrYawOffset += deltaYaw;
      this.vrAnchorPos.x = seatPos.x - rotDx;
      this.vrAnchorPos.z = seatPos.z - rotDz;
      this.vrAnchorPos.y = seatPos.y - headLocalY;
      this.lastVRHeadX = seatPos.x;
      this.lastVRHeadZ = seatPos.z;
      this.hasLastVRHead = true;
      this.applyVRReferenceSpaceOffset();
      this.triggerVRHaptics(0.32, 45);
    } else {
      this.browserPos.copy(seatPos);
      this.browserYaw = 0; // Face North toward console & big screen
      this.browserPitch = 0.04;
      xb.core.camera.position.copy(this.browserPos);
      xb.core.camera.rotation.order = 'YXZ';
      xb.core.camera.rotation.set(this.browserPitch, this.browserYaw, 0);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private standUpFromHistorySofa() {
    if (this.historySeatedIdx === null) return;
    const prevIdx = this.historySeatedIdx;
    const standPos =
      this.historyRoom.sofaStandUpPositions[prevIdx] ?? this.historyRoom.arrivalPos;

    this.historySeatedIdx = null;
    this.historyRoom.setOccupiedSeat(null);
    this.localRig.setSeated(false);
    sfx.playChime(392.0);

    if (this.inVR) {
      const headWorld = xb.core.camera.getWorldPosition(_vecA);
      this.vrAnchorPos.x += standPos.x - headWorld.x;
      this.vrAnchorPos.z += standPos.z - headWorld.z;
      this.vrAnchorPos.y = 0;
      this.lastVRHeadX = standPos.x;
      this.lastVRHeadZ = standPos.z;
      this.hasLastVRHead = true;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(standPos.x, 1.68, standPos.z);
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private exitHistoryRoom() {
    if (!this.inHistoryRoom || this.portalCooldown > 0) return;
    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    this.historySeatedIdx = null;
    this.localRig.setSeated(false);
    this.inHistoryRoom = false;
    this.portalCooldown = 1.6;

    this.historyRoom.group.visible = false;
    this.historyRoom.resetState();
    this.hemiLight.intensity = 1.35;
    this.dirLight.intensity = 1.15;

    this.dungeon.group.visible = true;
    this.propsManager.group.visible = true;
    this.consoles.group.visible = true;
    this.slimes.group.visible = true;
    this.moonGrass.group.visible = true;
    this.mirrors.group.visible = true;
    this.room1Card.visible = true;
    this.room7Card.visible = true;
    this.multiplayer.group.visible = true;
    this.forgeNpc.group.visible = true;

    xb.core.scene.background = new THREE.Color(0x070d1e);
    xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);

    this.currentFloorY = 0;
    const returnX = 5.4;
    const returnZ = 29.8;
    if (this.inVR) {
      this.vrAnchorPos.set(returnX, 0, returnZ);
      this.vrYawOffset = 0.72;
      this.lastVRHeadX = returnX;
      this.lastVRHeadZ = returnZ;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(returnX, 1.68, returnZ);
      this.browserYaw = 0.72;
      this.browserPitch = -0.04;
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private enterSecretRoom(rarity: SecretRarity) {
    if (this.inSecretRoom || this.portalCooldown > 0) return;
    if (this.browserGrabHeld) {
      this.propsManager.releaseProp(this.browserGrabHeld, _zeroVec);
      this.browserGrabHeld = null;
      this.browserGrabHands = 1;
      this.localRig.setHandCurl('left', 0);
      this.localRig.setHandCurl('right', 0);
    }
    this.releaseAllHeldVR();

    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    this.inSecretRoom = true;
    this.inCity = false;
    this.portalCooldown = 1.6;

    this.dungeon.group.visible = false;
    this.propsManager.group.visible = false;
    this.consoles.group.visible = false;
    this.slimes.group.visible = false;
    this.moonGrass.group.visible = false;
    this.mirrors.group.visible = false;
    this.room1Card.visible = false;
    this.room7Card.visible = false;
    this.city.group.visible = false;
    this.cityCard.visible = false;
    this.multiplayer.group.visible = false;
    this.forgeNpc.group.visible = false;

    this.secretVault.configureForRun(rarity, this.rpg.skills.lockpicking.level);
    this.secretVault.group.visible = true;
    this.vitalsHud.setVaultTimer(SECRET_VAULT_DURATION_SEC);

    xb.core.scene.background = new THREE.Color(0x060d1f);
    xb.core.scene.fog = new THREE.FogExp2(0x09142c, 0.008);

    this.currentFloorY = 0;
    const arr = this.secretVault.arrivalPos;
    if (this.inVR) {
      this.vrAnchorPos.set(arr.x, 0, arr.z);
      this.vrYawOffset = 0;
      this.lastVRHeadX = arr.x;
      this.lastVRHeadZ = arr.z;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(arr.x, 1.68, arr.z);
      this.browserYaw = 0; // Looking North toward chest dais
      this.browserPitch = -0.04;
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private exitSecretRoom() {
    if (!this.inSecretRoom || this.portalCooldown > 0 || this.secretVault.isGasActive()) return;
    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    this.inSecretRoom = false;
    this.portalCooldown = 1.6;
    this.vitalsHud.setVaultTimer(null);

    this.secretVault.group.visible = false;
    this.secretVault.resetAtmosphere();
    this.dungeon.clearSecretBeam();

    this.dungeon.group.visible = true;
    this.propsManager.group.visible = true;
    this.consoles.group.visible = true;
    this.slimes.group.visible = true;
    this.moonGrass.group.visible = true;
    this.mirrors.group.visible = true;
    this.room1Card.visible = true;
    this.room7Card.visible = true;
    this.multiplayer.group.visible = true;
    this.forgeNpc.group.visible = true;

    xb.core.scene.background = new THREE.Color(0x070d1e);
    xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);

    this.currentFloorY = 0;
    const returnX = -7.6;
    const returnZ = -7.6;
    if (this.inVR) {
      this.vrAnchorPos.set(returnX, 0, returnZ);
      this.vrYawOffset = -Math.PI * 0.75;
      this.lastVRHeadX = returnX;
      this.lastVRHeadZ = returnZ;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(returnX, 1.68, returnZ);
      this.browserYaw = -Math.PI * 0.75;
      this.browserPitch = -0.04;
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private handleSecretChestAction(res: ChestInteractionResult) {
    if (res.kind === 'none' || res.kind === 'openedPrompt') return;

    if (res.kind === 'useLockpick') {
      if (!this.rpg.consumeLockpick()) {
        sfx.playUiError();
        this.showFlashPrompt(i18n.lang.secret.noLockpicksFlash, 2.2);
        return;
      }
      const newlyUnlocked = this.rpg.unlockLockpickingSkill();
      if (newlyUnlocked) {
        sfx.playLevelUp();
        this.showFlashPrompt(i18n.lang.secret.lockSkillUnlocked, 3.0);
      }
      this.secretVault.beginLockpickingPuzzle((unlockRes) =>
        this.handleSecretChestAction(unlockRes),
      );
      this.updateHUD();
      return;
    }

    if (res.kind === 'noLockpicks') {
      this.showFlashPrompt(i18n.lang.secret.noLockpicksFlash, 2.2);
      return;
    }

    if (res.kind === 'magicNotReady') {
      this.showFlashPrompt(i18n.lang.secret.magicNotReadyFlash, 2.2);
      return;
    }

    if (res.kind === 'lockFailed') {
      this.showFlashPrompt(i18n.lang.secret.lockFailedFlash, 2.2);
      return;
    }

    if (res.kind === 'unlocked') {
      this.awardSkillDamage('lockpicking', res.xpGain);
      this.secretVault.updateLockLevel(this.rpg.skills.lockpicking.level);

      const reward = this.rpg.getSecretChestCoins(res.rarity);
      this.rpg.addCoins(reward.gold, reward.silver);

      const chestOrigin = _vecB.copy(this.secretVault.chestPos);
      chestOrigin.y += 0.72;
      this.coinFlight.spawnCoinBurst(chestOrigin, 3, 3);

      this.showFlashPrompt(
        i18n.lang.secret.coinsRewarded
          .replace('{gold}', String(reward.gold))
          .replace('{silver}', String(reward.silver)),
        3.6,
      );
      this.updateHUD();
    }
  }

  private teleportToCity() {
    if (this.inCity || this.portalCooldown > 0) return;
    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    this.inCity = true;
    this.portalCooldown = 2.0;
    this.portalDwellTime = 0;
    this.portalRandomizedThisVisit = false;
    this.portalResetThisVisit = false;
    this.propsManager.setPortalLabelOverride('');

    this.dungeon.group.visible = false;
    this.propsManager.group.visible = false;
    this.consoles.group.visible = false;
    this.slimes.group.visible = false;
    this.moonGrass.group.visible = false;
    this.room1Card.visible = false;
    this.room7Card.visible = false;
    this.mirrors.group.visible = false;
    this.forgeNpc.group.visible = false;

    this.city.group.visible = true;
    this.cityCard.visible = true;

    xb.core.scene.background = new THREE.Color(0x5c8ad6);
    xb.core.scene.fog = new THREE.FogExp2(0x7aa5e8, 0.004);

    this.currentFloorY = 0;
    if (this.inVR) {
      this.vrAnchorPos.set(this.city.arrivalPos.x, 0, this.city.arrivalPos.z);
      this.vrYawOffset = Math.PI;
      this.lastVRHeadX = this.city.arrivalPos.x;
      this.lastVRHeadZ = this.city.arrivalPos.z;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(this.city.arrivalPos.x, 1.68, this.city.arrivalPos.z);
      this.browserYaw = Math.PI; // Facing Central Crystal Spire at (0,0,0)
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private teleportToComplex() {
    if (!this.inCity || this.portalCooldown > 0) return;
    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    this.inCity = false;
    this.portalCooldown = 2.0;

    this.city.group.visible = false;
    this.cityCard.visible = false;

    this.dungeon.group.visible = true;
    this.propsManager.group.visible = true;
    this.consoles.group.visible = true;
    this.slimes.group.visible = true;
    this.moonGrass.group.visible = true;
    this.room1Card.visible = true;
    this.room7Card.visible = true;
    this.mirrors.group.visible = true;
    this.forgeNpc.group.visible = true;

    xb.core.scene.background = new THREE.Color(0x070d1e);
    xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);

    this.currentFloorY = 0;
    const r7Center = this.dungeon.getRoom7Center();
    if (this.inVR) {
      this.vrAnchorPos.set(r7Center.x, 0, r7Center.z);
      this.lastVRHeadX = r7Center.x;
      this.lastVRHeadZ = r7Center.z;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(r7Center.x, 1.68, r7Center.z);
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.updateHUD();
  }

  private trySummonHomePortal() {
    if (this.inPlayerHome || this.inSecretRoom || this.inHistoryRoom) return;
    if (!this.soulCrystal.owned || !this.greenCrystal.owned) {
      sfx.playUiError();
      this.showFlashPrompt(i18n.lang.home.needBothCrystalsFlash, 3.2);
      return;
    }
    if (this.soulCrystal.state !== 'summoned' || this.greenCrystal.state !== 'summoned') {
      sfx.playUiError();
      this.showFlashPrompt(i18n.lang.home.needSummonedCrystalsFlash, 3.6);
      return;
    }

    const camPos = xb.core.camera.getWorldPosition(_vecA);
    const fwd = _forward
      .set(0, 0, -1)
      .applyQuaternion(xb.core.camera.getWorldQuaternion(_quatA))
      .setY(0);
    if (fwd.lengthSq() < 0.0001) fwd.set(0, 0, -1);
    fwd.normalize();

    const px = camPos.x + fwd.x * 2.0;
    const pz = camPos.z + fwd.z * 2.0;
    const realm: 'dungeon' | 'city' = this.inCity ? 'city' : 'dungeon';

    // Check max 5 sanctuary portals within 100m radius
    const remoteCount = this.multiplayer.countRemotePortalsInRadius(
      px,
      pz,
      HOME_PORTAL_LIMIT_RADIUS,
      realm,
    );
    const localAnchor = this.playerHome.returnAnchorActive && this.playerHome.returnAnchorRealm === realm
      ? this.playerHome.returnAnchorPos
      : null;
    const localAnchorNearby =
      localAnchor &&
      Math.hypot(localAnchor.x - px, localAnchor.z - pz) <= HOME_PORTAL_LIMIT_RADIUS
        ? 1
        : 0;
    if (remoteCount + localAnchorNearby >= HOME_MAX_PORTALS_IN_RADIUS) {
      sfx.playUiError();
      this.showFlashPrompt(i18n.lang.home.tooManyPortalsFlash, 3.8);
      return;
    }

    const floorY = realm === 'city' ? 0 : this.dungeon.getFloorHeightAt(px, pz);

    this.playerHome.spawnWorldPortal(camPos, fwd, floorY, realm);
    sfx.playPortal();
    if (this.inVR) this.triggerVRHaptics(0.55, 110);
    this.showFlashPrompt(i18n.lang.home.portalOpenedFlash, 3.2);
  }

  private enterPlayerHome() {
    if (this.inPlayerHome || this.inHistoryRoom || this.inSecretRoom || this.portalCooldown > 0) return;
    if (this.browserGrabHeld) {
      this.propsManager.releaseProp(this.browserGrabHeld, _zeroVec);
      this.browserGrabHeld = null;
      this.browserGrabHands = 1;
      this.localRig.setHandCurl('left', 0);
      this.localRig.setHandCurl('right', 0);
    }
    this.releaseAllHeldVR();

    const curXZ = this.getCurrentPlayerXZ(_playerXZ);
    this.homeReturnRealm = this.inCity ? 'city' : 'dungeon';
    const backDirX = this.playerHome.worldPortalPos.x - curXZ.x;
    const backDirZ = this.playerHome.worldPortalPos.z - curXZ.z;
    const backLen = Math.hypot(backDirX, backDirZ);
    if (backLen > 0.1) {
      this.homeReturnPos.set(
        this.playerHome.worldPortalPos.x - (backDirX / backLen) * 1.85,
        this.playerHome.worldPortalPos.y,
        this.playerHome.worldPortalPos.z - (backDirZ / backLen) * 1.85,
      );
    } else {
      this.homeReturnPos.set(curXZ.x, this.currentFloorY, curXZ.z);
    }
    this.homeReturnYaw = this.inVR ? this.vrYawOffset : this.browserYaw;

    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    // Place invisible pass-through trigger box at exact entry point & keep outer portal visible 10s
    this.playerHome.markOwnerEnteredAndPlaceAnchor();
    this.inCity = false;
    this.inPlayerHome = true;
    this.portalCooldown = 1.6;

    this.dungeon.group.visible = false;
    this.propsManager.group.visible = false;
    this.consoles.group.visible = false;
    this.slimes.group.visible = false;
    this.moonGrass.group.visible = false;
    this.mirrors.group.visible = false;
    this.room1Card.visible = false;
    this.room7Card.visible = false;
    this.city.group.visible = false;
    this.cityCard.visible = false;
    this.secretVault.group.visible = false;
    this.historyRoom.group.visible = false;
    this.multiplayer.group.visible = false;
    this.forgeNpc.group.visible = false;

    this.playerHome.group.visible = true;
    xb.core.scene.background = new THREE.Color(0x060c1a);
    xb.core.scene.fog = new THREE.FogExp2(0x081226, 0.005);

    this.currentFloorY = 0;
    const arr = this.playerHome.arrivalPos;
    if (this.inVR) {
      this.vrAnchorPos.set(arr.x, 0, arr.z);
      this.vrYawOffset = 0;
      this.lastVRHeadX = arr.x;
      this.lastVRHeadZ = arr.z;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(arr.x, 1.68, arr.z);
      this.browserYaw = 0;
      this.browserPitch = -0.02;
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.showFlashPrompt(i18n.lang.home.enteredFlash, 3.0);
    this.updateHUD();
  }

  private exitPlayerHome() {
    if (!this.inPlayerHome || this.portalCooldown > 0) return;
    sfx.playPortal();
    this.soulCrystal.closeStatsCard();
    this.greenCrystal.closeCorePanel();
    this.playerHome.closeAchievementPicker();
    this.inPlayerHome = false;
    this.portalCooldown = 1.6;

    this.playerHome.group.visible = false;

    // Re-open the square exit portal right at the invisible pass-through return trigger box!
    const reopened = this.playerHome.reopenWorldPortalAtReturnAnchor();
    const targetRealm = reopened ? reopened.realm : this.homeReturnRealm;
    if (reopened) {
      this.homeReturnPos.set(
        reopened.pos.x + Math.sin(reopened.rotY) * 1.55,
        reopened.pos.y,
        reopened.pos.z + Math.cos(reopened.rotY) * 1.55,
      );
      this.homeReturnYaw = reopened.rotY + Math.PI;
    }

    if (targetRealm === 'city') {
      this.inCity = true;
      this.city.group.visible = true;
      this.cityCard.visible = true;
      this.multiplayer.group.visible = true;
      xb.core.scene.background = new THREE.Color(0x5c8ad6);
      xb.core.scene.fog = new THREE.FogExp2(0x7aa5e8, 0.004);
    } else {
      this.inCity = false;
      this.dungeon.group.visible = true;
      this.propsManager.group.visible = true;
      this.consoles.group.visible = true;
      this.slimes.group.visible = true;
      this.moonGrass.group.visible = true;
      this.mirrors.group.visible = true;
      this.room1Card.visible = true;
      this.room7Card.visible = true;
      this.multiplayer.group.visible = true;
      this.forgeNpc.group.visible = true;
      xb.core.scene.background = new THREE.Color(0x070d1e);
      xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);
    }

    this.currentFloorY = this.homeReturnPos.y;
    if (this.inVR) {
      this.vrAnchorPos.set(this.homeReturnPos.x, this.currentFloorY, this.homeReturnPos.z);
      this.vrYawOffset = this.homeReturnYaw;
      this.lastVRHeadX = this.homeReturnPos.x;
      this.lastVRHeadZ = this.homeReturnPos.z;
      this.hasLastVRHead = false;
      this.applyVRReferenceSpaceOffset();
    } else {
      this.browserPos.set(this.homeReturnPos.x, 1.68 + this.currentFloorY, this.homeReturnPos.z);
      this.browserYaw = this.homeReturnYaw;
      this.browserPitch = -0.04;
      xb.core.camera.position.copy(this.browserPos);
      this.vitalsHud.snapToCamera(xb.core.camera);
    }
    this.showFlashPrompt(i18n.lang.home.exitedFlash, 2.8);
    this.updateHUD();
  }

  // =========================================================================
  // BROWSER INPUT & POINTER LOCK
  // =========================================================================
  private bindBrowserInputs() {
    window.addEventListener('keydown', this.handleBrowserKeyDown);
    window.addEventListener('keyup', this.handleBrowserKeyUp);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);

    this.hudLockBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.tryRequestPointerLock();
    });

    this.npcChatBar?.addEventListener('submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = this.npcChatInput?.value.trim() ?? '';
      if (this.npcChatInput) this.npcChatInput.value = '';
      this.setNpcChatOpen(false);
      if (text) {
        void this.sendMessageToForgeNpc(text);
      }
    });

    this.npcMicBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleNpcVoiceListening();
    });
  }

  private setNpcChatOpen(open: boolean) {
    this.npcChatOpen = open;
    if (open && this.forgeNpc && this.forgeNpc.getDistanceTo(this.browserPos) < 16) {
      this.forgeNpc.startListeningWindow(this.browserPos, i18n.code, 10.0, true);
    }
    if (!this.npcChatBar) return;
    if (open) {
      this.keys.clear();
      if (this.isPointerLocked()) {
        document.exitPointerLock?.();
      }
      if (this.npcChatInput) {
        this.npcChatInput.placeholder = i18n.lang.npc.chatPlaceholder;
      }
      if (this.npcSendBtn) {
        this.npcSendBtn.textContent = i18n.lang.npc.sendBtn;
      }
      if (this.npcMicBtn) {
        this.npcMicBtn.title = i18n.lang.npc.micBtnTitle;
      }
      this.npcChatBar.classList.remove('hidden');
      this.npcChatInput?.focus();
    } else {
      this.npcChatInput?.blur();
      this.npcChatBar.classList.add('hidden');
    }
  }

  private getSpeechRecognitionLocale(code: LanguageCode): string {
    switch (code) {
      case 'ru':
        return 'ru-RU';
      case 'en':
        return 'en-US';
      case 'es':
        return 'es-ES';
      case 'de':
        return 'de-DE';
      case 'fr':
        return 'fr-FR';
      case 'ja':
        return 'ja-JP';
    }
  }

  private toggleNpcVoiceListening() {
    if (this.npcListening && this.speechRecognition) {
      this.speechRecognition.stop();
      return;
    }

    const win = window as Window & {
      SpeechRecognition?: new () => SpeechRecognition;
      webkitSpeechRecognition?: new () => SpeechRecognition;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecCtor) {
      this.showFlashPrompt(i18n.lang.npc.micUnsupported, 3.2);
      return;
    }

    try {
      const rec = new RecCtor();
      this.speechRecognition = rec;
      rec.lang = this.getSpeechRecognitionLocale(i18n.code);
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      this.npcListening = true;
      this.npcMicBtn?.classList.add('listening');
      if (this.forgeNpc && this.forgeNpc.getDistanceTo(this.browserPos) < 16) {
        this.forgeNpc.startListeningWindow(this.browserPos, i18n.code, 10.0, true);
      }
      this.showFlashPrompt(`🎤 ${i18n.lang.npc.listeningLabel}`, 4.5);

      rec.onresult = (ev: SpeechRecognitionEvent) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
        if (transcript) {
          void this.sendMessageToForgeNpc(transcript);
        }
      };

      rec.onerror = (ev: SpeechRecognitionErrorEvent) => {
        if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
          this.showFlashPrompt(`${i18n.lang.npc.npcErrorPrefix}: ${ev.error}`, 3.0);
        }
      };

      rec.onend = () => {
        this.npcListening = false;
        this.npcMicBtn?.classList.remove('listening');
        if (this.speechRecognition === rec) {
          this.speechRecognition = null;
        }
      };

      rec.start();
    } catch {
      this.npcListening = false;
      this.npcMicBtn?.classList.remove('listening');
      this.showFlashPrompt(i18n.lang.npc.micUnsupported, 3.0);
    }
  }

  private async sendMessageToForgeNpc(text: string) {
    if (!this.forgeNpc) return;
    const heldName =
      this.rpg.handSlots.rightHand?.getName() ??
      this.rpg.handSlots.leftHand?.getName() ??
      this.browserGrabHeld?.getLabel() ??
      'none';
    const statsSummary = `Strength ${this.rpg.strengthKg}kg, Agility ${this.rpg.agility} (${this.rpg.getDodgeChancePct().toFixed(1)}% dodge)`;
    try {
      await this.forgeNpc.sendPlayerMessage(
        text,
        i18n.code,
        this.playerName,
        heldName,
        statsSummary,
        this.soulCrystal.owned,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.showFlashPrompt(`${i18n.lang.npc.npcErrorPrefix}: ${msg}`, 4.0);
    }
  }

  private isPointerLocked(): boolean {
    return Boolean(document.pointerLockElement);
  }

  private handlePointerLockError = () => {
    this.pointerLockDisabled = true;
    if (this.hudLockBtn) this.hudLockBtn.classList.add('hidden');
  };

  private tryRequestPointerLock() {
    if (this.pointerLockDisabled || this.isPointerLocked()) return;
    const target =
      (xb.core?.renderer?.domElement as HTMLElement | undefined) ?? document.body;
    if (!target || !target.isConnected || typeof target.requestPointerLock !== 'function') {
      this.handlePointerLockError();
      return;
    }
    try {
      const result = target.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          this.handlePointerLockError();
        });
      }
    } catch {
      this.handlePointerLockError();
    }
  }

  private handleContextMenu = (e: MouseEvent) => {
    if (this.browserActive) e.preventDefault();
  };

  private handleBrowserKeyDown = (e: KeyboardEvent) => {
    if (!this.browserActive) return;

    if (this.npcChatOpen || document.activeElement === this.npcChatInput) {
      if (e.code === 'Escape') {
        e.preventDefault();
        this.setNpcChatOpen(false);
      }
      return;
    }

    sfx.unlock();
    bgm.unlock();
    this.keys.add(e.code);

    if (e.code === 'KeyE') {
      this.handleBrowserInteractOrDrop(false, e.shiftKey);
    } else if (e.code === 'KeyG') {
      this.handleBrowserDropOrThrowWeapon();
    } else if (e.code === 'KeyT') {
      if (!this.inCity && !this.inSecretRoom && !this.inHistoryRoom && !this.inPlayerHome) {
        e.preventDefault();
        this.setNpcChatOpen(true);
      }
    } else if (e.code === 'KeyM') {
      if (!this.inCity && !this.inSecretRoom && !this.inHistoryRoom && !this.inPlayerHome) {
        e.preventDefault();
        this.toggleNpcVoiceListening();
      }
    } else if (e.code === 'Digit1') {
      this.toggleBrowserBodySlot('leftBack', 'leftHand');
    } else if (e.code === 'Digit2') {
      this.toggleBrowserBodySlot('rightBack', 'rightHand');
    } else if (e.code === 'Digit3') {
      this.toggleBrowserBodySlot('leftWaist', 'leftHand');
    } else if (e.code === 'Digit4') {
      this.toggleBrowserBodySlot('rightWaist', 'rightHand');
    } else if (e.code === 'KeyC') {
      if (this.soulCrystal.owned) {
        this.soulCrystal.toggleBrowserSummon(xb.core.camera);
      }
    } else if (e.code === 'KeyV') {
      if (this.greenCrystal.owned) {
        this.greenCrystal.toggleBrowserSummon(xb.core.camera);
      }
    } else if (e.code === 'KeyQ') {
      this.castActiveConstructedSkill();
    } else if (e.code === 'KeyF') {
      if (!this.tryFeedMoonGrassToSlimeBrowser()) {
        this.handleBrowserInteractOrDrop(false, true);
      }
    } else if (e.code === 'KeyH') {
      this.trySummonHomePortal();
    } else if (e.code === 'KeyR') {
      this.resetPlayerToRoom1();
    }
  };

  private handleBrowserDropOrThrowWeapon() {
    if (this.browserGrabHeld) {
      this.propsManager.releaseProp(this.browserGrabHeld, _zeroVec);
      this.browserGrabHeld = null;
      this.browserGrabHands = 1;
      this.localRig.setHandCurl('left', 0);
      this.localRig.setHandCurl('right', 0);
      return;
    }

    const slot: 'rightHand' | 'leftHand' | null = this.rpg.handSlots.rightHand
      ? 'rightHand'
      : this.rpg.handSlots.leftHand
        ? 'leftHand'
        : null;
    if (!slot) return;

    const cam = xb.core.camera;
    _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    _throwVel.copy(_rayDir).multiplyScalar(7.5);
    _throwVel.y += 1.8;
    this.dropEquippedWeaponToWorld(slot, _throwVel);
  }

  private toggleBrowserBodySlot(
    bodySlot: BodyHolsterSlotId,
    handSlot: 'leftHand' | 'rightHand',
  ) {
    const isWaist = bodySlot === 'leftWaist' || bodySlot === 'rightWaist';
    const slotItem = isWaist
      ? this.rpg.waistSlots[bodySlot]
      : this.rpg.backSlots[bodySlot];
    const handItem = this.rpg.handSlots[handSlot];

    if (slotItem && !handItem) {
      const drawn = this.rpg.drawFromBodySlot(bodySlot, handSlot);
      if (drawn) {
        sfx.playGrab();
        sfx.playChime(698.46);
        const tpl = isWaist
          ? i18n.lang.rpg.weaponDrawnWaistFlash
          : i18n.lang.rpg.weaponDrawnBackFlash;
        this.showFlashPrompt(tpl.replace('{weapon}', drawn.getName()), 1.8);
      }
    } else if (handItem) {
      const fitsSlot = isWaist
        ? isWaistWeaponKind(handItem.weaponKind)
        : !isWaistWeaponKind(handItem.weaponKind);
      if (!fitsSlot) return;
      const wName = handItem.getName();
      const used = this.rpg.holsterToBodySlot(handSlot, bodySlot);
      if (used) {
        sfx.playGrab();
        sfx.playChime(523.25);
        const tpl =
          used === 'leftWaist' || used === 'rightWaist'
            ? i18n.lang.rpg.weaponHolsteredWaistFlash
            : i18n.lang.rpg.weaponHolsteredBackFlash;
        this.showFlashPrompt(tpl.replace('{weapon}', wName), 1.8);
      }
    }
  }

  private handleBrowserKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private getBrowserAimRay(e?: MouseEvent): { origin: THREE.Vector3; dir: THREE.Vector3 } {
    const cam = xb.core.camera;
    const locked = this.isPointerLocked();
    if (!locked && e) {
      this._ndc.set(
        (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1,
        -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1,
      );
      this._panelRaycaster.setFromCamera(this._ndc, cam);
      return {
        origin: _vecC.copy(this._panelRaycaster.ray.origin),
        dir: _rayDir.copy(this._panelRaycaster.ray.direction).normalize(),
      };
    }
    return {
      origin: _vecC.copy(cam.position),
      dir: _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize(),
    };
  }

  private handleMouseDown = (e: MouseEvent) => {
    if (!this.browserActive) return;
    if ((e.target as HTMLElement)?.closest('#browser-hud, #entry-screen')) return;

    sfx.unlock();
    bgm.unlock();

    this.browserPointerX = e.clientX;
    this.browserPointerY = e.clientY;

    if (e.button === 2) {
      this.isRightDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else if (e.button === 0) {
      // Check 3-Window RPG UI & Right-side Core Panel click/drag first when visible!
      if (this.soulCrystal.triPanel.visible) {
        const ray = this.getBrowserAimRay(e);
        if (this.soulCrystal.triPanel.handlePointerDown(ray.origin, ray.dir, 'mouse')) {
          return;
        }
      }
      if (this.greenCrystal.corePanel.visible) {
        const ray = this.getBrowserAimRay(e);
        if (this.greenCrystal.corePanel.handlePointerDown(ray.origin, ray.dir)) {
          return;
        }
      }
      if (this.greenCrystal.codexPanel.visible) {
        const ray = this.getBrowserAimRay(e);
        if (this.greenCrystal.codexPanel.handlePointerDown(ray.origin, ray.dir)) {
          return;
        }
      }
      if (this.inPlayerHome) {
        const ray = this.getBrowserAimRay(e);
        if (this.playerHome.handlePointerDown(ray.origin, ray.dir)) {
          return;
        }
      }

      // Check floating RPG Loot / Inspection Cards (bottom close crystal, green edge grab, or 2s center artwork hold)
      if (this.lootCards.cards.length > 0) {
        const ray = this.getBrowserAimRay(e);
        const cardRes = this.lootCards.handlePointerDown(ray.origin, ray.dir, 'mouse');
        if (cardRes.handled) {
          if (cardRes.grabbedCard) {
            this.browserGrabCard = cardRes.grabbedCard;
            this.browserCardDragLastX = e.clientX;
            this.browserCardDragLastY = e.clientY;
            this.browserCardDragLastMs = performance.now();
            this.browserCardSwipeVx = 0;
            this.browserCardSwipeVy = 0;
          } else if (cardRes.activateCard) {
            this.browserActivateCard = cardRes.activateCard;
          }
          return;
        }
      }

      // Check Secret Vault 3D Lock Prompt / Sphere Safe Puzzle clicks!
      if (
        this.inSecretRoom &&
        !this.secretVault.isGasActive() &&
        this.secretVault.lockPuzzle.mode !== 'hidden'
      ) {
        const ray = this.getBrowserAimRay(e);
        const act = this.secretVault.lockPuzzle.handlePointerDown(ray.origin, ray.dir);
        if (act.kind !== 'none') {
          const mapped = this.secretVault.mapPuzzleAction(act, (r) =>
            this.handleSecretChestAction(r),
          );
          if (mapped.kind !== 'none') this.handleSecretChestAction(mapped);
          return;
        }
      }

      if (this.inHistoryRoom) {
        const ray = this.getBrowserAimRay(e);
        const hit = this.historyRoom.raycastInteractive(ray.origin, ray.dir);
        if (hit) {
          if (hit.kind === 'seat') {
            this.seatPlayerInHistoryRoom(hit.index);
          } else if (hit.kind === 'console') {
            if (this.historyRoom.triggerCenterCrystal()) this.updateHUD();
          } else if (hit.kind === 'exit') {
            this.exitHistoryRoom();
          }
          return;
        }
      }

      if (
        !this.inCity &&
        !this.inPlayerHome &&
        !this.inSecretRoom &&
        !this.inHistoryRoom &&
        this.forgeNpc &&
        this.forgeNpc.group.visible
      ) {
        const ray = this.getBrowserAimRay(e);
        const qZone = this.forgeNpc.raycastQuestUi(ray.origin, ray.dir);
        if (qZone && this.forgeNpc.handleQuestUiSelect(qZone, i18n.code)) {
          sfx.playChime(587.33);
          return;
        }
      }

      if (!this.isPointerLocked() && !this.isRightDragging) {
        if (!this.handleBrowserInteractOrDrop(true, e.shiftKey)) {
          this.isLeftDragging = true;
          this.lastMouseX = e.clientX;
          this.lastMouseY = e.clientY;
          this.tryRequestPointerLock();
        }
      } else {
        this.handleBrowserInteractOrDrop(true, e.shiftKey);
      }
    }
  };

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 2) {
      this.isRightDragging = false;
    } else if (e.button === 0) {
      this.isLeftDragging = false;
      this.browserGatherMouseHeld = false;
      this.browserActivateCard = null;
      if (this.browserGrabCard) {
        const recentSwipe = performance.now() - this.browserCardDragLastMs < 110;
        const speedPx = Math.hypot(this.browserCardSwipeVx, this.browserCardSwipeVy);
        if (recentSwipe && speedPx > 900) {
          const cam = xb.core.camera;
          _right.set(1, 0, 0).applyQuaternion(cam.quaternion).normalize();
          _vecB.set(0, 1, 0).applyQuaternion(cam.quaternion).normalize();
          _throwVel
            .copy(_right)
            .multiplyScalar(THREE.MathUtils.clamp(this.browserCardSwipeVx * 0.0025, -4, 4))
            .addScaledVector(
              _vecB,
              THREE.MathUtils.clamp(-this.browserCardSwipeVy * 0.0025, -3, 3),
            );
          if (_throwVel.length() < 1.35) _throwVel.setLength(1.6);
          this.lootCards.releaseCard(this.browserGrabCard, _throwVel);
        } else {
          this.lootCards.releaseCard(this.browserGrabCard, _zeroVec);
        }
        this.browserGrabCard = null;
      }
      if (this.browserActive && this.soulCrystal.triPanel.isDragging('mouse')) {
        const ray = this.getBrowserAimRay(e);
        this.soulCrystal.triPanel.handlePointerUp(ray.origin, ray.dir, 'mouse');
      }
    }
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (!this.browserActive) return;

    this.browserPointerX = e.clientX;
    this.browserPointerY = e.clientY;

    if (this.browserGrabCard) {
      const now = performance.now();
      const dtMs = Math.max(4, now - this.browserCardDragLastMs);
      this.browserCardSwipeVx = ((e.clientX - this.browserCardDragLastX) / dtMs) * 1000;
      this.browserCardSwipeVy = ((e.clientY - this.browserCardDragLastY) / dtMs) * 1000;
      this.browserCardDragLastX = e.clientX;
      this.browserCardDragLastY = e.clientY;
      this.browserCardDragLastMs = now;
    }

    if (this.soulCrystal.triPanel.visible) {
      const ray = this.getBrowserAimRay(e);
      this.soulCrystal.triPanel.updateRayHover(ray.origin, ray.dir, 'mouse');
    }
    if (this.greenCrystal.corePanel.visible) {
      const ray = this.getBrowserAimRay(e);
      this.greenCrystal.corePanel.updateRayHover(ray.origin, ray.dir, 'mouse');
    } else {
      this.greenCrystal.corePanel.clearRayHover('mouse');
    }
    if (this.greenCrystal.codexPanel.visible) {
      const ray = this.getBrowserAimRay(e);
      this.greenCrystal.codexPanel.updateRayHover(ray.origin, ray.dir, 'mouse');
    } else {
      this.greenCrystal.codexPanel.clearRayHover('mouse');
    }
    if (this.inPlayerHome) {
      const ray = this.getBrowserAimRay(e);
      this.playerHome.updateRayHover(ray.origin, ray.dir, 'mouse');
    } else {
      this.playerHome.clearRayHover('mouse');
    }

    if (this.lootCards.cards.length > 0 && !this.browserGrabCard) {
      const ray = this.getBrowserAimRay(e);
      const hoveringHud =
        (this.soulCrystal.triPanel.visible && this.soulCrystal.triPanel.isRayHoveringPanel(ray.origin, ray.dir)) ||
        (this.greenCrystal.corePanel.visible && this.greenCrystal.corePanel.isRayHoveringPanel(ray.origin, ray.dir)) ||
        (this.greenCrystal.codexPanel.visible && this.greenCrystal.codexPanel.isRayHoveringPanel(ray.origin, ray.dir)) ||
        (this.inPlayerHome && this.playerHome.isRayHoveringPanel(ray.origin, ray.dir));
      if (!hoveringHud) {
        this.lootCards.updateRayHover(ray.origin, ray.dir, 'mouse');
      } else {
        this.lootCards.clearAllHover('mouse');
      }
    }

    if (
      this.inSecretRoom &&
      !this.secretVault.isGasActive() &&
      this.secretVault.lockPuzzle.mode !== 'hidden'
    ) {
      const ray = this.getBrowserAimRay(e);
      this.secretVault.lockPuzzle.updateRayHover(ray.origin, ray.dir);
    }

    if (
      !this.inCity &&
      !this.inPlayerHome &&
      !this.inSecretRoom &&
      !this.inHistoryRoom &&
      this.forgeNpc &&
      this.forgeNpc.group.visible
    ) {
      const ray = this.getBrowserAimRay(e);
      this.forgeNpc.setQuestUiHover(this.forgeNpc.raycastQuestUi(ray.origin, ray.dir));
    } else {
      this.forgeNpc?.setQuestUiHover(null);
    }

    if (this.inHistoryRoom) {
      const ray = this.getBrowserAimRay(e);
      this.historyRoom.updateRayHover(ray.origin, ray.dir);
    }

    const locked = this.isPointerLocked();
    if (!locked && !this.isRightDragging && !this.isLeftDragging) return;

    const dx = locked ? e.movementX : e.clientX - this.lastMouseX;
    const dy = locked ? e.movementY : e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    const sens = 0.0024;
    this.browserYaw -= dx * sens;
    this.browserPitch = THREE.MathUtils.clamp(this.browserPitch - dy * sens, -1.35, 1.35);
  };

  private handleBrowserInteractOrDrop(fromMouseDown = false, twoHandGrab = false): boolean {
    const cam = xb.core.camera;
    const rayDir = _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();

    // If holding a loose physical prop: swing at slime or throw/place it
    if (this.browserGrabHeld) {
      const held = this.browserGrabHeld;
      let swungSlime = false;
      for (const s of this.slimes.slimes) {
        if (!s.alive) continue;
        const dist = s.group.position.distanceTo(this.browserPos);
        if (dist < 3.4) {
          this.browserSwingTimer = 0.24;
          sfx.playSwing();
          if (this.browserPunchCooldown <= 0) {
            this.browserPunchCooldown = 0.36;
            this.awardAgilityStrike(true);
          }
          this.combatCooldownTimer = 8.0;
          const speed = Math.max(4.5, held.handSpeed);
          const dmg = this.propsManager.rollDamage(held);
          const impactKg = this.propsManager.computePropImpactForceKg(held, speed);
          this.slimes.applyDamage(s, dmg, rayDir, impactKg);
          this.showFlashPrompt(`${i18n.lang.ui.damageLabel}: -${dmg}`, 1.0);
          swungSlime = true;
          break;
        }
      }
      if (!swungSlime) {
        const nearWell =
          held.kind === 'customPart' &&
          Math.hypot(
            this.browserPos.x - this.propsManager.wellCenterPos.x,
            this.browserPos.z - this.propsManager.wellCenterPos.z,
          ) < 3.8;
        const nearLangTarget =
          held.kind === 'languageCube' &&
          this.browserPos.distanceTo(this.propsManager.greenTargetPos) < 2.8;

        if (nearWell) {
          held.mesh.position.copy(this.propsManager.wellCenterPos);
        } else if (nearLangTarget) {
          held.mesh.position.copy(this.propsManager.greenTargetPos);
        }

        if (nearWell || nearLangTarget) {
          _throwVel.set(0, 0, 0);
        } else {
          const effStr =
            this.rpg.getLiftCapacityKg(this.browserGrabHands) +
            this.multiplayer.getCoopStrengthForProp(held.id, held.mesh.position, 3.6);
          const throwScale = this.propsManager.getThrowVelocityScale(held.weightKg, effStr);
          _throwVel.copy(rayDir).multiplyScalar(11.5 * throwScale);
          _throwVel.y += 2.2 * Math.max(0.45, throwScale);
        }

        this.propsManager.releaseProp(held, _throwVel);
        if (_throwVel.length() > 1.8) {
          this.awardStrengthWork(held.weightKg * 0.5);
          this.notifyForgeNpcSound('throw', held.mesh.position);
        } else {
          this.notifyForgeNpcSound('drop', held.mesh.position);
        }
        this.browserGrabHeld = null;
        this.browserGrabHands = 1;
        this.localRig.setHandCurl('left', 0);
        this.localRig.setHandCurl('right', 0);
      }
      return true;
    }

    // Check Golden & Green Crystal touch / summoned toggle
    if (this.soulCrystal.interactBrowser(cam)) {
      return true;
    }
    if (this.greenCrystal.interactBrowser(cam)) {
      return true;
    }

    // Check Lyra physical quest reward book handoff in Dungeon (when aiming toward her book)
    if (
      !this.inCity &&
      !this.inSecretRoom &&
      !this.inHistoryRoom &&
      !this.inPlayerHome &&
      this.forgeNpc &&
      this.forgeNpc.isOfferingBook()
    ) {
      const bookWorld = this.forgeNpc.getOfferedBookWorldPosition(_vecB);
      const toBook = _vecD.copy(bookWorld).sub(cam.position);
      const bookDist = toBook.length();
      const lookingAtBook = bookDist < 3.6 && toBook.normalize().dot(rayDir) > 0.72;
      if (lookingAtBook && this.tryClaimLyraBook()) return true;
    }

    // Personal Sanctuary exit portal & shelf achievement trophy slots
    if (this.inPlayerHome) {
      if (this.playerHome.isNearExitPortal(this.browserPos, 2.2)) {
        this.exitPlayerHome();
        return true;
      }
      if (this.playerHome.activateHoveredShelfSlot(cam.position, rayDir)) {
        sfx.playChime(659.25);
        this.updateHUD();
        return true;
      }
      return false;
    }

    // History Secret Room interactions (Sofa Seat Icons, Front Control Console, Giant West Exit Crystal)
    if (this.inHistoryRoom) {
      const hit = this.historyRoom.raycastInteractive(cam.position, rayDir);
      if (hit?.kind === 'seat') {
        this.seatPlayerInHistoryRoom(hit.index);
        return true;
      }
      if (hit?.kind === 'exit' || this.historyRoom.isNearExit(this.browserPos, 2.35)) {
        this.exitHistoryRoom();
        return true;
      }
      if (hit?.kind === 'console' || this.historyRoom.isNearConsole(this.browserPos, 2.25)) {
        if (this.historyRoom.triggerCenterCrystal()) {
          this.updateHUD();
        }
        return true;
      }
      if (this.historySeatedIdx !== null) {
        this.standUpFromHistorySofa();
        return true;
      }
      return false;
    }

    // Secret Vault interactions (Lockpick pickup, Chest Prompt/Puzzle, Green Exit Crystal)
    if (this.inSecretRoom) {
      if (this.secretVault.isGasActive()) return false;
      if (
        this.secretVault.tryCollectLockpickNear(this.browserPos, 1.95) ||
        this.secretVault.tryCollectLockpickRay(cam.position, rayDir, 2.8)
      ) {
        this.rpg.addLockpicks(1);
        this.showFlashPrompt(
          i18n.lang.secret.lockpickCollected.replace('{count}', String(this.rpg.lockpicks)),
          1.7,
        );
        this.updateHUD();
        return true;
      }
      if (this.secretVault.lockPuzzle.mode !== 'hidden') {
        const act = this.secretVault.lockPuzzle.handlePointerDown(cam.position, rayDir);
        if (act.kind !== 'none') {
          const mapped = this.secretVault.mapPuzzleAction(act, (r) =>
            this.handleSecretChestAction(r),
          );
          if (mapped.kind !== 'none') this.handleSecretChestAction(mapped);
          return true;
        }
      }
      if (this.secretVault.isNearExitCrystal(this.browserPos, 2.7)) {
        this.exitSecretRoom();
        return true;
      }
      if (this.secretVault.isNearChest(this.browserPos, 3.2)) {
        const res = this.secretVault.openChestPrompt(this.rpg.lockpicks);
        if (res.kind !== 'none') {
          this.handleSecretChestAction(res);
        }
        return true;
      }
      return false;
    }

    // Summoned Personal Sanctuary Square Portal shortcut [E]
    const outerRealm: 'dungeon' | 'city' = this.inCity ? 'city' : 'dungeon';
    if (
      this.playerHome.worldPortalActive &&
      this.playerHome.isNearWorldPortal(this.browserPos, 2.1, outerRealm)
    ) {
      this.enterPlayerHome();
      return true;
    }
    if (
      this.multiplayer.isNearLockedRemotePortal(
        this.browserPos.x,
        this.browserPos.z,
        2.1,
        outerRealm,
      )
    ) {
      sfx.playUiError();
      this.showFlashPrompt(i18n.lang.home.noKeyForPortalFlash, 2.6);
      return true;
    }

    // Room 1 White History Portal shortcut [E] when active
    if (!this.inCity && this.dungeon.isRoom1HistoryBeamActive()) {
      const hBeam = this.dungeon.getRoom1HistoryBeamPosition(_vecB);
      if (Math.hypot(this.browserPos.x - hBeam.x, this.browserPos.z - hBeam.z) < 2.6) {
        this.enterHistoryRoom();
        return true;
      }
    }

    // Room 2 corner secret beam shortcut [E] when active
    if (!this.inCity && this.dungeon.isSecretBeamActive()) {
      const beamPos = this.dungeon.getSecretBeamPosition(_vecB);
      if (Math.hypot(this.browserPos.x - beamPos.x, this.browserPos.z - beamPos.z) < 2.6) {
        this.enterSecretRoom(this.dungeon.getSecretBeamRarity());
        return true;
      }
    }

    // Check portal shortcut key E in Room 7 or City
    if (!this.inCity && this.browserPos.distanceTo(this.dungeon.getPortalWorldPosition()) < 4.5) {
      this.teleportToCity();
      return true;
    }
    if (
      this.inCity &&
      Math.hypot(
        this.browserPos.x - this.city.returnPortalPos.x,
        this.browserPos.z - this.city.returnPortalPos.z,
      ) < 4.5
    ) {
      this.teleportToComplex();
      return true;
    }

    // Check Room 4 Customization Console tactile buttons first when aimed directly
    if (
      !this.inCity &&
      this.consoles.interactRay(
        cam.position,
        rayDir,
        this.multiplayer.localId,
        this.playerName,
      )
    ) {
      return true;
    }

    // Check nearest grabbable prop (including Room 5 Forge Podiums, Gym Weights & Benches!)
    _handAnchor.copy(cam.position).addScaledVector(rayDir, 0.8);
    const candidate = this.propsManager.findNearestGrabbable(_handAnchor, 0.65, cam.position, rayDir);
    if (candidate && !this.inCity) {
      const res = this.tryGrabPropWithStrengthCheck(
        candidate,
        'mouse',
        undefined,
        undefined,
        false,
        twoHandGrab,
      );
      if (res.looseHeld) {
        this.browserGrabHeld = candidate;
        this.browserGrabHands =
          twoHandGrab && this.rpg.handSlots.leftHand === null ? 2 : 1;
        this.localRig.setHandCurl('right', 0.92);
        this.localRig.setHandCurl('left', this.browserGrabHands === 2 ? 0.92 : 0);
      }
      return true;
    }

    // Check Lyra floating Quest Yes/No/Ask icons OR outstretched quest book handoff
    if (!this.inCity && this.forgeNpc && this.forgeNpc.group.visible) {
      const qZone = this.forgeNpc.raycastQuestUi(cam.position, rayDir);
      if (qZone && this.forgeNpc.handleQuestUiSelect(qZone, i18n.code)) {
        sfx.playChime(587.33);
        return true;
      }
      if (
        !fromMouseDown &&
        this.forgeNpc.isShowingAskBadge() &&
        this.forgeNpc.getDistanceTo(this.browserPos) < 6.0 &&
        this.forgeNpc.reopenDeclinedQuestOffer(i18n.code)
      ) {
        sfx.playChime(587.33);
        return true;
      }
      if (
        this.forgeNpc.canPlayerClaimOfferedBook(this.browserPos) &&
        this.tryClaimLyraBook()
      ) {
        return true;
      }
    }

    // Check Room 6 Moon Grass (starts 3s hold-to-gather on E or LMB)
    if (!this.inCity && this.moonGrass.group.visible) {
      const grassTarget = this.moonGrass.findBrowserTarget(this.browserPos, cam.position, rayDir);
      if (grassTarget) {
        if (fromMouseDown) {
          this.browserGatherMouseHeld = true;
        }
        return true;
      }
    }

    // Use Equipped Hand Weapon (Bow shoot / Orb throw / Melee swing / Shield bash)
    if (this.tryUseEquippedWeaponBrowser(cam, rayDir)) {
      return true;
    }

    // Bare-fist sharp punch in Browser mode when pointer-locked and empty-handed
    if (fromMouseDown && this.isPointerLocked() && !this.inCity && this.browserPunchCooldown <= 0) {
      this.browserPunchCooldown = 0.38;
      this.browserSwingTimer = 0.24;
      sfx.playSwing();
      this.awardAgilityStrike(false);
      if (this.slimes.group.visible) {
        for (const s of this.slimes.slimes) {
          if (!s.alive) continue;
          if (s.group.position.distanceTo(this.browserPos) < 2.6) {
            this.combatCooldownTimer = 8.0;
            const fistDmg = 6 + Math.floor(Math.random() * 4);
            this.slimes.applyDamage(s, fistDmg, rayDir, 35 + Math.round(this.rpg.strengthKg * 0.15));
            this.showFlashPrompt(`${i18n.lang.ui.damageLabel}: -${fistDmg}`, 0.9);
            break;
          }
        }
      }
      return true;
    }

    return false;
  }

  private completeMoonGrassHarvest(plantPos: THREE.Vector3) {
    const prevQuestStage = this.rpg.lyraQuestStage;
    const qty = this.rpg.rollMoonGrassQuantity(); // 20% x3, 40% x2, 40% x1
    const item = this.rpg.createMoonGrassItem(qty);
    const cardSnapshot = { ...item };
    const added = this.rpg.addLootToInventory(item);

    xb.core.camera.getWorldPosition(_vecC);
    this.lootCards.spawnSlimeLootCards(plantPos, _vecC, [cardSnapshot]);

    const summary = `${cardSnapshot.getName()} ×${cardSnapshot.count}`;
    this.showFlashPrompt(
      i18n.lang.loot.lootCollectedFlash.replace('{items}', summary),
      2.6,
    );
    if (!added) {
      this.showFlashPrompt(i18n.lang.loot.inventoryFullLootFlash, 3.0);
    } else if (
      prevQuestStage === 'herbs5_active' &&
      this.rpg.lyraQuestStage === 'herbs5_ready_handin'
    ) {
      this.showFlashPrompt(i18n.lang.npc.questHerbsReadyHandoff, 3.8);
    } else if (this.rpg.lyraQuestStage === 'herbs5_active') {
      this.showFlashPrompt(
        i18n.lang.npc.questHerbsProgress.replace('{count}', String(this.rpg.slimeQuestKills)),
        2.6,
      );
    }
    const unlockedPlants = this.rpg.recordPlantHarvested(qty);
    if (this.inVR) {
      this.triggerVRHaptics(0.65, 85);
    }
    if (unlockedPlants.length > 0) {
      this.handleUnlockedAchievements(unlockedPlants);
    }
    this.updateHUD();
  }

  private tryClaimLyraBook(): boolean {
    const res = this.rpg.claimLyraBookReward();
    if (!res.ok || !res.bookItem || !res.questCompleted) {
      sfx.playUiError();
      if (res.reason === 'notEnoughHerbs') {
        this.showFlashPrompt(
          i18n.lang.npc.needMoreHerbsFlash.replace(
            '{count}',
            String(this.rpg.countInventoryTemplate('moon_grass')),
          ),
          3.2,
        );
      } else {
        this.showFlashPrompt(i18n.lang.loot.inventoryFullLootFlash, 2.8);
      }
      return false;
    }

    const cam = xb.core.camera;
    cam.getWorldPosition(_vecC);
    _forward.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
    if (_forward.lengthSq() < 0.001) _forward.set(0, 0, -1);
    _forward.normalize();
    _right.set(1, 0, 0).applyQuaternion(cam.quaternion).setY(0);
    if (_right.lengthSq() < 0.001) _right.set(1, 0, 0);
    _right.normalize();

    const sideCardPos = _vecD
      .copy(_vecC)
      .addScaledVector(_forward, 0.72)
      .addScaledVector(_right, 0.42)
      .add(new THREE.Vector3(0, -0.06, 0));

    if (res.rewardKind === 'bag') {
      this.lootCards.spawnInspectCard(res.bookItem, sideCardPos, _vecC);
    } else {
      this.lootCards.spawnBookCard(res.bookItem, sideCardPos, _vecC);
    }
    this.forgeNpc.announceBookClaimed(i18n.code, res.questCompleted);
    sfx.playChime(659.25);
    sfx.playChime(880);
    if (this.inVR) {
      this.triggerVRHaptics(0.65, 110);
    }
    if (res.rewardKind === 'bag') {
      this.showFlashPrompt(
        i18n.lang.npc.bagClaimedFlash.replace('{bag}', res.bookItem.getName()),
        4.2,
      );
    } else {
      this.showFlashPrompt(
        i18n.lang.npc.bookClaimedFlash.replace('{book}', res.bookItem.getName()),
        4.0,
      );
    }
    this.updateHUD();
    return true;
  }

  private castActiveConstructedSkill() {
    if (this.activeSkillCooldown > 0) {
      sfx.playUiError();
      this.showFlashPrompt(
        i18n.lang.rpg.skillCooldownFlash.replace('{sec}', String(Math.ceil(this.activeSkillCooldown))),
        1.4,
      );
      return;
    }

    const activeSkill = this.rpg.activeConstructedSkill;
    if (!activeSkill) {
      sfx.playUiError();
      this.showFlashPrompt(i18n.lang.rpg.activeSkillNone, 2.4);
      return;
    }

    if (activeSkill === 'aether_gather') {
      this.activeSkillCooldown = 5.0;
      const gain = 30;
      this.playerAether = Math.min(this.playerMaxAether, this.playerAether + gain);
      xb.core.camera.getWorldPosition(_vecC);
      this._heartPos.set(_vecC.x, _vecC.y - 0.34, _vecC.z);
      this.moonGrassHealing.spawnAetherGatherBurst(this._heartPos, 48);
      sfx.playChime(587.33);
      sfx.playChime(880);
      this.vitalsHud.setVitals(this.playerHp, this.playerAether, this.playerMaxHp, this.playerMaxAether);
      this.showFlashPrompt(i18n.lang.rpg.aetherGatherCastFlash, 2.4);
      if (this.inVR) this.triggerVRHaptics(0.55, 95);
      return;
    }

    if (activeSkill === 'mob_summon') {
      if (this.inCity || this.inSecretRoom || this.inHistoryRoom || this.inPlayerHome) {
        sfx.playUiError();
        return;
      }
      if (!this.rpg.boundSummonMob || !this.rpg.isMobFullyStudied(this.rpg.boundSummonMob)) {
        sfx.playUiError();
        this.showFlashPrompt(i18n.lang.rpg.summonNeedMobFlash, 2.8);
        return;
      }
      const cost = 25;
      if (this.playerAether < cost) {
        sfx.playUiError();
        this.showFlashPrompt(i18n.lang.rpg.summonNeedAetherFlash, 2.0);
        return;
      }
      this.playerAether -= cost;
      this.activeSkillCooldown = 5.0;
      const cam = xb.core.camera;
      cam.getWorldPosition(_vecC);
      _forward.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
      if (_forward.lengthSq() < 0.001) _forward.set(0, 0, -1);
      _forward.normalize();
      const spawnPos = _vecD.copy(_vecC).addScaledVector(_forward, 2.2);
      spawnPos.y = 0;
      this.slimes.spawnAlliedSlime(spawnPos);
      this.moonGrassHealing.spawnSkillStudyBurst(spawnPos.clone().setY(0.5), 32);
      sfx.playChime(659.25);
      sfx.playChime(987.77);
      this.vitalsHud.setVitals(this.playerHp, this.playerAether, this.playerMaxHp, this.playerMaxAether);
      this.showFlashPrompt(
        i18n.lang.rpg.summonMobCastFlash.replace('{mob}', i18n.lang.codex.slimeName),
        2.6,
      );
      if (this.inVR) this.triggerVRHaptics(0.65, 110);
      return;
    }

    if (activeSkill === 'fireMagic') {
      if (this.inCity || this.inSecretRoom || this.inHistoryRoom || this.inPlayerHome) {
        sfx.playUiError();
        return;
      }
      const cost = 15;
      if (this.playerAether < cost) {
        sfx.playUiError();
        this.showFlashPrompt(i18n.lang.rpg.summonNeedAetherFlash, 2.0);
        return;
      }
      this.playerAether -= cost;
      this.activeSkillCooldown = 2.5;
      const cam = xb.core.camera;
      cam.getWorldPosition(_vecC);
      _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
      const origin = this._bowOrigin
        .copy(_vecC)
        .addScaledVector(_rayDir, 0.65);
      origin.y -= 0.08;
      _throwVel.copy(_rayDir).multiplyScalar(12.2);
      _throwVel.y += 2.4;
      this.propsManager.launchThrownOrb(origin, _throwVel);
      this.vitalsHud.setVitals(this.playerHp, this.playerAether, this.playerMaxHp, this.playerMaxAether);
      this.showFlashPrompt(i18n.lang.rpg.fireBurstCastFlash, 1.8);
      if (this.inVR) this.triggerVRHaptics(0.55, 85);
      return;
    }

    // Weapon combat mastery surge (+25% weapon damage for 8s)
    this.activeSkillCooldown = 12.0;
    this.masterySurgeTimer = 8.0;
    xb.core.camera.getWorldPosition(_vecC);
    this._heartPos.set(_vecC.x, _vecC.y - 0.34, _vecC.z);
    this.moonGrassHealing.spawnSkillStudyBurst(this._heartPos, 42);
    sfx.playChime(659.25);
    sfx.playChime(880);
    const skillName = this.rpg.skills[activeSkill]?.getName() ?? String(activeSkill);
    this.showFlashPrompt(
      i18n.lang.rpg.masterySurgeCastFlash.replace('{skill}', skillName),
      2.8,
    );
    if (this.inVR) this.triggerVRHaptics(0.6, 95);
  }

  private tryFeedMoonGrassToSlimeBrowser(): boolean {
    if (this.inCity || this.inSecretRoom || this.inHistoryRoom || this.inPlayerHome || !this.slimes.group.visible) {
      return false;
    }
    const playerXZ = this.getCurrentPlayerXZ(_playerXZ);
    let bestSlime = null;
    let bestDist = 3.8;
    for (const s of this.slimes.slimes) {
      if (!s.alive) continue;
      const d = Math.hypot(s.group.position.x - playerXZ.x, s.group.position.z - playerXZ.z);
      if (d < bestDist) {
        bestDist = d;
        bestSlime = s;
      }
    }
    if (!bestSlime) return false;

    const cons = this.rpg.consumeInventoryItem(null, 'moon_grass');
    if (!cons.consumed) {
      sfx.playUiError();
      return true;
    }
    if (this.slimes.healSlimeWithMoonGrass(bestSlime)) {
      const codexRes = this.rpg.recordMobInteraction('slime', 'healed');
      this.showFlashPrompt(i18n.lang.codex.moonGrassSlimeHealFlash, 2.4);
      if (codexRes.newlyDiscovered) {
        this.showFlashPrompt(
          i18n.lang.codex.discoveredFlash.replace('{name}', i18n.lang.codex.slimeName),
          3.0,
        );
      }
      this.updateHUD();
    }
    return true;
  }

  private consumeConsumableFromCard(card: LootCardInstance) {
    const tid = card.item.templateId;
    if (tid === 'book_aether_gather' || tid === 'book_summon_mob') {
      const skillId = tid === 'book_aether_gather' ? 'aether_gather' : 'mob_summon';
      const learnRes = this.rpg.learnSkillFromBook(skillId, card.item, tid);
      if (!learnRes.learned) return;

      card.group.getWorldPosition(this._cardBurstPos);
      this.moonGrassHealing.spawnSkillStudyBurst(this._cardBurstPos, 64);

      this.lootCards.closeCard(card);
      if (this.browserActivateCard === card) this.browserActivateCard = null;
      if (this.browserGrabCard === card) this.browserGrabCard = null;
      if (this.vrActivateCards.left === card) this.vrActivateCards.left = null;
      if (this.vrActivateCards.right === card) this.vrActivateCards.right = null;

      sfx.playChime(783.99);
      sfx.playChime(1046.5);
      if (this.inVR) this.triggerVRHaptics(0.8, 140);
      const skillTitle =
        skillId === 'aether_gather'
          ? i18n.lang.rpg.aetherGatherName
          : i18n.lang.rpg.summonMobName;
      this.showFlashPrompt(
        i18n.lang.loot.skillLearnedFlash.replace('{name}', skillTitle),
        4.2,
      );
      this.updateHUD();
      return;
    }

    if (tid !== 'moon_grass') return;
    const { consumed, remainingCount } = this.rpg.consumeInventoryItem(
      card.item,
      'moon_grass',
    );
    if (!consumed) return;

    this.lootCards.syncCardMeta(card);
    if (remainingCount <= 0) {
      this.lootCards.closeCard(card);
      if (this.browserActivateCard === card) this.browserActivateCard = null;
      if (this.vrActivateCards.left === card) this.vrActivateCards.left = null;
      if (this.vrActivateCards.right === card) this.vrActivateCards.right = null;
    }

    xb.core.camera.getWorldPosition(_vecC);
    this._heartPos.set(_vecC.x, _vecC.y - 0.34, _vecC.z);
    this.moonGrassHealing.activateMoonGrass(this._heartPos);
    this.showFlashPrompt(i18n.lang.loot.moonGrassUsedFlash, 2.3);
    if (this.inVR) {
      this.triggerVRHaptics(0.7, 95);
    }
  }

  private dropLootFromCard(card: LootCardInstance) {
    const { removed, remainingCount, wasEquipped } = this.rpg.extractItemForWorldDrop(card.item);
    if (!removed) {
      sfx.playUiError();
      return;
    }

    this.lootCards.syncCardMeta(card);
    if (remainingCount <= 0) {
      this.lootCards.closeCard(card);
      if (this.browserGrabCard === card) this.browserGrabCard = null;
      if (this.browserActivateCard === card) this.browserActivateCard = null;
      if (this.vrActivateCards.left === card) this.vrActivateCards.left = null;
      if (this.vrActivateCards.right === card) this.vrActivateCards.right = null;
    }
    if (wasEquipped) {
      this.syncEquippedHandVisuals();
    }

    const cam = xb.core.camera;
    cam.getWorldPosition(_vecC);
    _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    const spawnPos = _vecA
      .copy(_vecC)
      .addScaledVector(_rayDir, 0.95);
    spawnPos.y = Math.max(this.currentFloorY + 0.42, _vecC.y - 0.34);

    _throwVel.copy(_rayDir).multiplyScalar(2.35);
    _throwVel.y += 1.25;

    if (removed.category === 'weapon' && removed.weaponKind) {
      this.propsManager.spawnDroppedWeapon(
        removed,
        spawnPos,
        cam.quaternion,
        _throwVel,
        'rightHand',
      );
    } else if (
      removed.templateId === 'book_aether_gather' ||
      removed.templateId === 'book_summon_mob'
    ) {
      this.propsManager.spawnDroppedBook(removed, spawnPos, cam.quaternion, _throwVel);
    } else {
      this.propsManager.spawnDroppedLootCapsule(removed, spawnPos, _throwVel);
    }

    this.notifyForgeNpcSound('drop', spawnPos);
    this.showFlashPrompt(
      i18n.lang.loot.droppedToWorldFlash.replace('{name}', removed.getName()),
      2.2,
    );
    if (this.inVR) {
      this.triggerVRHaptics(0.55, 75);
    }
    this.updateHUD();
  }

  private tryUseEquippedWeaponBrowser(cam: THREE.Camera, rayDir: THREE.Vector3): boolean {
    const rightItem = this.rpg.handSlots.rightHand;
    const leftItem = this.rpg.handSlots.leftHand;
    const weaponItem =
      rightItem?.weaponKind ? rightItem : leftItem?.weaponKind ? leftItem : null;
    if (!weaponItem?.weaponKind) return false;

    const kind = weaponItem.weaponKind;
    const spec = WEAPON_SPECS[kind];

    if (kind === 'bow') {
      if (!this.rpg.consumeArrow()) {
        sfx.playUiError();
        this.showFlashPrompt(i18n.lang.rpg.outOfArrowsFlash, 2.0);
        return true;
      }
      const origin = this._bowOrigin
        .copy(cam.position)
        .addScaledVector(rayDir, 0.65)
        .add(new THREE.Vector3(0, -0.06, 0));
      const vel = this._bowAimDir.copy(rayDir).multiplyScalar(28);
      vel.y += 1.2;
      this.propsManager.spawnArrowProjectile(origin, vel);
      return true;
    }

    if (kind === 'orb') {
      const handKey = rightItem?.weaponKind === 'orb' ? 'rightHand' : 'leftHand';
      if (!this.rpg.consumeOrbFromHand(handKey)) return false;
      const origin = this._bowOrigin
        .copy(cam.position)
        .addScaledVector(rayDir, 0.65)
        .add(new THREE.Vector3(0, -0.1, 0));
      _throwVel.copy(rayDir).multiplyScalar(11.5);
      _throwVel.y += 2.8;
      this.propsManager.launchThrownOrb(origin, _throwVel);
      return true;
    }

    // Melee weapons (Sword, Dagger, Staff, Axe, Mace, Shield)
    this.browserSwingTimer = 0.24;
    if (kind === 'shield') sfx.playShieldBlock();
    else sfx.playSwing();
    if (this.browserPunchCooldown <= 0) {
      this.browserPunchCooldown = 0.36;
      this.awardAgilityStrike(true);
    }

    if (this.slimes.group.visible) {
      for (const s of this.slimes.slimes) {
        if (!s.alive) continue;
        const dist = s.group.position.distanceTo(this.browserPos);
        if (dist < 3.4) {
          this.combatCooldownTimer = 8.0;
          const baseDmg = Math.round(spec.dmgMin + Math.random() * (spec.dmgMax - spec.dmgMin));
          const dmg = this.masterySurgeTimer > 0 ? Math.round(baseDmg * 1.25) : baseDmg;
          const impactKg =
            kind === 'shield'
              ? SHIELD_BASH_IMPACT_KG
              : spec.impactForceKg + Math.round(this.rpg.strengthKg * 0.25);
          const actual = this.slimes.applyDamage(s, dmg, rayDir, impactKg);
          this.awardSkillDamage(spec.skillKey, actual);
          this.showFlashPrompt(
            kind === 'shield'
              ? `${i18n.lang.rpg.shieldBashFlash} -${dmg}`
              : `${i18n.lang.ui.damageLabel}: -${dmg}`,
            1.15,
          );
          break;
        }
      }
    }
    return true;
  }

  public applyPlayerImpact(
    impactKg: number,
    direction: THREE.Vector3,
    upwardLift = 0.35,
  ) {
    const playerMassKg = 75 + this.rpg.getEquippedWeightKg();
    const ratio = impactKg / Math.max(30, playerMassKg);
    if (direction.lengthSq() > 0.0001) {
      _hitDir.copy(direction).setY(0).normalize();
      const horiz = THREE.MathUtils.clamp(ratio * 7.2, 1.4, 24.0);
      this.playerPhysicsVel.x += _hitDir.x * horiz;
      this.playerPhysicsVel.z += _hitDir.z * horiz;
    }
    if (ratio >= 0.75) {
      const lift = THREE.MathUtils.clamp(ratio * 4.2 * (0.55 + upwardLift), 2.1, 11.5);
      this.playerPhysicsVel.y = Math.max(this.playerPhysicsVel.y, lift);
    }
  }

  private triggerVRHaptics(intensity: number, durationMs: number) {
    if (!this.inVR || !(xb.core.renderer instanceof THREE.WebGLRenderer)) return;
    const session = xb.core.renderer.xr.getSession();
    if (!session) return;
    for (const source of session.inputSources) {
      const actuators = (
        source.gamepad as (Gamepad & {
          hapticActuators?: { pulse: (val: number, dur: number) => Promise<boolean> }[];
        }) | null
      )?.hapticActuators;
      if (actuators && actuators[0] && typeof actuators[0].pulse === 'function') {
        void actuators[0].pulse(THREE.MathUtils.clamp(intensity, 0.1, 1), durationMs).catch(() => {});
      }
    }
  }

  private handlePlayerHitBySlime(
    rawDamage: number,
    slimePos: THREE.Vector3,
    slimeMassKg: number,
    enemyLevel = 2,
  ) {
    const codexHit = this.rpg.recordMobInteraction('slime', 'attackedBy');
    if (codexHit.newlyDiscovered) {
      this.showFlashPrompt(
        i18n.lang.codex.discoveredFlash.replace('{name}', i18n.lang.codex.slimeName),
        3.0,
      );
    }

    const dodgePct = this.rpg.getDodgeChancePct(enemyLevel);
    if (Math.random() * 100 < dodgePct) {
      this.combatCooldownTimer = 8.0;
      sfx.playSwing();
      if (this.inVR) {
        this.triggerVRHaptics(0.22, 45);
      }
      this.showFlashPrompt(
        i18n.lang.rpg.dodgedHitFlash.replace('{chance}', dodgePct.toFixed(1)),
        1.35,
      );
      return;
    }

    const combat = this.rpg.getWeaponCombatStats();
    const mitigation = combat.defense > 0 ? Math.round(combat.defense * 0.22) : 0;
    const dmg = Math.max(combat.defense > 0 ? 12 : rawDamage, rawDamage - mitigation);

    this.playerHp = Math.max(0, this.playerHp - dmg);
    this.combatCooldownTimer = 8.0;
    sfx.playSlimeHit();
    this.triggerVRHaptics(0.7, 150);

    const playerXZ = this.getCurrentPlayerXZ(_playerXZ);
    _hitDir.set(playerXZ.x - slimePos.x, 0, playerXZ.z - slimePos.z);
    if (_hitDir.lengthSq() < 0.001) _hitDir.set(0, 0, 1);
    this.applyPlayerImpact(slimeMassKg * 0.85, _hitDir, 0.2);

    this.showFlashPrompt(`${i18n.lang.rpg.slimeHitFlash}: -${dmg} HP`, 1.2);

    if (this.playerHp <= 0) {
      this.showFlashPrompt(i18n.lang.rpg.respawnFlash, 3.2);
      this.resetPlayerToRoom1();
    }
  }

  private resetPlayerToRoom1() {
    if (this.inSecretRoom) {
      this.inSecretRoom = false;
      this.secretVault.group.visible = false;
      this.secretVault.resetAtmosphere();
      this.dungeon.group.visible = true;
      this.propsManager.group.visible = true;
      this.consoles.group.visible = true;
      this.slimes.group.visible = true;
      this.moonGrass.group.visible = true;
      this.mirrors.group.visible = true;
      this.room1Card.visible = true;
      this.room7Card.visible = true;
      this.multiplayer.group.visible = true;
      this.forgeNpc.group.visible = true;
      xb.core.scene.background = new THREE.Color(0x070d1e);
      xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);
    }
    if (this.inHistoryRoom) {
      this.historySeatedIdx = null;
      this.localRig.setSeated(false);
      this.inHistoryRoom = false;
      this.historyRoom.group.visible = false;
      this.historyRoom.resetState();
      this.hemiLight.intensity = 1.35;
      this.dirLight.intensity = 1.15;
      this.dungeon.group.visible = true;
      this.propsManager.group.visible = true;
      this.consoles.group.visible = true;
      this.slimes.group.visible = true;
      this.moonGrass.group.visible = true;
      this.mirrors.group.visible = true;
      this.room1Card.visible = true;
      this.room7Card.visible = true;
      this.multiplayer.group.visible = true;
      this.forgeNpc.group.visible = true;
      xb.core.scene.background = new THREE.Color(0x070d1e);
      xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);
    }
    if (this.inPlayerHome) {
      this.inPlayerHome = false;
      this.playerHome.group.visible = false;
      this.dungeon.group.visible = true;
      this.propsManager.group.visible = true;
      this.consoles.group.visible = true;
      this.slimes.group.visible = true;
      this.moonGrass.group.visible = true;
      this.mirrors.group.visible = true;
      this.room1Card.visible = true;
      this.room7Card.visible = true;
      this.multiplayer.group.visible = true;
      this.forgeNpc.group.visible = true;
      xb.core.scene.background = new THREE.Color(0x070d1e);
      xb.core.scene.fog = new THREE.FogExp2(0x091124, 0.0085);
    }
    this.playerHome.dismissWorldPortal();
    this.playerHome.clearReturnAnchor();
    this.vitalsHud.setVaultTimer(null);
    if (this.inCity) this.teleportToComplex();
    this.propsManager.recallAllDroppedWeapons();
    this.secretFreeProgress = [];
    this.dungeon.clearSecretBeam();
    const spawn = this.dungeon.getRandomSpawnPosition();
    this.initialSpawnPos.copy(spawn);
    this.currentFloorY = spawn.y;
    this.playerPhysicsVel.set(0, 0, 0);
    this.playerAirY = 0;
    this.playerHp = this.playerMaxHp;
    this.playerMaxAether = this.greenCrystal.owned ? 110 : 10;
    this.playerAether = this.playerMaxAether;
    this.moonGrassHealing.clearBuffs();
    this.browserActivateCard = null;
    this.vrActivateCards.left = null;
    this.vrActivateCards.right = null;
    this.vitalsHud.setVitals(this.playerHp, this.playerAether, this.playerMaxHp, this.playerMaxAether);
    this.soulCrystal.resetWorldState();
    this.greenCrystal.resetWorldState();
    if (!this.soulCrystal.owned) {
      this.languageChosen = false;
      this.redrawRoom1WelcomeSign(LANGUAGES.en.ui.controlsHint);
    }
    this.portalDwellTime = 0;
    this.portalRandomizedThisVisit = false;
    this.portalResetThisVisit = false;
    this.propsManager.setPortalLabelOverride('');
    this.syncConsoleAccess();
    this.browserPos.set(spawn.x, 1.68 + spawn.y, spawn.z);
    this.browserYaw = 0;
    this.browserPitch = -0.04;
    if (this.inVR) {
      this.vrAnchorPos.set(spawn.x, spawn.y, spawn.z);
      this.vrYawOffset = 0;
      this.applyVRReferenceSpaceOffset();
    } else {
      xb.core.camera.position.copy(this.browserPos);
      xb.core.camera.rotation.set(this.browserPitch, this.browserYaw, 0);
    }
    this.vitalsHud.snapToCamera(xb.core.camera);
  }

  private showFlashPrompt(msg: string, duration: number) {
    this.promptFlashMsg = msg;
    this.promptFlashTimer = duration;
  }

  // =========================================================================
  // MAIN FRAME UPDATE LOOP (VR + Browser + Combat + IK + 30 Players)
  // =========================================================================
  public override update() {
    const dt = Math.min(0.05, xb.getDeltaTime() || 0.016);
    this.elapsed += dt;
    if (this.portalCooldown > 0) this.portalCooldown = Math.max(0, this.portalCooldown - dt);
    if (this.browserSwingTimer > 0) this.browserSwingTimer = Math.max(0, this.browserSwingTimer - dt);
    if (this.promptFlashTimer > 0) this.promptFlashTimer = Math.max(0, this.promptFlashTimer - dt);
    if (this.vrSwingCooldown > 0) this.vrSwingCooldown = Math.max(0, this.vrSwingCooldown - dt);
    if (this.browserPunchCooldown > 0) this.browserPunchCooldown = Math.max(0, this.browserPunchCooldown - dt);
    if (this.combatCooldownTimer > 0) this.combatCooldownTimer = Math.max(0, this.combatCooldownTimer - dt);
    if (this.coopPullTimer > 0) {
      this.coopPullTimer = Math.max(0, this.coopPullTimer - dt);
      if (this.coopPullTimer === 0) this.coopPullPropId = null;
    }

    let moveSpeed = 0;

    if (this.inVR) {
      moveSpeed = this.updateVRLocomotionAndHands(dt);
    } else if (this.browserActive) {
      moveSpeed = this.updateBrowserLocomotion(dt);
    }

    if (moveSpeed > 0.55) {
      const sprint = moveSpeed > 6.5;
      const stride = sprint ? 1.6 : 1.48;
      this.footstepDist += moveSpeed * dt;
      if (this.footstepDist >= stride) {
        this.footstepDist %= stride;
        sfx.playFootstep(sprint, this.inCity ? 'city' : 'dungeon');
      }
    } else {
      this.footstepDist = 0.9; // Trigger first step promptly when starting to walk
    }

    // Update World Animations & Calm Music State
    const playerXZ = this.getCurrentPlayerXZ(_playerXZ);
    if (this.inSecretRoom) {
      this.secretVault.update(
        this.elapsed,
        dt,
        playerXZ,
        this.rpg.lockpicks,
        this.inVR ? this.vrHandPoses : undefined,
        (res) => this.handleSecretChestAction(res),
        () => {
          this.rpg.addLockpicks(1);
          this.showFlashPrompt(
            i18n.lang.secret.lockpickCollected.replace('{count}', String(this.rpg.lockpicks)),
            1.7,
          );
          this.updateHUD();
        },
        () => this.exitSecretRoom(),
        () => {
          sfx.playGasFill();
          this.showFlashPrompt(i18n.lang.secret.gasWarningFlash, 4.2);
          this.triggerVRHaptics(0.9, 450);
        },
        () => {
          this.playerHp = 0;
          sfx.playGasDeath();
          this.showFlashPrompt(i18n.lang.secret.gasDeathFlash, 4.6);
          this.resetPlayerToRoom1();
        },
      );
      if (this.inSecretRoom) {
        this.vitalsHud.setVaultTimer(this.secretVault.getRemainingSeconds());
        if (this.secretVault.isGasActive()) {
          const g = this.secretVault.getGasProgress();
          if (xb.core.scene.background instanceof THREE.Color) {
            xb.core.scene.background.copy(_gasBgFrom).lerp(_gasBgTo, g);
          }
          if (xb.core.scene.fog instanceof THREE.FogExp2) {
            xb.core.scene.fog.color.copy(_gasFogFrom).lerp(_gasFogTo, g);
            xb.core.scene.fog.density = 0.008 + g * 0.165;
          }
          const targetCapHp = Math.max(1, this.playerMaxHp * (1 - g * 0.96));
          this.playerHp = Math.min(this.playerHp, targetCapHp);
          if (this.inVR && Math.floor(this.elapsed * 4) !== Math.floor((this.elapsed - dt) * 4)) {
            this.triggerVRHaptics(0.55 + g * 0.4, 110);
          }
        } else if (this.secretVault.isNearExitCrystal(playerXZ, 1.45)) {
          this.exitSecretRoom();
        }
      }
    } else if (this.inHistoryRoom) {
      this.historyRoom.update(
        this.elapsed,
        dt,
        this.inVR ? this.vrHandPoses : undefined,
        () => {
          this.updateHUD();
        },
        () => this.exitHistoryRoom(),
        (seatIdx) => this.seatPlayerInHistoryRoom(seatIdx),
      );
      if (this.inHistoryRoom) {
        const mult = this.historyRoom.getGlobalLightMultiplier();
        this.hemiLight.intensity = 1.35 * mult;
        this.dirLight.intensity = 1.15 * mult;

        const dp = this.historyRoom.getDimProgress();
        if (xb.core.scene.background instanceof THREE.Color) {
          xb.core.scene.background.copy(_histBgFrom).lerp(_histBgTo, dp);
        }
        if (xb.core.scene.fog instanceof THREE.FogExp2) {
          xb.core.scene.fog.color.copy(_histFogFrom).lerp(_histFogTo, dp);
        }

        if (this.historySeatedIdx === null && this.historyRoom.isNearExit(playerXZ, 1.85)) {
          this.exitHistoryRoom();
        }
      }
    } else if (this.inPlayerHome) {
      xb.core.camera.getWorldPosition(_vecC);
      this.playerHome.update(this.elapsed, dt, _vecC);
      if (this.playerHome.isNearExitPortal(playerXZ, 1.35)) {
        this.exitPlayerHome();
      }
    } else if (!this.inSecretRoom && !this.inHistoryRoom && !this.inCity) {
      this.dungeon.update(this.elapsed, dt, playerXZ);
      const zone = this.dungeon.currentZoneIdx;

      this.mirrors.group.visible = zone >= 3 && zone <= 5;
      this.consoles.group.visible = zone >= 2 && zone <= 6;
      this.slimes.group.visible = zone >= 6;
      this.moonGrass.group.visible = zone >= 6;
      this.room1Card.visible = zone <= 2;
      this.room7Card.visible = zone >= 8;

      if (this.mirrors.group.visible) {
        this.mirrors.update(xb.core.camera);
      }

      if (this.slimes.group.visible) {
        this.slimes.update(
          this.elapsed,
          dt,
          playerXZ,
          this.moonGrass,
          (dmg, slimePos, slimeMassKg, slimeLevel) => {
            this.handlePlayerHitBySlime(dmg, slimePos, slimeMassKg, slimeLevel);
          },
        );
      }

      // Browser hold-E / hold-LMB 3-second Moon Grass gathering
      if (
        !this.inVR &&
        this.browserActive &&
        this.moonGrass.group.visible &&
        !this.browserGrabHeld &&
        (this.keys.has('KeyE') || this.browserGatherMouseHeld)
      ) {
        const cam = xb.core.camera;
        _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
        const target = this.moonGrass.findBrowserTarget(this.browserPos, cam.position, _rayDir);
        if (target && this.moonGrass.advanceGather(target, dt)) {
          this.browserGatherMouseHeld = false;
          this.completeMoonGrassHarvest(target.pos);
        }
      }
      this.moonGrass.update(this.elapsed, dt);

      this.syncConsoleAccess();
      if (this.consoles.group.visible) {
        let vrConsoleHands: { left: THREE.Vector3; right: THREE.Vector3 } | undefined;
        if (this.inVR) {
          this.vrConsoleHandsScratch.left.copy(this.vrHandPoses.left.pos);
          this.vrConsoleHandsScratch.right.copy(this.vrHandPoses.right.pos);
          vrConsoleHands = this.vrConsoleHandsScratch;
        }
        this.consoles.update(
          dt,
          this.elapsed,
          this.multiplayer.localId,
          this.playerName,
          playerXZ,
          this.inCity,
          vrConsoleHands,
        );
      }

      this.updatePropsAndHandTargets(dt);
      this.updateRoom4PortalDwell(playerXZ, dt);
      if (this.forgeNpc) {
        this.forgeNpc.syncQuestState(
          this.rpg.lyraQuestStage,
          this.rpg.slimeQuestKills,
          this.rpg.slimeQuestTarget,
        );
        const heldLabel =
          this.rpg.handSlots.rightHand?.getName() ??
          this.rpg.handSlots.leftHand?.getName() ??
          this.browserGrabHeld?.getLabel() ??
          'none';
        const peers: NpcRemotePeerInfo[] = this.multiplayer.getPeersSnapshot();
        this.forgeNpc.update({
          elapsed: this.elapsed,
          dt,
          dungeon: this.dungeon,
          playerPos: playerXZ,
          playerVel: this.playerPhysicsVel,
          playerLang: i18n.code,
          playerName: this.playerName,
          playerHasSoulCrystal: this.soulCrystal.owned,
          playerCompletedQuests: this.rpg.getCompletedQuestTags(),
          playerDeclinedQuests: this.rpg.getDeclinedQuestTags(),
          playerActiveQuestId: this.rpg.activeQuestId,
          nextAvailableQuest: this.rpg.getNextAvailableLyraQuest(true),
          allQuestsDone: this.rpg.hasCompletedAllLyraQuests(),
          cameraPos: xb.core.camera.position,
          heldItemLabel: heldLabel,
          playerActiveInDungeon: this.inVR || this.browserActive,
          remotePeers: peers,
          props: this.propsManager.props,
        });
      }
      if (this.slimes.group.visible) {
        this.checkSlimeCombatHits();
        // Check dropped world Moon Grass capsules touching any alive slime -> heal slime & enroll Codex
        for (let i = this.propsManager.props.length - 1; i >= 0; i--) {
          const p = this.propsManager.props[i];
          if (
            p.kind === 'lootCapsule' &&
            p.lootCapsuleItem?.templateId === 'moon_grass' &&
            p.mesh.visible &&
            !p.isHeld
          ) {
            for (const s of this.slimes.slimes) {
              if (!s.alive) continue;
              if (p.mesh.position.distanceTo(s.group.position) < 1.05) {
                if (this.slimes.healSlimeWithMoonGrass(s)) {
                  this.propsManager.consumeDroppedLootCapsule(p);
                  const codexRes = this.rpg.recordMobInteraction('slime', 'healed');
                  this.showFlashPrompt(i18n.lang.codex.moonGrassSlimeHealFlash, 2.4);
                  if (codexRes.newlyDiscovered) {
                    this.showFlashPrompt(
                      i18n.lang.codex.discoveredFlash.replace('{name}', i18n.lang.codex.slimeName),
                      3.0,
                    );
                  }
                }
                break;
              }
            }
          }
        }
      }

      // Auto-teleport when stepping into active Room 1 White History Portal Beam
      if (this.dungeon.isRoom1HistoryBeamActive()) {
        const hbPos = this.dungeon.getRoom1HistoryBeamPosition(_vecB);
        if (Math.hypot(playerXZ.x - hbPos.x, playerXZ.z - hbPos.z) < 1.25) {
          this.enterHistoryRoom();
        }
      }

      // Auto-teleport when stepping into active Room 2 Secret Light Beam
      if (this.dungeon.isSecretBeamActive()) {
        const beamPos = this.dungeon.getSecretBeamPosition(_vecB);
        if (Math.hypot(playerXZ.x - beamPos.x, playerXZ.z - beamPos.z) < 1.25) {
          this.enterSecretRoom(this.dungeon.getSecretBeamRarity());
        }
      }

      // Auto-teleport when walking directly into Room 7 Portal
      const portalPos = this.dungeon.getPortalWorldPosition();
      if (Math.hypot(playerXZ.x - portalPos.x, playerXZ.z - portalPos.z) < 2.25) {
        this.teleportToCity();
      }
    } else if (!this.inSecretRoom && !this.inHistoryRoom && this.inCity) {
      this.dungeon.tickSecretBeamTimer(dt);
      this.city.update(this.elapsed, dt);
      if (Math.hypot(playerXZ.x - this.city.returnPortalPos.x, playerXZ.z - this.city.returnPortalPos.z) < 2.2) {
        this.teleportToComplex();
      }
    }

    if (this.inSecretRoom || this.inHistoryRoom || this.inPlayerHome || this.inCity) {
      this.propsManager.tickHistoryVaseReset(dt);
    }

    // Summoned Personal Sanctuary Square Portal 10s post-entry timer, walk-in enter, and VR both-palms-up dual-fist detection
    this.homePortalGestureCooldown = Math.max(0, this.homePortalGestureCooldown - dt);
    const activeOuterRealm: 'dungeon' | 'city' = this.inPlayerHome
      ? this.homeReturnRealm
      : this.inCity
        ? 'city'
        : 'dungeon';
    this.playerHome.updateWorldPortal(
      this.elapsed,
      dt,
      activeOuterRealm,
      this.inPlayerHome || this.inSecretRoom || this.inHistoryRoom,
    );
    if (!this.inPlayerHome && !this.inSecretRoom && !this.inHistoryRoom) {
      if (this.playerHome.isNearWorldPortal(playerXZ, 1.15, activeOuterRealm)) {
        this.enterPlayerHome();
      } else if (
        this.inVR &&
        this.soulCrystal.owned &&
        this.greenCrystal.owned &&
        this.soulCrystal.state === 'summoned' &&
        this.greenCrystal.state === 'summoned' &&
        this.vrPalmsUpFistPose.left &&
        this.vrPalmsUpFistPose.right &&
        this.homePortalGestureCooldown <= 0
      ) {
        this.homePortalGestureHold += dt;
        if (this.homePortalGestureHold >= 0.35) {
          this.homePortalGestureHold = 0;
          this.homePortalGestureCooldown = 2.5;
          this.trySummonHomePortal();
        }
      } else {
        this.homePortalGestureHold = 0;
      }
    }

    let isCalm = true;
    if (!this.inCity && !this.inSecretRoom && !this.inHistoryRoom && !this.inPlayerHome) {
      const slimeNear =
        this.slimes.group.visible &&
        this.slimes.slimes.some(
          (s) =>
            s.alive &&
            s.behavior.reaction === 'rush' &&
            Math.hypot(playerXZ.x - s.group.position.x, playerXZ.z - s.group.position.z) < 19.5,
        );
      const anyAliveNearby =
        this.slimes.group.visible &&
        this.slimes.slimes.some(
          (s) => s.alive && Math.hypot(playerXZ.x - s.group.position.x, playerXZ.z - s.group.position.z) < 24.0,
        );
      if (!anyAliveNearby && this.combatCooldownTimer > 1.5) {
        this.combatCooldownTimer = 1.5;
      }
      if (slimeNear || this.combatCooldownTimer > 0) {
        this.peaceRecoveryTimer = 2.6;
        isCalm = false;
      } else if (this.peaceRecoveryTimer > 0) {
        this.peaceRecoveryTimer = Math.max(0, this.peaceRecoveryTimer - dt);
        isCalm = false;
      }
    } else {
      this.combatCooldownTimer = 0;
      this.peaceRecoveryTimer = 0;
    }
    const playingHistoryMovie =
      this.inHistoryRoom && this.historyRoom.getCinemaState() === 'playing';
    bgm.setActive((this.inVR || this.browserActive) && !playingHistoryMovie);
    bgm.setMood(isCalm ? 'calm' : 'alert');
    bgm.update(dt);

    // Browser LMB 2-second hold on center artwork of Moon Grass card
    if (!this.inVR && this.browserActive && this.browserActivateCard) {
      if (!this.lootCards.cards.includes(this.browserActivateCard)) {
        this.browserActivateCard = null;
      } else {
        const cam = xb.core.camera;
        let rayOrigin = _vecC;
        let rayDir = _rayDir;
        if (this.isPointerLocked()) {
          rayOrigin = _vecC.copy(cam.position);
          rayDir = _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
        } else {
          this._ndc.set(
            (this.browserPointerX / Math.max(1, window.innerWidth)) * 2 - 1,
            -(this.browserPointerY / Math.max(1, window.innerHeight)) * 2 + 1,
          );
          this._panelRaycaster.setFromCamera(this._ndc, cam);
          rayOrigin = _vecC.copy(this._panelRaycaster.ray.origin);
          rayDir = _rayDir.copy(this._panelRaycaster.ray.direction).normalize();
        }
        const hit = this.lootCards.raycastCard(rayOrigin, rayDir);
        if (hit && hit.card === this.browserActivateCard && hit.zone === 'artwork') {
          this.lootCards.advanceCardActivation(this.browserActivateCard, dt);
        }
      }
    }

    // Natural base regeneration + active Moon Grass healing ticks (+5 HP / 3s over 12s each, stackable independently)
    const gasBlockingHeal = this.inSecretRoom && this.secretVault.isGasActive();
    xb.core.camera.getWorldPosition(_vecC);
    this._heartPos.set(_vecC.x, _vecC.y - 0.34, _vecC.z);
    const grassTick = this.moonGrassHealing.update(dt, this._heartPos, !gasBlockingHeal);
    if (!gasBlockingHeal) {
      this.playerHp = Math.min(
        this.playerMaxHp,
        this.playerHp + this.baseHpRegen * dt + grassTick.healedAmount,
      );
    }
    this.playerAether = Math.min(this.playerMaxAether, this.playerAether + this.baseAetherRegen * dt);

    // Update Hand & Behind-the-Head Back-Slot Weapons + Local 15-Part IK Avatar
    this.updateEquippedHandWeapons(dt);
    this.updateLocalRig(moveSpeed, dt);

    // Update Smooth Head-Following Player Vitals HUD (HP 120 / Aether 100 / Coins)
    this.vitalsHud.setVisible(this.inVR || this.browserActive);
    this.vitalsHud.setVitals(this.playerHp, this.playerAether, this.playerMaxHp, this.playerMaxAether);
    this.vitalsHud.setCoins(this.rpg.goldCoins, this.rpg.silverCoins);
    this.vitalsHud.update(xb.core.camera, dt);

    // Update Flying Octagonal Coins homing toward player even while running
    xb.core.camera.getWorldPosition(_vecC);
    _vecC.y -= 0.36;
    this.coinFlight.update(dt, _vecC);

    // Update Floating RPG Loot & Inspection Cards (15s idle timer, VR green-edge carry, toss-dismiss)
    xb.core.camera.getWorldPosition(_vecC);
    this.lootHandTargetsScratch.left =
      this.inVR && this.vrFrameHands.left.active
        ? (this.handSlotLeft.pos.copy(this.vrFrameHands.left.palmPos),
          this.handSlotLeft.quat.copy(this.vrFrameHands.left.handQuat),
          this.handSlotLeft)
        : undefined;
    this.lootHandTargetsScratch.right =
      this.inVR && this.vrFrameHands.right.active
        ? (this.handSlotRight.pos.copy(this.vrFrameHands.right.palmPos),
          this.handSlotRight.quat.copy(this.vrFrameHands.right.handQuat),
          this.handSlotRight)
        : undefined;
    if (!this.inVR && this.browserGrabCard) {
      const cam = xb.core.camera;
      _cardMousePos
        .set(0.18, -0.06, -0.68)
        .applyQuaternion(cam.quaternion)
        .add(cam.position);
      _cardMouseQuat.copy(cam.quaternion);
      this.lootHandTargetsScratch.mouse = this.lootCardMouseTarget;
    } else {
      this.lootHandTargetsScratch.mouse = undefined;
    }
    this.lootCards.update(this.elapsed, dt, _vecC, this.lootHandTargetsScratch);

    // Update Golden Soul Crystal (Room 2 pickup, 2s palm-up summon & fixed-in-space stats card)
    this.soulCrystal.setVitals(
      this.playerHp,
      this.playerMaxHp,
      this.baseHpRegen,
      this.playerAether,
      this.playerMaxAether,
      this.baseAetherRegen,
    );
    this.soulCrystal.update(
      dt,
      this.elapsed,
      this.inVR,
      this.inCity || this.inSecretRoom || this.inHistoryRoom || this.inPlayerHome,
      xb.core.camera,
      this.inVR ? this.vrHandPoses : undefined,
    );
    this.greenCrystal.update(
      dt,
      this.elapsed,
      this.inVR,
      this.inCity || this.inSecretRoom || this.inHistoryRoom || this.inPlayerHome,
      xb.core.camera,
      this.inVR ? this.vrHandPoses : undefined,
    );

    this.activeSkillCooldown = Math.max(0, this.activeSkillCooldown - dt);
    this.masterySurgeTimer = Math.max(0, this.masterySurgeTimer - dt);

    // Broadcast & Update 30-Player Room (incl. strengthKg & co-op heavy prop pose)
    const camPos = xb.core.camera.getWorldPosition(_vecA);
    _euler.setFromQuaternion(xb.core.camera.getWorldQuaternion(_quatA), 'YXZ');
    const activeHeld =
      this.vrHands.right.prop ?? this.vrHands.left.prop ?? this.browserGrabHeld;
    const activeCoopId = activeHeld ? activeHeld.id : this.coopPullPropId;
    let sharedPose: typeof this._sharedPoseScratch | null = null;
    if (activeHeld && activeHeld.weightKg >= 15) {
      this._sharedPoseScratch.id = activeHeld.id;
      this._sharedPoseScratch.px = activeHeld.mesh.position.x;
      this._sharedPoseScratch.py = activeHeld.mesh.position.y;
      this._sharedPoseScratch.pz = activeHeld.mesh.position.z;
      this._sharedPoseScratch.qx = activeHeld.mesh.quaternion.x;
      this._sharedPoseScratch.qy = activeHeld.mesh.quaternion.y;
      this._sharedPoseScratch.qz = activeHeld.mesh.quaternion.z;
      this._sharedPoseScratch.qw = activeHeld.mesh.quaternion.w;
      if (activeHeld.isBarbell && activeHeld.coopEndSide) {
        this._sharedPoseScratch.barbellEnd = activeHeld.coopEndSide;
        const holdSidePos =
          this.inVR && activeHeld.heldBy === 'right'
            ? this.vrFrameHands.right.palmPos
            : this.inVR && activeHeld.heldBy === 'left'
              ? this.vrFrameHands.left.palmPos
              : _mouseHoldPos;
        this._sharedPoseScratch.handX = holdSidePos.x;
        this._sharedPoseScratch.handY = holdSidePos.y;
        this._sharedPoseScratch.handZ = holdSidePos.z;
      } else {
        this._sharedPoseScratch.barbellEnd = null;
        this._sharedPoseScratch.handX = 0;
        this._sharedPoseScratch.handY = 0;
        this._sharedPoseScratch.handZ = 0;
      }
      this._sharedPoseScratch.heldHands =
        !this.inVR && activeHeld === this.browserGrabHeld
          ? this.browserGrabHands
          : activeHeld.heldBy && activeHeld.heldBy !== 'mouse' && activeHeld.secondaryHeldBy
            ? 2
            : 1;
      sharedPose = this._sharedPoseScratch;
    }
    const nowMs = performance.now();
    const publicPanels: SharedUiPanelPayload[] = [];
    const panelDescs: {
      id: 'stats' | 'equip' | 'inv' | 'cores';
      mesh: THREE.Mesh;
      canvas: HTMLCanvasElement;
      widthMeters: number;
      heightMeters: number;
      rev: number;
    }[] = [...this.soulCrystal.triPanel.getPublicPanelDescriptors()];
    const coreDesc = this.greenCrystal.corePanel.getPublicPanelDescriptor();
    if (coreDesc) panelDescs.push(coreDesc);

    for (const d of panelDescs) {
      d.mesh.updateMatrixWorld(true);
      d.mesh.getWorldPosition(_syncPos);
      d.mesh.getWorldQuaternion(_syncQuat);
      publicPanels.push({
        id: d.id,
        px: _syncPos.x,
        py: _syncPos.y,
        pz: _syncPos.z,
        qx: _syncQuat.x,
        qy: _syncQuat.y,
        qz: _syncQuat.z,
        qw: _syncQuat.w,
        w: d.widthMeters,
        h: d.heightMeters,
        rev: d.rev,
        imgDataUrl: this.encodePublicPanelSnapshot(d.id, d.rev, d.canvas, nowMs),
      });
    }

    // Loot and loot/inspect cards are strictly private unless Inventory's top toggle is Green
    const publicLootCards: SharedLootCardPayload[] = [];
    if (this.soulCrystal.triPanel.panelVisibility.inv) {
      for (const card of this.lootCards.cards) {
        card.group.updateMatrixWorld(true);
        card.group.getWorldPosition(_syncPos);
        card.group.getWorldQuaternion(_syncQuat);
        publicLootCards.push({
          id: card.id,
          px: _syncPos.x,
          py: _syncPos.y,
          pz: _syncPos.z,
          qx: _syncQuat.x,
          qy: _syncQuat.y,
          qz: _syncQuat.z,
          qw: _syncQuat.w,
          scale: card.currentScale,
          opacity: card.mat.opacity,
          meta: card.meta,
          itemVisual: {
            templateId: card.item.templateId,
            weaponKind: card.item.weaponKind,
            accentColor: card.item.accentColor,
            allowedSlots: card.item.allowedSlots,
          },
        });
      }
    }

    let homePortalPayload: SharedHomePortalPayload | null = null;
    if (this.playerHome.worldPortalActive || this.playerHome.returnAnchorActive) {
      const usePortal = this.playerHome.worldPortalActive;
      const pPos = usePortal ? this.playerHome.worldPortalPos : this.playerHome.returnAnchorPos;
      const pRot = usePortal ? this.playerHome.worldPortalRotY : this.playerHome.returnAnchorRotY;
      const pRealm = usePortal ? this.playerHome.worldPortalRealm : this.playerHome.returnAnchorRealm;
      homePortalPayload = {
        visible: this.playerHome.worldPortalActive,
        hasAnchor: this.playerHome.returnAnchorActive,
        realm: pRealm,
        px: pPos.x,
        py: pPos.y,
        pz: pPos.z,
        rotY: pRot,
      };
    }

    this.multiplayer.broadcastLocalPose(
      nowMs,
      camPos,
      _euler.y,
      this.customization,
      this.rpg.strengthKg,
      activeCoopId,
      sharedPose,
      publicPanels,
      publicLootCards,
      this.inPlayerHome,
      homePortalPayload,
      i18n.code,
      this.soulCrystal.owned,
      this.rpg.getCompletedQuestTags(),
      this.rpg.getDeclinedQuestTags(),
      this.rpg.activeQuestId,
    );
    this.multiplayer.update(
      dt,
      (x, z) =>
        this.inCity
          ? 0
          : this.inPlayerHome
            ? this.playerHome.getFloorHeightAt(x, z)
            : this.inHistoryRoom
              ? this.historyRoom.getFloorHeightAt(x, z)
              : this.inSecretRoom
                ? this.secretVault.getFloorHeightAt(x, z)
                : this.dungeon.getFloorHeightAt(x, z),
      activeOuterRealm,
    );
    if (!this.inCity && !this.inSecretRoom && !this.inHistoryRoom && !this.inPlayerHome) {
      for (const p of this.propsManager.props) {
        if (!p.isHeld && p.weightKg >= 15) {
          const remotePose = this.multiplayer.getRemoteHeldPropPose(p.id);
          if (remotePose) {
            this.propsManager.applyRemoteHeldPropPose(remotePose);
          }
        }
      }
    }

    if (this.browserActive) {
      this.updateHUD();
    }
  }

  private encodePublicPanelSnapshot(
    panelId: string,
    rev: number,
    srcCanvas: HTMLCanvasElement,
    nowMs: number,
  ): string | undefined {
    const cached = this._panelEncodeCache.get(panelId);
    const needsReencode = !cached || (cached.rev !== rev && nowMs - cached.lastEncodeMs >= 240);
    if (needsReencode) {
      if (!this._panelEncodeCanvas) {
        this._panelEncodeCanvas = document.createElement('canvas');
      }
      const targetW = 512;
      const targetH = Math.max(
        256,
        Math.round((srcCanvas.height / Math.max(1, srcCanvas.width)) * targetW),
      );
      if (
        this._panelEncodeCanvas.width !== targetW ||
        this._panelEncodeCanvas.height !== targetH
      ) {
        this._panelEncodeCanvas.width = targetW;
        this._panelEncodeCanvas.height = targetH;
      }
      const ctx = this._panelEncodeCanvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(srcCanvas, 0, 0, targetW, targetH);
      const url = this._panelEncodeCanvas.toDataURL('image/webp', 0.72);
      this._panelEncodeCache.set(panelId, {
        rev,
        url,
        lastEncodeMs: nowMs,
        lastSentMs: nowMs,
      });
      return url;
    }

    if (cached && nowMs - cached.lastSentMs >= 2400) {
      cached.lastSentMs = nowMs;
      return cached.url;
    }
    return undefined;
  }

  private updateBrowserLocomotion(dt: number): number {
    const cam = xb.core.camera;
    cam.rotation.order = 'YXZ';
    cam.rotation.set(this.browserPitch, this.browserYaw, 0);

    let fwd = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;

    if (this.inHistoryRoom && this.historySeatedIdx !== null) {
      if (fwd !== 0 || strafe !== 0 || this.keys.has('Space')) {
        this.standUpFromHistorySofa();
      } else {
        const seatPos = this.historyRoom.sofaSeatPositions[this.historySeatedIdx];
        if (seatPos) this.browserPos.copy(seatPos);
        cam.position.copy(this.browserPos);
        return 0;
      }
    }

    const heldWeight = this.browserGrabHeld ? this.browserGrabHeld.weightKg : 0;
    const isOverloaded = this.rpg.isCarryOverloaded(heldWeight);
    if (isOverloaded && !this.lastCarryOverloaded) {
      this.showFlashPrompt(
        i18n.lang.rpg.overweightFlash
          .replace('{cur}', (this.rpg.getTotalCarriedWeightKg() + heldWeight).toFixed(1))
          .replace('{max}', String(this.rpg.getMaxCarryWeightKg())),
        3.6,
      );
    }
    this.lastCarryOverloaded = isOverloaded;
    const encumbranceMult = this.rpg.getMoveSpeedMultiplier(heldWeight);

    _vecB.set(0, 0, 0);
    if (fwd !== 0 || strafe !== 0) {
      const sprint =
        !isOverloaded && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) ? 1.65 : 1.0;
      const moveVel = 5.4 * sprint * encumbranceMult;

      _forward.set(-Math.sin(this.browserYaw), 0, -Math.cos(this.browserYaw)).normalize();
      _right.set(Math.cos(this.browserYaw), 0, -Math.sin(this.browserYaw)).normalize();

      _vecB
        .addScaledVector(_forward, fwd)
        .addScaledVector(_right, strafe)
        .normalize()
        .multiplyScalar(moveVel * dt);
    }

    // Add physical player knockback / flight impulse velocity
    _vecB.x += this.playerPhysicsVel.x * dt;
    _vecB.z += this.playerPhysicsVel.z * dt;

    let speed = 0;
    if (_vecB.x !== 0 || _vecB.z !== 0) {
      const nextX = this.browserPos.x + _vecB.x;
      const nextZ = this.browserPos.z + _vecB.z;
      const resolved = this.inPlayerHome
        ? this.playerHome.resolveMovement(this.browserPos.x, this.browserPos.z, nextX, nextZ, 0.48)
        : this.inHistoryRoom
          ? this.historyRoom.resolveMovement(
              this.browserPos.x,
              this.browserPos.z,
              nextX,
              nextZ,
              0.48,
              this.historySeatedIdx !== null,
            )
          : this.inSecretRoom
            ? this.secretVault.resolveMovement(this.browserPos.x, this.browserPos.z, nextX, nextZ, 0.48)
            : this.inCity
              ? this.city.resolveCityMovement(nextX, nextZ)
              : this.dungeon.resolvePlayerMovement(this.browserPos.x, this.browserPos.z, nextX, nextZ, 0.48);

      if (this.greenCrystal.isChamberLocked()) {
        _vecA.set(resolved.x, 0, resolved.z);
        this.greenCrystal.constrainPlayerInChamber(_vecA);
        resolved.x = _vecA.x;
        resolved.z = _vecA.z;
      }

      if (Math.abs(resolved.x - nextX) > 0.02) this.playerPhysicsVel.x *= -0.35;
      if (Math.abs(resolved.z - nextZ) > 0.02) this.playerPhysicsVel.z *= -0.35;

      speed = Math.hypot(resolved.x - this.browserPos.x, resolved.z - this.browserPos.z) / Math.max(0.001, dt);
      this.browserPos.x = resolved.x;
      this.browserPos.z = resolved.z;
    }

    if (this.playerAirY > 0 || this.playerPhysicsVel.y > 0) {
      this.playerAirY += this.playerPhysicsVel.y * dt;
      this.playerPhysicsVel.y -= 13.5 * dt;
      if (this.playerAirY <= 0) {
        this.playerAirY = 0;
        this.playerPhysicsVel.y = 0;
        sfx.playFootstep(true, this.inCity ? 'city' : 'dungeon');
      }
    }
    const dampRate = this.playerAirY > 0.05 ? 1.6 : 6.0;
    const damp = Math.max(0, 1 - dt * dampRate);
    this.playerPhysicsVel.x *= damp;
    this.playerPhysicsVel.z *= damp;

    const targetFloorY = this.inCity
      ? 0
      : this.inPlayerHome
        ? this.playerHome.getFloorHeightAt(this.browserPos.x, this.browserPos.z)
        : this.inHistoryRoom
          ? this.historyRoom.getFloorHeightAt(this.browserPos.x, this.browserPos.z)
          : this.inSecretRoom
            ? this.secretVault.getFloorHeightAt(this.browserPos.x, this.browserPos.z)
            : this.dungeon.getFloorHeightAt(this.browserPos.x, this.browserPos.z);
    this.currentFloorY = THREE.MathUtils.lerp(this.currentFloorY, targetFloorY, Math.min(1, dt * 14));
    this.browserPos.y = 1.68 + this.currentFloorY + this.playerAirY;

    cam.position.copy(this.browserPos);
    return speed;
  }

  private updateVRLocomotionAndHands(dt: number): number {
    if (!(xb.core.renderer instanceof THREE.WebGLRenderer)) return 0;
    const session = xb.core.renderer.xr.getSession();
    if (!session) return 0;
    this.baseReferenceSpace ??= xb.core.renderer.xr.getReferenceSpace();

    // Capture the exact reference space used by camera/poses for this frame BEFORE applying next-frame offset
    const frameRefSpace = xb.core.renderer.xr.getReferenceSpace();
    const xrFrame = xb.core.renderer.xr.getFrame();

    let moveX = 0;
    let moveZ = 0;
    let turnX = 0;

    const sampled = this.sampledVrHands;
    sampled.left.active = false;
    sampled.left.isHandTracking = false;
    sampled.left.hasRay = false;
    sampled.left.curl = 0;
    sampled.left.fistCurl = 0;
    sampled.left.nativeGrab = false;
    sampled.right.active = false;
    sampled.right.isHandTracking = false;
    sampled.right.hasRay = false;
    sampled.right.curl = 0;
    sampled.right.fistCurl = 0;
    sampled.right.nativeGrab = false;

    // Match Quest 3 inputSources atomically per XRInputSource (sticks + buttons + gripSpace / hand joints + ray)
    for (const source of session.inputSources) {
      if (source.targetRayMode === 'transient-pointer') continue;
      const side = source.handedness === 'left' ? 'left' : source.handedness === 'right' ? 'right' : null;
      const gp = source.gamepad;

      if (gp) {
        if (side === 'left') {
          const sx =
            Math.abs(gp.axes[2] ?? 0) > Math.abs(gp.axes[0] ?? 0)
              ? (gp.axes[2] ?? 0)
              : (gp.axes[0] ?? 0);
          const sy =
            Math.abs(gp.axes[3] ?? 0) > Math.abs(gp.axes[1] ?? 0)
              ? (gp.axes[3] ?? 0)
              : (gp.axes[1] ?? 0);
          if (Math.abs(sx) > 0.14) moveX = sx;
          if (Math.abs(sy) > 0.14) moveZ = sy;
        } else if (side === 'right') {
          const tx =
            Math.abs(gp.axes[2] ?? 0) > Math.abs(gp.axes[0] ?? 0)
              ? (gp.axes[2] ?? 0)
              : (gp.axes[0] ?? 0);
          if (Math.abs(tx) > 0.16) turnX = tx;
        }
      }

      if (!side) continue;

      let sourceCurl = 0;
      if (gp) {
        const trig = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
        const grip = gp.buttons[1]?.value ?? (gp.buttons[1]?.pressed ? 1 : 0);
        const pressed = Boolean(gp.buttons[0]?.pressed || gp.buttons[1]?.pressed);
        sourceCurl = Math.max(trig, grip, pressed ? 1 : 0);
      }

      const sourceNativeGrab =
        this.activeSelectSources.has(source) || this.activeSqueezeSources.has(source);
      if (sourceNativeGrab) {
        sourceCurl = Math.max(sourceCurl, 0.95);
      }

      if (!xrFrame || !frameRefSpace) continue;

      const out = sampled[side];
      // Prefer physical controller over bare hand if both ever report simultaneously for the same side
      const isBareHand = Boolean(source.hand && !source.gripSpace);
      if (out.active && !out.isHandTracking && isBareHand) {
        continue;
      }

      const rayPose = xrFrame.getPose(source.targetRaySpace, frameRefSpace);

      if (source.hand) {
        const metaJoint = source.hand.get('middle-finger-metacarpal');
        const wristJoint = source.hand.get('wrist');
        const metaPose = metaJoint ? xrFrame.getJointPose?.(metaJoint, frameRefSpace) : undefined;
        if (!metaPose) continue;

        const mp = metaPose.transform.position;
        const mo = metaPose.transform.orientation;
        out.palmPos.set(mp.x, mp.y, mp.z);
        out.handQuat.set(mo.x, mo.y, mo.z, mo.w);

        const wristPose = wristJoint ? xrFrame.getJointPose?.(wristJoint, frameRefSpace) : undefined;
        if (wristPose) {
          const wp = wristPose.transform.position;
          out.wristPos.set(wp.x, wp.y, wp.z);
        } else {
          out.wristPos.set(0, 0, 0.045).applyQuaternion(out.handQuat).add(out.palmPos);
        }

        const idxTipJoint = source.hand.get('index-finger-tip');
        const thmTipJoint = source.hand.get('thumb-tip');
        const idxTipPose = idxTipJoint ? xrFrame.getJointPose?.(idxTipJoint, frameRefSpace) : undefined;
        const thmTipPose = thmTipJoint ? xrFrame.getJointPose?.(thmTipJoint, frameRefSpace) : undefined;
        if (idxTipPose && thmTipPose) {
          const ip = idxTipPose.transform.position;
          const tp = thmTipPose.transform.position;
          const pinchDist = Math.hypot(ip.x - tp.x, ip.y - tp.y, ip.z - tp.z);
          const pinchCurl = THREE.MathUtils.clamp((0.055 - pinchDist) / 0.032, 0, 1);
          sourceCurl = Math.max(sourceCurl, pinchCurl);
        }

        // Measure full-hand fist curl via fingertip distances to palm (middle-finger-metacarpal)
        const handScale = Math.max(0.055, out.palmPos.distanceTo(out.wristPos));
        let ratioSum = 0;
        let fingerCount = 0;
        for (const jointName of [
          'index-finger-tip',
          'middle-finger-tip',
          'ring-finger-tip',
          'pinky-finger-tip',
        ] as const) {
          const tipJoint = source.hand.get(jointName);
          const tipPose = tipJoint ? xrFrame.getJointPose?.(tipJoint, frameRefSpace) : undefined;
          if (!tipPose) continue;
          const tp = tipPose.transform.position;
          const dist = Math.hypot(
            tp.x - out.palmPos.x,
            tp.y - out.palmPos.y,
            tp.z - out.palmPos.z,
          );
          ratioSum += dist / handScale;
          fingerCount++;
        }
        const fistCurl =
          fingerCount >= 2
            ? THREE.MathUtils.clamp((1.12 - ratioSum / fingerCount) / 0.34, 0, 1)
            : sourceCurl;

        if (rayPose) {
          const rp = rayPose.transform.position;
          const ro = rayPose.transform.orientation;
          out.rayPos.set(rp.x, rp.y, rp.z);
          out.rayQuat.set(ro.x, ro.y, ro.z, ro.w);
          out.hasRay = true;
        } else {
          out.hasRay = false;
        }

        out.active = true;
        out.isHandTracking = true;
        out.curl = sourceCurl;
        out.fistCurl = Math.max(sourceCurl, fistCurl);
        out.nativeGrab = sourceNativeGrab;
      } else {
        const gripPose = source.gripSpace
          ? xrFrame.getPose(source.gripSpace, frameRefSpace)
          : null;
        const basePose = gripPose ?? rayPose;
        if (!basePose) continue;

        const bp = basePose.transform.position;
        const bo = basePose.transform.orientation;
        out.palmPos.set(bp.x, bp.y, bp.z);
        out.handQuat.set(bo.x, bo.y, bo.z, bo.w).multiply(_gripToHandQuat[side]);
        // Wrist sits 3.8cm behind palm center along hand +Z
        out.wristPos.set(0, 0, 0.038).applyQuaternion(out.handQuat).add(out.palmPos);

        if (rayPose) {
          const rp = rayPose.transform.position;
          const ro = rayPose.transform.orientation;
          out.rayPos.set(rp.x, rp.y, rp.z);
          out.rayQuat.set(ro.x, ro.y, ro.z, ro.w);
          out.hasRay = true;
        } else {
          out.hasRay = false;
        }

        out.active = true;
        out.isHandTracking = false;
        out.curl = sourceCurl;
        out.fistCurl = sourceCurl;
        out.nativeGrab = sourceNativeGrab;
      }
    }

    // Smooth yaw turning around current head position (Three.js +Y right-handed rotation)
    const headWorld = xb.core.camera.getWorldPosition(_vecA);
    if (Math.abs(turnX) > 0.01) {
      const deltaYaw = -turnX * 2.1 * dt;
      const dx = headWorld.x - this.vrAnchorPos.x;
      const dz = headWorld.z - this.vrAnchorPos.z;
      const cos = Math.cos(deltaYaw);
      const sin = Math.sin(deltaYaw);
      const rotDx = dx * cos + dz * sin;
      const rotDz = -dx * sin + dz * cos;
      this.vrAnchorPos.x = headWorld.x - rotDx;
      this.vrAnchorPos.z = headWorld.z - rotDz;
      this.vrYawOffset += deltaYaw;
    }

    // Thumbstick locomotion + encumbrance weight multiplier + player physics impulse/flight
    let stepX = 0;
    let stepZ = 0;
    const heldVrWeight =
      (this.vrHands.left.prop?.weightKg ?? 0) + (this.vrHands.right.prop?.weightKg ?? 0);
    const isVrOverloaded = this.rpg.isCarryOverloaded(heldVrWeight);
    if (isVrOverloaded && !this.lastCarryOverloaded) {
      this.showFlashPrompt(
        i18n.lang.rpg.overweightFlash
          .replace('{cur}', (this.rpg.getTotalCarriedWeightKg() + heldVrWeight).toFixed(1))
          .replace('{max}', String(this.rpg.getMaxCarryWeightKg())),
        3.6,
      );
    }
    this.lastCarryOverloaded = isVrOverloaded;
    const vrEncumbranceMult = this.rpg.getMoveSpeedMultiplier(heldVrWeight);

    if (this.inHistoryRoom && this.historySeatedIdx !== null) {
      if (Math.hypot(moveX, moveZ) > 0.38) {
        this.standUpFromHistorySofa();
      }
    }

    let speed = 0;
    if (this.inHistoryRoom && this.historySeatedIdx !== null) {
      const seatPos = this.historyRoom.sofaSeatPositions[this.historySeatedIdx];
      const headLocalY = THREE.MathUtils.clamp(headWorld.y - this.vrAnchorPos.y, 0.75, 1.95);
      if (seatPos) {
        this.vrAnchorPos.y = seatPos.y - headLocalY;
        this.lastVRHeadX = headWorld.x;
        this.lastVRHeadZ = headWorld.z;
      }
      this.applyVRReferenceSpaceOffset();
    } else {
      if (Math.abs(moveX) > 0.01 || Math.abs(moveZ) > 0.01) {
        xb.core.camera.getWorldQuaternion(_quatA);
        _euler.setFromQuaternion(_quatA, 'YXZ');
        const yaw = _euler.y;
        _forward.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
        _right.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();

        const moveSpeed = 4.6 * vrEncumbranceMult;
        stepX = (_forward.x * -moveZ + _right.x * moveX) * moveSpeed * dt;
        stepZ = (_forward.z * -moveZ + _right.z * moveX) * moveSpeed * dt;
      }

      stepX += this.playerPhysicsVel.x * dt;
      stepZ += this.playerPhysicsVel.z * dt;

      if (!this.hasLastVRHead) {
        this.lastVRHeadX = headWorld.x;
        this.lastVRHeadZ = headWorld.z;
        this.hasLastVRHead = true;
      }

      const desiredX = headWorld.x + stepX;
      const desiredZ = headWorld.z + stepZ;
      const resolved = this.inPlayerHome
        ? this.playerHome.resolveMovement(this.lastVRHeadX, this.lastVRHeadZ, desiredX, desiredZ, 0.48)
        : this.inHistoryRoom
          ? this.historyRoom.resolveMovement(
              this.lastVRHeadX,
              this.lastVRHeadZ,
              desiredX,
              desiredZ,
              0.48,
              false,
            )
          : this.inSecretRoom
            ? this.secretVault.resolveMovement(this.lastVRHeadX, this.lastVRHeadZ, desiredX, desiredZ, 0.48)
            : this.inCity
              ? this.city.resolveCityMovement(desiredX, desiredZ)
              : this.dungeon.resolvePlayerMovement(this.lastVRHeadX, this.lastVRHeadZ, desiredX, desiredZ, 0.48);

      if (this.greenCrystal.isChamberLocked()) {
        _vecA.set(resolved.x, 0, resolved.z);
        this.greenCrystal.constrainPlayerInChamber(_vecA);
        resolved.x = _vecA.x;
        resolved.z = _vecA.z;
      }

      if (Math.abs(resolved.x - desiredX) > 0.02) this.playerPhysicsVel.x *= -0.35;
      if (Math.abs(resolved.z - desiredZ) > 0.02) this.playerPhysicsVel.z *= -0.35;

      if (this.playerAirY > 0 || this.playerPhysicsVel.y > 0) {
        this.playerAirY += this.playerPhysicsVel.y * dt;
        this.playerPhysicsVel.y -= 13.5 * dt;
        if (this.playerAirY <= 0) {
          this.playerAirY = 0;
          this.playerPhysicsVel.y = 0;
          sfx.playFootstep(true, this.inCity ? 'city' : 'dungeon');
          this.triggerVRHaptics(0.4, 90);
        }
      }
      const vrDampRate = this.playerAirY > 0.05 ? 1.6 : 6.0;
      const vrDamp = Math.max(0, 1 - dt * vrDampRate);
      this.playerPhysicsVel.x *= vrDamp;
      this.playerPhysicsVel.z *= vrDamp;

      const deltaX = resolved.x - headWorld.x;
      const deltaZ = resolved.z - headWorld.z;
      const targetFloorY = this.inCity
        ? 0
        : this.inPlayerHome
          ? this.playerHome.getFloorHeightAt(resolved.x, resolved.z)
          : this.inHistoryRoom
            ? this.historyRoom.getFloorHeightAt(resolved.x, resolved.z)
            : this.inSecretRoom
              ? this.secretVault.getFloorHeightAt(resolved.x, resolved.z)
              : this.dungeon.getFloorHeightAt(resolved.x, resolved.z);
      this.currentFloorY = THREE.MathUtils.lerp(this.currentFloorY, targetFloorY, Math.min(1, dt * 14));
      this.vrAnchorPos.x += deltaX;
      this.vrAnchorPos.y = this.currentFloorY + this.playerAirY;
      this.vrAnchorPos.z += deltaZ;
      this.lastVRHeadX = resolved.x;
      this.lastVRHeadZ = resolved.z;

      speed = Math.hypot(deltaX, deltaZ) / Math.max(0.001, dt);
      this.applyVRReferenceSpaceOffset();
    }

    const headFwd = _forward.set(0, 0, -1).applyQuaternion(xb.core.camera.getWorldQuaternion(_quatA));
    const headPosNow = xb.core.camera.getWorldPosition(_vecC);

    // Trigger / Grip -> Finger Curl, Prop Grab (ANY part!) / Throw, and Palm-Up Pose Tracking
    (['left', 'right'] as const).forEach((side) => {
      const st = this.vrHands[side];
      const src = sampled[side];
      const fh = this.vrFrameHands[side];
      const rayLine = this.vrLaserRays[side];

      this.localRig.setHandCurl(side, Math.max(src.curl, src.fistCurl));

      if (!src.active) {
        fh.active = false;
        st.lastRelPos.set(0, 0, 0);
        st.prevRelVel.set(0, 0, 0);
        st.prevSpeed = 0;
        st.strikeArmed = true;
        this.vrHandPoses[side].pos.set(0, -999, 0);
        this.vrHandPoses[side].palmUp = false;
        this.vrHandPoses[side].palmDownFist = false;
        this.vrHandPoses[side].triggerPressed = false;
        this.soulCrystal.triPanel.clearRayHover(side);
        this.greenCrystal.corePanel.clearRayHover(side);
        this.greenCrystal.codexPanel.clearRayHover(side);
        this.playerHome.clearRayHover(side);
        rayLine.visible = false;
        return;
      }

      fh.active = true;
      fh.isHandTracking = src.isHandTracking;
      fh.hasRay = src.hasRay;
      fh.palmPos.copy(src.palmPos);
      fh.wristPos.copy(src.wristPos);
      fh.handQuat.copy(src.handQuat);
      fh.rayPos.copy(src.rayPos);
      fh.rayQuat.copy(src.rayQuat);

      if (st.agilityCooldown > 0) st.agilityCooldown = Math.max(0, st.agilityCooldown - dt);
      if (st.lastPos.lengthSq() > 0.001) {
        st.vel.copy(src.palmPos).sub(st.lastPos).divideScalar(Math.max(0.004, dt));
      }
      st.lastPos.copy(src.palmPos);

      // Show VR laser ray when holding a controller with an empty hand, or always while any RPG/Core/Skill menu is open
      const menuOpen =
        this.soulCrystal.triPanel.visible ||
        this.greenCrystal.corePanel.visible ||
        this.greenCrystal.codexPanel.visible ||
        (this.inPlayerHome && this.playerHome.isInsideSkillSanctuary());
      if (src.hasRay && !st.prop && !st.card && (!src.isHandTracking || menuOpen)) {
        rayLine.position.copy(src.rayPos);
        rayLine.quaternion.copy(src.rayQuat);
        rayLine.visible = true;
      } else {
        rayLine.visible = false;
      }

      // Sharp-strike Agility training (ignores smooth thumbstick walking/casual waving; +15% with weapon/item)
      const thisHandSlot: 'leftHand' | 'rightHand' = side === 'left' ? 'leftHand' : 'rightHand';
      xb.core.camera.getWorldPosition(_headPos);
      _relHandPos.copy(src.palmPos).sub(_headPos);
      if (st.lastRelPos.lengthSq() > 0.0001) {
        const invDt = 1 / Math.max(0.004, dt);
        _relHandVel.copy(_relHandPos).sub(st.lastRelPos).multiplyScalar(invDt);
        const relSpeed = _relHandVel.length();
        const scalarAccel = (relSpeed - st.prevSpeed) * invDt;
        const vecAccel = _vecD.copy(_relHandVel).sub(st.prevRelVel).length() * invDt;

        if (relSpeed < 1.35) {
          st.strikeArmed = true;
        }
        if (
          !menuOpen &&
          st.strikeArmed &&
          st.agilityCooldown <= 0 &&
          relSpeed >= 2.75 &&
          (scalarAccel >= 14.5 || vecAccel >= 22.0)
        ) {
          st.strikeArmed = false;
          st.agilityCooldown = 0.36;
          const armedOrHolding = Boolean(this.rpg.handSlots[thisHandSlot] || st.prop);
          this.awardAgilityStrike(armedOrHolding);
          if (this.vrSwingCooldown <= 0) {
            sfx.playSwing();
            this.vrSwingCooldown = 0.28;
          }
        }
        st.prevRelVel.copy(_relHandVel);
        st.prevSpeed = relSpeed;
      }
      st.lastRelPos.copy(_relHandPos);

      // Hysteresis: grab starts cleanly above 0.42 (trigger OR grip OR pinch), stays held until < 0.20
      const holdingRedWeapon =
        this.rpg.handGripModes[thisHandSlot] === 'gripHold' &&
        Boolean(this.rpg.handSlots[thisHandSlot]);
      const drawingBowWithThisHand =
        this.vrBowDraw.active && this.vrBowDraw.drawSide === side;
      const grabbingNow =
        st.prop || st.card || holdingRedWeapon || drawingBowWithThisHand
          ? src.curl > 0.2 || src.nativeGrab
          : src.curl > 0.42 || src.nativeGrab;

      const rayOrigin = src.hasRay ? src.rayPos : undefined;
      const rayDir = src.hasRay
        ? _rayDir.set(0, 0, -1).applyQuaternion(src.rayQuat).normalize()
        : undefined;

      // Update Tri-Panel / Core Panel / Loot Cards / Chest Puzzle ray hover while open (tracked independently per hand)
      if (this.soulCrystal.triPanel.visible) {
        if (rayOrigin && rayDir) {
          this.soulCrystal.triPanel.updateRayHover(rayOrigin, rayDir, side);
        } else {
          this.soulCrystal.triPanel.clearRayHover(side);
        }
      }
      if (this.greenCrystal.corePanel.visible) {
        if (rayOrigin && rayDir) {
          this.greenCrystal.corePanel.updateRayHover(rayOrigin, rayDir, side);
        } else {
          this.greenCrystal.corePanel.clearRayHover(side);
        }
      }
      if (this.greenCrystal.codexPanel.visible) {
        if (rayOrigin && rayDir) {
          this.greenCrystal.codexPanel.updateRayHover(rayOrigin, rayDir, side);
        } else {
          this.greenCrystal.codexPanel.clearRayHover(side);
        }
      }
      if (this.inPlayerHome) {
        if (rayOrigin && rayDir) {
          this.playerHome.updateRayHover(rayOrigin, rayDir, side);
        } else {
          this.playerHome.clearRayHover(side);
        }
        if (this.playerHome.tryPokeSkillWindows(src.palmPos, side)) {
          this.triggerVRHaptics(0.32, 42);
        }
      } else {
        this.playerHome.clearRayHover(side);
      }
      if (this.lootCards.cards.length > 0 && !st.card && rayOrigin && rayDir) {
        const hoveringHud =
          (this.soulCrystal.triPanel.visible && this.soulCrystal.triPanel.isRayHoveringPanel(rayOrigin, rayDir)) ||
          (this.greenCrystal.corePanel.visible && this.greenCrystal.corePanel.isRayHoveringPanel(rayOrigin, rayDir)) ||
          (this.greenCrystal.codexPanel.visible && this.greenCrystal.codexPanel.isRayHoveringPanel(rayOrigin, rayDir)) ||
          (this.inPlayerHome && this.playerHome.isRayHoveringPanel(rayOrigin, rayDir));
        if (!hoveringHud) {
          this.lootCards.updateRayHover(rayOrigin, rayDir, side);
        } else {
          this.lootCards.clearAllHover(side);
        }
      } else {
        this.lootCards.clearAllHover(side);
      }

      // Direct VR hand touch hover on center artwork of consumable cards (per-hand combined)
      this.vrTouchHoverByHand[side] =
        !st.card && !st.prop && this.lootCards.cards.length > 0
          ? this.lootCards.findArtworkTouchCandidate(src.palmPos)
          : null;
      this.lootCards.setTouchArtworkHover(
        this.vrTouchHoverByHand.right ?? this.vrTouchHoverByHand.left,
      );

      if (
        this.inSecretRoom &&
        !this.secretVault.isGasActive() &&
        this.secretVault.lockPuzzle.mode !== 'hidden' &&
        rayOrigin &&
        rayDir
      ) {
        this.secretVault.lockPuzzle.updateRayHover(rayOrigin, rayDir);
      }
      if (this.inHistoryRoom && rayOrigin && rayDir) {
        this.historyRoom.updateRayHover(rayOrigin, rayDir);
      }
      if (
        !this.inCity &&
        !this.inPlayerHome &&
        !this.inSecretRoom &&
        !this.inHistoryRoom &&
        this.forgeNpc &&
        this.forgeNpc.group.visible
      ) {
        const touchHover = this.forgeNpc.touchQuestUi(src.palmPos);
        const rayHover =
          rayOrigin && rayDir ? this.forgeNpc.raycastQuestUi(rayOrigin, rayDir) : null;
        if (touchHover || rayHover) {
          this.forgeNpc.setQuestUiHover(touchHover ?? rayHover);
        } else if (side === 'right') {
          this.forgeNpc.setQuestUiHover(null);
        }
      }

      const palmNormal = _vecB.set(0, -1, 0).applyQuaternion(src.handQuat);
      const dismissingCrystalPose =
        (this.soulCrystal.isHostHand(side) || this.greenCrystal.isHostHand(side)) &&
        palmNormal.y < -0.45;
      const dualCrystalSummonPose =
        this.soulCrystal.state === 'summoned' &&
        this.greenCrystal.state === 'summoned' &&
        palmNormal.y > 0.38;

      if (
        grabbingNow &&
        !st.wasGrabbing &&
        !st.prop &&
        !st.card &&
        !dismissingCrystalPose &&
        !dualCrystalSummonPose
      ) {
        // 1. Check 3-Window RPG UI & Right-side Core Panel Ray Click/Select/Drag first!
        let handled = false;
        if (this.soulCrystal.triPanel.visible && rayOrigin && rayDir) {
          handled = this.soulCrystal.triPanel.handlePointerDown(rayOrigin, rayDir, side);
          if (handled) {
            this.triggerVRHaptics(0.28, 35);
          }
        }
        if (!handled && this.greenCrystal.corePanel.visible && rayOrigin && rayDir) {
          handled = this.greenCrystal.corePanel.handlePointerDown(rayOrigin, rayDir);
          if (handled) {
            this.triggerVRHaptics(0.28, 35);
          }
        }
        if (!handled && this.greenCrystal.codexPanel.visible && rayOrigin && rayDir) {
          handled = this.greenCrystal.codexPanel.handlePointerDown(rayOrigin, rayDir);
          if (handled) {
            this.triggerVRHaptics(0.28, 35);
          }
        }
        if (!handled && this.inPlayerHome && rayOrigin && rayDir) {
          handled = this.playerHome.handlePointerDown(rayOrigin, rayDir);
          if (handled) {
            this.triggerVRHaptics(0.32, 42);
          }
        }

        // 1a. Check Floating RPG Loot / Inspection Cards (bottom crystal close, top-left drop button, center artwork 2s activate, green edge grab, or ray)
        if (!handled && this.lootCards.cards.length > 0) {
          if (this.lootCards.tryCloseCrystalNear(src.palmPos)) {
            handled = true;
            this.triggerVRHaptics(0.35, 45);
          } else if (this.lootCards.tryDropButtonNear(src.palmPos)) {
            handled = true;
            this.triggerVRHaptics(0.4, 55);
          } else {
            const artTouchCard = this.lootCards.findArtworkTouchCandidate(src.palmPos);
            if (artTouchCard) {
              this.vrActivateCards[side] = artTouchCard;
              handled = true;
              this.triggerVRHaptics(0.22, 30);
            } else {
              const edgeCard = this.lootCards.tryGrabEdgeNear(src.palmPos, side);
              if (edgeCard) {
                st.card = edgeCard;
                handled = true;
                this.triggerVRHaptics(0.3, 40);
              } else if (rayOrigin && rayDir) {
                const cardRay = this.lootCards.handlePointerDown(rayOrigin, rayDir, side);
                if (cardRay.handled) {
                  if (cardRay.grabbedCard) st.card = cardRay.grabbedCard;
                  if (cardRay.activateCard) this.vrActivateCards[side] = cardRay.activateCard;
                  handled = true;
                  this.triggerVRHaptics(0.26, 35);
                }
              }
            }
          }
        }

        // 1b. Check Invisible Shoulder-Blade & Rear-Waist Holster Slots
        if (!handled) {
          const drawRes = this.tryDrawOrHolsterBodySlotVR(side, src.palmPos, 'draw');
          if (drawRes.handled) {
            handled = true;
            if (drawRes.drawnOrb && this.rpg.handGripModes[thisHandSlot] === 'gripHold') {
              this.vrOrbPrimed[side] = true;
            }
          } else if (
            this.rpg.handGripModes[thisHandSlot] === 'magnet' &&
            this.rpg.handSlots[thisHandSlot] &&
            this.tryDrawOrHolsterBodySlotVR(side, src.palmPos, 'holster').handled
          ) {
            handled = true;
          }
        }

        // 2. Check Two-Handed VR Bow Drawing when the opposite hand holds a Bow!
        const oppositeSide = side === 'left' ? 'right' : 'left';
        const oppositeHandSlot = oppositeSide === 'left' ? 'leftHand' : 'rightHand';
        const oppositeFh = this.vrFrameHands[oppositeSide];
        if (
          !handled &&
          !this.vrBowDraw.active &&
          this.rpg.handSlots[oppositeHandSlot]?.weaponKind === 'bow' &&
          oppositeFh.active &&
          src.palmPos.distanceTo(oppositeFh.palmPos) < 0.55
        ) {
          this.vrBowDraw.active = true;
          this.vrBowDraw.bowSide = oppositeSide;
          this.vrBowDraw.drawSide = side;
          this.vrBowDraw.pullDist = 0;
          handled = true;
        }

        // 3. History Room & Secret Vault interactions
        if (!handled && this.inHistoryRoom) {
          const rayHit =
            rayOrigin && rayDir ? this.historyRoom.raycastInteractive(rayOrigin, rayDir) : null;
          const touchedSeat = this.historyRoom.tryTouchSeatIconNear(src.palmPos, 0.34);

          if (touchedSeat !== null) {
            this.seatPlayerInHistoryRoom(touchedSeat);
            handled = true;
          } else if (rayHit?.kind === 'seat') {
            this.seatPlayerInHistoryRoom(rayHit.index);
            handled = true;
          } else if (rayHit?.kind === 'exit' || this.historyRoom.isNearExit(src.palmPos, 1.85)) {
            this.exitHistoryRoom();
            handled = true;
          } else if (
            rayHit?.kind === 'console' ||
            this.historyRoom.isNearConsole(src.palmPos, 1.5)
          ) {
            this.historyRoom.triggerCenterCrystal();
            handled = true;
          }
        } else if (!handled && this.inSecretRoom) {
          if (!this.secretVault.isGasActive()) {
            if (
              this.secretVault.lockPuzzle.mode !== 'hidden' &&
              rayOrigin &&
              rayDir
            ) {
              const pAct = this.secretVault.lockPuzzle.handlePointerDown(rayOrigin, rayDir);
              if (pAct.kind !== 'none') {
                const mapped = this.secretVault.mapPuzzleAction(pAct, (r) =>
                  this.handleSecretChestAction(r),
                );
                if (mapped.kind !== 'none') this.handleSecretChestAction(mapped);
                handled = true;
              }
            }
            if (
              !handled &&
              (this.secretVault.tryCollectLockpickNear(src.palmPos, 0.55) ||
                (rayOrigin &&
                  rayDir &&
                  this.secretVault.tryCollectLockpickRay(rayOrigin, rayDir, 2.8)))
            ) {
              this.rpg.addLockpicks(1);
              this.showFlashPrompt(
                i18n.lang.secret.lockpickCollected.replace('{count}', String(this.rpg.lockpicks)),
                1.7,
              );
              this.updateHUD();
              handled = true;
            }
            if (!handled && this.secretVault.isNearExitCrystal(src.palmPos, 1.85)) {
              this.exitSecretRoom();
              handled = true;
            } else if (
              !handled &&
              this.secretVault.lockPuzzle.mode === 'hidden' &&
              this.secretVault.isNearChest(src.palmPos, 2.35)
            ) {
              const res = this.secretVault.openChestPrompt(this.rpg.lockpicks);
              if (res.kind !== 'none') {
                this.handleSecretChestAction(res);
                handled = true;
              }
            }
          }
        } else if (!handled && this.inPlayerHome) {
          if (this.playerHome.isNearExitPortal(src.palmPos, 2.0)) {
            this.exitPlayerHome();
            handled = true;
          }
        } else if (!handled && !this.inCity) {
          const npcTouchZone =
            this.forgeNpc && this.forgeNpc.group.visible
              ? this.forgeNpc.touchQuestUi(src.palmPos)
              : null;
          const npcRayZone =
            !npcTouchZone && this.forgeNpc && this.forgeNpc.group.visible && rayOrigin && rayDir
              ? this.forgeNpc.raycastQuestUi(rayOrigin, rayDir)
              : null;
          const npcZone = npcTouchZone ?? npcRayZone;
          if (npcZone && this.forgeNpc.handleQuestUiSelect(npcZone, i18n.code)) {
            this.triggerVRHaptics(0.32, 42);
            sfx.playChime(587.33);
            handled = true;
          }
          const hitConsole =
            !handled && rayOrigin && rayDir
              ? this.consoles.interactRay(rayOrigin, rayDir, this.multiplayer.localId, this.playerName)
              : false;
          if (hitConsole) {
            handled = true;
          } else if (!handled) {
            // Check physical outstretched Book handoff from Lyra when hand reaches out to the book
            const touchingBook =
              this.forgeNpc &&
              this.forgeNpc.isOfferingBook() &&
              src.palmPos.distanceTo(this.forgeNpc.getOfferedBookWorldPosition(_vecB)) < 0.68;
            if (touchingBook && this.tryClaimLyraBook()) {
              handled = true;
            } else {
              const match = this.propsManager.findGrabbableWithInfo(
                src.palmPos,
                0.28,
                rayOrigin,
                rayDir,
                side,
              );
              if (match) {
                const grabRes = this.tryGrabPropWithStrengthCheck(
                  match.prop,
                  side,
                  src.palmPos,
                  src.handQuat,
                  match.byRay,
                );
                if (grabRes.looseHeld) st.prop = match.prop;
                handled = true;
              } else if (
                this.forgeNpc &&
                this.forgeNpc.canPlayerClaimOfferedBook(
                  this.getCurrentPlayerXZ(_playerXZ),
                  this.vrFrameHands.right.active ? this.vrFrameHands.right.palmPos : undefined,
                  this.vrFrameHands.left.active ? this.vrFrameHands.left.palmPos : undefined,
                ) &&
                this.tryClaimLyraBook()
              ) {
                handled = true;
              }
            }
          }
        }

        // 3b. Prevent Moon Grass touch+fist grab from priming Fire Orb
        if (
          !handled &&
          !this.inCity &&
          this.moonGrass.group.visible &&
          this.moonGrass.findCandidateNearPoint(src.palmPos, 0.58)
        ) {
          handled = true;
        }

        // 4. Prime equipped Fire Orb throw if Orb is equipped in this hand
        if (!handled && this.rpg.handSlots[thisHandSlot]?.weaponKind === 'orb') {
          this.vrOrbPrimed[side] = true;
        }
      } else if (grabbingNow && this.vrActivateCards[side]) {
        const actCard = this.vrActivateCards[side]!;
        if (!this.lootCards.cards.includes(actCard)) {
          this.vrActivateCards[side] = null;
        } else {
          const touchMatch = this.lootCards.findArtworkTouchCandidate(src.palmPos) === actCard;
          const rayMatch = Boolean(
            rayOrigin &&
              rayDir &&
              (() => {
                const h = this.lootCards.raycastCard(rayOrigin, rayDir);
                return h && h.card === actCard && h.zone === 'artwork';
              })(),
          );
          if (touchMatch || rayMatch) {
            const holdDur = Math.max(0.5, this.lootCards.getHoldDurationSec(actCard));
            const prevPct = Math.floor((actCard.activateTimer / holdDur) * 8);
            const res = this.lootCards.advanceCardActivation(actCard, dt);
            if (!res.activated && Math.floor(res.progressRatio * 8) > prevPct) {
              this.triggerVRHaptics(0.16, 18);
            }
          }
        }
      } else if (grabbingNow && !st.prop && !st.card && this.coopPullPropId && !this.inCity) {
        // Keep co-op pull intent alive while player squeezes trigger/grip near a heavy prop
        const pullTarget = this.propsManager.props.find((x) => x.id === this.coopPullPropId);
        if (pullTarget && !pullTarget.isHeld) {
          const distToHand = this.propsManager.getDistanceToPropSurface(pullTarget, src.palmPos);
          if (distToHand < 0.75) {
            this.coopPullTimer = 0.45;
            const partnerStr = this.multiplayer.getCoopStrengthForProp(
              pullTarget.id,
              pullTarget.mesh.position,
            );
            if (pullTarget.weightKg <= this.rpg.getSingleHandStrengthKg() + partnerStr) {
              const grabRes = this.tryGrabPropWithStrengthCheck(
                pullTarget,
                side,
                src.palmPos,
                src.handQuat,
                false,
              );
              if (grabRes.looseHeld) st.prop = pullTarget;
            }
          }
        }
      } else if (!grabbingNow) {
        this.vrActivateCards[side] = null;
        if (this.soulCrystal.triPanel.isDragging(side) && rayOrigin && rayDir) {
          this.soulCrystal.triPanel.handlePointerUp(rayOrigin, rayDir, side);
        }

        // Release drawn VR bow arrow!
        if (this.vrBowDraw.active && this.vrBowDraw.drawSide === side) {
          if (this.vrBowDraw.pullDist >= 0.2) {
            if (this.rpg.consumeArrow()) {
              const bowFh = this.vrFrameHands[this.vrBowDraw.bowSide];
              this._bowAimDir.copy(bowFh.palmPos).sub(src.palmPos);
              if (this._bowAimDir.lengthSq() > 0.001) {
                this._bowAimDir.normalize();
                this._bowOrigin.copy(bowFh.palmPos).addScaledVector(this._bowAimDir, 0.08);
                const pullRatio = THREE.MathUtils.clamp((this.vrBowDraw.pullDist - 0.2) / 0.42, 0.25, 1.0);
                const launchVel = _throwVel.copy(this._bowAimDir).multiplyScalar(14 + pullRatio * 20);
                this.propsManager.spawnArrowProjectile(this._bowOrigin, launchVel);
              }
            } else {
              sfx.playUiError();
              this.showFlashPrompt(i18n.lang.rpg.outOfArrowsFlash, 2.0);
            }
          }
          this.vrBowDraw.active = false;
          this.vrBowDraw.pullDist = 0;
        }

        // Throw primed Fire Orb on fast swing release (in Red mode, slow release drops orb physically)
        let orbThrownThisFrame = false;
        if (this.vrOrbPrimed[side]) {
          this.vrOrbPrimed[side] = false;
          const isRedOrb = this.rpg.handGripModes[thisHandSlot] === 'gripHold';
          if (this.rpg.handSlots[thisHandSlot]?.weaponKind === 'orb') {
            const shouldFirePool = isRedOrb
              ? st.vel.length() > 1.25
              : st.vel.length() > 1.25 || (rayDir && this.slimes.group.visible);
            if (shouldFirePool && this.rpg.consumeOrbFromHand(thisHandSlot)) {
              orbThrownThisFrame = true;
              if (st.vel.length() > 1.25) {
                _throwVel.copy(st.vel).multiplyScalar(1.45);
              } else if (rayDir) {
                _throwVel.copy(rayDir).multiplyScalar(10.5);
                _throwVel.y += 2.4;
              }
              this.propsManager.launchThrownOrb(src.palmPos, _throwVel);
            }
          }
        }

        if (st.card) {
          this.lootCards.releaseCard(st.card, st.vel);
          st.card = null;
        }

        if (st.prop) {
          const handsOnProp =
            (st.prop.heldBy && st.prop.heldBy !== 'mouse' ? 1 : 0) +
            (st.prop.secondaryHeldBy ? 1 : 0);
          if (st.prop.awaitingLiftSupport) {
            _throwVel.set(0, 0, 0);
          } else {
            const effStr =
              this.rpg.getLiftCapacityKg(handsOnProp >= 2 ? 2 : 1) +
              this.multiplayer.getCoopStrengthForProp(st.prop.id, st.prop.mesh.position, 3.6);
            const throwScale = this.propsManager.getThrowVelocityScale(st.prop.weightKg, effStr);
            _throwVel.copy(st.vel).multiplyScalar(1.35 * throwScale);
            if (_throwVel.length() > 1.8) {
              this.awardStrengthWork(st.prop.weightKg * 0.5);
            }
          }
          this.propsManager.releaseProp(st.prop, _throwVel, side);
          st.prop = null;
        }

        // Red mode ('gripHold'): releasing grip unmagnetizes & drops/throws/holsters weapon!
        if (
          !orbThrownThisFrame &&
          this.rpg.handGripModes[thisHandSlot] === 'gripHold' &&
          this.rpg.handSlots[thisHandSlot]
        ) {
          if (!this.tryDrawOrHolsterBodySlotVR(side, src.palmPos, 'holster').handled) {
            const wasHolding = st.wasGrabbing;
            if (wasHolding) {
              _throwVel.copy(st.vel).multiplyScalar(1.35);
            } else {
              _throwVel.set(0, 0, 0);
            }
            if (_throwVel.length() > 1.8) {
              this.awardStrengthWork(this.rpg.handSlots[thisHandSlot]!.weightKg * 0.5);
            }
            this.dropEquippedWeaponToWorld(thisHandSlot, _throwVel, src.palmPos, src.handQuat);
          }
        }
      }
      st.wasGrabbing = grabbingNow;

      // Unified Palm-Up (summon) & Palm-Down+Fist (5s dismiss) gesture detection
      // Local -Y is palm normal for both grip-rotated controllers & WebXR hand-tracking
      _toHand.copy(src.palmPos).sub(headPosNow);
      const handDist = _toHand.length();
      const inFront = handDist >= 0.22 && handDist <= 0.98 && _toHand.normalize().dot(headFwd) > 0.34;
      const notTooLow = src.palmPos.y > headPosNow.y - 0.65;
      const palmNormY = _vecB.set(0, -1, 0).applyQuaternion(src.handQuat).y;

      const isPalmUp =
        !st.prop &&
        !st.card &&
        src.curl < 0.35 &&
        src.fistCurl < 0.4 &&
        inFront &&
        notTooLow &&
        palmNormY > 0.52;

      const isPalmDownFist =
        !st.prop &&
        !st.card &&
        palmNormY < -0.50 &&
        Math.max(src.curl, src.fistCurl) >= 0.62;

      // VR Room 6 Moon Grass harvesting: walk up, touch plant with hand, and close fist for 3 seconds
      const isFistSqueezing = grabbingNow || src.fistCurl >= 0.54 || src.curl >= 0.58;
      if (
        !this.inCity &&
        !this.inSecretRoom &&
        !this.inHistoryRoom &&
        this.moonGrass.group.visible &&
        !st.prop &&
        !st.card &&
        !this.soulCrystal.triPanel.visible &&
        !this.greenCrystal.corePanel.visible &&
        !this.vrBowDraw.active &&
        isFistSqueezing
      ) {
        const plant = this.moonGrass.findCandidateNearPoint(src.palmPos, 0.58);
        if (plant) {
          const prevProg = plant.harvestProgress;
          const completed = this.moonGrass.advanceGather(plant, dt);
          if (completed) {
            this.completeMoonGrassHarvest(plant.pos);
          } else if (Math.floor(plant.harvestProgress * 5) !== Math.floor(prevProg * 5)) {
            this.triggerVRHaptics(0.18, 22);
          }
        }
      }

      this.vrHandPoses[side].pos.copy(src.palmPos);
      this.vrHandPoses[side].palmUp = isPalmUp;
      this.vrHandPoses[side].palmDownFist = isPalmDownFist;
      this.vrHandPoses[side].triggerPressed = grabbingNow;
      this.vrPalmsUpFistPose[side] =
        !st.prop &&
        !st.card &&
        inFront &&
        notTooLow &&
        palmNormY > 0.38 &&
        Math.max(src.curl, src.fistCurl) >= 0.56;
    });

    return speed;
  }

  private applyVRReferenceSpaceOffset() {
    if (!this.baseReferenceSpace || !(xb.core.renderer instanceof THREE.WebGLRenderer)) return;
    _xrInvQuat.setFromAxisAngle(_up, -this.vrYawOffset);
    _xrOffsetPos
      .set(-this.vrAnchorPos.x, -this.vrAnchorPos.y, -this.vrAnchorPos.z)
      .applyQuaternion(_xrInvQuat);
    const xform = new XRRigidTransform(
      { x: _xrOffsetPos.x, y: _xrOffsetPos.y, z: _xrOffsetPos.z, w: 1 },
      { x: _xrInvQuat.x, y: _xrInvQuat.y, z: _xrInvQuat.z, w: _xrInvQuat.w },
    );
    xb.core.renderer.xr.setReferenceSpace(this.baseReferenceSpace.getOffsetReferenceSpace(xform));
  }

  private releaseAllHeldVR() {
    for (const side of ['left', 'right'] as const) {
      const st = this.vrHands[side];
      this.vrActivateCards[side] = null;
      this.vrTouchHoverByHand[side] = null;
      if (st.prop) {
        this.propsManager.releaseProp(st.prop, _zeroVec, side);
        st.prop = null;
      }
      if (st.card) {
        this.lootCards.releaseCard(st.card, _zeroVec);
        st.card = null;
      }
      st.wasGrabbing = false;
    }
    this.lootCards?.setTouchArtworkHover(null);
  }

  private updatePropsAndHandTargets(dt: number) {
    const cam = xb.core.camera;
    const handTargets = this.handTargetsScratch;
    handTargets.left = undefined;
    handTargets.right = undefined;
    handTargets.mouse = undefined;

    if (this.inVR) {
      const leftFH = this.vrFrameHands.left;
      if (leftFH.active) {
        this.handSlotLeft.pos.copy(leftFH.palmPos);
        this.handSlotLeft.quat.copy(leftFH.handQuat);
        handTargets.left = this.handSlotLeft;
      }
      const rightFH = this.vrFrameHands.right;
      if (rightFH.active) {
        this.handSlotRight.pos.copy(rightFH.palmPos);
        this.handSlotRight.quat.copy(rightFH.handQuat);
        handTargets.right = this.handSlotRight;
      }
    } else if (this.browserGrabHeld) {
      const camPos = cam.position;
      const camQuat = cam.quaternion;
      const swingDrop = this.browserSwingTimer > 0 ? Math.sin((this.browserSwingTimer / 0.24) * Math.PI) * 0.45 : 0;
      const holdX = this.browserGrabHands === 2 ? 0.06 - swingDrop * 0.16 : 0.32 - swingDrop * 0.25;
      const holdY = this.browserGrabHands === 2 ? -0.32 - swingDrop * 0.15 : -0.26 - swingDrop * 0.15;
      const holdZ = this.browserGrabHands === 2 ? -0.84 - swingDrop * 0.4 : -0.78 - swingDrop * 0.4;
      _mouseHoldPos
        .set(holdX, holdY, holdZ)
        .applyQuaternion(camQuat)
        .add(camPos);
      _mouseHoldQuat.copy(camQuat);
      if (this.browserSwingTimer > 0) {
        _swingEuler.set(-1.05 * swingDrop, 0.3, 0);
        _swingQuat.setFromEuler(_swingEuler);
        _mouseHoldQuat.multiply(_swingQuat);
      }
      handTargets.mouse = this.handSlotMouse;
    }

    this.propsManager.update(
      this.elapsed,
      dt,
      handTargets,
      this.slimes.group.visible ? this.slimes : undefined,
      (skillKey, dmg) => {
        this.combatCooldownTimer = 8.0;
        this.awardSkillDamage(skillKey, dmg);
      },
      (prop) => {
        if (!prop.isBarbell) return null;
        const partner = this.multiplayer.getCoopBarbellPartner(prop.id, prop.coopEndSide);
        if (!partner) {
          if (this.coopBarbellJoinedId === prop.id) this.coopBarbellJoinedId = null;
          return null;
        }
        if (this.coopBarbellJoinedId !== prop.id) {
          this.coopBarbellJoinedId = prop.id;
          const localHands: 1 | 2 = !this.inVR
            ? this.browserGrabHands
            : prop.secondaryHeldBy
              ? 2
              : 1;
          const totalKg = this.rpg.getLiftCapacityKg(localHands) + partner.strengthKg;
          this.showFlashPrompt(
            i18n.lang.rpg.coopBarbellJoinedFlash.replace('{kg}', String(totalKg)),
            2.6,
          );
        }
        return { handPos: partner.handPos, endSide: partner.endSide };
      },
    );

    // Sync auto-docked props & track Strength lifting reps / two-hand & co-op capacity
    const processHeldStrengthAndCoop = (
      held: GrabbableProp | null,
      releasingHand: 'left' | 'right' | 'mouse',
    ): boolean => {
      if (!held || !held.isHeld) return false;

      const localHands: 1 | 2 =
        releasingHand === 'mouse'
          ? this.browserGrabHands
          : held.heldBy && held.heldBy !== 'mouse' && held.secondaryHeldBy
            ? 2
            : 1;
      const localCap = this.rpg.getLiftCapacityKg(localHands);
      const partnerStr = this.multiplayer.getCoopStrengthForProp(
        held.id,
        held.mesh.position,
        3.6,
      );
      const totalStr = localCap + partnerStr;

      if (held.awaitingLiftSupport) {
        this.coopPullPropId = held.id;
        this.coopPullTimer = 0.45;
        if (totalStr >= held.weightKg) {
          held.awaitingLiftSupport = false;
          held.lastRepY = held.mesh.position.y;
          held.dualHandInitialized = false;
          held.needsPrimaryRebind = true;
          sfx.playGrab();
          if (this.inVR) this.triggerVRHaptics(0.45, 55);
          if (partnerStr > 0 && held.weightKg > localCap) {
            this.showFlashPrompt(
              i18n.lang.rpg.coopLiftingFlash
                .replace('{weight}', String(held.weightKg))
                .replace('{total}', String(totalStr)),
              2.2,
            );
          }
        } else if (releasingHand !== 'mouse') {
          const handPos = this.vrFrameHands[releasingHand].palmPos;
          if (this.propsManager.getDistanceToPropSurface(held, handPos) > 1.05) {
            this.propsManager.releaseProp(held, _zeroVec, releasingHand);
            return false;
          }
          return true;
        }
      } else if (totalStr < held.weightKg) {
        this.coopPullPropId = held.id;
        this.coopPullTimer = 0.45;
        this.propsManager.releaseProp(held, _zeroVec, releasingHand);
        sfx.playUiError();
        const handCap = this.rpg.getSingleHandStrengthKg();
        if (
          releasingHand !== 'mouse' &&
          localHands === 1 &&
          held.weightKg <= this.rpg.strengthKg + partnerStr
        ) {
          this.showFlashPrompt(
            i18n.lang.rpg.needSecondHandVrFlash
              .replace('{weight}', String(held.weightKg))
              .replace('{handStr}', String(handCap))
              .replace('{str}', String(this.rpg.strengthKg)),
            2.4,
          );
        } else {
          this.showFlashPrompt(
            i18n.lang.rpg.tooHeavyFlash
              .replace('{weight}', String(held.weightKg))
              .replace('{handStr}', String(handCap))
              .replace('{str}', String(this.rpg.strengthKg)),
            2.4,
          );
        }
        return false;
      }

      if (!held.awaitingLiftSupport && held.weightKg >= 2) {
        const curY = held.mesh.position.y;
        const refY = held.lastRepY ?? curY;
        if (curY < refY - 0.12) {
          held.lastRepY = curY;
        } else if (curY - refY >= 0.14 && this.elapsed - (held.lastRepTime ?? 0) >= 0.55) {
          held.lastRepY = curY;
          held.lastRepTime = this.elapsed;
          this.awardStrengthWork(held.weightKg);
        }
      }
      return true;
    };

    if (this.browserGrabHeld && !processHeldStrengthAndCoop(this.browserGrabHeld, 'mouse')) {
      this.browserGrabHeld = null;
      this.browserGrabHands = 1;
      this.localRig.setHandCurl('left', 0);
      this.localRig.setHandCurl('right', 0);
    }
    for (const side of ['left', 'right'] as const) {
      const vp = this.vrHands[side].prop;
      if (vp && (!vp.isHeld || !processHeldStrengthAndCoop(vp, side))) {
        this.vrHands[side].prop = null;
      }
    }
  }

  private updateEquippedHandWeapons(dt: number) {
    const cam = xb.core.camera;
    const camPos = cam.position;
    const camQuat = cam.quaternion;

    for (const slot of ['leftHand', 'rightHand'] as const) {
      const ev = this.equippedVisuals[slot];
      if (ev.hitCooldown > 0) ev.hitCooldown = Math.max(0, ev.hitCooldown - dt);
      if (!ev.mesh || !ev.kind) continue;

      const side: 'left' | 'right' = slot === 'leftHand' ? 'left' : 'right';
      const vrHoldingPhysicalProp = this.inVR && Boolean(this.vrHands[side].prop);
      const browserHoldingPhysicalProp = !this.inVR && slot === 'rightHand' && Boolean(this.browserGrabHeld);
      ev.mesh.visible = !vrHoldingPhysicalProp && !browserHoldingPhysicalProp;
      if (!ev.mesh.visible) continue;

      if (this.inVR && this.vrFrameHands[side].active) {
        const fh = this.vrFrameHands[side];
        ev.mesh.position.copy(fh.palmPos);
        ev.mesh.quaternion.copy(fh.handQuat);
        if (ev.kind === 'shield') {
          // Align shield cleanly outside the forearm
          _swingEuler.set(0, side === 'left' ? -Math.PI / 2 : Math.PI / 2, 0);
          _swingQuat.setFromEuler(_swingEuler);
          ev.mesh.quaternion.multiply(_swingQuat);
        } else if (ev.kind === 'bow') {
          if (this.vrBowDraw.active && this.vrBowDraw.bowSide === side) {
            const drawHand = this.vrFrameHands[this.vrBowDraw.drawSide];
            // Aim bow -Z from drawHand -> bowHand, keeping bow +Y aligned with thumb-UP grip cant
            _bowAimZ.copy(drawHand.palmPos).sub(fh.palmPos);
            if (_bowAimZ.lengthSq() > 0.0025) {
              _bowAimZ.normalize();
              _bowAimUp
                .set(side === 'left' ? 1 : -1, 0, 0)
                .applyQuaternion(fh.handQuat)
                .normalize();
              _bowAimX.crossVectors(_bowAimUp, _bowAimZ);
              if (_bowAimX.lengthSq() < 0.001) {
                _bowAimX.crossVectors(_up, _bowAimZ);
              }
              _bowAimX.normalize();
              _bowAimY.crossVectors(_bowAimZ, _bowAimX).normalize();
              _bowBasisMat.makeBasis(_bowAimX, _bowAimY, _bowAimZ);
              ev.mesh.quaternion.setFromRotationMatrix(_bowBasisMat);
            } else {
              _swingEuler.set(0, 0, side === 'left' ? -Math.PI / 2 : Math.PI / 2);
              _swingQuat.setFromEuler(_swingEuler);
              ev.mesh.quaternion.multiply(_swingQuat);
            }
          } else {
            // Upright bow along the grip (thumb-UP, riser in palm, string facing back toward player)
            _swingEuler.set(0, 0, side === 'left' ? -Math.PI / 2 : Math.PI / 2);
            _swingQuat.setFromEuler(_swingEuler);
            ev.mesh.quaternion.multiply(_swingQuat);
          }
        } else {
          // Point blade/haft forward along -Z controller barrel
          _swingEuler.set(-Math.PI * 0.42, 0, 0);
          _swingQuat.setFromEuler(_swingEuler);
          ev.mesh.quaternion.multiply(_swingQuat);
        }
      } else {
        // Browser First-Person Viewmodel positioning
        const xOff = side === 'left' ? -0.34 : 0.34;
        const swing =
          this.browserSwingTimer > 0 && side === 'right'
            ? Math.sin((this.browserSwingTimer / 0.24) * Math.PI) * 0.45
            : 0;
        _mouseHoldPos
          .set(xOff - swing * 0.22, -0.28 - swing * 0.14, -0.58 - swing * 0.32)
          .applyQuaternion(camQuat)
          .add(camPos);
        ev.mesh.position.copy(_mouseHoldPos);
        ev.mesh.quaternion.copy(camQuat);

        if (ev.kind === 'shield') {
          _swingEuler.set(0.05, side === 'left' ? 0.35 : -0.35, 0);
        } else if (ev.kind === 'bow') {
          _swingEuler.set(0, 0, 0.14);
        } else {
          _swingEuler.set(-0.68 - swing * 1.15, 0.2, 0.08);
        }
        _swingQuat.setFromEuler(_swingEuler);
        ev.mesh.quaternion.multiply(_swingQuat);
      }

      const moved = ev.mesh.position.distanceTo(ev.lastWorldPos);
      ev.speed = dt > 0 ? moved / dt : 0;
      ev.lastWorldPos.copy(ev.mesh.position);

      // Animate VR two-handed bow draw string & nocked arrow
      if (ev.kind === 'bow') {
        const bowLine = ev.mesh.userData.bowString as THREE.Line | undefined;
        if (this.vrBowDraw.active && this.vrBowDraw.bowSide === side) {
          const bowHand = this.vrFrameHands[side];
          const drawHand = this.vrFrameHands[this.vrBowDraw.drawSide];
          const dist = bowHand.palmPos.distanceTo(drawHand.palmPos);
          this.vrBowDraw.pullDist = dist;

          if (!this.vrBowDraw.nockedArrow) {
            this.vrBowDraw.nockedArrow = this.propsManager.createArrowMesh();
            this.vrBowDraw.nockedArrow.xb = { pointerEvents: 'none' };
            this.add(this.vrBowDraw.nockedArrow);
          }
          this.vrBowDraw.nockedArrow.visible = true;
          _vecA.copy(bowHand.palmPos).sub(drawHand.palmPos);
          if (_vecA.lengthSq() > 0.001) {
            _vecA.normalize();
            this.vrBowDraw.nockedArrow.position.copy(drawHand.palmPos).addScaledVector(_vecA, 0.415);
            _vecB.copy(drawHand.palmPos).addScaledVector(_vecA, 1.5);
            this.vrBowDraw.nockedArrow.lookAt(_vecB);
          } else {
            this.vrBowDraw.nockedArrow.position.copy(bowHand.palmPos);
          }

          if (bowLine) {
            const attr = bowLine.geometry.attributes.position as THREE.BufferAttribute;
            const localDraw = ev.mesh.worldToLocal(_vecC.copy(drawHand.palmPos));
            attr.setXYZ(
              1,
              THREE.MathUtils.clamp(localDraw.x, -0.06, 0.06),
              THREE.MathUtils.clamp(localDraw.y, -0.08, 0.08),
              THREE.MathUtils.clamp(localDraw.z, 0.2, 0.78),
            );
            attr.needsUpdate = true;
          }
        } else {
          if (this.vrBowDraw.nockedArrow) {
            this.vrBowDraw.nockedArrow.visible = false;
          }
          if (bowLine) {
            const attr = bowLine.geometry.attributes.position as THREE.BufferAttribute;
            attr.setXYZ(1, 0, 0, 0.2);
            attr.needsUpdate = true;
          }
        }
      }
    }

    // Position weapons stored in upper shoulder-blade Back Slots
    for (const bSlot of ['leftBack', 'rightBack'] as const) {
      const bv = this.backVisuals[bSlot];
      if (!bv.mesh) continue;
      bv.mesh.visible = Boolean(this.rpg.backSlots[bSlot]);
      if (bv.mesh.visible) {
        this.getBackSlotWorldPose(bSlot, bv.mesh.position, bv.mesh.quaternion);
      }
    }

    // Position daggers & magic orbs magnetized on lower rear-belt Waist Slots
    for (const wSlot of ['leftWaist', 'rightWaist'] as const) {
      const wv = this.waistVisuals[wSlot];
      if (!wv.mesh) continue;
      const wItem = this.rpg.waistSlots[wSlot];
      wv.mesh.visible = Boolean(wItem);
      if (wv.mesh.visible) {
        this.getWaistSlotWorldPose(wSlot, wv.kind, wv.mesh.position, wv.mesh.quaternion);
      }
    }
  }

  private updateRoom4PortalDwell(playerXZ: THREE.Vector3, dt: number) {
    const portal = this.propsManager.portalCube;
    const inside = portal.isPlayerInside(
      playerXZ.x,
      playerXZ.z,
      this.portalDwellTime > 0 ? 0.14 : -0.06,
    );

    if (inside) {
      this.portalDwellTime += dt;

      if (!this.portalRandomizedThisVisit && this.portalDwellTime >= 3.0) {
        this.portalRandomizedThisVisit = true;
        this.randomizeAllCustomization();
        sfx.playPortalRandomize();
        portal.triggerFlash(1.0);
        this.showFlashPrompt(i18n.lang.ui.portalRandomizedFlash, 3.0);
      }

      if (!this.portalResetThisVisit && this.portalDwellTime >= 10.0) {
        this.portalResetThisVisit = true;
        this.resetCustomizationToInitial();
        sfx.playPortalReset();
        portal.triggerFlash(1.25);
        this.showFlashPrompt(i18n.lang.ui.portalResetDone, 3.2);
      }

      this.propsManager.setPortalLabelOverride(this.getPortalStatusPrompt());
    } else if (
      this.portalDwellTime > 0 ||
      this.portalRandomizedThisVisit ||
      this.portalResetThisVisit
    ) {
      this.portalDwellTime = 0;
      this.portalRandomizedThisVisit = false;
      this.portalResetThisVisit = false;
      this.propsManager.setPortalLabelOverride('');
    }

    portal.update(
      this.elapsed,
      dt,
      this.portalDwellTime,
      this.portalRandomizedThisVisit,
      this.portalResetThisVisit,
    );
  }

  private checkSlimeCombatHits() {
    // 1. Loose physical props (vases, candlesticks, language cubes, etc.)
    for (const prop of this.propsManager.props) {
      if (prop.kind === 'weapon' && prop.forgeWeaponKind) continue;
      if (prop.hitCooldown > 0) continue;

      const isFastSwing = prop.isHeld && prop.handSpeed > 2.2;
      const isThrown = !prop.isHeld && prop.velocity.length() > 1.8;
      if (isFastSwing && this.inVR && this.vrSwingCooldown <= 0) {
        sfx.playSwing();
        this.vrSwingCooldown = 0.28;
      }
      if (!isFastSwing && !isThrown) continue;

      for (const slime of this.slimes.slimes) {
        if (!slime.alive) continue;
        _slimeCenter.set(slime.group.position.x, slime.group.position.y + 0.45, slime.group.position.z);
        const surfaceDist = this.propsManager.getDistanceToPropSurface(prop, _slimeCenter);
        if (surfaceDist <= 0.85) {
          prop.hitCooldown = 0.35;
          this.combatCooldownTimer = 8.0;
          const rawDmg = this.propsManager.rollDamage(prop);
          const dmg = this.masterySurgeTimer > 0 ? Math.round(rawDmg * 1.25) : rawDmg;
          const hitSpeed = isThrown ? prop.velocity.length() : prop.handSpeed;
          const impactKg =
            prop.rpgWeaponItem?.impactForceKg ??
            this.propsManager.computePropImpactForceKg(prop, hitSpeed);
          _hitDir.copy(slime.group.position).sub(prop.mesh.position);
          const actual = this.slimes.applyDamage(slime, dmg, _hitDir, impactKg);
          if (prop.rpgWeaponItem?.weaponKind && actual > 0) {
            this.awardSkillDamage(WEAPON_SPECS[prop.rpgWeaponItem.weaponKind].skillKey, actual);
            this.showFlashPrompt(`${prop.rpgWeaponItem.getName()}: -${dmg}`, 1.2);
          }
          if (isThrown) {
            prop.velocity.multiplyScalar(-0.35);
            prop.velocity.y = 2.6;
          }
          break;
        }
      }
    }

    // 2. VR Equipped Weapons Melee Swings & Shield Bashes -> awards Weapon Skill XP!
    if (this.inVR) {
      for (const slot of ['leftHand', 'rightHand'] as const) {
        const ev = this.equippedVisuals[slot];
        if (!ev.mesh || !ev.kind || !ev.mesh.visible) continue;
        if (ev.kind === 'bow' || ev.kind === 'orb') continue;
        if (ev.hitCooldown > 0 || ev.speed < 1.85) continue;

        if (this.vrSwingCooldown <= 0) {
          if (ev.kind === 'shield') sfx.playShieldBlock();
          else sfx.playSwing();
          this.vrSwingCooldown = 0.26;
        }

        const spec = WEAPON_SPECS[ev.kind];
        for (const slime of this.slimes.slimes) {
          if (!slime.alive) continue;
          _slimeCenter.set(slime.group.position.x, slime.group.position.y + 0.45, slime.group.position.z);
          if (ev.mesh.position.distanceTo(_slimeCenter) <= 1.38) {
            ev.hitCooldown = 0.34;
            this.combatCooldownTimer = 8.0;
            const rawDmg = Math.round(spec.dmgMin + Math.random() * (spec.dmgMax - spec.dmgMin));
            const dmg = this.masterySurgeTimer > 0 ? Math.round(rawDmg * 1.25) : rawDmg;
            _hitDir.copy(slime.group.position).sub(ev.mesh.position);
            const impactKg =
              ev.kind === 'shield'
                ? SHIELD_BASH_IMPACT_KG
                : spec.impactForceKg + Math.round(this.rpg.strengthKg * 0.25);
            const actual = this.slimes.applyDamage(slime, dmg, _hitDir, impactKg);
            this.awardSkillDamage(spec.skillKey, actual);
            this.triggerVRHaptics(ev.kind === 'shield' ? 0.9 : 0.45, ev.kind === 'shield' ? 160 : 80);
            break;
          }
        }
      }
    }
  }

  private updateLocalRig(moveSpeed: number, dt: number) {
    const cam = xb.core.camera;
    const headPos = cam.getWorldPosition(_headPos);
    const headQuat = cam.getWorldQuaternion(_headQuat);

    const leftFH = this.vrFrameHands.left;
    const rightFH = this.vrFrameHands.right;

    if (this.inVR && (leftFH.active || rightFH.active)) {
      if (leftFH.active) {
        _lhPos.copy(leftFH.wristPos);
        _lhQuat.copy(leftFH.handQuat);
      } else {
        _lhPos.set(-0.28, -0.34, -0.34).applyQuaternion(headQuat).add(headPos);
        _lhQuat.copy(headQuat);
      }

      if (rightFH.active) {
        _rhPos.copy(rightFH.wristPos);
        _rhQuat.copy(rightFH.handQuat);
      } else {
        _rhPos.set(0.28, -0.34, -0.34).applyQuaternion(headQuat).add(headPos);
        _rhQuat.copy(headQuat);
      }
    } else {
      const swing = this.browserSwingTimer > 0 ? Math.sin((this.browserSwingTimer / 0.24) * Math.PI) * 0.45 : 0;
      _lhPos.set(-0.28, -0.34, -0.34).applyQuaternion(headQuat).add(headPos);
      _lhQuat.copy(headQuat);
      _rhPos
        .set(0.3 - swing * 0.2, -0.3 - swing * 0.1, -0.45 - swing * 0.35)
        .applyQuaternion(headQuat)
        .add(headPos);
      _rhQuat.copy(headQuat);
    }

    this.localRig.updateKinematics(
      headPos,
      headQuat,
      _lhPos,
      _lhQuat,
      _rhPos,
      _rhQuat,
      moveSpeed,
      this.currentFloorY,
      dt,
    );
  }

  private getCurrentPlayerXZ(out: THREE.Vector3 = _playerXZ): THREE.Vector3 {
    const p = xb.core.camera.getWorldPosition(_vecA);
    return out.set(p.x, 0, p.z);
  }

  private updateHUD() {
    if (!this.browserActive) return;
    const pos = this.getCurrentPlayerXZ(_playerXZ);
    if (this.hudLocation) {
      const locStr = this.inPlayerHome
        ? i18n.lang.locations.playerHome
        : this.inHistoryRoom
          ? i18n.lang.locations.historyVault
          : this.inSecretRoom
            ? `${i18n.lang.locations.secretVault} · ${formatCountdown(this.secretVault.getRemainingSeconds())}`
            : this.inCity
              ? i18n.lang.locations.city
              : this.dungeon.getLocationTitle(pos.x, pos.z);
      if (locStr !== this.hudCache.location) {
        this.hudCache.location = locStr;
        this.hudLocation.textContent = locStr;
      }
    }
    if (this.hudGoldVal && this.rpg.goldCoins !== this.hudCache.gold) {
      this.hudCache.gold = this.rpg.goldCoins;
      this.hudGoldVal.textContent = String(this.rpg.goldCoins);
    }
    if (this.hudSilverVal && this.rpg.silverCoins !== this.hudCache.silver) {
      this.hudCache.silver = this.rpg.silverCoins;
      this.hudSilverVal.textContent = String(this.rpg.silverCoins);
    }
    if (this.hudLockpicksWrap && this.hudLockpicksVal) {
      const showLp = this.inSecretRoom || this.rpg.lockpicks > 0;
      if (showLp !== this.hudCache.lockpicksVisible) {
        this.hudCache.lockpicksVisible = showLp;
        this.hudLockpicksWrap.classList.toggle('hidden', !showLp);
      }
      if (this.rpg.lockpicks !== this.hudCache.lockpicks) {
        this.hudCache.lockpicks = this.rpg.lockpicks;
        this.hudLockpicksVal.textContent = String(this.rpg.lockpicks);
      }
    }
    if (this.hudLang) {
      const langStr = `${i18n.lang.ui.languageLabel}: ${i18n.lang.nativeName}`;
      if (langStr !== this.hudCache.lang) {
        this.hudCache.lang = langStr;
        this.hudLang.textContent = langStr;
      }
    }
    if (this.hudPlayers) {
      const playersStr = `${i18n.lang.ui.playersLabel}: ${this.multiplayer.activePlayerCount} / 30`;
      if (playersStr !== this.hudCache.players) {
        this.hudCache.players = playersStr;
        this.hudPlayers.textContent = playersStr;
      }
    }

    if (this.hudPrompt) {
      let prompt = '';
      if (this.promptFlashTimer > 0) {
        prompt = this.promptFlashMsg;
      } else if (this.browserGrabHeld) {
        if (
          this.browserGrabHeld.kind === 'customPart' &&
          Math.hypot(pos.x - this.propsManager.wellCenterPos.x, pos.z - this.propsManager.wellCenterPos.z) < 4.2
        ) {
          prompt = i18n.lang.ui.dropToWellPrompt;
        } else if (
          this.browserGrabHeld.kind === 'languageCube' &&
          pos.distanceTo(this.propsManager.greenTargetPos) < 3.0
        ) {
          prompt = i18n.lang.ui.dropToPedestalPrompt;
        } else {
          prompt = `${this.browserGrabHeld.getLabel()} · ${this.browserGrabHeld.weightKg} ${i18n.lang.rpg.kgUnit} (${this.browserGrabHeld.damageMin}-${this.browserGrabHeld.damageMax} ${i18n.lang.ui.damageLabel})`;
        }
      } else if (this.greenCrystal.isChamberLocked()) {
        prompt = i18n.lang.cores.ritualActivePrompt.replace(
          '{sec}',
          String(Math.max(1, Math.ceil(this.greenCrystal.getRitualRemainingSeconds()))),
        );
      } else if (this.greenCrystal.canBrowserInteract(xb.core.camera)) {
        prompt = i18n.lang.cores.crystalTouchPrompt;
      } else if (this.soulCrystal.canBrowserInteract(xb.core.camera)) {
        prompt = i18n.lang.stats.crystalTouchPrompt;
      } else if (
        this.soulCrystal.owned &&
        this.soulCrystal.state === 'summoned' &&
        !this.soulCrystal.statsCard.visible
      ) {
        prompt = i18n.lang.stats.crystalSummonedHint;
      } else if (
        this.greenCrystal.owned &&
        this.greenCrystal.state === 'summoned' &&
        !this.greenCrystal.corePanel.visible
      ) {
        prompt = i18n.lang.cores.crystalSummonedHint;
      } else if (this.inPlayerHome) {
        if (this.playerHome.isNearExitPortal(this.browserPos, 2.2)) {
          prompt = `[E] ${i18n.lang.home.exitPortalTitle}`;
        } else {
          if (this.isPointerLocked()) {
            const cam = xb.core.camera;
            _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
            this.playerHome.updateRayHover(cam.position, _rayDir, 'mouse');
          }
          if (
            !this.playerHome.isAchievementPickerOpen() &&
            this.playerHome.isShelfSlotHovered()
          ) {
            prompt = i18n.lang.achievements.shelfHint;
          }
        }
      } else if (this.inHistoryRoom) {
        const cam = xb.core.camera;
        _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
        prompt = this.historyRoom.getBrowserPrompt(this.browserPos, cam.position, _rayDir);
      } else if (this.inSecretRoom) {
        prompt = this.secretVault.getBrowserPrompt(this.browserPos);
      } else if (
        this.playerHome.worldPortalActive &&
        this.playerHome.isNearWorldPortal(this.browserPos, 2.1, this.inCity ? 'city' : 'dungeon')
      ) {
        prompt = `[E] ${i18n.lang.home.portalTitle}`;
      } else if (
        this.multiplayer.isNearLockedRemotePortal(
          this.browserPos.x,
          this.browserPos.z,
          2.1,
          this.inCity ? 'city' : 'dungeon',
        )
      ) {
        prompt = i18n.lang.home.noKeyForPortalFlash;
      } else if (!this.inCity) {
        const hBeamPos = this.dungeon.isRoom1HistoryBeamActive()
          ? this.dungeon.getRoom1HistoryBeamPosition(_vecB)
          : null;
        const beamPos = this.dungeon.isSecretBeamActive()
          ? this.dungeon.getSecretBeamPosition(_vecB)
          : null;
        const portalPos = this.dungeon.getPortalWorldPosition();
        if (hBeamPos && Math.hypot(pos.x - hBeamPos.x, pos.z - hBeamPos.z) < 2.6) {
          prompt = i18n.lang.secret.historyBeamPrompt;
        } else if (beamPos && Math.hypot(pos.x - beamPos.x, pos.z - beamPos.z) < 2.6) {
          const baseBeam = i18n.lang.secret.beamEnterPrompt.replace(
            '{rarity}',
            this.secretVault.getRarityLabel(this.dungeon.getSecretBeamRarity()),
          );
          prompt = `${baseBeam} · ${formatCountdown(this.dungeon.getSecretBeamRemaining())}`;
        } else if (Math.hypot(pos.x - portalPos.x, pos.z - portalPos.z) < 4.5) {
          prompt = i18n.lang.ui.portalPrompt;
        } else {
          const cam = xb.core.camera;
          const rayDir = _rayDir.set(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
          if (this.isPointerLocked() && this.forgeNpc && this.forgeNpc.group.visible) {
            this.forgeNpc.setQuestUiHover(this.forgeNpc.raycastQuestUi(cam.position, rayDir));
          }
          const consoleHover = this.consoles.getHoverPrompt(cam.position, rayDir);
          if (consoleHover) {
            prompt = consoleHover;
          } else {
            _handAnchor.copy(cam.position).addScaledVector(rayDir, 0.8);
            const near = this.propsManager.findNearestGrabbable(
              _handAnchor,
              0.65,
              cam.position,
              rayDir,
            );
            if (this.forgeNpc && this.forgeNpc.canPlayerClaimOfferedBook(this.browserPos)) {
              prompt =
                this.rpg.lyraQuestStage === 'herbs5_ready_handin'
                  ? i18n.lang.npc.claimBagPrompt
                  : i18n.lang.npc.claimBookPrompt;
            } else if (
              this.forgeNpc &&
              this.forgeNpc.isOfferingQuestDecision() &&
              this.forgeNpc.getDistanceTo(this.browserPos) < 10.0
            ) {
              prompt = i18n.lang.npc.questDecisionPrompt;
            } else if (near) {
              const needsTwo = near.weightKg > this.rpg.getSingleHandStrengthKg();
              const weightTxt =
                near.weightKg > 0
                  ? needsTwo
                    ? ` (${near.weightKg} ${i18n.lang.rpg.kgUnit} · ${i18n.lang.rpg.twoHandGrabHint})`
                    : ` (${near.weightKg} ${i18n.lang.rpg.kgUnit})`
                  : '';
              prompt = `[E / LMB] ${i18n.lang.ui.grabPrompt}: ${near.getLabel()}${weightTxt}`;
            } else if (
              this.moonGrass.group.visible &&
              this.moonGrass.findBrowserTarget(this.browserPos, cam.position, rayDir)
            ) {
              prompt = i18n.lang.loot.harvestHoldPrompt;
            } else if (this.portalDwellTime > 0) {
              prompt = this.getPortalStatusPrompt();
            } else if (
              this.forgeNpc &&
              this.forgeNpc.isShowingAskBadge() &&
              this.forgeNpc.getDistanceTo(this.browserPos) < 8.5
            ) {
              prompt = i18n.lang.npc.questAskPrompt;
            } else if (this.forgeNpc && this.forgeNpc.getDistanceTo(this.browserPos) < 9.5) {
              prompt = i18n.lang.npc.talkHint;
            }
          }
        }
      } else {
        if (Math.hypot(pos.x - this.city.returnPortalPos.x, pos.z - this.city.returnPortalPos.z) < 4.5) {
          prompt = `[E] ${i18n.lang.ui.returnComplex}`;
        }
      }

      const visible = Boolean(prompt);
      if (visible) {
        if (prompt !== this.hudCache.prompt) {
          this.hudCache.prompt = prompt;
          this.hudPrompt.textContent = prompt;
        }
        if (this.hudCache.promptVisible !== true) {
          this.hudCache.promptVisible = true;
          this.hudPrompt.classList.remove('hidden');
        }
      } else if (this.hudCache.promptVisible !== false) {
        this.hudCache.promptVisible = false;
        this.hudPrompt.classList.add('hidden');
      }
    }
  }

  public override dispose() {
    window.removeEventListener('keydown', this.handleBrowserKeyDown);
    window.removeEventListener('keyup', this.handleBrowserKeyUp);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    this.unsubI18n?.();
    this.unsubRpg?.();
    for (const slot of ['leftHand', 'rightHand'] as const) {
      const m = this.equippedVisuals[slot].mesh;
      if (m) this.disposeWeaponGroup(m);
    }
    for (const bSlot of ['leftBack', 'rightBack'] as const) {
      const m = this.backVisuals[bSlot].mesh;
      if (m) this.disposeWeaponGroup(m);
    }
    for (const wSlot of ['leftWaist', 'rightWaist'] as const) {
      const m = this.waistVisuals[wSlot].mesh;
      if (m) this.disposeWeaponGroup(m);
    }
    if (this.vrBowDraw.nockedArrow) {
      this.disposeWeaponGroup(this.vrBowDraw.nockedArrow);
    }
    this.dungeon?.dispose();
    this.city?.dispose();
    this.secretVault?.dispose();
    this.historyRoom?.dispose();
    this.playerHome?.dispose();
    this.consoles?.dispose();
    this.propsManager?.dispose();
    this.mirrors?.dispose();
    this.slimes?.dispose();
    this.moonGrass?.dispose();
    this.moonGrassHealing?.dispose();
    this.coinFlight?.dispose();
    this.lootCards?.dispose();
    this.multiplayer?.dispose();
    this.vitalsHud?.dispose();
    this.soulCrystal?.dispose();
    this.greenCrystal?.dispose();
    this.forgeNpc?.dispose();
    this.speechRecognition?.abort();
    this.textures?.dispose();
    this.room1WelcomeTex?.dispose();
    if (this.room1Card) {
      const mats = new Set<THREE.Material>();
      const geos = new Set<THREE.BufferGeometry>();
      this.room1Card.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh) {
          if (m.geometry) geos.add(m.geometry);
          const list = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of list) if (mat) mats.add(mat);
        }
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    }
    if (this.vrLaserRays) {
      for (const ray of Object.values(this.vrLaserRays)) {
        ray.geometry.dispose();
        (ray.material as THREE.Material).dispose();
      }
    }
    this.pmremRT?.dispose();
    bgm.dispose();
  }
}
