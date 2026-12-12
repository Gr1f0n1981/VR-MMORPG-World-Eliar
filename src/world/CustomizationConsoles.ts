import * as THREE from 'three';
import {
  CustomizationItemSpec,
  getItemsForSlot,
  getSlotDisplayName,
  GRANULAR_SLOTS,
  GranularSlot,
} from '../avatar/AvatarCatalog';
import { sfx } from '../audio/soundEffects';
import { i18n, LANGUAGES, LanguageCode } from '../i18n/translations';
import { PropsManager } from '../props/GrabbableProps';
import { ProceduralTexturePack } from '../textures/proceduralTextures';
import { DungeonComplex, ROOM_CENTERS } from './DungeonLayout';

export type ConsoleButtonAction = 'up' | 'down' | 'left' | 'right' | 'apply' | 'back';
type ConsoleStep = 'category' | 'variant';

interface ConsoleButtonRef {
  id: string;
  consoleIdx: number;
  action: ConsoleButtonAction;
  mesh: THREE.Mesh;
  baseY: number;
  pressAnim: number;
  hovered: boolean;
  mat: THREE.MeshStandardMaterial;
  baseEmissive: number;
}

interface ConsoleStation {
  id: string;
  index: number;
  root: THREE.Group;
  screenCanvas: HTMLCanvasElement;
  screenCtx: CanvasRenderingContext2D;
  screenTex: THREE.CanvasTexture;
  screenMat: THREE.MeshBasicMaterial;
  podiumBeam: THREE.Mesh;
  podiumBeamMat: THREE.MeshBasicMaterial;
  podiumBurstRing: THREE.Mesh;
  podiumSpawnPos: THREE.Vector3;
  worldPos: THREE.Vector3;
  // State
  lockedByPlayerId: string | null;
  lockedByName: string;
  awayTimer: number;
  step: ConsoleStep;
  selectedSlotIdx: number;
  variantIndices: Record<GranularSlot, number>;
  materializeFlashTimer: number;
  busyFlashTimer: number;
  deniedFlashTimer: number;
  beamBurstTimer: number;
  dirtyScreen: boolean;
  buttons: ConsoleButtonRef[];
}

export class CustomizationConsolesManager {
  public readonly group = new THREE.Group();
  private stations: ConsoleStation[] = [];
  private allButtonMeshes: THREE.Mesh[] = [];
  private buttonByMesh = new Map<THREE.Mesh, ConsoleButtonRef>();

  private dungeon: DungeonComplex;
  private propsManager: PropsManager;
  private onAccessDenied?: () => void;
  private accessGranted = false;
  private raycaster = new THREE.Raycaster();

  private matWhiteMarble: THREE.MeshStandardMaterial;
  private matDarkMarble: THREE.MeshStandardMaterial;
  private matGold: THREE.MeshStandardMaterial;
  private matCyanGlow: THREE.MeshStandardMaterial;

  private touchedBtnByHand: Record<'left' | 'right', string | null> = {
    left: null,
    right: null,
  };

  private sharedDisposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures: THREE.Texture[] } = {
    geometries: [],
    materials: [],
    textures: [],
  };

  constructor(
    textures: ProceduralTexturePack,
    dungeon: DungeonComplex,
    propsManager: PropsManager,
    onAccessDenied?: () => void,
  ) {
    this.dungeon = dungeon;
    this.propsManager = propsManager;
    this.onAccessDenied = onAccessDenied;
    this.group.name = 'CustomizationConsoles';

    this.matWhiteMarble = new THREE.MeshStandardMaterial({
      map: textures.whiteMarble,
      roughness: 0.3,
      metalness: 0.1,
    });
    this.matDarkMarble = new THREE.MeshStandardMaterial({
      map: textures.darkMarble,
      roughness: 0.26,
      metalness: 0.22,
    });
    this.matGold = new THREE.MeshStandardMaterial({
      map: textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    textures.bindMaterialTex(this.matGold, 'goldTex', ['map']);
    this.matCyanGlow = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.9,
      roughness: 0.15,
    });
    this.sharedDisposables.materials.push(
      this.matWhiteMarble,
      this.matDarkMarble,
      this.matGold,
      this.matCyanGlow,
    );

    this.buildEightCircularConsoles();
  }

  private buildEightCircularConsoles() {
    const cx = ROOM_CENTERS.room4.x;
    const cz = ROOM_CENTERS.room4.z;
    const radius = 11.35;
    const count = 8;

    for (let i = 0; i < count; i++) {
      // Offset by PI/8 so N/S doorways stay clear; arrange along perimeter wall around central well
      const angle = (i + 0.5) * ((Math.PI * 2) / count);
      const px = cx + Math.cos(angle) * radius;
      const pz = cz + Math.sin(angle) * radius;

      const station = this.createStation(i, px, pz, cx, cz);
      this.stations.push(station);
      this.group.add(station.root);

      // Register player collision obstacles for console body and side podium
      this.dungeon.obstacles.push({ cx: px, cz: pz, radius: 0.72 });
      this.dungeon.obstacles.push({
        cx: station.podiumSpawnPos.x,
        cz: station.podiumSpawnPos.z,
        radius: 0.48,
      });
    }
  }

  private createStation(
    index: number,
    px: number,
    pz: number,
    cx: number,
    cz: number,
  ): ConsoleStation {
    const root = new THREE.Group();
    root.name = `customization_console_${index}`;
    root.position.set(px, 0, pz);
    // Stand along the perimeter wall with front (+Z) facing inward toward central well (player looks toward wall)
    root.lookAt(cx, 0, cz);

    // 1. White Marble & Brushed Gold Console Body (modeled after 6677667_5861e5a9.jpg)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 0.76), this.matDarkMarble);
    plinth.position.y = 0.07;

    const plinthTrim = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.04, 0.8), this.matGold);
    plinthTrim.position.y = 0.15;

    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.76, 0.44), this.matWhiteMarble);
    legL.position.set(-0.38, 0.53, -0.02);
    const legR = legL.clone();
    legR.position.x = 0.38;

    const legGoldL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.74, 0.1), this.matGold);
    legGoldL.position.set(-0.38, 0.53, 0.19);
    const legGoldR = legGoldL.clone();
    legGoldR.position.x = 0.38;

    // Lower crystal core (matching reference image purple/cyan gem)
    const coreFrame = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), this.matGold);
    coreFrame.scale.set(0.8, 1.35, 0.6);
    coreFrame.position.set(0, 0.45, 0.06);
    const coreGem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshStandardMaterial({
        color: 0x818cf8,
        emissive: 0x6366f1,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      }),
    );
    coreGem.scale.set(0.65, 1.35, 0.65);
    coreGem.position.set(0, 0.45, 0.09);

    root.add(plinth, plinthTrim, legL, legR, legGoldL, legGoldR, coreFrame, coreGem);

    // 2. Angled Control Deck (Tactile D-Pad on Right + Apply/Back on Left)
    const deckGroup = new THREE.Group();
    deckGroup.position.set(0, 0.94, 0.08);
    deckGroup.rotation.x = 0.52; // Tilted toward standing player (+Z)

    const deckPlate = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.1, 0.56), this.matWhiteMarble);
    const deckRim = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.6), this.matGold);
    deckRim.position.y = -0.025;
    const deckInlay = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.02, 0.46), this.matDarkMarble);
    deckInlay.position.y = 0.052;
    deckGroup.add(deckPlate, deckRim, deckInlay);

    const buttons: ConsoleButtonRef[] = [];

    const makeDeckButton = (
      action: ConsoleButtonAction,
      x: number,
      z: number,
      w: number,
      d: number,
      color: number,
      glyph: string,
      isJoystick = false,
    ) => {
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.85,
        roughness: 0.25,
        metalness: 0.3,
      });
      const geo = isJoystick
        ? new THREE.CylinderGeometry(w * 0.5, w * 0.54, 0.055, 16)
        : new THREE.BoxGeometry(w, 0.052, d);
      const mesh = new THREE.Mesh(geo, mat);
      const baseY = 0.082;
      mesh.position.set(x, baseY, z);

      // Painted crisp glyph top overlay
      const iconCanvas = document.createElement('canvas');
      iconCanvas.width = 256;
      iconCanvas.height = 128;
      const ictx = iconCanvas.getContext('2d')!;
      ictx.clearRect(0, 0, 256, 128);
      ictx.fillStyle = '#ffffff';
      ictx.font = glyph.length > 2 ? 'bold 42px Inter, Arial, sans-serif' : 'bold 72px Inter, Arial, sans-serif';
      ictx.textAlign = 'center';
      ictx.textBaseline = 'middle';
      ictx.fillText(glyph, 128, 66, 236);
      const iconTex = new THREE.CanvasTexture(iconCanvas);
      iconTex.colorSpace = THREE.SRGBColorSpace;
      const topOverlay = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.88, d * 0.84),
        new THREE.MeshBasicMaterial({ map: iconTex, transparent: true }),
      );
      topOverlay.rotation.x = -Math.PI / 2;
      topOverlay.position.y = 0.028;
      mesh.add(topOverlay);

      deckGroup.add(mesh);

      const ref: ConsoleButtonRef = {
        id: `c${index}_${action}`,
        consoleIdx: index,
        action,
        mesh,
        baseY,
        pressAnim: 0,
        hovered: false,
        mat,
        baseEmissive: 0.85,
      };
      buttons.push(ref);
      this.allButtonMeshes.push(mesh);
      this.buttonByMesh.set(mesh, ref);
      this.sharedDisposables.geometries.push(geo);
      this.sharedDisposables.materials.push(mat);
      this.sharedDisposables.textures.push(iconTex);
    };

    // Left Side: Apply (top) & Back (bottom)
    makeDeckButton('apply', -0.32, -0.08, 0.34, 0.13, 0x10b981, '✔ OK');
    makeDeckButton('back', -0.32, 0.1, 0.34, 0.13, 0xf59e0b, '↩');

    // Right Side: Large Joystick / D-Pad Cross Cluster (Up, Down, Left, Right)
    const padCenterX = 0.28;
    const padCenterZ = 0.01;
    const padRing = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.02, 24), this.matGold);
    padRing.position.set(padCenterX, 0.056, padCenterZ);
    const joystickCore = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 10), this.matCyanGlow);
    joystickCore.position.set(padCenterX, 0.088, padCenterZ);
    deckGroup.add(padRing, joystickCore);

    makeDeckButton('up', padCenterX, padCenterZ - 0.115, 0.115, 0.105, 0x0ea5e9, '▲', true);
    makeDeckButton('down', padCenterX, padCenterZ + 0.115, 0.115, 0.105, 0x0ea5e9, '▼', true);
    makeDeckButton('left', padCenterX - 0.12, padCenterZ, 0.115, 0.105, 0x0ea5e9, '◄', true);
    makeDeckButton('right', padCenterX + 0.12, padCenterZ, 0.115, 0.105, 0x0ea5e9, '►', true);

    root.add(deckGroup);

    // 3. Large Holographic Screen Above Console
    const screenGroup = new THREE.Group();
    screenGroup.position.set(0, 1.56, -0.14);
    screenGroup.rotation.x = -0.14; // Tilted gently down toward viewer's eyes

    const screenBack = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.84, 0.04), this.matDarkMarble);
    const screenGoldFrame = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.9, 0.025), this.matGold);
    screenGoldFrame.position.z = -0.012;

    // Marble & gold corner brackets matching 6677667_5861e5a9.jpg
    for (const sx of [-0.62, 0.62]) {
      for (const sy of [-0.42, 0.42]) {
        const corner = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.06), this.matGold);
        corner.position.set(sx, sy, 0.005);
        screenGroup.add(corner);
      }
    }

    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = 1024;
    screenCanvas.height = 680;
    const screenCtx = screenCanvas.getContext('2d')!;
    const screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
    const screenPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.77), screenMat);
    screenPlane.position.z = 0.024;

    // Screen support struts connecting deck to display
    const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.08), this.matWhiteMarble);
    strutL.position.set(-0.36, 1.12, -0.14);
    const strutR = strutL.clone();
    strutR.position.x = 0.36;

    screenGroup.add(screenGoldFrame, screenBack, screenPlane);
    root.add(strutL, strutR, screenGroup);

    // 4. Tall Round Materialization Podium on the Right Side of the Console
    const podiumLocalX = 1.08;
    const podiumLocalZ = 0.08;
    const podiumGroup = new THREE.Group();
    podiumGroup.position.set(podiumLocalX, 0, podiumLocalZ);

    const pBase = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.18, 24), this.matDarkMarble);
    pBase.position.y = 0.09;
    const pCol = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.82, 24), this.matWhiteMarble);
    pCol.position.y = 0.59;
    const pGoldCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.25, 0.14, 24), this.matGold);
    pGoldCollar.position.y = 1.04;
    const pTopPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.31, 0.08, 24), this.matDarkMarble);
    pTopPlate.position.y = 1.15;
    const pEnergyRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.022, 8, 28), this.matCyanGlow);
    pEnergyRing.rotation.x = Math.PI / 2;
    pEnergyRing.position.y = 1.195;

    // Volumetric upward light beam
    const podiumBeamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const podiumBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 1.65, 24, 1, true), podiumBeamMat);
    podiumBeam.position.y = 1.2 + 0.825;

    const podiumBurstRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.035, 8, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
      }),
    );
    podiumBurstRing.rotation.x = Math.PI / 2;
    podiumBurstRing.position.y = 1.25;

    podiumGroup.add(pBase, pCol, pGoldCollar, pTopPlate, pEnergyRing, podiumBeam, podiumBurstRing);
    root.add(podiumGroup);

    // Compute world coordinates for podium spawn & station anchor
    root.updateMatrixWorld(true);
    const podiumSpawnPos = new THREE.Vector3(podiumLocalX, 1.54, podiumLocalZ);
    root.localToWorld(podiumSpawnPos);

    const variantIndices: Record<GranularSlot, number> = {
      head: 0,
      chest: 0,
      lumbar: 0,
      pelvis: 0,
      shoulders: 0,
      forearms: 0,
      hands: 0,
      thighs: 0,
      shins: 0,
    };

    const station: ConsoleStation = {
      id: `console_${index}`,
      index,
      root,
      screenCanvas,
      screenCtx,
      screenTex,
      screenMat,
      podiumBeam,
      podiumBeamMat,
      podiumBurstRing,
      podiumSpawnPos,
      worldPos: new THREE.Vector3(px, 0, pz),
      lockedByPlayerId: null,
      lockedByName: '',
      awayTimer: 0,
      step: 'category',
      selectedSlotIdx: 0,
      variantIndices,
      materializeFlashTimer: 0,
      busyFlashTimer: 0,
      deniedFlashTimer: 0,
      beamBurstTimer: 0,
      dirtyScreen: true,
      buttons,
    };

    this.sharedDisposables.textures.push(screenTex);
    this.sharedDisposables.materials.push(screenMat, podiumBeamMat);
    return station;
  }

  public setAccessGranted(granted: boolean) {
    if (this.accessGranted === granted) return;
    this.accessGranted = granted;
    for (const s of this.stations) {
      if (!granted) {
        s.lockedByPlayerId = null;
        s.lockedByName = '';
        s.awayTimer = 0;
        s.step = 'category';
      }
      s.dirtyScreen = true;
    }
  }

  public refreshLocalization() {
    for (const s of this.stations) {
      s.dirtyScreen = true;
    }
  }

  /**
   * Updates proximity locking, button press animations, podium beam pulse,
   * VR finger touch on buttons, and redraws dirty screens.
   */
  public update(
    dt: number,
    elapsed: number,
    localPlayerId: string,
    localPlayerName: string,
    playerXZ: THREE.Vector3,
    inCity: boolean,
    vrHands?: { left?: THREE.Vector3; right?: THREE.Vector3 },
  ) {
    if (inCity) return;

    // 1. Proximity Lock / Release & Timers per console
    for (const s of this.stations) {
      if (!this.accessGranted) {
        if (s.lockedByPlayerId) {
          s.lockedByPlayerId = null;
          s.lockedByName = '';
          s.awayTimer = 0;
          s.dirtyScreen = true;
        }
      } else {
        const dist = Math.hypot(playerXZ.x - s.worldPos.x, playerXZ.z - s.worldPos.z);

        if (!s.lockedByPlayerId && dist < 2.15) {
          s.lockedByPlayerId = localPlayerId;
          s.lockedByName = localPlayerName || i18n.lang.stats.nameUnknown;
          s.awayTimer = 0;
          s.dirtyScreen = true;
        } else if (s.lockedByPlayerId === localPlayerId) {
          if (dist > 3.1) {
            s.awayTimer += dt;
            if (s.awayTimer > 2.8) {
              s.lockedByPlayerId = null;
              s.lockedByName = '';
              s.awayTimer = 0;
              s.dirtyScreen = true;
            }
          } else {
            s.awayTimer = 0;
            const nextName = localPlayerName || i18n.lang.stats.nameUnknown;
            if (s.lockedByName !== nextName) {
              s.lockedByName = nextName;
              s.dirtyScreen = true;
            }
          }
        }
      }

      // Timers & animations
      if (s.materializeFlashTimer > 0) {
        s.materializeFlashTimer = Math.max(0, s.materializeFlashTimer - dt);
        if (s.materializeFlashTimer === 0) s.dirtyScreen = true;
      }
      if (s.busyFlashTimer > 0) {
        s.busyFlashTimer = Math.max(0, s.busyFlashTimer - dt);
        if (s.busyFlashTimer === 0) s.dirtyScreen = true;
      }
      if (s.deniedFlashTimer > 0) {
        s.deniedFlashTimer = Math.max(0, s.deniedFlashTimer - dt);
        if (s.deniedFlashTimer === 0) s.dirtyScreen = true;
      }
      if (s.beamBurstTimer > 0 && this.accessGranted) {
        s.beamBurstTimer = Math.max(0, s.beamBurstTimer - dt);
        const t = 1 - s.beamBurstTimer / 0.65;
        s.podiumBeamMat.opacity = 0.18 + (1 - t) * 0.42;
        s.podiumBeamMat.color.setHex(s.beamBurstTimer > 0.25 ? 0xfde047 : 0x38bdf8);
        const ringMat = s.podiumBurstRing.material as THREE.MeshBasicMaterial;
        ringMat.opacity = (1 - t) * 0.9;
        s.podiumBurstRing.scale.setScalar(1 + t * 1.4);
        s.podiumBurstRing.position.y = 1.25 + t * 1.15;
      } else if (!this.accessGranted) {
        s.podiumBeamMat.opacity = 0.06 + Math.sin(elapsed * 1.6 + s.index) * 0.02;
        s.podiumBeamMat.color.setHex(0xf59e0b);
        (s.podiumBurstRing.material as THREE.MeshBasicMaterial).opacity = 0;
      } else {
        s.podiumBeamMat.opacity = s.lockedByPlayerId
          ? 0.2 + Math.sin(elapsed * 2.5 + s.index) * 0.05
          : 0.1 + Math.sin(elapsed * 1.8 + s.index) * 0.03;
        s.podiumBeamMat.color.setHex(0x38bdf8);
        (s.podiumBurstRing.material as THREE.MeshBasicMaterial).opacity = 0;
      }

      // Button depress & hover visual feedback
      for (const b of s.buttons) {
        if (b.pressAnim > 0) {
          b.pressAnim = Math.max(0, b.pressAnim - dt * 5.0);
        }
        b.mesh.position.y = b.baseY - b.pressAnim * 0.018;
        const targetEmissive = !this.accessGranted
          ? b.hovered
            ? 0.85
            : 0.18
          : b.hovered
            ? 2.1
            : s.lockedByPlayerId
              ? b.baseEmissive
              : 0.28;
        b.mat.emissiveIntensity = THREE.MathUtils.lerp(b.mat.emissiveIntensity, targetEmissive, Math.min(1, dt * 14));
        b.hovered = false;
      }

      if (s.dirtyScreen) {
        this.redrawScreen(s);
        s.dirtyScreen = false;
      }
    }

    // 2. Direct VR Finger / Hand Touch Detection on Console Deck Buttons
    if (vrHands) {
      const btnWorld = new THREE.Vector3();
      for (const side of ['left', 'right'] as const) {
        const handPos = vrHands[side];
        if (!handPos) {
          this.touchedBtnByHand[side] = null;
          continue;
        }
        let closestBtn: ConsoleButtonRef | null = null;
        let closestDist = 0.088;

        for (const s of this.stations) {
          if (Math.hypot(handPos.x - s.worldPos.x, handPos.z - s.worldPos.z) > 2.4) continue;
          for (const b of s.buttons) {
            b.mesh.getWorldPosition(btnWorld);
            const d = handPos.distanceTo(btnWorld);
            if (d < closestDist) {
              closestDist = d;
              closestBtn = b;
            }
          }
        }

        if (closestBtn) {
          closestBtn.hovered = true;
          if (this.touchedBtnByHand[side] !== closestBtn.id) {
            this.touchedBtnByHand[side] = closestBtn.id;
            this.triggerButton(closestBtn, localPlayerId, localPlayerName);
          }
        } else {
          this.touchedBtnByHand[side] = null;
        }
      }
    }
  }

  /**
   * Raycast hover check for Browser reticle / VR pointer.
   * Highlights hovered button and returns localized prompt text if aimed at a button.
   */
  public getHoverPrompt(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): string | null {
    this.raycaster.set(rayOrigin, rayDir);
    this.raycaster.far = 3.5;
    const hits = this.raycaster.intersectObjects(this.allButtonMeshes, false);
    if (hits.length === 0) return null;
    const btn = this.buttonByMesh.get(hits[0].object as THREE.Mesh);
    if (!btn) return null;
    btn.hovered = true;
    if (!this.accessGranted) {
      return i18n.lang.console.accessDeniedShort;
    }
    const labels: Record<ConsoleButtonAction, string> = {
      up: i18n.lang.console.upBtn,
      down: i18n.lang.console.downBtn,
      left: i18n.lang.console.leftBtn,
      right: i18n.lang.console.rightBtn,
      apply: i18n.lang.console.applyBtn,
      back: i18n.lang.console.backBtn,
    };
    return `[E / LMB] ${labels[btn.action]}`;
  }

  /** Fires a console button if aimed at by rayOrigin/rayDir. Returns true if a button was hit. */
  public interactRay(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    actorId: string,
    actorName: string,
  ): boolean {
    this.raycaster.set(rayOrigin, rayDir);
    this.raycaster.far = 3.5;
    const hits = this.raycaster.intersectObjects(this.allButtonMeshes, false);
    if (hits.length === 0) return false;
    const btn = this.buttonByMesh.get(hits[0].object as THREE.Mesh);
    if (!btn) return false;
    this.triggerButton(btn, actorId, actorName);
    return true;
  }

  private triggerButton(btn: ConsoleButtonRef, actorId: string, actorName: string) {
    const station = this.stations[btn.consoleIdx];
    btn.pressAnim = 1.0;

    if (!this.accessGranted) {
      sfx.playConsoleLocked();
      station.deniedFlashTimer = 2.0;
      station.dirtyScreen = true;
      this.onAccessDenied?.();
      return;
    }

    // Claim console if currently free
    if (!station.lockedByPlayerId) {
      station.lockedByPlayerId = actorId;
      station.lockedByName = actorName || i18n.lang.stats.nameUnknown;
    } else if (station.lockedByPlayerId !== actorId) {
      sfx.playConsoleLocked();
      station.busyFlashTimer = 2.0;
      station.dirtyScreen = true;
      return;
    }

    const currentSlot = GRANULAR_SLOTS[station.selectedSlotIdx];
    const slotItems = getItemsForSlot(currentSlot);

    if (station.step === 'category') {
      // 3x3 Grid Navigation over 9 body components
      const col = station.selectedSlotIdx % 3;
      const row = Math.floor(station.selectedSlotIdx / 3);
      if (btn.action === 'left') {
        station.selectedSlotIdx = row * 3 + ((col + 2) % 3);
        sfx.playConsoleClick(false);
      } else if (btn.action === 'right') {
        station.selectedSlotIdx = row * 3 + ((col + 1) % 3);
        sfx.playConsoleClick(false);
      } else if (btn.action === 'up') {
        station.selectedSlotIdx = ((row + 2) % 3) * 3 + col;
        sfx.playConsoleClick(false);
      } else if (btn.action === 'down') {
        station.selectedSlotIdx = ((row + 1) % 3) * 3 + col;
        sfx.playConsoleClick(false);
      } else if (btn.action === 'apply') {
        station.step = 'variant';
        sfx.playConsoleClick(true);
      } else if (btn.action === 'back') {
        sfx.playConsoleClick(false);
      }
    } else {
      // Step 2: Scroll variant previews with Left / Right, Apply -> Materialize on Side Podium, Back -> Step 1
      const curVar = station.variantIndices[currentSlot] ?? 0;
      if (btn.action === 'left' || btn.action === 'up') {
        station.variantIndices[currentSlot] = (curVar - 1 + slotItems.length) % slotItems.length;
        sfx.playConsoleClick(false);
      } else if (btn.action === 'right' || btn.action === 'down') {
        station.variantIndices[currentSlot] = (curVar + 1) % slotItems.length;
        sfx.playConsoleClick(false);
      } else if (btn.action === 'back') {
        station.step = 'category';
        sfx.playConsoleClick(false);
      } else if (btn.action === 'apply') {
        const chosenItem = slotItems[curVar] ?? slotItems[0];
        this.materializeOnPodium(station, chosenItem);
      }
    }

    station.dirtyScreen = true;
  }

  private materializeOnPodium(station: ConsoleStation, item: CustomizationItemSpec) {
    sfx.playMaterialize();
    this.propsManager.spawnConsolePartProp(
      station.id,
      station.podiumSpawnPos,
      item.slot,
      item.variantId,
      () => `${item.getSlotLabel()}: ${item.getName()}`,
    );
    station.materializeFlashTimer = 3.2;
    station.beamBurstTimer = 0.65;
    station.dirtyScreen = true;
  }

  // =========================================================================
  // HOLOGRAPHIC DISPLAY CANVAS RENDERER (Matched to 6677667_5861e5a9.jpg)
  // =========================================================================
  private redrawScreen(s: ConsoleStation) {
    if (!this.accessGranted) {
      this.drawAccessLockedScreen(s);
      return;
    }

    const ctx = s.screenCtx;
    const W = s.screenCanvas.width;
    const H = s.screenCanvas.height;

    // Deep luminous blue-indigo holographic background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, s.lockedByPlayerId ? '#0a1e44' : '#07122a');
    bgGrad.addColorStop(0.55, s.lockedByPlayerId ? '#102a5c' : '#091836');
    bgGrad.addColorStop(1, '#061024');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle hex/blueprint grid lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 40; y < H; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Outer double glowing border
    ctx.strokeStyle = s.lockedByPlayerId ? '#38bdf8' : '#1e40af';
    ctx.lineWidth = 5;
    ctx.strokeRect(14, 14, W - 28, H - 28);
    ctx.strokeStyle = 'rgba(230, 190, 104, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // Header bar
    ctx.fillStyle = 'rgba(7, 17, 38, 0.78)';
    ctx.fillRect(28, 28, W - 56, 74);

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 30px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(i18n.lang.console.title, 48, 65, 540);

    // Owner ID lock pill
    if (s.lockedByPlayerId) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
      ctx.beginPath();
      ctx.roundRect(W - 390, 40, 344, 50, 12);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#7dd3fc';
      ctx.font = 'bold 21px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🔒 ${i18n.lang.console.lockedBy}: ${s.lockedByName}`, W - 218, 65, 324);
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 20px Inter, Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`#${s.index + 1}`, W - 48, 65);
    }

    // Busy flash warning if locked by another player
    if (s.busyFlashTimer > 0) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
      ctx.beginPath();
      ctx.roundRect(140, H - 140, W - 280, 56, 12);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(i18n.lang.console.busyError, W / 2, H - 112);
    }

    // Standby View
    if (!s.lockedByPlayerId) {
      // Glowing star rune emblem
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(W / 2, H / 2 - 30, 82, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();

      ctx.fillStyle = '#e6be68';
      ctx.font = 'bold 64px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✦', W / 2, H / 2 - 26);

      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 28px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.console.standbyPrompt, W / 2, H / 2 + 106, W - 120);

      s.screenTex.needsUpdate = true;
      return;
    }

    if (s.step === 'category') {
      // STEP 1: 3x3 Grid of Body Component Categories
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 26px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(i18n.lang.console.stepCategory, W / 2, 134);

      const cols = 3;
      const cellW = 294;
      const cellH = 128;
      const gapX = 22;
      const gapY = 18;
      const startX = (W - (cols * cellW + (cols - 1) * gapX)) / 2;
      const startY = 166;

      GRANULAR_SLOTS.forEach((slot, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const x = startX + c * (cellW + gapX);
        const y = startY + r * (cellH + gapY);
        const selected = idx === s.selectedSlotIdx;

        ctx.fillStyle = selected ? 'rgba(14, 165, 233, 0.34)' : 'rgba(15, 23, 42, 0.74)';
        ctx.beginPath();
        ctx.roundRect(x, y, cellW, cellH, 16);
        ctx.fill();

        ctx.strokeStyle = selected ? '#38bdf8' : 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = selected ? 4 : 2;
        ctx.stroke();

        if (selected) {
          ctx.strokeStyle = '#e6be68';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(x + 6, y + 6, cellW - 12, cellH - 12);
        }

        // Draw distinct stylized part icon on the left side of the tile
        this.drawSlotSilhouette(ctx, slot, x + 56, y + cellH / 2, selected ? '#7dd3fc' : '#94a3b8', selected ? '#fde68a' : '#64748b');

        ctx.fillStyle = selected ? '#ffffff' : '#cbd5e1';
        ctx.font = selected ? 'bold 25px Inter, Arial, sans-serif' : '600 22px Inter, Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(getSlotDisplayName(slot), x + 104, y + cellH / 2, cellW - 120);
      });
    } else {
      // STEP 2: Visual Variant Card Browser for the Selected Component
      const slot = GRANULAR_SLOTS[s.selectedSlotIdx];
      const items = getItemsForSlot(slot);
      const varIdx = s.variantIndices[slot] ?? 0;
      const item = items[varIdx] ?? items[0];

      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 25px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${i18n.lang.console.stepVariant} · ${getSlotDisplayName(slot)}`, W / 2, 134);

      // Left / Right visual navigation chevrons + Center Hero Preview Card
      const cardW = 540;
      const cardH = 345;
      const cardX = (W - cardW) / 2;
      const cardY = 172;

      // Side dimmed neighbor hints
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.roundRect(54, 240, 140, 210, 16);
      ctx.roundRect(W - 194, 240, 140, 210, 16);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 54px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('◄', 124, 345);
      ctx.fillText('►', W - 124, 345);

      // Center Selected Card
      ctx.fillStyle = 'rgba(11, 24, 54, 0.9)';
      ctx.beginPath();
      ctx.roundRect(cardX, cardY, cardW, cardH, 22);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#e6be68';
      ctx.lineWidth = 2;
      ctx.strokeRect(cardX + 10, cardY + 10, cardW - 20, cardH - 20);

      // Illustrated Emblem Preview using item's actual colors
      const pHex = `#${item.primaryColor.toString(16).padStart(6, '0')}`;
      const aHex = `#${item.accentColor.toString(16).padStart(6, '0')}`;
      const gHex = `#${item.glowColor.toString(16).padStart(6, '0')}`;

      const rad = ctx.createRadialGradient(W / 2, cardY + 132, 12, W / 2, cardY + 132, 118);
      rad.addColorStop(0, `${gHex}66`);
      rad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rad;
      ctx.beginPath();
      ctx.arc(W / 2, cardY + 132, 118, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(W / 2, cardY + 132);
      ctx.scale(2.35, 2.35);
      this.drawSlotSilhouette(ctx, slot, 0, 0, pHex, aHex, gHex);
      ctx.restore();

      // Variant Name & Pagination Dots
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(item.getName(), W / 2, cardY + 266, cardW - 44);

      const dotGap = 24;
      const dotsStart = W / 2 - ((items.length - 1) * dotGap) / 2;
      for (let d = 0; d < items.length; d++) {
        ctx.beginPath();
        ctx.arc(dotsStart + d * dotGap, cardY + 312, d === varIdx ? 8 : 5, 0, Math.PI * 2);
        ctx.fillStyle = d === varIdx ? '#38bdf8' : 'rgba(148, 163, 184, 0.45)';
        ctx.fill();
      }

      if (s.materializeFlashTimer > 0) {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.92)';
        ctx.beginPath();
        ctx.roundRect(110, 530, W - 220, 52, 14);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 23px Inter, Arial, sans-serif';
        ctx.fillText(`✦ ${i18n.lang.console.materialized}`, W / 2, 556, W - 250);
      }
    }

    // Footer tip bar
    ctx.fillStyle = 'rgba(7, 17, 38, 0.85)';
    ctx.fillRect(28, H - 72, W - 56, 44);
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 20px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(i18n.lang.console.controlsTip, W / 2, H - 50, W - 80);

    s.screenTex.needsUpdate = true;
  }

  private drawAccessLockedScreen(s: ConsoleStation) {
    const ctx = s.screenCtx;
    const W = s.screenCanvas.width;
    const H = s.screenCanvas.height;
    const isFlash = s.deniedFlashTimer > 0;

    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, isFlash ? '#2b0d16' : '#0f172a');
    bgGrad.addColorStop(0.5, '#0b132b');
    bgGrad.addColorStop(1, '#070b18');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle grid
    ctx.strokeStyle = isFlash ? 'rgba(248, 113, 113, 0.14)' : 'rgba(251, 191, 36, 0.1)';
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 40; y < H; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Double warning border
    ctx.strokeStyle = isFlash ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 5;
    ctx.strokeRect(14, 14, W - 28, H - 28);
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // Header Bar
    ctx.fillStyle = isFlash ? 'rgba(127, 29, 29, 0.72)' : 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(28, 28, W - 56, 70);

    ctx.fillStyle = isFlash ? '#fecaca' : '#fde047';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`🔒  ${i18n.lang.console.lockedHeader}`, 48, 63, 620);

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 21px Inter, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`#${s.index + 1} · RU / EN / ES / DE / FR / JA`, W - 48, 63);

    // All 6 in-game languages stacked in crisp glass cards
    const langOrder: LanguageCode[] = ['ru', 'en', 'es', 'de', 'fr', 'ja'];
    const startY = 112;
    const rowH = 78;
    const gapY = 8;
    const rowX = 38;
    const rowW = W - 76;

    for (let i = 0; i < langOrder.length; i++) {
      const code = langOrder[i];
      const lang = LANGUAGES[code];
      const y = startY + i * (rowH + gapY);

      ctx.fillStyle = isFlash ? 'rgba(69, 10, 10, 0.65)' : 'rgba(15, 27, 56, 0.82)';
      ctx.beginPath();
      ctx.roundRect(rowX, y, rowW, rowH, 12);
      ctx.fill();

      ctx.strokeStyle = isFlash ? 'rgba(248, 113, 113, 0.65)' : 'rgba(251, 191, 36, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Language Code + Native Name Pill
      const badgeW = 186;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.18)';
      ctx.beginPath();
      ctx.roundRect(rowX + 12, y + 12, badgeW, rowH - 24, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 17px Inter, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(code.toUpperCase(), rowX + 24, y + rowH / 2);

      ctx.fillStyle = '#fef3c7';
      ctx.font = '600 18px Inter, Arial, sans-serif';
      ctx.fillText(lang.nativeName, rowX + 64, y + rowH / 2, badgeW - 60);

      // Localized instruction banner (auto-wrapped up to 2 clean lines)
      const textX = rowX + badgeW + 28;
      const textMaxW = rowW - badgeW - 44;
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 21px Inter, Arial, sans-serif';
      const lines = this.wrapText(ctx, lang.console.accessDeniedBanner, textMaxW);
      if (lines.length === 1) {
        ctx.fillText(lines[0], textX, y + rowH / 2, textMaxW);
      } else {
        const lineStep = 24;
        const firstY = y + rowH / 2 - lineStep * 0.5;
        ctx.fillText(lines[0], textX, firstY, textMaxW);
        ctx.fillText(lines.slice(1).join(' '), textX, firstY + lineStep, textMaxW);
      }
    }

    // Bottom emblem line
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(28, H - 56, W - 56, 30);
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 16px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`✦  ${i18n.lang.locations.room2}  ✦`, W / 2, H - 41, W - 80);

    s.screenTex.needsUpdate = true;
  }

  private wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
    // Handle CJK strings without spaces gracefully as well as spaced words
    if (!text.includes(' ')) {
      const lines: string[] = [];
      let cur = '';
      for (const ch of text) {
        if (cur && ctx.measureText(cur + ch).width > maxWidth) {
          lines.push(cur);
          cur = ch;
        } else {
          cur += ch;
        }
      }
      if (cur) lines.push(cur);
      return lines;
    }

    const words = text.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && ctx.measureText(candidate).width > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  private drawSlotSilhouette(
    ctx: CanvasRenderingContext2D,
    slot: GranularSlot,
    cx: number,
    cy: number,
    primary: string,
    accent: string,
    glow = '#38bdf8',
  ) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = primary;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;

    switch (slot) {
      case 'head': {
        ctx.beginPath();
        ctx.arc(0, 2, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Horns/crown & eyes
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(-16, -12);
        ctx.lineTo(-24, -28);
        ctx.lineTo(-6, -18);
        ctx.moveTo(16, -12);
        ctx.lineTo(24, -28);
        ctx.lineTo(6, -18);
        ctx.fill();
        ctx.fillStyle = glow;
        ctx.fillRect(-11, -2, 7, 5);
        ctx.fillRect(4, -2, 7, 5);
        break;
      }
      case 'chest': {
        ctx.beginPath();
        ctx.moveTo(-26, -20);
        ctx.lineTo(26, -20);
        ctx.lineTo(18, 22);
        ctx.lineTo(-18, 22);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, -2, 7, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'lumbar': {
        ctx.fillRect(-20, -14, 40, 28);
        ctx.strokeRect(-20, -14, 40, 28);
        ctx.fillStyle = accent;
        ctx.fillRect(-22, 2, 44, 10);
        ctx.fillStyle = glow;
        ctx.fillRect(-5, 0, 10, 14);
        break;
      }
      case 'pelvis': {
        ctx.fillRect(-22, -16, 44, 18);
        ctx.strokeRect(-22, -16, 44, 18);
        ctx.fillStyle = accent;
        ctx.fillRect(-24, 2, 16, 18);
        ctx.fillRect(8, 2, 16, 18);
        break;
      }
      case 'shoulders': {
        ctx.beginPath();
        ctx.arc(-14, -4, 14, Math.PI, 0);
        ctx.lineTo(0, 18);
        ctx.lineTo(-28, 18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(14, -4, 14, Math.PI, 0);
        ctx.lineTo(28, 18);
        ctx.lineTo(0, 18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'forearms': {
        ctx.fillRect(-20, -18, 14, 36);
        ctx.strokeRect(-20, -18, 14, 36);
        ctx.fillRect(6, -18, 14, 36);
        ctx.strokeRect(6, -18, 14, 36);
        ctx.fillStyle = glow;
        ctx.fillRect(-15, -6, 4, 16);
        ctx.fillRect(11, -6, 4, 16);
        break;
      }
      case 'hands': {
        ctx.fillRect(-18, -6, 36, 22);
        ctx.strokeRect(-18, -6, 36, 22);
        for (let f = -14; f <= 10; f += 8) {
          ctx.fillRect(f, -22, 6, 14);
          ctx.strokeRect(f, -22, 6, 14);
        }
        break;
      }
      case 'thighs': {
        ctx.fillRect(-20, -20, 15, 40);
        ctx.strokeRect(-20, -20, 15, 40);
        ctx.fillRect(5, -20, 15, 40);
        ctx.strokeRect(5, -20, 15, 40);
        break;
      }
      case 'shins': {
        ctx.fillRect(-18, -22, 13, 30);
        ctx.strokeRect(-18, -22, 13, 30);
        ctx.fillRect(5, -22, 13, 30);
        ctx.strokeRect(5, -22, 13, 30);
        ctx.fillStyle = accent;
        ctx.fillRect(-20, 8, 17, 14);
        ctx.fillRect(3, 8, 17, 14);
        break;
      }
    }
    ctx.restore();
  }

  public dispose() {
    for (const geo of this.sharedDisposables.geometries) geo.dispose();
    for (const mat of this.sharedDisposables.materials) mat.dispose();
    for (const tex of this.sharedDisposables.textures) tex.dispose();
  }
}
