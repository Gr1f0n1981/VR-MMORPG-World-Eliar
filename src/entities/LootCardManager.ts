import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import {
  drawLootCardCanvas,
  drawSquareAchievementCardCanvas,
  ensureItemArtPreloaded,
  onItemArtworkLoaded,
} from '../inventory/ItemArtworkRenderer';
import {
  AchievementId,
  ItemCardMeta,
  PlayerRpgSystem,
  RpgItem,
} from '../inventory/PlayerRpgSystem';

const CARD_W = 0.44;
const CARD_H = 0.785;
const CANVAS_W = 512;
const CANVAS_H = 910;

const ACH_CARD_SIZE = 0.54;
const ACH_CANVAS_SIZE = 512;
const ACHIEVEMENT_LIFETIME_SEC = 8.0;

const IDLE_LIFETIME_SEC = 15.0;
const INSPECT_LIFETIME_SEC = 28.0;
const BOOK_LIFETIME_SEC = 45.0;
const ACTIVATE_HOLD_SEC = 2.0;
const BOOK_ACTIVATE_HOLD_SEC = 3.0;
const HELD_SCALE = 0.62;
const THROW_DISMISS_DURATION = 0.28;

export interface LootCardHandTarget {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

export interface LootCardHandTargets {
  left?: LootCardHandTarget;
  right?: LootCardHandTarget;
  mouse?: LootCardHandTarget;
}

export interface AchievementCardPayload {
  achievementId?: AchievementId;
  isRecord?: boolean;
  recordMeters?: number;
}

export type CardPointerKey = 'left' | 'right' | 'mouse';
export type CardPointerZone = 'close' | 'drop' | 'leftEdge' | 'rightEdge' | 'artwork' | 'body';

export interface LootCardInstance {
  id: number;
  tag: 'slimeLoot' | 'inspect' | 'book' | 'achievement';
  group: THREE.Group;
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  mat: THREE.MeshBasicMaterial;
  cardW: number;
  cardH: number;
  item: RpgItem;
  meta: ItemCardMeta;
  achievementPayload?: AchievementCardPayload;
  spawnPos: THREE.Vector3;
  basePos: THREE.Vector3;
  phaseOffset: number;
  age: number;
  idleRemaining: number;
  heldBy: CardPointerKey | null;
  grabbedEdge: 'left' | 'right';
  currentScale: number;
  throwing: boolean;
  throwVel: THREE.Vector3;
  throwTimer: number;
  hoverClose: boolean;
  hoverDrop: boolean;
  hoverLeftEdge: boolean;
  hoverRightEdge: boolean;
  hoverArtwork: boolean;
  activateTimer: number;
  activatingThisFrame: boolean;
  activateCooldownUntilRelease: boolean;
  lastRenderedActivateBucket: number;
  dirty: boolean;
}

const _raycaster = new THREE.Raycaster();
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _vecD = new THREE.Vector3();
const _localPt = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatTilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.24, 0, 0));
const _mat4 = new THREE.Matrix4();
const _upVec = new THREE.Vector3(0, 1, 0);

export class LootCardManager {
  public readonly group = new THREE.Group();
  public readonly cards: LootCardInstance[] = [];
  public onConsumeCard?: (card: LootCardInstance) => void;
  public onDropCard?: (card: LootCardInstance) => void;

  private rpg: PlayerRpgSystem;
  private sharedGeo: THREE.PlaneGeometry;
  private sharedSquareGeo: THREE.PlaneGeometry;
  private nextId = 1;
  private maxAnisotropy = 4;
  private unsubArt: (() => void) | null = null;
  private pointerHover: Record<
    CardPointerKey,
    { cardId: number; zone: CardPointerZone } | null
  > = {
    left: null,
    right: null,
    mouse: null,
  };
  private touchHoverCardId: number | null = null;

  constructor(rpg: PlayerRpgSystem, maxAnisotropy = 4) {
    this.rpg = rpg;
    this.maxAnisotropy = maxAnisotropy;
    this.group.name = 'LootCardManager';
    this.sharedGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    this.sharedSquareGeo = new THREE.PlaneGeometry(ACH_CARD_SIZE, ACH_CARD_SIZE);
    ensureItemArtPreloaded();
    this.unsubArt = onItemArtworkLoaded(() => {
      for (const c of this.cards) c.dirty = true;
    });
  }

  public refreshLocalization() {
    for (const c of this.cards) {
      if (c.tag !== 'achievement') {
        c.meta = this.rpg.getItemCardMeta(c.item);
      }
      c.dirty = true;
    }
  }

  /**
   * Spawns 1-3 floating RPG Loot Cards in air near the defeated slime,
   * staggered horizontally and in depth ("одна чуть ближе, другая чуть дальше").
   */
  public spawnSlimeLootCards(
    killPos: THREE.Vector3,
    playerHeadPos: THREE.Vector3,
    items: RpgItem[],
  ): LootCardInstance[] {
    if (items.length === 0) return [];

    // Direction from player toward slime kill point (horizontal)
    const dir = _vecA.set(killPos.x - playerHeadPos.x, 0, killPos.z - playerHeadPos.z);
    let dist = dir.length();
    if (dist < 0.05) {
      dir.set(0, 0, -1);
      dist = 1.6;
    } else {
      dir.divideScalar(dist);
    }

    // Clamp floating anchor distance so cards are always comfortably visible & reachable
    const clampedDist = THREE.MathUtils.clamp(dist, 1.35, 2.35);
    const anchorCenter = _vecB
      .copy(playerHeadPos)
      .addScaledVector(dir, clampedDist);
    anchorCenter.y = THREE.MathUtils.clamp(playerHeadPos.y - 0.14, 1.15, 1.72);

    const right = _vecC.set(-dir.z, 0, dir.x).normalize();

    const count = items.length;
    const spawned: LootCardInstance[] = [];
    for (let i = 0; i < count; i++) {
      const lateralOffset = count === 1 ? 0 : (i - (count - 1) * 0.5) * 0.52;
      // Stagger depth: odd/even cards closer or further so they never look flat or overlap
      const depthStagger = count === 1 ? 0 : i === 0 ? -0.18 : i === 1 ? 0.24 : -0.05;
      const heightStagger = count === 1 ? 0 : i === 1 ? 0.09 : i === 2 ? -0.06 : 0;

      const targetPos = new THREE.Vector3()
        .copy(anchorCenter)
        .addScaledVector(right, lateralOffset)
        .addScaledVector(dir, depthStagger);
      targetPos.y += heightStagger;

      const startPos = killPos.clone().add(new THREE.Vector3(0, 0.45, 0));
      const card = this.createCard(items[i], 'slimeLoot', startPos, targetPos, playerHeadPos);
      spawned.push(card);
    }

    sfx.playChime(740);
    return spawned;
  }

  /**
   * Spawns a floating inspection card (e.g., to the right side of the RPG inventory panel)
   * when the player selects an item in inventory or equipment.
   */
  public spawnInspectCard(
    item: RpgItem,
    worldPos: THREE.Vector3,
    lookAtPos: THREE.Vector3,
  ): LootCardInstance {
    // Replace any idle previous 'inspect' card so only one inspect card stays open at a time
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const existing = this.cards[i];
      if (existing.tag === 'inspect' && !existing.heldBy) {
        this.removeCardAt(i);
      }
    }

    const startPos = worldPos.clone().add(new THREE.Vector3(0, -0.08, 0));
    const card = this.createCard(item, 'inspect', startPos, worldPos.clone(), lookAtPos);
    sfx.playChime(698.46);
    return card;
  }

  public spawnBookCard(
    item: RpgItem,
    worldPos: THREE.Vector3,
    lookAtPos: THREE.Vector3,
  ): LootCardInstance {
    const startPos = worldPos.clone().add(new THREE.Vector3(0, -0.06, 0));
    const card = this.createCard(item, 'book', startPos, worldPos.clone(), lookAtPos);
    sfx.playChime(783.99);
    return card;
  }

  /**
   * Spawns a bright, SQUARE (1:1) achievement / record notification card for ~8 seconds
   * slightly to the player's right side in 3D space (zero extra PointLights).
   */
  public spawnAchievementCard(
    payload: AchievementCardPayload,
    headPos: THREE.Vector3,
    forwardXZ: THREE.Vector3,
    rightXZ: THREE.Vector3,
    stackIndex = 0,
  ): LootCardInstance {
    const basePos = headPos
      .clone()
      .addScaledVector(forwardXZ, 1.58 + stackIndex * 0.14)
      .addScaledVector(rightXZ, 0.44 + stackIndex * 0.1);
    basePos.y = THREE.MathUtils.clamp(headPos.y - 0.04 + stackIndex * 0.12, 1.18, 2.05);
    const startPos = basePos.clone().add(new THREE.Vector3(0, -0.25, 0));

    const canvas = document.createElement('canvas');
    canvas.width = ACH_CANVAS_SIZE;
    canvas.height = ACH_CANVAS_SIZE;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(this.sharedSquareGeo, mat);
    mesh.name = `AchievementCard_${payload.achievementId ?? 'record'}`;
    mesh.renderOrder = 20;
    mesh.xb = { pointerEvents: 'none' };

    const g = new THREE.Group();
    g.position.copy(startPos);
    g.lookAt(headPos.x, startPos.y, headPos.z);
    g.scale.setScalar(0.32);
    g.add(mesh);
    this.group.add(g);

    const dummyItem: RpgItem = {
      uid: `ach_${this.nextId}`,
      templateId: payload.achievementId ?? 'bow_record',
      category: 'loot',
      count: 0,
      maxStack: 1,
      allowedTabs: [],
      allowedSlots: [],
      weightKg: 0,
      accentColor: '#fbbf24',
      getName: () => '',
      getDesc: () => '',
    };

    const card: LootCardInstance = {
      id: this.nextId++,
      tag: 'achievement',
      group: g,
      mesh,
      canvas,
      ctx,
      tex,
      mat,
      cardW: ACH_CARD_SIZE,
      cardH: ACH_CARD_SIZE,
      item: dummyItem,
      meta: this.rpg.getItemCardMeta(dummyItem),
      achievementPayload: payload,
      spawnPos: startPos,
      basePos,
      phaseOffset: Math.random() * Math.PI * 2,
      age: 0,
      idleRemaining: ACHIEVEMENT_LIFETIME_SEC,
      heldBy: null,
      grabbedEdge: 'right',
      currentScale: 0.32,
      throwing: false,
      throwVel: new THREE.Vector3(),
      throwTimer: 0,
      hoverClose: false,
      hoverDrop: false,
      hoverLeftEdge: false,
      hoverRightEdge: false,
      hoverArtwork: false,
      activateTimer: 0,
      activatingThisFrame: false,
      activateCooldownUntilRelease: false,
      lastRenderedActivateBucket: 0,
      dirty: true,
    };
    this.redrawCard(card);
    this.cards.push(card);
    return card;
  }

  private createCard(
    item: RpgItem,
    tag: 'slimeLoot' | 'inspect' | 'book',
    spawnPos: THREE.Vector3,
    basePos: THREE.Vector3,
    lookAtPos: THREE.Vector3,
  ): LootCardInstance {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    const ctx = canvas.getContext('2d')!;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;

    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(this.sharedGeo, mat);
    mesh.name = `LootCard_${item.templateId}`;
    mesh.renderOrder = 18;
    mesh.xb = { pointerEvents: 'none' };

    const g = new THREE.Group();
    g.position.copy(spawnPos);
    g.lookAt(lookAtPos.x, spawnPos.y, lookAtPos.z);
    g.scale.setScalar(0.28);
    g.add(mesh);
    this.group.add(g);

    const card: LootCardInstance = {
      id: this.nextId++,
      tag,
      group: g,
      mesh,
      canvas,
      ctx,
      tex,
      mat,
      cardW: CARD_W,
      cardH: CARD_H,
      item,
      meta: this.rpg.getItemCardMeta(item),
      spawnPos,
      basePos,
      phaseOffset: Math.random() * Math.PI * 2,
      age: 0,
      idleRemaining:
        tag === 'book'
          ? BOOK_LIFETIME_SEC
          : tag === 'inspect'
            ? INSPECT_LIFETIME_SEC
            : IDLE_LIFETIME_SEC,
      heldBy: null,
      grabbedEdge: 'right',
      currentScale: 0.28,
      throwing: false,
      throwVel: new THREE.Vector3(),
      throwTimer: 0,
      hoverClose: false,
      hoverDrop: false,
      hoverLeftEdge: false,
      hoverRightEdge: false,
      hoverArtwork: false,
      activateTimer: 0,
      activatingThisFrame: false,
      activateCooldownUntilRelease: false,
      lastRenderedActivateBucket: 0,
      dirty: true,
    };
    this.redrawCard(card);
    this.cards.push(card);
    return card;
  }

  public getHoldDurationSec(card: LootCardInstance): number {
    return card.item.templateId.startsWith('book_') ? BOOK_ACTIVATE_HOLD_SEC : ACTIVATE_HOLD_SEC;
  }

  public isCardConsumable(card: LootCardInstance): boolean {
    if (card.tag === 'achievement' || card.throwing || card.item.count <= 0) {
      return false;
    }
    const tid = card.item.templateId;
    if (tid !== 'moon_grass' && tid !== 'book_aether_gather' && tid !== 'book_summon_mob') {
      return false;
    }
    return this.rpg.countInventoryTemplate(tid) > 0;
  }

  public syncCardMeta(card: LootCardInstance) {
    if (card.tag !== 'achievement') {
      card.meta = this.rpg.getItemCardMeta(card.item);
    }
    card.dirty = true;
  }

  private redrawCard(c: LootCardInstance) {
    c.dirty = false;
    if (c.tag === 'achievement' && c.achievementPayload) {
      drawSquareAchievementCardCanvas(c.ctx, ACH_CANVAS_SIZE, {
        achievementId: c.achievementPayload.achievementId,
        isRecord: c.achievementPayload.isRecord,
        recordMeters: c.achievementPayload.recordMeters,
        includeRails: true,
        includeCloseGem: true,
        hoverClose: c.hoverClose,
        hoverLeftEdge: c.hoverLeftEdge,
        hoverRightEdge: c.hoverRightEdge,
        isHeld: c.heldBy !== null,
      });
      c.tex.needsUpdate = true;
      return;
    }

    const holdSec = this.getHoldDurationSec(c);
    const progRatio = THREE.MathUtils.clamp(c.activateTimer / holdSec, 0, 1);
    drawLootCardCanvas(c.ctx, CANVAS_W, CANVAS_H, c.meta, c.item, {
      hoverClose: c.hoverClose,
      hoverDrop: c.hoverDrop,
      canDrop: c.item.count > 0,
      hoverLeftEdge: c.hoverLeftEdge,
      hoverRightEdge: c.hoverRightEdge,
      hoverArtwork: c.hoverArtwork && this.isCardConsumable(c),
      activateProgress: progRatio,
      isHeld: c.heldBy !== null,
    });
    c.tex.needsUpdate = true;
  }

  public closeCard(card: LootCardInstance) {
    const idx = this.cards.indexOf(card);
    if (idx < 0) return;
    sfx.playChime(440);
    this.removeCardAt(idx);
  }

  public releaseCard(card: LootCardInstance, releaseVel: THREE.Vector3) {
    if (card.heldBy === null) return;
    card.heldBy = null;
    card.hoverLeftEdge = false;
    card.hoverRightEdge = false;
    card.dirty = true;

    const speed = releaseVel.length();
    if (speed > 1.05) {
      // Sharp toss/flick aside -> fast fly-away & vanish!
      card.throwing = true;
      card.throwVel.copy(releaseVel).multiplyScalar(1.35);
      card.throwTimer = THROW_DISMISS_DURATION;
      sfx.playChime(392);
    } else {
      // Gently placed/adjusted in air -> hovers at new spot for 15s
      card.basePos.copy(card.group.position);
      card.idleRemaining = IDLE_LIFETIME_SEC;
      sfx.playChime(523.25);
    }
  }

  public clearAll() {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      this.removeCardAt(i);
    }
  }

  private removeCardAt(idx: number) {
    const c = this.cards[idx];
    this.group.remove(c.group);
    c.tex.dispose();
    c.mat.dispose();
    this.cards.splice(idx, 1);
  }

  // =========================================================================
  // RAYCASTING & PHYSICAL VR EDGE GRAB / CLOSE CRYSTAL POKE / ARTWORK ACTIVATE
  // =========================================================================
  private classifyUvZone(card: LootCardInstance, u: number, v: number): CardPointerZone {
    // Bottom center close crystal gem
    if (v <= 0.1 && u >= 0.34 && u <= 0.66) {
      return 'close';
    }
    // Top-left Drop Loot icon button (not present on achievement cards)
    if (card.tag !== 'achievement' && u >= 0.04 && u <= 0.22 && v >= 0.89 && v <= 0.985) {
      return 'drop';
    }
    // Left green grip rail
    if (u <= 0.17 && v >= 0.11 && v <= 0.89) {
      return 'leftEdge';
    }
    // Right green grip rail
    if (u >= 0.83 && v >= 0.11 && v <= 0.89) {
      return 'rightEdge';
    }
    // Center square item artwork window strictly inside side grip rails
    if (card.tag !== 'achievement' && u > 0.17 && u < 0.83 && v >= 0.453 && v <= 0.866) {
      return 'artwork';
    }
    return 'body';
  }

  public raycastCard(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): { card: LootCardInstance; zone: CardPointerZone; point: THREE.Vector3; distance: number } | null {
    const activeMeshes: THREE.Mesh[] = [];
    for (const c of this.cards) {
      if (!c.throwing) activeMeshes.push(c.mesh);
    }
    if (activeMeshes.length === 0) return null;

    _raycaster.set(rayOrigin, rayDir);
    _raycaster.near = 0.04;
    _raycaster.far = 5.5;
    const hits = _raycaster.intersectObjects(activeMeshes, false);
    if (hits.length === 0) return null;

    const first = hits[0];
    const card = this.cards.find((c) => c.mesh === first.object);
    if (!card) return null;

    const uv = first.uv;
    const zone: CardPointerZone = uv ? this.classifyUvZone(card, uv.x, uv.y) : 'body';
    return { card, zone, point: first.point, distance: first.distance };
  }

  private recomputeHoverFlags() {
    for (const c of this.cards) {
      let hc = false;
      let hd = false;
      let hl = false;
      let hr = false;
      let ha = this.touchHoverCardId === c.id;
      for (const key of ['left', 'right', 'mouse'] as const) {
        const p = this.pointerHover[key];
        if (!p || p.cardId !== c.id) continue;
        if (p.zone === 'close') hc = true;
        else if (p.zone === 'drop') hd = true;
        else if (p.zone === 'leftEdge') hl = true;
        else if (p.zone === 'rightEdge') hr = true;
        else if (p.zone === 'artwork') ha = true;
      }
      if (
        c.hoverClose !== hc ||
        c.hoverDrop !== hd ||
        c.hoverLeftEdge !== hl ||
        c.hoverRightEdge !== hr ||
        c.hoverArtwork !== ha
      ) {
        c.hoverClose = hc;
        c.hoverDrop = hd;
        c.hoverLeftEdge = hl;
        c.hoverRightEdge = hr;
        c.hoverArtwork = ha;
        c.dirty = true;
      }
    }
  }

  public updateRayHover(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    pointerKey: CardPointerKey = 'mouse',
  ): boolean {
    const hit = this.raycastCard(rayOrigin, rayDir);
    this.pointerHover[pointerKey] = hit ? { cardId: hit.card.id, zone: hit.zone } : null;
    this.recomputeHoverFlags();
    return hit !== null;
  }

  public setTouchArtworkHover(card: LootCardInstance | null) {
    const nextId = card ? card.id : null;
    if (this.touchHoverCardId !== nextId) {
      this.touchHoverCardId = nextId;
      this.recomputeHoverFlags();
    }
  }

  public clearAllHover(pointerKey?: CardPointerKey) {
    if (pointerKey) {
      this.pointerHover[pointerKey] = null;
    } else {
      this.pointerHover.left = null;
      this.pointerHover.right = null;
      this.pointerHover.mouse = null;
      this.touchHoverCardId = null;
    }
    this.recomputeHoverFlags();
  }

  /**
   * Direct physical VR hand/finger check for poking the bottom close crystal gem.
   */
  public tryCloseCrystalNear(handPos: THREE.Vector3, maxRadius = 0.14): LootCardInstance | null {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (c.throwing || c.heldBy) continue;
      c.group.updateMatrixWorld(true);
      _localPt.copy(handPos);
      c.group.worldToLocal(_localPt);
      const gemY = -c.cardH * 0.46;
      const dist = Math.hypot(_localPt.x, _localPt.y - gemY, _localPt.z);
      if (dist <= maxRadius) {
        this.closeCard(c);
        return c;
      }
    }
    return null;
  }

  /**
   * Direct physical VR hand/finger check for poking the top-left Drop Loot icon button.
   */
  public tryDropButtonNear(handPos: THREE.Vector3, maxRadius = 0.12): LootCardInstance | null {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (c.throwing || c.tag === 'achievement' || c.item.count <= 0) continue;
      c.group.updateMatrixWorld(true);
      _localPt.copy(handPos);
      c.group.worldToLocal(_localPt);
      const btnX = -c.cardW * 0.365;
      const btnY = c.cardH * 0.435;
      const dist = Math.hypot(_localPt.x - btnX, _localPt.y - btnY, _localPt.z);
      if (dist <= maxRadius) {
        this.onDropCard?.(c);
        return c;
      }
    }
    return null;
  }

  /**
   * Direct physical VR hand grab check on a card's left or right green edge rail.
   */
  public tryGrabEdgeNear(
    handPos: THREE.Vector3,
    side: 'left' | 'right',
    maxRadius = 0.21,
  ): LootCardInstance | null {
    let bestCard: LootCardInstance | null = null;
    let bestEdge: 'left' | 'right' = side;
    let bestDist = maxRadius;

    for (const c of this.cards) {
      if (c.throwing || c.heldBy) continue;
      c.group.updateMatrixWorld(true);
      _localPt.copy(handPos);
      c.group.worldToLocal(_localPt);
      if (Math.abs(_localPt.z) > 0.18 || Math.abs(_localPt.y) > c.cardH * 0.48) continue;

      const leftEdgeX = -c.cardW * 0.45;
      const rightEdgeX = c.cardW * 0.45;
      const dLeft = Math.abs(_localPt.x - leftEdgeX);
      const dRight = Math.abs(_localPt.x - rightEdgeX);

      if (dLeft < bestDist) {
        bestDist = dLeft;
        bestCard = c;
        bestEdge = 'left';
      }
      if (dRight < bestDist) {
        bestDist = dRight;
        bestCard = c;
        bestEdge = 'right';
      }
    }

    if (bestCard) {
      bestCard.heldBy = side;
      bestCard.grabbedEdge = bestEdge;
      bestCard.hoverLeftEdge = bestEdge === 'left';
      bestCard.hoverRightEdge = bestEdge === 'right';
      bestCard.dirty = true;
      sfx.playGrab();
      return bestCard;
    }
    return null;
  }

  /**
   * Direct physical VR hand/finger check for touching the center artwork of a usable consumable card.
   */
  public findArtworkTouchCandidate(handPos: THREE.Vector3): LootCardInstance | null {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (!this.isCardConsumable(c)) continue;
      c.group.updateMatrixWorld(true);
      _localPt.copy(handPos);
      c.group.worldToLocal(_localPt);
      if (Math.abs(_localPt.z) > 0.14) continue;
      const u = _localPt.x / c.cardW + 0.5;
      const v = _localPt.y / c.cardH + 0.5;
      if (this.classifyUvZone(c, u, v) === 'artwork') {
        return c;
      }
    }
    return null;
  }

  /**
   * Advances hold-to-activate progress on the center artwork of a consumable/book card
   * (2.0s for Moon Grass, 3.0s for Skill Books). Returns `{ activated: true }` on completion.
   */
  public advanceCardActivation(
    card: LootCardInstance,
    dt: number,
  ): { activated: boolean; progressRatio: number } {
    if (!this.isCardConsumable(card)) {
      return { activated: false, progressRatio: 0 };
    }
    const holdSec = this.getHoldDurationSec(card);
    card.activatingThisFrame = true;
    card.idleRemaining = Math.max(
      card.idleRemaining,
      card.tag === 'book'
        ? BOOK_LIFETIME_SEC
        : card.tag === 'inspect'
          ? INSPECT_LIFETIME_SEC
          : IDLE_LIFETIME_SEC,
    );

    if (card.activateCooldownUntilRelease) {
      return { activated: false, progressRatio: 0 };
    }

    const prevQ = Math.floor((card.activateTimer / holdSec) * 4);
    card.activateTimer = Math.min(holdSec, card.activateTimer + dt);
    const nextQ = Math.floor((card.activateTimer / holdSec) * 4);
    if (nextQ > prevQ && card.activateTimer < holdSec) {
      sfx.playChime(520 + nextQ * 75);
    }

    const ratio = THREE.MathUtils.clamp(card.activateTimer / holdSec, 0, 1);
    const bucket = Math.round(ratio * 50);
    if (bucket !== card.lastRenderedActivateBucket) {
      card.lastRenderedActivateBucket = bucket;
      card.dirty = true;
    }

    if (card.activateTimer >= holdSec) {
      card.activateTimer = 0;
      card.lastRenderedActivateBucket = 0;
      card.activateCooldownUntilRelease = true;
      card.dirty = true;
      this.onConsumeCard?.(card);
      return { activated: true, progressRatio: 1 };
    }

    return { activated: false, progressRatio: ratio };
  }

  /**
   * Handles pointer/ray click down on floating cards:
   * - Clicking bottom crystal closes the card immediately.
   * - Clicking left/right green edge grabs & pulls the card into hand for inspection.
   * - Clicking center artwork on a consumable card starts the 2-second hold activation.
   */
  public handlePointerDown(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    pointer: CardPointerKey,
  ): {
    handled: boolean;
    closed?: boolean;
    dropCard?: LootCardInstance;
    grabbedCard?: LootCardInstance;
    activateCard?: LootCardInstance;
  } {
    const hit = this.raycastCard(rayOrigin, rayDir);
    if (!hit) return { handled: false };

    if (hit.zone === 'close') {
      this.closeCard(hit.card);
      return { handled: true, closed: true };
    }

    if (hit.zone === 'drop' && hit.card.item.count > 0) {
      this.onDropCard?.(hit.card);
      return { handled: true, dropCard: hit.card };
    }

    if (hit.zone === 'leftEdge' || hit.zone === 'rightEdge') {
      if (!hit.card.heldBy) {
        hit.card.heldBy = pointer;
        hit.card.grabbedEdge = hit.zone === 'leftEdge' ? 'left' : 'right';
        hit.card.hoverLeftEdge = hit.card.grabbedEdge === 'left';
        hit.card.hoverRightEdge = hit.card.grabbedEdge === 'right';
        hit.card.dirty = true;
        sfx.playGrab();
        return { handled: true, grabbedCard: hit.card };
      }
      return { handled: true };
    }

    if (hit.zone === 'artwork' && this.isCardConsumable(hit.card)) {
      return { handled: true, activateCard: hit.card };
    }

    // Clicking non-interactive body with VR ray registers UI hit (doesn't shoot/attack behind card)
    return { handled: true };
  }

  public update(
    elapsed: number,
    dt: number,
    headWorldPos: THREE.Vector3,
    handTargets: LootCardHandTargets,
  ) {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      c.age += dt;

      if (!c.activatingThisFrame) {
        c.activateCooldownUntilRelease = false;
        if (c.activateTimer > 0) {
          const holdSec = this.getHoldDurationSec(c);
          c.activateTimer = Math.max(0, c.activateTimer - dt * 3.5);
          const bucket = Math.round((c.activateTimer / holdSec) * 50);
          if (bucket !== c.lastRenderedActivateBucket) {
            c.lastRenderedActivateBucket = bucket;
            c.dirty = true;
          }
        }
      }
      c.activatingThisFrame = false;

      if (c.dirty) {
        this.redrawCard(c);
      }

      if (c.throwing) {
        c.throwTimer -= dt;
        c.group.position.addScaledVector(c.throwVel, dt);
        c.group.rotation.z += dt * 7.5;
        c.group.rotation.y += dt * 4.5;
        const t = THREE.MathUtils.clamp(c.throwTimer / THROW_DISMISS_DURATION, 0, 1);
        c.mat.opacity = t;
        c.group.scale.setScalar(c.currentScale * (0.45 + 0.55 * t));
        if (c.throwTimer <= 0) {
          this.removeCardAt(i);
        }
        continue;
      }

      if (c.heldBy) {
        const target =
          c.heldBy === 'left'
            ? handTargets.left
            : c.heldBy === 'right'
              ? handTargets.right
              : handTargets.mouse;

        c.currentScale = THREE.MathUtils.damp(c.currentScale, HELD_SCALE, 14, dt);
        c.group.scale.setScalar(c.currentScale);

        if (target) {
          if (c.heldBy === 'mouse') {
            // Desktop hold: comfortable reading spot in front of camera
            c.group.position.lerp(target.pos, Math.min(1, dt * 16));
            c.group.lookAt(headWorldPos.x, c.group.position.y, headWorldPos.z);
          } else {
            // VR hold: attach cleanly by grabbed left/right green edge and follow walking smoothly!
            _quatA.copy(target.quat).multiply(_quatTilt);
            const xOff = (c.grabbedEdge === 'right' ? -c.cardW * 0.42 : c.cardW * 0.42) * c.currentScale;
            _vecD.set(xOff, 0.06, -0.04).applyQuaternion(_quatA).add(target.pos);
            c.group.position.lerp(_vecD, Math.min(1, dt * 22));
            c.group.quaternion.slerp(_quatA, Math.min(1, dt * 22));
          }
        }
        continue;
      }

      // Keep hovered/active inspect or book card alive without abrupt disappearance
      if (c.hoverArtwork || c.hoverClose || c.hoverDrop || c.hoverLeftEdge || c.hoverRightEdge) {
        c.idleRemaining = Math.max(
          c.idleRemaining,
          c.tag === 'book'
            ? BOOK_LIFETIME_SEC
            : c.tag === 'inspect'
              ? INSPECT_LIFETIME_SEC
              : c.tag === 'achievement'
                ? ACHIEVEMENT_LIFETIME_SEC
                : IDLE_LIFETIME_SEC,
        );
      }

      // Floating idle state -> counts down and fades smoothly at end
      c.idleRemaining -= dt;
      if (c.idleRemaining <= 0) {
        this.removeCardAt(i);
        continue;
      }

      const fadeAlpha =
        c.idleRemaining < 0.6 ? THREE.MathUtils.clamp(c.idleRemaining / 0.6, 0, 1) : 1.0;
      c.mat.opacity = fadeAlpha;

      c.currentScale = THREE.MathUtils.damp(c.currentScale, 1.0, 11, dt);
      c.group.scale.setScalar(c.currentScale);

      const bob = Math.sin(elapsed * 2.1 + c.phaseOffset) * 0.022;
      _vecD.set(c.basePos.x, c.basePos.y + bob, c.basePos.z);
      c.group.position.lerp(_vecD, Math.min(1, dt * 9));

      // Gently turn upright face toward player so walking around keeps it readable
      _vecA.set(headWorldPos.x, c.group.position.y, headWorldPos.z);
      _quatA.setFromRotationMatrix(_mat4.lookAt(_vecA, c.group.position, _upVec));
      c.group.quaternion.slerp(_quatA, Math.min(1, dt * 6));
    }
  }

  public dispose() {
    this.unsubArt?.();
    this.clearAll();
    this.sharedGeo.dispose();
    this.sharedSquareGeo.dispose();
  }
}
