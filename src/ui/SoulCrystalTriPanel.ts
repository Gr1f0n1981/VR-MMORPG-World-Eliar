import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';
import {
  ACHIEVEMENT_CATALOG,
  BodyHolsterSlotId,
  EquipmentTab,
  EquipSlotId,
  HandGripMode,
  ItemLocation,
  MAX_BAG_TABS,
  PlayerRpgSystem,
  RpgItem,
  SKILL_ORDER,
} from '../inventory/PlayerRpgSystem';
import {
  drawAchievementEmblem,
  drawSquareItemArt,
  onItemArtworkLoaded,
} from '../inventory/ItemArtworkRenderer';

export type TriPanelPointerKey = 'left' | 'right' | 'mouse';

interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  action:
    | { type: 'close' }
    | { type: 'equipTab'; tab: EquipmentTab }
    | { type: 'bagTab'; bag: number }
    | { type: 'invCell'; bag: number; index: number }
    | { type: 'equipSlot'; tab: EquipmentTab; slot: EquipSlotId }
    | { type: 'handGrip'; slot: 'leftHand' | 'rightHand' }
    | { type: 'toggleVisibility'; panelId: 'stats' | 'equip' | 'inv' }
    | { type: 'statsTab'; tab: 'stats' | 'achievements' }
    | { type: 'achPage'; delta: -1 | 1 };
}

interface PanelSurface {
  id: 'stats' | 'equip' | 'inv';
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  widthMeters: number;
  heightMeters: number;
  hits: HitRect[];
}

export interface VitalsSnapshot {
  playerName: string;
  hp: number;
  maxHp: number;
  hpRegen: number;
  aether: number;
  maxAether: number;
  aetherRegen: number;
}

const _raycaster = new THREE.Raycaster();
const _localPt = new THREE.Vector3();
const _worldPt = new THREE.Vector3();
const _headFwd = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _ghostCanvasSize = 160;

export class SoulCrystalTriPanel {
  public readonly group = new THREE.Group();
  private rpg: PlayerRpgSystem;
  private onRequestClose: () => void;
  public onHandGripModeChanged?: (slot: 'leftHand' | 'rightHand', mode: HandGripMode) => void;
  public onWeaponAssignedToHolster?: (item: RpgItem, holsterSlot: BodyHolsterSlotId) => void;
  public onBagEquipped?: (
    bagItem: RpgItem,
    bagIdx: number,
    replacedBag?: RpgItem | null,
  ) => void;
  public onItemSelected?: (item: RpgItem | null) => void;
  public onPanelVisibilityChanged?: (
    panelId: 'stats' | 'equip' | 'inv',
    isPublic: boolean,
  ) => void;

  /**
   * Per-window online visibility toggle (default false = Red / Stealth / Private).
   * 'inv' also gates online visibility of floating/held loot & inspection cards.
   */
  public panelVisibility: Record<'stats' | 'equip' | 'inv', boolean> = {
    stats: false,
    equip: false,
    inv: false,
  };
  public panelRevision: Record<'stats' | 'equip' | 'inv', number> = {
    stats: 0,
    equip: 0,
    inv: 0,
  };

  private statsPanel!: PanelSurface;
  private equipPanel!: PanelSurface;
  private invPanel!: PanelSurface;
  private interactiveMeshes: THREE.Mesh[] = [];

  private vitals: VitalsSnapshot = {
    playerName: '',
    hp: 120,
    maxHp: 120,
    hpRegen: 2,
    aether: 10,
    maxAether: 10,
    aetherRegen: 1,
  };

  private dirty = true;
  private unsubRpg: (() => void) | null = null;
  private unsubArt: (() => void) | null = null;

  // Selection & Drag state
  private hoverLocation: ItemLocation | null = null;
  private hoverButtonKey: string | null = null;
  private pointerHoverState: Record<
    TriPanelPointerKey,
    { overPanel: boolean; loc: ItemLocation | null; btn: string | null; hitSeq: number }
  > = {
    left: { overPanel: false, loc: null, btn: null, hitSeq: 0 },
    right: { overPanel: false, loc: null, btn: null, hitSeq: 0 },
    mouse: { overPanel: false, loc: null, btn: null, hitSeq: 0 },
  };
  private hoverSeqCounter = 0;
  private selectedLocation: ItemLocation | null = null;
  private dragging: {
    from: ItemLocation;
    item: RpgItem;
    pointerKey: TriPanelPointerKey;
    downTime: number;
    movedToOther: boolean;
  } | null = null;

  private rayDots: Record<'left' | 'right', THREE.Mesh>;
  private rayDotGeo: THREE.CircleGeometry;
  private rayDotMats: Record<'left' | 'right', THREE.MeshBasicMaterial>;

  private dragGhostSprite!: THREE.Sprite;
  private dragGhostCanvas: HTMLCanvasElement;
  private dragGhostCtx: CanvasRenderingContext2D;
  private dragGhostTex: THREE.CanvasTexture;

  private flashErrorMsg = '';
  private flashErrorTimer = 0;

  // VR direct finger-poke cooldowns
  private pokeCooldownLeft = 0;
  private pokeCooldownRight = 0;

  // Stats window sub-tab ('stats' | 'achievements') & achievements page
  private statsTab: 'stats' | 'achievements' = 'stats';
  private achPage = 0;

  constructor(rpg: PlayerRpgSystem, onRequestClose: () => void) {
    this.rpg = rpg;
    this.onRequestClose = onRequestClose;
    this.group.name = 'SoulCrystalTriPanel';
    this.group.visible = false;

    // Curved arc layout ~1.95m in front of player (Left Stats/Skills, Center Equip, Right 5x6 Inv)
    this.statsPanel = this.createPanelSurface('stats', 760, 1020, 0.78, 1.045);
    this.statsPanel.mesh.position.set(-0.92, 0, 0.21);
    this.statsPanel.mesh.rotation.y = 0.34;

    this.equipPanel = this.createPanelSurface('equip', 900, 1060, 0.90, 1.06);
    this.equipPanel.mesh.position.set(0, 0, 0);

    this.invPanel = this.createPanelSurface('inv', 860, 1020, 0.86, 1.02);
    this.invPanel.mesh.position.set(0.94, 0, 0.22);
    this.invPanel.mesh.rotation.y = -0.34;

    this.interactiveMeshes = [
      this.statsPanel.mesh,
      this.equipPanel.mesh,
      this.invPanel.mesh,
    ];
    this.group.add(this.statsPanel.mesh, this.equipPanel.mesh, this.invPanel.mesh);

    // Glowing VR Ray Hit Dots on panel surfaces so left/right aiming is crystal clear
    this.rayDotGeo = new THREE.CircleGeometry(0.013, 18);
    this.rayDotMats = {
      left: new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      right: new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    };
    const makeDot = (side: 'left' | 'right') => {
      const m = new THREE.Mesh(this.rayDotGeo, this.rayDotMats[side]);
      m.renderOrder = 26;
      m.visible = false;
      m.xb = { pointerEvents: 'none' };
      return m;
    };
    this.rayDots = { left: makeDot('left'), right: makeDot('right') };
    this.group.add(this.rayDots.left, this.rayDots.right);

    // Floating Ghost Sprite for Drag & Drop preview
    this.dragGhostCanvas = document.createElement('canvas');
    this.dragGhostCanvas.width = _ghostCanvasSize;
    this.dragGhostCanvas.height = _ghostCanvasSize;
    this.dragGhostCtx = this.dragGhostCanvas.getContext('2d')!;
    this.dragGhostTex = new THREE.CanvasTexture(this.dragGhostCanvas);
    this.dragGhostTex.colorSpace = THREE.SRGBColorSpace;
    this.dragGhostSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.dragGhostTex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.dragGhostSprite.scale.set(0.16, 0.16, 1);
    this.dragGhostSprite.renderOrder = 25;
    this.dragGhostSprite.visible = false;
    this.dragGhostSprite.xb = { pointerEvents: 'none' };
    this.group.add(this.dragGhostSprite);

    this.unsubRpg = this.rpg.subscribe(() => {
      if (this.selectedLocation && !this.getItemAtLocation(this.selectedLocation)) {
        this.selectedLocation = null;
        this.cancelDrag();
      }
      this.dirty = true;
    });
    this.unsubArt = onItemArtworkLoaded(() => {
      this.dirty = true;
    });
    this.redrawAll();
  }

  private createPanelSurface(
    id: 'stats' | 'equip' | 'inv',
    cw: number,
    ch: number,
    widthMeters: number,
    heightMeters: number,
  ): PanelSurface {
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, heightMeters), mat);
    mesh.name = `TriPanel_${id}`;
    mesh.xb = { pointerEvents: 'none' };

    return {
      id,
      mesh,
      canvas,
      ctx,
      tex,
      widthMeters,
      heightMeters,
      hits: [],
    };
  }

  public get visible(): boolean {
    return this.group.visible;
  }

  public getPublicPanelDescriptors(): {
    id: 'stats' | 'equip' | 'inv';
    mesh: THREE.Mesh;
    canvas: HTMLCanvasElement;
    widthMeters: number;
    heightMeters: number;
    rev: number;
  }[] {
    if (!this.group.visible) return [];
    const out: {
      id: 'stats' | 'equip' | 'inv';
      mesh: THREE.Mesh;
      canvas: HTMLCanvasElement;
      widthMeters: number;
      heightMeters: number;
      rev: number;
    }[] = [];
    for (const p of [this.statsPanel, this.equipPanel, this.invPanel]) {
      if (this.panelVisibility[p.id]) {
        out.push({
          id: p.id,
          mesh: p.mesh,
          canvas: p.canvas,
          widthMeters: p.widthMeters,
          heightMeters: p.heightMeters,
          rev: this.panelRevision[p.id],
        });
      }
    }
    return out;
  }

  public isDragging(pointerKey?: TriPanelPointerKey): boolean {
    if (!this.dragging) return false;
    return pointerKey ? this.dragging.pointerKey === pointerKey : true;
  }

  public setVitals(snap: VitalsSnapshot) {
    const changed =
      snap.playerName !== this.vitals.playerName ||
      Math.round(snap.hp) !== Math.round(this.vitals.hp) ||
      Math.round(snap.aether) !== Math.round(this.vitals.aether) ||
      snap.maxHp !== this.vitals.maxHp;
    this.vitals = { ...snap };
    if (changed) {
      this.dirty = true;
    }
  }

  public markDirty() {
    this.dirty = true;
  }

  public openInFrontOf(camera: THREE.Camera) {
    const headPos = camera.getWorldPosition(_worldPt);
    const forward = _headFwd
      .set(0, 0, -1)
      .applyQuaternion(camera.getWorldQuaternion(_camQuat))
      .setY(0);
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();

    this.group.position.copy(headPos).addScaledVector(forward, 1.95);
    this.group.position.y = Math.max(1.08, headPos.y - 0.04);
    this.group.lookAt(headPos.x, this.group.position.y, headPos.z);
    this.group.visible = true;
    this.selectedLocation = null;
    this.clearRayHover('left');
    this.clearRayHover('right');
    this.clearRayHover('mouse');
    this.cancelDrag();
    this.dirty = true;
    this.redrawAll();
    sfx.playChime(659.25);
  }

  public close() {
    this.group.visible = false;
    this.selectedLocation = null;
    this.hoverLocation = null;
    this.hoverButtonKey = null;
    this.clearRayHover('left');
    this.clearRayHover('right');
    this.clearRayHover('mouse');
    this.cancelDrag();
  }

  private flashError(msg: string) {
    this.flashErrorMsg = msg;
    this.flashErrorTimer = 1.8;
    this.dirty = true;
    sfx.playUiError();
  }

  private cancelDrag() {
    this.dragging = null;
    if (this.dragGhostSprite) {
      this.dragGhostSprite.visible = false;
    }
  }

  // =========================================================================
  // UNIFIED INTERACTION: RAYCAST + DRAG/DROP + CLICK-SELECT + VR FINGER POKE
  // =========================================================================
  private raycastHit(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): { panel: PanelSurface; rect: HitRect | null; point: THREE.Vector3; distance: number } | null {
    if (!this.group.visible) return null;
    _raycaster.set(rayOrigin, rayDir);
    _raycaster.near = 0.05;
    _raycaster.far = 6.0;
    const hits = _raycaster.intersectObjects(this.interactiveMeshes, false);
    if (hits.length === 0) return null;

    const first = hits[0];
    const panel =
      first.object === this.statsPanel.mesh
        ? this.statsPanel
        : first.object === this.equipPanel.mesh
          ? this.equipPanel
          : this.invPanel;

    const uv = first.uv;
    let rect: HitRect | null = null;
    if (uv) {
      const px = uv.x * panel.canvas.width;
      const py = (1 - uv.y) * panel.canvas.height;
      for (let i = panel.hits.length - 1; i >= 0; i--) {
        const r = panel.hits[i];
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
          rect = r;
          break;
        }
      }
    }
    return { panel, rect, point: first.point, distance: first.distance };
  }

  public isRayHoveringPanel(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    return this.raycastHit(rayOrigin, rayDir) !== null;
  }

  public clearRayHover(pointerKey: TriPanelPointerKey) {
    const st = this.pointerHoverState[pointerKey];
    if (pointerKey === 'left' || pointerKey === 'right') {
      this.rayDots[pointerKey].visible = false;
    }
    if (st.overPanel || st.loc || st.btn) {
      st.overPanel = false;
      st.loc = null;
      st.btn = null;
      this.recomputeCombinedHover();
    }
  }

  private recomputeCombinedHover() {
    let bestLoc: ItemLocation | null = null;
    let bestBtn: string | null = null;
    let bestSeq = -1;
    for (const key of ['left', 'right', 'mouse'] as const) {
      const st = this.pointerHoverState[key];
      if (!st.overPanel) continue;
      if ((st.loc || st.btn) && st.hitSeq > bestSeq) {
        bestLoc = st.loc;
        bestBtn = st.btn;
        bestSeq = st.hitSeq;
      }
    }
    if (
      JSON.stringify(bestLoc) !== JSON.stringify(this.hoverLocation) ||
      bestBtn !== this.hoverButtonKey
    ) {
      this.hoverLocation = bestLoc;
      this.hoverButtonKey = bestBtn;
      this.dirty = true;
    }
  }

  public updateRayHover(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    pointerKey: TriPanelPointerKey = 'mouse',
  ): boolean {
    if (!this.group.visible) return false;
    const hit = this.raycastHit(rayOrigin, rayDir);

    let newHoverLoc: ItemLocation | null = null;
    let newHoverBtn: string | null = null;

    if (hit?.rect) {
      const act = hit.rect.action;
      if (act.type === 'invCell') {
        newHoverLoc = { kind: 'inventory', bag: act.bag, index: act.index };
      } else if (act.type === 'equipSlot') {
        newHoverLoc = { kind: 'equipment', tab: act.tab, slot: act.slot };
      } else if (act.type === 'close') {
        newHoverBtn = 'close';
      } else if (act.type === 'equipTab') {
        newHoverBtn = `equipTab:${act.tab}`;
      } else if (act.type === 'bagTab') {
        newHoverBtn = `bagTab:${act.bag}`;
      } else if (act.type === 'handGrip') {
        newHoverBtn = `handGrip:${act.slot}`;
      } else if (act.type === 'toggleVisibility') {
        newHoverBtn = `vis:${act.panelId}`;
      } else if (act.type === 'statsTab') {
        newHoverBtn = `statsTab:${act.tab}`;
      } else if (act.type === 'achPage') {
        newHoverBtn = `achPage:${act.delta}`;
      }
    }

    const st = this.pointerHoverState[pointerKey];
    const changedLoc = JSON.stringify(newHoverLoc) !== JSON.stringify(st.loc);
    const changedBtn = newHoverBtn !== st.btn;
    st.overPanel = hit !== null;
    st.loc = newHoverLoc;
    st.btn = newHoverBtn;
    if ((newHoverLoc || newHoverBtn) && (changedLoc || changedBtn || st.hitSeq === 0)) {
      st.hitSeq = ++this.hoverSeqCounter;
    } else if (!newHoverLoc && !newHoverBtn) {
      st.hitSeq = 0;
    }
    this.recomputeCombinedHover();

    if (pointerKey === 'left' || pointerKey === 'right') {
      const dot = this.rayDots[pointerKey];
      if (hit) {
        dot.position.copy(hit.point).addScaledVector(rayDir, -0.015);
        this.group.worldToLocal(dot.position);
        dot.quaternion.copy(hit.panel.mesh.quaternion);
        dot.visible = true;
      } else {
        dot.visible = false;
      }
    }

    if (this.dragging && this.dragging.pointerKey === pointerKey) {
      if (
        (newHoverLoc && !this.locationsEqual(this.dragging.from, newHoverLoc)) ||
        (this.dragging.item.category === 'bag' && Boolean(newHoverBtn?.startsWith('bagTab:')))
      ) {
        this.dragging.movedToOther = true;
      }
      if (this.dragging.movedToOther) {
        if (hit) {
          this.dragGhostSprite.position.copy(hit.point);
          this.dragGhostSprite.position.addScaledVector(rayDir, -0.04);
          this.group.worldToLocal(this.dragGhostSprite.position);
        } else {
          this.dragGhostSprite.position.copy(rayOrigin).addScaledVector(rayDir, 1.85);
          this.group.worldToLocal(this.dragGhostSprite.position);
        }
        this.dragGhostSprite.visible = true;
      } else {
        this.dragGhostSprite.visible = false;
      }
    }

    return hit !== null;
  }

  public handlePointerDown(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    pointerKey: TriPanelPointerKey = 'mouse',
  ): boolean {
    if (!this.group.visible) return false;
    const hit = this.raycastHit(rayOrigin, rayDir);
    if (!hit) {
      return false;
    }

    if (!hit.rect) return true;
    const act = hit.rect.action;

    if (act.type === 'close') {
      sfx.playChime(440);
      this.onRequestClose();
      return true;
    }

    if (act.type === 'equipTab') {
      if (this.rpg.activeEquipTab !== act.tab) {
        this.rpg.activeEquipTab = act.tab;
        this.selectedLocation = null;
        this.cancelDrag();
        this.dirty = true;
        sfx.playChime(587.33);
      }
      return true;
    }

    if (act.type === 'bagTab') {
      this.tryActivateBagTab(act.bag, this.selectedLocation, false);
      return true;
    }

    if (act.type === 'handGrip') {
      const next = this.rpg.toggleHandGripMode(act.slot);
      sfx.playChime(next === 'magnet' ? 659.25 : 440);
      this.dirty = true;
      this.onHandGripModeChanged?.(act.slot, next);
      return true;
    }

    if (act.type === 'toggleVisibility') {
      this.togglePanelVisibility(act.panelId);
      return true;
    }

    if (act.type === 'statsTab') {
      if (this.statsTab !== act.tab) {
        this.statsTab = act.tab;
        this.dirty = true;
        sfx.playChime(587.33);
      }
      return true;
    }

    if (act.type === 'achPage') {
      const totalPages = Math.max(1, Math.ceil(ACHIEVEMENT_CATALOG.length / 6));
      const nextPage = THREE.MathUtils.clamp(this.achPage + act.delta, 0, totalPages - 1);
      if (nextPage !== this.achPage) {
        this.achPage = nextPage;
        this.dirty = true;
        sfx.playChime(523.25);
      }
      return true;
    }

    const loc: ItemLocation =
      act.type === 'invCell'
        ? { kind: 'inventory', bag: act.bag, index: act.index }
        : { kind: 'equipment', tab: act.tab, slot: act.slot };

    const itemAtLoc = this.getItemAtLocation(loc);

    // If an item is already selected & highlighted:
    // - Clicking the SAME cell/slot deselects it
    // - Clicking ANY other cell or hand/equipment slot immediately moves/equips/swaps it!
    if (this.selectedLocation) {
      if (this.locationsEqual(this.selectedLocation, loc)) {
        this.selectedLocation = null;
        this.cancelDrag();
        sfx.playChime(440);
        this.dirty = true;
        return true;
      }
      this.tryMoveLocations(this.selectedLocation, loc);
      return true;
    }

    // Nothing selected yet -> clicking an occupied cell/slot selects & lights it up immediately!
    if (itemAtLoc) {
      this.selectedLocation = loc;
      this.dragging = {
        from: loc,
        item: itemAtLoc,
        pointerKey,
        downTime: performance.now(),
        movedToOther: false,
      };
      this.drawGhostItem(itemAtLoc);
      this.updateRayHover(rayOrigin, rayDir, pointerKey);
      this.onItemSelected?.(itemAtLoc);
      sfx.playChime(660);
      this.dirty = true;
    }
    return true;
  }

  public handlePointerUp(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    pointerKey: TriPanelPointerKey = 'mouse',
  ): boolean {
    if (!this.dragging || this.dragging.pointerKey !== pointerKey) return false;
    const drag = this.dragging;
    this.cancelDrag();

    // Only complete drag-drop if the user actually dragged onto a different cell/slot while holding trigger.
    // Otherwise (a quick click-tap), keep drag.from selected & highlighted!
    if (!drag.movedToOther) {
      return true;
    }

    const hit = this.raycastHit(rayOrigin, rayDir);
    if (!hit?.rect) {
      return true;
    }
    const act = hit.rect.action;
    if (act.type === 'bagTab') {
      if (drag.item.category === 'bag') {
        this.tryActivateBagTab(act.bag, drag.from, true);
      }
      return true;
    }
    if (act.type !== 'invCell' && act.type !== 'equipSlot') {
      return true;
    }

    const targetLoc: ItemLocation =
      act.type === 'invCell'
        ? { kind: 'inventory', bag: act.bag, index: act.index }
        : { kind: 'equipment', tab: act.tab, slot: act.slot };

    if (!this.locationsEqual(drag.from, targetLoc)) {
      this.tryMoveLocations(drag.from, targetLoc);
    }
    return true;
  }

  private tryActivateBagTab(
    bagIdx: number,
    bagFromLoc: ItemLocation | null,
    fromDragDrop: boolean,
  ) {
    const bagInfo = this.rpg.getBagInfo(bagIdx);
    const selItem = bagFromLoc ? this.getItemAtLocation(bagFromLoc) : null;

    if (selItem?.category === 'bag') {
      if (bagIdx === 0 && fromDragDrop) {
        this.flashError(i18n.lang.rpg.bagSlot1PermanentFlash);
        return;
      }
      const shouldTryInsertOrReplace =
        bagIdx >= 1 &&
        bagFromLoc &&
        (!bagInfo.unlocked || (fromDragDrop && bagFromLoc.kind === 'inventory' && bagFromLoc.bag !== bagIdx));
      if (shouldTryInsertOrReplace && bagFromLoc) {
        const res = this.rpg.equipBagFromLocation(bagFromLoc, bagIdx);
        if (res.ok && res.equippedBagItem) {
          this.selectedLocation = null;
          this.cancelDrag();
          this.dirty = true;
          sfx.playGrab();
          sfx.playChime(783.99);
          this.onBagEquipped?.(res.equippedBagItem, bagIdx, res.replacedBagItem);
        } else if (res.reason === 'bagNotEmpty') {
          this.flashError(i18n.lang.rpg.bagNotEmptyFlash);
        } else if (res.reason === 'bagSlot1Permanent') {
          this.flashError(i18n.lang.rpg.bagSlot1PermanentFlash);
        } else {
          this.flashError(i18n.lang.rpg.invalidSlotFlash);
        }
        return;
      }
    }

    if (bagInfo.unlocked) {
      this.rpg.activeBagIdx = bagIdx;
      this.dirty = true;
      sfx.playChime(523.25);
    } else {
      this.flashError(
        `${i18n.lang.rpg.bagTab.replace('{n}', String(bagIdx + 1))}: ${i18n.lang.rpg.bagLocked}`,
      );
    }
  }

  private tryMoveLocations(from: ItemLocation, to: ItemLocation) {
    const res = this.rpg.moveOrSwapDetailed(from, to);
    if (res.ok) {
      sfx.playGrab();
      if (res.routedHolsterSlot && res.movedItem) {
        sfx.playChime(587.33);
        this.onWeaponAssignedToHolster?.(res.movedItem, res.routedHolsterSlot);
      }
      this.selectedLocation = null;
      this.dirty = true;
    } else {
      // Invalid target slot -> flash warning while keeping item selected so player can pick right slot
      this.flashError(i18n.lang.rpg.invalidSlotFlash);
    }
  }

  private getItemAtLocation(loc: ItemLocation): RpgItem | null {
    if (loc.kind === 'inventory') {
      const info = this.rpg.getBagInfo(loc.bag);
      if (!info.unlocked) return null;
      return info.slots[loc.index] ?? null;
    }
    if (!this.rpg.isSlotEditable(loc.tab, loc.slot)) return null;
    return this.rpg.getEquipSlotItem(loc.tab, loc.slot);
  }

  private locationsEqual(a: ItemLocation | null, b: ItemLocation | null): boolean {
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'inventory' && b.kind === 'inventory') {
      return a.bag === b.bag && a.index === b.index;
    }
    if (a.kind === 'equipment' && b.kind === 'equipment') {
      return a.tab === b.tab && a.slot === b.slot;
    }
    return false;
  }

  /**
   * Direct physical finger poking in VR on tabs, buttons, equipment slots & inventory cells!
   */
  public update(
    dt: number,
    vrHandPositions?: { left?: THREE.Vector3; right?: THREE.Vector3 },
  ) {
    if (this.flashErrorTimer > 0) {
      this.flashErrorTimer = Math.max(0, this.flashErrorTimer - dt);
      if (this.flashErrorTimer === 0) {
        this.flashErrorMsg = '';
        this.dirty = true;
      }
    }

    if (this.pokeCooldownLeft > 0) this.pokeCooldownLeft = Math.max(0, this.pokeCooldownLeft - dt);
    if (this.pokeCooldownRight > 0) this.pokeCooldownRight = Math.max(0, this.pokeCooldownRight - dt);

    if (this.group.visible && vrHandPositions) {
      this.checkFingerPoke(vrHandPositions.left, 'left');
      this.checkFingerPoke(vrHandPositions.right, 'right');
    }

    if (this.group.visible && this.dirty) {
      this.redrawAll();
    }
  }

  private checkFingerPoke(worldHandPos: THREE.Vector3 | undefined, side: 'left' | 'right') {
    if (!worldHandPos || worldHandPos.y < -50) return;
    const cd = side === 'left' ? this.pokeCooldownLeft : this.pokeCooldownRight;
    if (cd > 0) return;

    for (const panel of [this.statsPanel, this.equipPanel, this.invPanel]) {
      panel.mesh.updateMatrixWorld(true);
      _localPt.copy(worldHandPos);
      panel.mesh.worldToLocal(_localPt);

      if (Math.abs(_localPt.z) > 0.085) continue;
      const halfW = panel.widthMeters * 0.5;
      const halfH = panel.heightMeters * 0.5;
      if (Math.abs(_localPt.x) > halfW || Math.abs(_localPt.y) > halfH) continue;

      const uvX = (_localPt.x + halfW) / panel.widthMeters;
      const uvY = 1 - (_localPt.y + halfH) / panel.heightMeters;
      const px = uvX * panel.canvas.width;
      const py = uvY * panel.canvas.height;

      for (let i = panel.hits.length - 1; i >= 0; i--) {
        const r = panel.hits[i];
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
          this.executeDirectTap(r.action);
          if (side === 'left') this.pokeCooldownLeft = 0.42;
          else this.pokeCooldownRight = 0.42;
          return;
        }
      }
    }
  }

  private executeDirectTap(action: HitRect['action']) {
    if (action.type === 'close') {
      sfx.playChime(440);
      this.onRequestClose();
      return;
    }
    if (action.type === 'equipTab') {
      if (this.rpg.activeEquipTab !== action.tab) {
        this.rpg.activeEquipTab = action.tab;
        this.selectedLocation = null;
        this.dirty = true;
        sfx.playChime(587.33);
      }
      return;
    }
    if (action.type === 'bagTab') {
      this.tryActivateBagTab(action.bag, this.selectedLocation, false);
      return;
    }
    if (action.type === 'handGrip') {
      const next = this.rpg.toggleHandGripMode(action.slot);
      sfx.playChime(next === 'magnet' ? 659.25 : 440);
      this.dirty = true;
      this.onHandGripModeChanged?.(action.slot, next);
      return;
    }
    if (action.type === 'toggleVisibility') {
      this.togglePanelVisibility(action.panelId);
      return;
    }
    if (action.type === 'statsTab') {
      if (this.statsTab !== action.tab) {
        this.statsTab = action.tab;
        this.dirty = true;
        sfx.playChime(587.33);
      }
      return;
    }
    if (action.type === 'achPage') {
      const totalPages = Math.max(1, Math.ceil(ACHIEVEMENT_CATALOG.length / 6));
      const nextPage = THREE.MathUtils.clamp(this.achPage + action.delta, 0, totalPages - 1);
      if (nextPage !== this.achPage) {
        this.achPage = nextPage;
        this.dirty = true;
        sfx.playChime(523.25);
      }
      return;
    }

    const loc: ItemLocation =
      action.type === 'invCell'
        ? { kind: 'inventory', bag: action.bag, index: action.index }
        : { kind: 'equipment', tab: action.tab, slot: action.slot };

    if (!this.selectedLocation) {
      const it = this.getItemAtLocation(loc);
      if (it) {
        this.selectedLocation = loc;
        this.onItemSelected?.(it);
        sfx.playChime(620);
        this.dirty = true;
      }
    } else if (this.locationsEqual(this.selectedLocation, loc)) {
      this.selectedLocation = null;
      this.dirty = true;
    } else {
      this.tryMoveLocations(this.selectedLocation, loc);
    }
  }

  // =========================================================================
  // RENDERING ALL 3 WINDOWS + VECTOR ITEM ICONS
  // =========================================================================
  private redrawAll() {
    this.dirty = false;
    this.drawStatsWindow();
    this.drawEquipmentWindow();
    this.drawInventoryWindow();
  }

  private togglePanelVisibility(panelId: 'stats' | 'equip' | 'inv') {
    const next = !this.panelVisibility[panelId];
    this.panelVisibility[panelId] = next;
    sfx.playChime(next ? 698.46 : 415.3);
    this.dirty = true;
    this.onPanelVisibilityChanged?.(panelId, next);
  }

  private drawPanelChrome(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    title: string,
    accent = '#fbbf24',
    titleMaxW?: number,
  ) {
    ctx.clearRect(0, 0, w, h);

    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, 'rgba(10, 16, 34, 0.56)');
    bgGrad.addColorStop(0.55, 'rgba(8, 13, 28, 0.52)');
    bgGrad.addColorStop(1, 'rgba(6, 10, 22, 0.58)');

    ctx.beginPath();
    ctx.roundRect(10, 10, w - 20, h - 20, 28);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Outer metallic gold-amber bezel
    ctx.lineWidth = 4;
    ctx.strokeStyle = accent;
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(18, 18, w - 36, h - 36, 22);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.stroke();

    // Header gradient bar
    const headGrad = ctx.createLinearGradient(24, 24, w - 24, 86);
    headGrad.addColorStop(0, 'rgba(15, 23, 42, 0.58)');
    headGrad.addColorStop(1, 'rgba(15, 23, 42, 0.28)');
    ctx.beginPath();
    ctx.roundRect(24, 24, w - 48, 66, 16);
    ctx.fillStyle = headGrad;
    ctx.fill();

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 30px Inter, "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 44, 58, titleMaxW ?? w - 258);
    ctx.restore();
  }

  private drawVisibilityToggle(
    p: PanelSurface,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    const { ctx, hits } = p;
    const isPublic = this.panelVisibility[p.id];
    const isHovered = this.hoverButtonKey === `vis:${p.id}`;

    ctx.save();
    const grad = ctx.createLinearGradient(x, y, x + w, y);
    if (isPublic) {
      grad.addColorStop(0, isHovered ? 'rgba(16, 185, 129, 0.92)' : 'rgba(6, 95, 70, 0.88)');
      grad.addColorStop(1, isHovered ? 'rgba(52, 211, 153, 0.96)' : 'rgba(16, 185, 129, 0.86)');
    } else {
      grad.addColorStop(0, isHovered ? 'rgba(239, 68, 68, 0.92)' : 'rgba(127, 29, 29, 0.88)');
      grad.addColorStop(1, isHovered ? 'rgba(248, 113, 113, 0.95)' : 'rgba(220, 38, 38, 0.84)');
    }

    ctx.shadowColor = isPublic ? 'rgba(52, 211, 153, 0.55)' : 'rgba(248, 113, 113, 0.5)';
    ctx.shadowBlur = isHovered ? 16 : 8;
    ctx.fillStyle = grad;
    ctx.strokeStyle = isPublic
      ? isHovered
        ? '#bbf7d0'
        : '#4ade80'
      : isHovered
        ? '#fecaca'
        : '#f87171';
    ctx.lineWidth = isHovered ? 3 : 2.2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h * 0.5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Sliding Red (left) / Green (right) status thumb
    const knobR = h * 0.31;
    const knobX = isPublic ? x + w - knobR - 8 : x + knobR + 8;
    const knobY = y + h * 0.5;
    ctx.fillStyle = isPublic ? '#dcfce7' : '#fee2e2';
    ctx.beginPath();
    ctx.arc(knobX, knobY, knobR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isPublic ? '#16a34a' : '#dc2626';
    ctx.lineWidth = 2;
    ctx.stroke();

    const label = isPublic ? i18n.lang.rpg.visibilityPublic : i18n.lang.rpg.visibilityPrivate;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 17px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textCenterX = isPublic
      ? x + (w - knobR * 2 - 10) * 0.5
      : x + knobR * 2 + 10 + (w - knobR * 2 - 10) * 0.5;
    ctx.fillText(label, textCenterX, y + h * 0.52, w - knobR * 2 - 22);

    hits.push({
      x,
      y,
      w,
      h,
      action: { type: 'toggleVisibility', panelId: p.id },
    });
  }

  private drawStatsWindow() {
    const p = this.statsPanel;
    const { ctx, canvas, hits } = p;
    const w = canvas.width;
    const h = canvas.height;
    hits.length = 0;

    this.drawPanelChrome(ctx, w, h, i18n.lang.stats.title, '#f59e0b', w - 256);
    this.drawVisibilityToggle(p, w - 216, 35, 178, 44);

    // Top Sub-Tabs: [Parameters | Achievements (X/18)]
    const tabY = 100;
    const tabH = 44;
    const tabW = (w - 72) * 0.5;
    const drawSubTab = (
      x: number,
      tabId: 'stats' | 'achievements',
      label: string,
      activeColor: string,
    ) => {
      const active = this.statsTab === tabId;
      const hovered = this.hoverButtonKey === `statsTab:${tabId}`;
      ctx.fillStyle = active
        ? tabId === 'achievements'
          ? 'rgba(180, 83, 9, 0.72)'
          : 'rgba(14, 116, 144, 0.72)'
        : hovered
          ? 'rgba(30, 41, 59, 0.85)'
          : 'rgba(15, 23, 42, 0.65)';
      ctx.strokeStyle = active || hovered ? activeColor : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = active ? 2.8 : 1.6;
      ctx.beginPath();
      ctx.roundRect(x, tabY, tabW, tabH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? '#ffffff' : '#cbd5e1';
      ctx.font = 'bold 20px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + tabW * 0.5, tabY + tabH * 0.52, tabW - 18);

      hits.push({
        x,
        y: tabY,
        w: tabW,
        h: tabH,
        action: { type: 'statsTab', tab: tabId },
      });
    };

    const unlockedCount = this.rpg.unlockedAchievements.size;
    drawSubTab(30, 'stats', i18n.lang.stats.tabStats, '#38bdf8');
    drawSubTab(
      42 + tabW,
      'achievements',
      `${i18n.lang.stats.tabAchievements} (${unlockedCount}/${ACHIEVEMENT_CATALOG.length})`,
      '#fbbf24',
    );

    if (this.statsTab === 'achievements') {
      this.drawAchievementsTab(p, 156);
      p.tex.needsUpdate = true;
      this.panelRevision.stats++;
      return;
    }

    let y = 156;
    // Name Box
    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(30, y, w - 60, 44, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 19px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(i18n.lang.stats.nameLabel, 48, y + 22);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 22px Inter, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(this.vitals.playerName || i18n.lang.stats.nameUnknown, w - 48, y + 22, w * 0.56);
    y += 52;

    // HP Bar
    const unit = i18n.lang.stats.regenPerSec;
    this.drawVitalBar(
      ctx,
      30,
      y,
      w - 60,
      42,
      i18n.lang.stats.hpLabel,
      `${Math.round(this.vitals.hp)} / ${this.vitals.maxHp} (+${this.vitals.hpRegen}${unit})`,
      this.vitals.hp / Math.max(1, this.vitals.maxHp),
      '#ef4444',
      '#7f1d1d',
      '#fecaca',
    );
    y += 49;

    // Aether Bar
    this.drawVitalBar(
      ctx,
      30,
      y,
      w - 60,
      42,
      i18n.lang.stats.aetherLabel,
      `${Math.round(this.vitals.aether)} / ${this.vitals.maxAether} (+${this.vitals.aetherRegen}${unit})`,
      this.vitals.aether / Math.max(1, this.vitals.maxAether),
      '#a855f7',
      '#581c87',
      '#e9d5ff',
    );
    y += 49;

    // Strength (Сила) Bar + per-hand breakdown & training progression
    const strUnit = i18n.lang.rpg.kgUnit;
    const oneHandStr = this.rpg.getSingleHandStrengthKg();
    this.drawVitalBar(
      ctx,
      30,
      y,
      w - 60,
      42,
      i18n.lang.rpg.strengthLabel,
      `${this.rpg.strengthKg} ${strUnit} (${oneHandStr}×2) · ${this.rpg.strengthXp}/${this.rpg.strengthNextXp}`,
      this.rpg.strengthXp / Math.max(1, this.rpg.strengthNextXp),
      '#f97316',
      '#7c2d12',
      '#fed7aa',
    );
    y += 49;

    // Agility (Ловкость) Green Bar right under Strength + dodge % & +speed %
    const baseDodge = this.rpg.getDodgeChancePct().toFixed(1);
    const agiSpdPct = this.rpg.getAgilitySpeedBonusPct();
    const agiSummary =
      agiSpdPct > 0
        ? `${this.rpg.agility} (${baseDodge}% · +${agiSpdPct}% ⚡) · ${this.rpg.agilityXp}/${this.rpg.agilityNextXp}`
        : `${this.rpg.agility} (${baseDodge}%) · ${this.rpg.agilityXp}/${this.rpg.agilityNextXp}`;
    this.drawVitalBar(
      ctx,
      30,
      y,
      w - 60,
      42,
      i18n.lang.rpg.agilityLabel,
      agiSummary,
      this.rpg.agilityXp / Math.max(1, this.rpg.agilityNextXp),
      '#22c55e',
      '#14532d',
      '#bbf7d0',
    );
    y += 51;

    // Combat Attack / Defense / Load & Armor Class Summary
    const combat = this.rpg.getWeaponCombatStats();
    const loadKg = this.rpg.getEquippedWeightKg();
    const armorCls = this.rpg.getArmorWeightClass();
    const armorClsLabel =
      armorCls === 'heavy'
        ? i18n.lang.rpg.armorClassHeavy
        : armorCls === 'medium'
          ? i18n.lang.rpg.armorClassMedium
          : i18n.lang.rpg.armorClassLight;
    const thirdW = (w - 92) / 3;

    // Attack tile
    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.beginPath();
    ctx.roundRect(30, y, thirdW, 50, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '600 15px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(i18n.lang.rpg.attackLabel, 44, y + 17);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.fillText(
      combat.attackMax > 0 ? `${combat.attackMin}–${combat.attackMax}` : '0',
      44,
      y + 36,
      thirdW - 24,
    );

    // Defense tile
    const defX = 46 + thirdW;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.4)';
    ctx.beginPath();
    ctx.roundRect(defX, y, thirdW, 50, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 15px Inter, Arial, sans-serif';
    ctx.fillText(i18n.lang.rpg.defenseLabel, defX + 14, y + 17);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.fillText(String(combat.defense), defX + 14, y + 36, thirdW - 24);

    // Load & Armor Class tile
    const loadX = 62 + thirdW * 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.strokeStyle =
      armorCls === 'heavy'
        ? 'rgba(239, 68, 68, 0.48)'
        : armorCls === 'medium'
          ? 'rgba(245, 158, 11, 0.45)'
          : 'rgba(52, 211, 153, 0.45)';
    ctx.beginPath();
    ctx.roundRect(loadX, y, thirdW, 50, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle =
      armorCls === 'heavy' ? '#fca5a5' : armorCls === 'medium' ? '#fcd34d' : '#6ee7b7';
    ctx.font = '600 15px Inter, Arial, sans-serif';
    ctx.fillText(`${i18n.lang.rpg.loadLabel} (${armorClsLabel})`, loadX + 12, y + 17, thirdW - 22);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 19px Inter, Arial, sans-serif';
    ctx.fillText(`${loadKg}/${this.rpg.strengthKg} ${strUnit}`, loadX + 12, y + 36, thirdW - 22);
    y += 58;

    // Gold Coins, Silver Coins & Lockpicks Row
    ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.38)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(30, y, w - 60, 38, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textBaseline = 'middle';
    const rowMidY = y + 19;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 18px Inter, Arial, sans-serif';
    ctx.fillText(`● ${i18n.lang.rpg.goldCoins}: ${this.rpg.goldCoins}`, 46, rowMidY, (w - 110) * 0.34);

    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`● ${i18n.lang.rpg.silverCoins}: ${this.rpg.silverCoins}`, 46 + (w - 92) * 0.34, rowMidY, (w - 110) * 0.34);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#93c5fd';
    ctx.fillText(`🗝 ${i18n.lang.rpg.lockpicksLabel}: ${this.rpg.lockpicks}`, w - 46, rowMidY, (w - 110) * 0.32);
    y += 48;

    // Skills Section Header
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 21px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(i18n.lang.stats.skillsTitle, 32, y + 6);
    y += 23;

    const unlockedSkills = SKILL_ORDER.map((k) => this.rpg.skills[k]).filter((s) => s.unlocked);
    if (unlockedSkills.length === 0) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.44)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.beginPath();
      ctx.roundRect(30, y + 8, w - 60, 140, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '20px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      this.drawWrappedText(ctx, i18n.lang.rpg.noSkillsYet, w / 2, y + 66, w - 110, 28);
    } else {
      const rowH = 44;
      for (const sk of unlockedSkills.slice(0, 9)) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(30, y, w - 60, rowH - 5, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 18px Inter, Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(sk.getName(), 46, y + 15, w * 0.48);

        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 17px Inter, Arial, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(
          `${i18n.lang.stats.levelShort} ${sk.level} · ${sk.xp}/${sk.nextLevelXp}`,
          w - 46,
          y + 15,
        );

        // XP Progress bar (250 -> 500 -> 1000...)
        const barX = 46;
        const barY = y + 27;
        const barW = w - 92;
        const prog = Math.min(1, sk.xp / Math.max(1, sk.nextLevelXp));
        ctx.fillStyle = 'rgba(30, 41, 59, 0.65)';
        ctx.beginPath();
        ctx.roundRect(barX, barY, barW, 8, 4);
        ctx.fill();
        if (prog > 0) {
          ctx.fillStyle =
            sk.key === 'fireMagic'
              ? '#f97316'
              : sk.key === 'lockpicking'
                ? '#34d399'
                : '#38bdf8';
          ctx.beginPath();
          ctx.roundRect(barX, barY, Math.max(8, barW * prog), 8, 4);
          ctx.fill();
        }
        y += rowH;
      }
    }

    p.tex.needsUpdate = true;
    this.panelRevision.stats++;
  }

  private drawAchievementsTab(p: PanelSurface, startY: number) {
    const { ctx, canvas, hits } = p;
    const w = canvas.width;
    const h = canvas.height;
    const sText = i18n.lang.stats;

    // Summary Card (Total unlocked + Bow Streak + Personal Bow Record)
    const sumH = 74;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(30, startY, w - 60, sumH, 16);
    ctx.fill();
    ctx.stroke();

    const colW = (w - 84) / 3;
    const cols: { label: string; value: string; color: string }[] = [
      {
        label: sText.tabAchievements,
        value: `${this.rpg.unlockedAchievements.size} / ${ACHIEVEMENT_CATALOG.length}`,
        color: '#fde047',
      },
      {
        label: sText.bowStreakLabel,
        value: `${this.rpg.bowHitStreak} (max ${this.rpg.bestBowHitStreak})`,
        color: '#38bdf8',
      },
      {
        label: sText.bowBestRecordLabel,
        value: `${this.rpg.bestBowHitMeters.toFixed(1)} м`,
        color: '#4ade80',
      },
    ];
    cols.forEach((col, i) => {
      const cx = 42 + colW * i + colW * 0.5;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 15px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(col.label, cx, startY + 23, colW - 12);

      ctx.fillStyle = col.color;
      ctx.font = 'bold 21px Inter, Arial, sans-serif';
      ctx.fillText(col.value, cx, startY + 51, colW - 12);
    });

    // 6 Achievement Cards per Page
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(ACHIEVEMENT_CATALOG.length / perPage));
    this.achPage = THREE.MathUtils.clamp(this.achPage, 0, totalPages - 1);
    const pageItems = ACHIEVEMENT_CATALOG.slice(
      this.achPage * perPage,
      this.achPage * perPage + perPage,
    );

    let ry = startY + sumH + 14;
    const rowH = 102;
    const rowGap = 9;

    for (const def of pageItems) {
      const prog = this.rpg.getAchievementProgress(def.id);
      const pct = Math.min(1, prog.current / Math.max(1, prog.target));

      ctx.fillStyle = prog.unlocked
        ? 'rgba(120, 53, 15, 0.36)'
        : 'rgba(15, 23, 42, 0.54)';
      ctx.strokeStyle = prog.unlocked ? def.accentHex : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = prog.unlocked ? 2.6 : 1.5;
      ctx.beginPath();
      ctx.roundRect(30, ry, w - 60, rowH, 16);
      ctx.fill();
      ctx.stroke();

      // Category Medallion Emblem
      drawAchievementEmblem(ctx, 82, ry + rowH * 0.5, 32, def.category, def.accentHex, prog.unlocked);

      // Title
      const textX = 130;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = prog.unlocked ? '#fef08a' : '#e2e8f0';
      ctx.font = 'bold 20px Inter, Arial, sans-serif';
      ctx.fillText(def.getTitle(), textX, ry + 26, w - 340);

      // Status pill
      const pillW = 148;
      const pillH = 28;
      const pillX = w - 44 - pillW;
      const pillY = ry + 12;
      ctx.fillStyle = prog.unlocked ? 'rgba(34, 197, 94, 0.25)' : 'rgba(30, 41, 59, 0.8)';
      ctx.strokeStyle = prog.unlocked ? '#4ade80' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = prog.unlocked ? '#bbf7d0' : '#94a3b8';
      ctx.font = 'bold 14px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        prog.unlocked ? sText.achievementUnlockedBadge : sText.achievementLockedBadge,
        pillX + pillW * 0.5,
        pillY + pillH * 0.52,
        pillW - 10,
      );

      // Description
      ctx.textAlign = 'left';
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '16px Inter, Arial, sans-serif';
      ctx.fillText(def.getDesc(), textX, ry + 54, w - 165);

      // Progress bar + numeric readout
      const barX = textX;
      const barY = ry + 75;
      const barW = w - textX - 134;
      ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, 12, 6);
      ctx.fill();
      if (pct > 0) {
        ctx.fillStyle = prog.unlocked ? '#fbbf24' : def.accentHex;
        ctx.beginPath();
        ctx.roundRect(barX, barY, Math.max(10, barW * pct), 12, 6);
        ctx.fill();
      }
      ctx.fillStyle = prog.unlocked ? '#fde047' : '#cbd5e1';
      ctx.font = 'bold 16px Inter, Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${prog.current} / ${prog.target}`, w - 46, ry + 81);

      ry += rowH + rowGap;
    }

    // Bottom Pagination Bar
    const navY = h - 82;
    const navH = 50;
    const btnW = 190;
    const drawNavBtn = (x: number, label: string, delta: -1 | 1, enabled: boolean) => {
      const hov = this.hoverButtonKey === `achPage:${delta}`;
      ctx.fillStyle = !enabled
        ? 'rgba(15, 23, 42, 0.35)'
        : hov
          ? 'rgba(245, 158, 11, 0.45)'
          : 'rgba(30, 41, 59, 0.8)';
      ctx.strokeStyle = !enabled
        ? 'rgba(148, 163, 184, 0.2)'
        : hov
          ? '#fde047'
          : 'rgba(251, 191, 36, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, navY, btnW, navH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = enabled ? '#ffffff' : '#64748b';
      ctx.font = 'bold 19px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + btnW * 0.5, navY + navH * 0.52, btnW - 16);

      if (enabled) {
        hits.push({
          x,
          y: navY,
          w: btnW,
          h: navH,
          action: { type: 'achPage', delta },
        });
      }
    };

    drawNavBtn(30, `◀ ${sText.prevPage}`, -1, this.achPage > 0);
    drawNavBtn(w - 30 - btnW, `${sText.nextPage} ▶`, 1, this.achPage < totalPages - 1);

    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      sText.pageLabel
        .replace('{cur}', String(this.achPage + 1))
        .replace('{total}', String(totalPages)),
      w * 0.5,
      navY + navH * 0.52,
    );
  }

  private drawVitalBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    valueText: string,
    ratio: number,
    fillColor: string,
    bgColor: string,
    textColor: string,
  ) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.52)';
    ctx.strokeStyle = fillColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.stroke();

    const clamped = THREE.MathUtils.clamp(ratio, 0, 1);
    if (clamped > 0.01) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 11);
      ctx.clip();
      const grad = ctx.createLinearGradient(x, y, x + w, y);
      grad.addColorStop(0, bgColor);
      grad.addColorStop(1, fillColor);
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.52;
      ctx.fillRect(x + 3, y + 3, (w - 6) * clamped, h - 6);
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = textColor;
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 16, y + h / 2);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 19px Inter, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(valueText, x + w - 16, y + h / 2);
    ctx.restore();
  }

  private drawEquipmentWindow() {
    const p = this.equipPanel;
    const { ctx, canvas, hits } = p;
    const w = canvas.width;
    const h = canvas.height;
    hits.length = 0;

    this.drawPanelChrome(ctx, w, h, i18n.lang.rpg.equipTitle, '#fbbf24', w - 314);
    this.drawVisibilityToggle(p, w - 274, 35, 178, 44);

    // Close X button at top right
    const closeRect = { x: w - 82, y: 31, w: 50, h: 50 };
    const hoverClose = this.hoverButtonKey === 'close';
    ctx.fillStyle = hoverClose ? 'rgba(239, 68, 68, 0.85)' : 'rgba(51, 65, 85, 0.85)';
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
    ctx.fillText('✕', closeRect.x + closeRect.w / 2, closeRect.y + closeRect.h / 2);
    hits.push({ ...closeRect, action: { type: 'close' } });

    // Two Equal Top Finger-Clickable Tabs: Одежда (Кастомизация) | Броня
    const tabY = 104;
    const tabH = 56;
    const tabW = (w - 84) / 2;
    const tabs: { id: EquipmentTab; label: string; x: number }[] = [
      { id: 'clothing', label: i18n.lang.rpg.tabClothing, x: 32 },
      { id: 'armor', label: i18n.lang.rpg.tabArmor, x: 52 + tabW },
    ];
    for (const tb of tabs) {
      const active = this.rpg.activeEquipTab === tb.id;
      const hover = this.hoverButtonKey === `equipTab:${tb.id}`;
      ctx.fillStyle = active
        ? 'rgba(14, 116, 144, 0.65)'
        : hover
          ? 'rgba(30, 58, 138, 0.45)'
          : 'rgba(15, 23, 42, 0.48)';
      ctx.strokeStyle = active ? '#38bdf8' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = active ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(tb.x, tabY, tabW, tabH, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = active ? '#ffffff' : '#94a3b8';
      ctx.font = 'bold 23px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tb.label, tb.x + tabW / 2, tabY + tabH / 2, tabW - 20);
      hits.push({
        x: tb.x,
        y: tabY,
        w: tabW,
        h: tabH,
        action: { type: 'equipTab', tab: tb.id },
      });
    }

    // Center Hero Paper-Doll Silhouette Backdrop
    const dollCx = w / 2;
    const dollCy = 470;
    const aura = ctx.createRadialGradient(dollCx, dollCy, 20, dollCx, dollCy, 210);
    aura.addColorStop(0, this.rpg.activeEquipTab === 'armor' ? 'rgba(245, 158, 11, 0.22)' : 'rgba(56, 189, 248, 0.22)');
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(dollCx, dollCy, 210, 0, Math.PI * 2);
    ctx.fill();
    this.drawCharacterSilhouette(ctx, dollCx, dollCy - 180);

    // Left & Right Paper-Doll Slot Columns
    const activeTab = this.rpg.activeEquipTab;
    const slotW = 228;
    const slotH = 92;
    const leftX = 32;
    const rightX = w - 32 - slotW;
    const startY = 186;
    const gapY = 104;

    const leftSlots: { slot: EquipSlotId; label: string }[] = [
      { slot: 'head', label: i18n.lang.rpg.slotHead },
      { slot: 'shoulders', label: i18n.lang.rpg.slotShoulders },
      { slot: 'chest', label: i18n.lang.rpg.slotChest },
      { slot: 'lumbar', label: i18n.lang.rpg.slotLumbar },
      { slot: 'leftHand', label: i18n.lang.rpg.slotLeftHand },
    ];
    const rightSlots: { slot: EquipSlotId; label: string }[] = [
      { slot: 'necklace', label: i18n.lang.rpg.slotNecklace },
      { slot: 'thighs', label: i18n.lang.rpg.slotThighs },
      { slot: 'shins', label: i18n.lang.rpg.slotShins },
      { slot: 'feet', label: i18n.lang.rpg.slotFeet },
      { slot: 'rightHand', label: i18n.lang.rpg.slotRightHand },
    ];

    leftSlots.forEach((s, idx) => {
      this.drawEquipSlotCard(
        p,
        leftX,
        startY + idx * gapY,
        slotW,
        slotH,
        activeTab,
        s.slot,
        s.label,
      );
    });

    rightSlots.forEach((s, idx) => {
      this.drawEquipSlotCard(
        p,
        rightX,
        startY + idx * gapY,
        slotW,
        slotH,
        activeTab,
        s.slot,
        s.label,
      );
    });

    // Invisible Shoulder-Blade Back Slots (sword, axe, mace, staff, bow, shield)
    this.drawHolsterSlotCard(p, 274, 186, 136, 84, activeTab, 'leftBack', i18n.lang.rpg.slotBackLeft);
    this.drawHolsterSlotCard(p, 490, 186, 136, 84, activeTab, 'rightBack', i18n.lang.rpg.slotBackRight);

    // Invisible Lower Rear-Belt Slots (daggers & magic orbs) flanking waist silhouette
    this.drawHolsterSlotCard(p, 274, 516, 130, 78, activeTab, 'leftWaist', i18n.lang.rpg.slotWaistLeft);
    this.drawHolsterSlotCard(p, 496, 516, 130, 78, activeTab, 'rightWaist', i18n.lang.rpg.slotWaistRight);

    // Elongated Green / Red Hand Grip Mode Toggle Buttons directly under Left & Right Hand weapons
    const handRowBottom = startY + 4 * gapY + slotH;
    this.drawHandGripToggle(p, leftX, handRowBottom + 6, slotW, 34, 'leftHand');
    this.drawHandGripToggle(p, rightX, handRowBottom + 6, slotW, 34, 'rightHand');

    // Center Belt Slot (on Armor tab; subtle hint on Clothing tab)
    const beltW = 240;
    const beltX = dollCx - beltW / 2;
    const beltY = startY + 4 * gapY;
    if (activeTab === 'armor') {
      this.drawEquipSlotCard(
        p,
        beltX,
        beltY,
        beltW,
        slotH,
        'armor',
        'belt',
        i18n.lang.rpg.slotBelt,
      );
    } else {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(beltX, beltY + 14, beltW, 68, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '16px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      this.drawWrappedText(ctx, i18n.lang.rpg.autoOutfitHint, dollCx, beltY + 40, beltW - 22, 20);
    }

    // Bottom 5 Ring Slots (visible on both tabs; editable rings on Armor + Clothing!)
    const ringY = 746;
    const ringGap = 14;
    const ringW = (w - 64 - ringGap * 4) / 5;
    const ringH = 108;
    for (let r = 1; r <= 5; r++) {
      const slotId = `ring${r}` as EquipSlotId;
      const rx = 32 + (r - 1) * (ringW + ringGap);
      this.drawEquipSlotCard(
        p,
        rx,
        ringY,
        ringW,
        ringH,
        activeTab,
        slotId,
        `${i18n.lang.rpg.slotRing} ${r}`,
        true,
      );
    }

    // Footer tip / error / hovered grip-mode / visibility toggle / selected item banner
    const selItem = this.selectedLocation ? this.getItemAtLocation(this.selectedLocation) : null;
    let footerText = this.flashErrorMsg || i18n.lang.rpg.dropHint;
    let footerColor = this.flashErrorMsg ? '#fca5a5' : '#94a3b8';
    if (!this.flashErrorMsg && this.hoverButtonKey === 'vis:equip') {
      const isPub = this.panelVisibility.equip;
      footerText = isPub ? i18n.lang.rpg.visibilityPublicHint : i18n.lang.rpg.visibilityPrivateHint;
      footerColor = isPub ? '#86efac' : '#fca5a5';
    } else if (!this.flashErrorMsg && this.hoverButtonKey?.startsWith('handGrip:')) {
      const hSlot = this.hoverButtonKey.endsWith('leftHand') ? 'leftHand' : 'rightHand';
      const isMag = this.rpg.handGripModes[hSlot] === 'magnet';
      footerText = isMag ? i18n.lang.rpg.handModeMagnetHint : i18n.lang.rpg.handModeHoldHint;
      footerColor = isMag ? '#86efac' : '#fca5a5';
    } else if (!this.flashErrorMsg && selItem) {
      footerText = i18n.lang.rpg.selectedItemHint.replace('{item}', selItem.getName());
      footerColor = '#fde047';
    }
    ctx.fillStyle = footerColor;
    ctx.font =
      this.flashErrorMsg ||
      this.hoverButtonKey === 'vis:equip' ||
      this.hoverButtonKey?.startsWith('handGrip:') ||
      selItem
        ? 'bold 19px Inter, Arial, sans-serif'
        : '18px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(footerText, w / 2, h - 54, w - 72);

    p.tex.needsUpdate = true;
    this.panelRevision.equip++;
  }

  private drawHandGripToggle(
    p: PanelSurface,
    x: number,
    y: number,
    w: number,
    h: number,
    slot: 'leftHand' | 'rightHand',
  ) {
    const { ctx, hits } = p;
    const mode = this.rpg.handGripModes[slot];
    const isMagnet = mode === 'magnet';
    const isHovered = this.hoverButtonKey === `handGrip:${slot}`;

    const grad = ctx.createLinearGradient(x, y, x + w, y);
    if (isMagnet) {
      grad.addColorStop(0, isHovered ? 'rgba(16, 185, 129, 0.88)' : 'rgba(6, 95, 70, 0.85)');
      grad.addColorStop(1, isHovered ? 'rgba(52, 211, 153, 0.92)' : 'rgba(16, 185, 129, 0.82)');
    } else {
      grad.addColorStop(0, isHovered ? 'rgba(239, 68, 68, 0.9)' : 'rgba(127, 29, 29, 0.86)');
      grad.addColorStop(1, isHovered ? 'rgba(248, 113, 113, 0.94)' : 'rgba(220, 38, 38, 0.82)');
    }

    ctx.fillStyle = grad;
    ctx.strokeStyle = isMagnet
      ? isHovered
        ? '#bbf7d0'
        : '#4ade80'
      : isHovered
        ? '#fecaca'
        : '#f87171';
    ctx.lineWidth = isHovered ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
    ctx.stroke();

    // Sliding toggle thumb (Green = right, Red = left)
    const knobR = h * 0.34;
    const knobX = isMagnet ? x + w - knobR - 7 : x + knobR + 7;
    const knobY = y + h * 0.5;
    ctx.fillStyle = isMagnet ? '#dcfce7' : '#fee2e2';
    ctx.beginPath();
    ctx.arc(knobX, knobY, knobR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isMagnet ? '#16a34a' : '#dc2626';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Crisp status label inside elongated capsule
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 17px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textX = isMagnet ? x + (w - knobR * 2) * 0.5 : x + knobR * 2 + (w - knobR * 2) * 0.5;
    ctx.fillText(
      isMagnet ? `● ${i18n.lang.rpg.gripMagnet}` : `● ${i18n.lang.rpg.gripHold}`,
      textX,
      y + h * 0.52,
      w - knobR * 2 - 18,
    );

    hits.push({
      x,
      y,
      w,
      h,
      action: { type: 'handGrip', slot },
    });
  }

  private drawHolsterSlotCard(
    p: PanelSurface,
    x: number,
    y: number,
    w: number,
    h: number,
    tab: EquipmentTab,
    slot: 'leftBack' | 'rightBack' | 'leftWaist' | 'rightWaist',
    title: string,
  ) {
    const { ctx, hits } = p;
    const loc: ItemLocation = { kind: 'equipment', tab, slot };
    const isHovered = this.locationsEqual(this.hoverLocation, loc);
    const isSelected = this.locationsEqual(this.selectedLocation, loc);
    const item = this.rpg.getEquipSlotItem(tab, slot);

    const selItem = this.selectedLocation ? this.getItemAtLocation(this.selectedLocation) : null;
    const isWaistSlot = slot === 'leftWaist' || slot === 'rightWaist';
    const isWaistWeapon = selItem?.weaponKind === 'dagger' || selItem?.weaponKind === 'orb';
    const isHolsterTarget = Boolean(
      selItem && selItem.category === 'weapon' && (isWaistSlot ? isWaistWeapon : !isWaistWeapon),
    );

    ctx.save();
    if (isSelected) {
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 16;
      ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
    } else if (isHovered) {
      ctx.fillStyle = 'rgba(30, 58, 138, 0.54)';
    } else if (isHolsterTarget) {
      ctx.fillStyle = 'rgba(13, 148, 136, 0.34)';
    } else {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.44)';
    }

    ctx.strokeStyle = isSelected
      ? '#fde047'
      : isHovered
        ? '#38bdf8'
        : isHolsterTarget
          ? '#2dd4bf'
          : item
            ? item.accentColor
            : 'rgba(100, 116, 139, 0.36)';
    ctx.lineWidth = isSelected ? 4.5 : isHovered || isHolsterTarget ? 2.8 : 1.6;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 12);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 14px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + w / 2, y + 15, w - 10);

    if (item) {
      this.drawItemIcon(ctx, item, x + w / 2, y + h * 0.61, 42);
      if (item.count > 1 || item.weaponKind === 'orb') {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
        ctx.beginPath();
        ctx.roundRect(x + w - 36, y + h - 24, 30, 19, 6);
        ctx.fill();
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 13px Inter, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`×${item.count}`, x + w - 21, y + h - 14);
      }
    } else {
      ctx.fillStyle = '#475569';
      ctx.font = '14px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.rpg.emptySlot, x + w / 2, y + h * 0.61, w - 12);
    }

    hits.push({
      x,
      y,
      w,
      h,
      action: { type: 'equipSlot', tab, slot },
    });
  }

  private drawEquipSlotCard(
    p: PanelSurface,
    x: number,
    y: number,
    w: number,
    h: number,
    tab: EquipmentTab,
    slot: EquipSlotId,
    slotTitle: string,
    compact = false,
  ) {
    const { ctx, hits } = p;
    const loc: ItemLocation = { kind: 'equipment', tab, slot };
    const isHovered = this.locationsEqual(this.hoverLocation, loc);
    const isSelected = this.locationsEqual(this.selectedLocation, loc);

    const editable = this.rpg.isSlotEditable(tab, slot);
    const clothingInfo = tab === 'clothing' ? this.rpg.getClothingSlotDisplay(slot) : null;
    const item = editable ? this.rpg.getEquipSlotItem(tab, slot) : null;
    const selItem = this.selectedLocation ? this.getItemAtLocation(this.selectedLocation) : null;
    const isHandTargetForSelectedWeapon =
      Boolean(selItem && selItem.category === 'weapon' && (slot === 'leftHand' || slot === 'rightHand'));

    ctx.save();
    if (isSelected) {
      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 16;
      ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
    } else if (isHovered) {
      ctx.fillStyle = 'rgba(30, 58, 138, 0.54)';
    } else if (isHandTargetForSelectedWeapon) {
      ctx.fillStyle = 'rgba(13, 148, 136, 0.32)';
    } else {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    }

    let stroke = 'rgba(100, 116, 139, 0.45)';
    if (isSelected) stroke = '#fde047';
    else if (isHovered) stroke = '#38bdf8';
    else if (isHandTargetForSelectedWeapon) stroke = '#2dd4bf';
    else if (item) stroke = item.accentColor;
    else if (clothingInfo?.linkedFromCustomization) stroke = clothingInfo.colorHex;

    ctx.strokeStyle = stroke;
    ctx.lineWidth = isSelected ? 4.5 : isHovered || isHandTargetForSelectedWeapon ? 3.2 : 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (compact) {
      // Ring compact card
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 16px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(slotTitle, x + w / 2, y + 20, w - 12);

      if (item) {
        this.drawItemIcon(ctx, item, x + w / 2, y + 62, 46);
      } else {
        this.drawRingOutlineIcon(ctx, x + w / 2, y + 66, 20);
      }
    } else {
      // Standard slot card (Icon left, title + value right)
      const iconCx = x + 42;
      const iconCy = y + h / 2;

      ctx.fillStyle = 'rgba(8, 13, 28, 0.48)';
      ctx.beginPath();
      ctx.roundRect(x + 10, y + 12, 64, h - 24, 10);
      ctx.fill();

      if (item) {
        this.drawItemIcon(ctx, item, iconCx, iconCy, 48);
        if (item.count > 1) {
          ctx.fillStyle = '#fde047';
          ctx.font = 'bold 16px Inter, Arial, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(`×${item.count}`, x + 70, y + h - 18);
        }
      } else if (clothingInfo?.linkedFromCustomization) {
        ctx.fillStyle = clothingInfo.colorHex;
        ctx.beginPath();
        ctx.arc(iconCx, iconCy, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        this.drawSlotSilhouette(ctx, slot, iconCx, iconCy);
      }

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 17px Inter, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(slotTitle, x + 84, y + 28, w - 94);

      const valueName = item
        ? item.getName()
        : clothingInfo?.linkedFromCustomization
          ? clothingInfo.label
          : i18n.lang.rpg.emptySlot;
      ctx.fillStyle = item
        ? '#ffffff'
        : clothingInfo?.linkedFromCustomization
          ? '#bae6fd'
          : '#475569';
      ctx.font = item || clothingInfo?.linkedFromCustomization
        ? 'bold 18px Inter, Arial, sans-serif'
        : '17px Inter, Arial, sans-serif';
      ctx.fillText(valueName, x + 84, y + 58, w - 94);
    }

    hits.push({
      x,
      y,
      w,
      h,
      action: { type: 'equipSlot', tab, slot },
    });
  }

  private drawInventoryWindow() {
    const p = this.invPanel;
    const { ctx, canvas, hits } = p;
    const w = canvas.width;
    const h = canvas.height;
    hits.length = 0;

    const activeBag = this.rpg.getBagInfo(this.rpg.activeBagIdx);
    const invTitle = i18n.lang.rpg.invTitleSized
      .replace('{cols}', String(activeBag.cols))
      .replace('{rows}', String(activeBag.rows));
    this.drawPanelChrome(ctx, w, h, invTitle, '#38bdf8', w - 256);
    this.drawVisibilityToggle(p, w - 216, 35, 178, 44);

    const selectedItem = this.selectedLocation ? this.getItemAtLocation(this.selectedLocation) : null;
    const isSelectingBag = selectedItem?.category === 'bag';

    // Top 5 Bag Tabs (Bag 1 always active; Bags 2-5 empty receptacles until equipped with a bag item)
    const tabY = 104;
    const tabH = 48;
    const tabGap = 10;
    const tabW = (w - 64 - tabGap * (MAX_BAG_TABS - 1)) / MAX_BAG_TABS;

    for (let b = 0; b < MAX_BAG_TABS; b++) {
      const tx = 32 + b * (tabW + tabGap);
      const bagInfo = this.rpg.getBagInfo(b);
      const unlocked = bagInfo.unlocked;
      const active = unlocked && this.rpg.activeBagIdx === b;
      const hover = this.hoverButtonKey === `bagTab:${b}`;
      const isEquipTarget = isSelectingBag && b >= 1 && !unlocked;
      const isReplaceTarget =
        Boolean(this.dragging?.item.category === 'bag') &&
        b >= 1 &&
        unlocked &&
        this.dragging?.from.kind === 'inventory' &&
        this.dragging.from.bag !== b;

      ctx.save();
      if (isEquipTarget) {
        ctx.shadowColor = hover ? '#fde047' : '#34d399';
        ctx.shadowBlur = hover ? 20 : 12;
        ctx.fillStyle = hover ? 'rgba(16, 185, 129, 0.48)' : 'rgba(6, 95, 70, 0.45)';
        ctx.strokeStyle = hover ? '#fde047' : '#34d399';
        ctx.lineWidth = hover ? 3.5 : 2.6;
      } else if (isReplaceTarget) {
        ctx.shadowColor = hover ? '#fde047' : '#f59e0b';
        ctx.shadowBlur = hover ? 18 : 10;
        ctx.fillStyle = hover ? 'rgba(180, 83, 9, 0.52)' : 'rgba(120, 53, 15, 0.42)';
        ctx.strokeStyle = hover ? '#fde047' : '#fbbf24';
        ctx.lineWidth = hover ? 3.2 : 2.4;
      } else {
        ctx.fillStyle = active
          ? 'rgba(14, 116, 144, 0.65)'
          : unlocked
            ? 'rgba(30, 41, 59, 0.52)'
            : hover
              ? 'rgba(51, 65, 85, 0.48)'
              : 'rgba(15, 23, 42, 0.44)';
        ctx.strokeStyle = active
          ? '#38bdf8'
          : unlocked
            ? 'rgba(148, 163, 184, 0.5)'
            : 'rgba(71, 85, 105, 0.4)';
        ctx.lineWidth = active ? 3 : 1.5;
      }
      ctx.beginPath();
      ctx.roundRect(tx, tabY, tabW, tabH, 11);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      const label = i18n.lang.rpg.bagTab.replace('{n}', String(b + 1));
      ctx.fillStyle =
        isEquipTarget || isReplaceTarget ? '#fde047' : unlocked ? '#ffffff' : '#94a3b8';
      ctx.font =
        unlocked || isEquipTarget || isReplaceTarget
          ? 'bold 18px Inter, Arial, sans-serif'
          : '17px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      const tabDisplay = isEquipTarget
        ? `+ ${label}`
        : isReplaceTarget
          ? `⇄ ${label}`
          : unlocked
            ? b >= 1
              ? `${label} · ${bagInfo.slots.length}`
              : label
            : `🔒 ${label}`;
      ctx.fillText(tabDisplay, tx + tabW / 2, tabY + tabH / 2, tabW - 10);

      hits.push({
        x: tx,
        y: tabY,
        w: tabW,
        h: tabH,
        action: { type: 'bagTab', bag: b },
      });
    }

    // Dynamic Grid (Bag 1: 5x6 = 30 slots; Small Bag: 5x3 = 15 slots)
    const gridX = 36;
    const gridY = 168;
    const gap = 12;
    const cols = activeBag.cols;
    const cellW = (w - gridX * 2 - gap * (cols - 1)) / cols;
    const cellH = 104;

    for (let idx = 0; idx < activeBag.slots.length; idx++) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = gridX + col * (cellW + gap);
      const cy = gridY + row * (cellH + gap);

      const loc: ItemLocation = { kind: 'inventory', bag: this.rpg.activeBagIdx, index: idx };
      const item = activeBag.slots[idx];
      const isHovered = this.locationsEqual(this.hoverLocation, loc);
      const isSelected = this.locationsEqual(this.selectedLocation, loc);

      ctx.save();
      if (isSelected) {
        ctx.shadowColor = '#fde047';
        ctx.shadowBlur = 18;
        ctx.fillStyle = 'rgba(250, 204, 21, 0.30)';
      } else if (isHovered) {
        ctx.fillStyle = 'rgba(30, 58, 138, 0.54)';
      } else {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
      }
      ctx.strokeStyle = isSelected
        ? '#fde047'
        : isHovered
          ? '#38bdf8'
          : item
            ? item.accentColor
            : 'rgba(100, 116, 139, 0.35)';
      ctx.lineWidth = isSelected ? 5 : isHovered ? 3.2 : 2;
      ctx.beginPath();
      ctx.roundRect(cx, cy, cellW, cellH, 14);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (isSelected && item) {
        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 16px Inter, Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('✦', cx + 10, cy + 19);
      }

      if (item) {
        this.drawItemIcon(ctx, item, cx + cellW / 2, cy + 41, 62);

        // Short item name near bottom of cell
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 14px Inter, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(item.getName(), cx + cellW / 2, cy + cellH - 15, cellW - 12);

        // Stack count badge in top-right corner (loot, arrows & orbs!)
        if (item.count > 1 || item.category === 'loot' || item.weaponKind === 'orb' || item.templateId === 'arrows') {
          ctx.fillStyle = item.category === 'loot' ? 'rgba(153, 27, 27, 0.88)' : 'rgba(2, 6, 23, 0.78)';
          ctx.strokeStyle = item.category === 'loot' ? '#ef4444' : 'rgba(253, 224, 71, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(cx + cellW - 44, cy + 6, 38, 24, 8);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = item.category === 'loot' ? '#ffffff' : '#fde047';
          ctx.font = 'bold 15px Inter, Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`×${item.count}`, cx + cellW - 25, cy + 18);
        }
      }

      hits.push({
        x: cx,
        y: cy,
        w: cellW,
        h: cellH,
        action: { type: 'invCell', bag: this.rpg.activeBagIdx, index: idx },
      });
    }

    // Inventory Currency & Lockpicks Bar (clearly visible in VR inside the Inventory window)
    const purseY = 860;
    const purseH = 42;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(32, purseY, w - 64, purseH, 12);
    ctx.fill();
    ctx.stroke();

    const drawOctaCoin = (ox: number, oy: number, r: number, fill: string, stroke: string) => {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = ox + Math.cos(a) * r;
        const py = oy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    };

    const purseMidY = purseY + purseH / 2;
    ctx.textBaseline = 'middle';

    drawOctaCoin(62, purseMidY, 12, '#fbbf24', '#fef08a');
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${i18n.lang.rpg.goldCoins}: ${this.rpg.goldCoins}`, 82, purseMidY + 1, 240);

    drawOctaCoin(356, purseMidY, 12, '#cbd5e1', '#f8fafc');
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${i18n.lang.rpg.silverCoins}: ${this.rpg.silverCoins}`, 376, purseMidY + 1, 240);

    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'right';
    ctx.fillText(`🗝 ${i18n.lang.rpg.lockpicksLabel}: ${this.rpg.lockpicks}`, w - 52, purseMidY + 1, 210);

    // Carry Weight Bar right under Purse (Переносимый вес = strengthKg * 2 - 60)
    const carriedKg = this.rpg.getTotalCarriedWeightKg();
    const maxCarryKg = this.rpg.getMaxCarryWeightKg();
    const overloaded = carriedKg > maxCarryKg;
    const carryRatio = Math.min(1, carriedKg / Math.max(1, maxCarryKg));
    const weightY = 908;
    const weightH = 44;

    ctx.save();
    ctx.fillStyle = overloaded ? 'rgba(127, 29, 29, 0.56)' : 'rgba(15, 23, 42, 0.68)';
    ctx.beginPath();
    ctx.roundRect(32, weightY, w - 64, weightH, 12);
    ctx.fill();
    ctx.clip();

    const fillW = Math.max(0, (w - 64) * carryRatio);
    if (fillW > 0) {
      ctx.fillStyle = overloaded
        ? 'rgba(239, 68, 68, 0.36)'
        : carryRatio >= 0.85
          ? 'rgba(245, 158, 11, 0.26)'
          : 'rgba(16, 185, 129, 0.24)';
      ctx.fillRect(32, weightY, fillW, weightH);
    }
    ctx.restore();

    ctx.strokeStyle = overloaded
      ? '#ef4444'
      : carryRatio >= 0.85
        ? 'rgba(245, 158, 11, 0.75)'
        : 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = overloaded ? 2.6 : 2;
    ctx.beginPath();
    ctx.roundRect(32, weightY, w - 64, weightH, 12);
    ctx.stroke();

    const weightMidY = weightY + weightH / 2;
    ctx.fillStyle = overloaded ? '#fecaca' : '#a7f3d0';
    ctx.font = 'bold 19px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `⚖ ${i18n.lang.rpg.carryWeightLabel}: ${carriedKg.toFixed(1)} / ${maxCarryKg} ${i18n.lang.rpg.kgUnit}`,
      52,
      weightMidY + 1,
      overloaded ? w - 340 : w - 104,
    );

    if (overloaded) {
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 17px Inter, Arial, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(i18n.lang.rpg.overweightShort, w - 50, weightMidY + 1, 270);
    }

    // Bottom Tooltip / Status Bar
    const infoLoc = this.selectedLocation ?? this.hoverLocation;
    const inspectItem = infoLoc ? this.getItemAtLocation(infoLoc) : null;
    const footY = h - 62;
    const footH = 44;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
    ctx.strokeStyle = this.flashErrorMsg ? '#ef4444' : 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(32, footY, w - 64, footH, 12);
    ctx.fill();
    ctx.stroke();

    const footMidY = footY + footH / 2;
    ctx.textAlign = 'center';
    if (this.flashErrorMsg) {
      ctx.fillStyle = '#fca5a5';
      ctx.font = 'bold 19px Inter, Arial, sans-serif';
      ctx.fillText(this.flashErrorMsg, w / 2, footMidY + 1, w - 90);
    } else if (this.hoverButtonKey === 'vis:inv') {
      const isPub = this.panelVisibility.inv;
      ctx.fillStyle = isPub ? '#86efac' : '#fca5a5';
      ctx.font = 'bold 18px Inter, Arial, sans-serif';
      ctx.fillText(
        isPub ? i18n.lang.rpg.invPublicLootHint : i18n.lang.rpg.invPrivateLootHint,
        w / 2,
        footMidY + 1,
        w - 90,
      );
    } else if (this.selectedLocation && inspectItem) {
      ctx.fillStyle = inspectItem.category === 'bag' ? '#6ee7b7' : '#fde047';
      ctx.font = 'bold 18px Inter, Arial, sans-serif';
      const selHint =
        inspectItem.category === 'bag'
          ? i18n.lang.rpg.bagEquipHint.replace('{item}', inspectItem.getName())
          : i18n.lang.rpg.selectedItemHint.replace('{item}', inspectItem.getName());
      ctx.fillText(selHint, w / 2, footMidY + 1, w - 90);
    } else if (inspectItem) {
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 18px Inter, Arial, sans-serif';
      ctx.fillText(
        `${inspectItem.getName()} · ${i18n.lang.rpg.weightLabel}: ${inspectItem.weightKg} ${i18n.lang.rpg.kgUnit} · ${inspectItem.getDesc()}`,
        w / 2,
        footMidY + 1,
        w - 90,
      );
    } else {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '17px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.rpg.dropHint, w / 2, footMidY + 1, w - 90);
    }

    p.tex.needsUpdate = true;
    this.panelRevision.inv++;
  }

  private drawGhostItem(item: RpgItem) {
    const ctx = this.dragGhostCtx;
    ctx.clearRect(0, 0, _ghostCanvasSize, _ghostCanvasSize);
    ctx.fillStyle = 'rgba(14, 116, 144, 0.65)';
    ctx.strokeStyle = item.accentColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(12, 12, _ghostCanvasSize - 24, _ghostCanvasSize - 24, 24);
    ctx.fill();
    ctx.stroke();
    this.drawItemIcon(ctx, item, _ghostCanvasSize / 2, _ghostCanvasSize / 2, 92);
    this.dragGhostTex.needsUpdate = true;
  }

  private drawItemIcon(
    ctx: CanvasRenderingContext2D,
    item: RpgItem,
    cx: number,
    cy: number,
    size: number,
  ) {
    drawSquareItemArt(ctx, cx - size * 0.5, cy - size * 0.5, size, item, Math.max(8, size * 0.16));
  }

  private drawRingOutlineIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.beginPath();
    ctx.arc(cx, cy - r, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSlotSilhouette(
    ctx: CanvasRenderingContext2D,
    slot: EquipSlotId,
    cx: number,
    cy: number,
  ) {
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    if (slot === 'head' || slot === 'necklace') {
      ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    } else if (slot === 'leftHand' || slot === 'rightHand') {
      ctx.moveTo(cx - 10, cy + 12);
      ctx.lineTo(cx + 12, cy - 12);
      ctx.moveTo(cx - 4, cy + 12);
      ctx.lineTo(cx + 4, cy + 4);
    } else if (slot === 'belt' || slot === 'lumbar') {
      ctx.roundRect(cx - 16, cy - 7, 32, 14, 4);
    } else {
      ctx.roundRect(cx - 12, cy - 14, 24, 28, 6);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawCharacterSilhouette(ctx: CanvasRenderingContext2D, cx: number, topY: number) {
    ctx.save();
    ctx.fillStyle = 'rgba(30, 58, 138, 0.24)';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.36)';
    ctx.lineWidth = 2.5;

    // Head
    ctx.beginPath();
    ctx.arc(cx, topY + 34, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Torso
    ctx.beginPath();
    ctx.moveTo(cx - 56, topY + 82);
    ctx.lineTo(cx + 56, topY + 82);
    ctx.lineTo(cx + 38, topY + 210);
    ctx.lineTo(cx - 38, topY + 210);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Arms
    ctx.beginPath();
    ctx.roundRect(cx - 94, topY + 84, 28, 142, 12);
    ctx.roundRect(cx + 66, topY + 84, 28, 142, 12);
    ctx.fill();
    ctx.stroke();

    // Legs
    ctx.beginPath();
    ctx.roundRect(cx - 42, topY + 220, 34, 152, 12);
    ctx.roundRect(cx + 8, topY + 220, 34, 152, 12);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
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
    let cy = y;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, cy);
        line = w;
        cy += lineH;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, cy);
  }

  public dispose() {
    this.unsubRpg?.();
    this.unsubArt?.();
    for (const pan of [this.statsPanel, this.equipPanel, this.invPanel]) {
      pan.mesh.geometry.dispose();
      (pan.mesh.material as THREE.Material).dispose();
      pan.tex.dispose();
    }
    this.rayDotGeo.dispose();
    this.rayDotMats.left.dispose();
    this.rayDotMats.right.dispose();
    this.dragGhostTex.dispose();
    (this.dragGhostSprite.material as THREE.Material).dispose();
  }
}
