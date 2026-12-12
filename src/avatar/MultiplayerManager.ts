import * as THREE from 'three';
import { AvatarCustomization, PlayerRigIK } from './PlayerRigIK';
import { LanguageCode } from '../i18n/translations';
import { drawLootCardCanvas, onItemArtworkLoaded } from '../inventory/ItemArtworkRenderer';
import { EquipSlotId, ItemCardMeta, WeaponKind } from '../inventory/PlayerRpgSystem';

export const MAX_ROOM_PLAYERS = 30;

export interface SharedPropPose {
  id: string;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  barbellEnd?: 'neg' | 'pos' | null;
  handX?: number;
  handY?: number;
  handZ?: number;
  heldHands?: 1 | 2;
}

export interface SharedUiPanelPayload {
  id: 'stats' | 'equip' | 'inv' | 'cores';
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  w: number;
  h: number;
  rev: number;
  imgDataUrl?: string;
}

export interface SharedLootCardPayload {
  id: number;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  scale: number;
  opacity: number;
  meta: ItemCardMeta;
  itemVisual: {
    templateId: string;
    weaponKind?: WeaponKind;
    accentColor: string;
    allowedSlots: EquipSlotId[];
  };
}

export interface SharedHomePortalPayload {
  visible: boolean;
  hasAnchor: boolean;
  realm: 'dungeon' | 'city';
  px: number;
  py: number;
  pz: number;
  rotY: number;
}

interface RemoteHomePortalVisual {
  group: THREE.Group;
  vortexMat: THREE.MeshBasicMaterial;
  payload: SharedHomePortalPayload;
}

interface RemoteUiPanelVisual {
  id: string;
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  mat: THREE.MeshBasicMaterial;
  lastRev: number;
  pendingRev: number;
  hasImage: boolean;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
}

interface RemoteLootCardVisual {
  id: number;
  mesh: THREE.Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  mat: THREE.MeshBasicMaterial;
  signature: string;
  lastPayload: SharedLootCardPayload;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  targetScale: number;
  targetOpacity: number;
}

interface RemotePlayerState {
  id: string;
  rig: PlayerRigIK;
  lastSeen: number;
  targetPos: THREE.Vector3;
  targetYaw: number;
  inPrivateHome: boolean;
  customization: AvatarCustomization;
  langCode: LanguageCode;
  hasSoulCrystal: boolean;
  completedQuests: string[];
  declinedQuests: string[];
  activeQuestId: string | null;
  strengthKg: number;
  coopPropId: string | null;
  heldPropPose: SharedPropPose | null;
  remotePanels: Map<string, RemoteUiPanelVisual>;
  remoteCards: Map<number, RemoteLootCardVisual>;
  homePortal: RemoteHomePortalVisual | null;
}

const REMOTE_CARD_W = 0.44;
const REMOTE_CARD_H = 0.785;
const REMOTE_CARD_CW = 512;
const REMOTE_CARD_CH = 910;

export class MultiplayerRoomManager {
  public readonly group = new THREE.Group();
  public readonly localId = `player_${Math.random().toString(36).slice(2, 9)}`;

  private channel: BroadcastChannel | null = null;
  private remotePeers = new Map<string, RemotePlayerState>();
  private lastBroadcast = 0;
  private sharedCardGeo = new THREE.PlaneGeometry(REMOTE_CARD_W, REMOTE_CARD_H);
  private unsubArt: (() => void) | null = null;

  constructor() {
    this.group.name = 'MultiplayerRoom30';
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel('eliar-mmorpg-room-30');
      this.channel.onmessage = (ev) => this.handleMessage(ev.data);
    }
    this.unsubArt = onItemArtworkLoaded(() => {
      for (const peer of this.remotePeers.values()) {
        for (const cardVis of peer.remoteCards.values()) {
          drawLootCardCanvas(
            cardVis.ctx,
            REMOTE_CARD_CW,
            REMOTE_CARD_CH,
            cardVis.lastPayload.meta,
            cardVis.lastPayload.itemVisual,
          );
          cardVis.tex.needsUpdate = true;
        }
      }
    });
  }

  public get activePlayerCount(): number {
    return Math.min(MAX_ROOM_PLAYERS, 1 + this.remotePeers.size);
  }

  public broadcastLocalPose(
    nowMs: number,
    headPos: THREE.Vector3,
    headYaw: number,
    customization: AvatarCustomization,
    strengthKg = 56,
    coopPropId: string | null = null,
    heldPropPose: SharedPropPose | null = null,
    publicPanels: SharedUiPanelPayload[] = [],
    publicLootCards: SharedLootCardPayload[] = [],
    inPrivateHome = false,
    homePortal: SharedHomePortalPayload | null = null,
    langCode: LanguageCode = 'ru',
    hasSoulCrystal = false,
    completedQuests: string[] = [],
    declinedQuests: string[] = [],
    activeQuestId: string | null = null,
  ) {
    if (!this.channel || nowMs - this.lastBroadcast < 60) return;
    this.lastBroadcast = nowMs;
    this.channel.postMessage({
      type: 'pose',
      id: this.localId,
      x: headPos.x,
      y: headPos.y,
      z: headPos.z,
      yaw: headYaw,
      inPrivateHome,
      customization,
      langCode,
      hasSoulCrystal,
      completedQuests,
      declinedQuests,
      activeQuestId,
      strengthKg,
      coopPropId,
      heldPropPose,
      publicPanels,
      publicLootCards,
      homePortal,
    });
  }

  public getPeersSnapshot(): {
    id: string;
    pos: THREE.Vector3;
    langCode: LanguageCode;
    hasSoulCrystal: boolean;
    completedQuests: string[];
    declinedQuests: string[];
    activeQuestId: string | null;
  }[] {
    const now = performance.now();
    const list: {
      id: string;
      pos: THREE.Vector3;
      langCode: LanguageCode;
      hasSoulCrystal: boolean;
      completedQuests: string[];
      declinedQuests: string[];
      activeQuestId: string | null;
    }[] = [];
    for (const peer of this.remotePeers.values()) {
      if (now - peer.lastSeen > 5000 || peer.inPrivateHome) continue;
      list.push({
        id: peer.id,
        pos: peer.targetPos,
        langCode: peer.langCode,
        hasSoulCrystal: peer.hasSoulCrystal,
        completedQuests: peer.completedQuests,
        declinedQuests: peer.declinedQuests,
        activeQuestId: peer.activeQuestId,
      });
    }
    return list;
  }

  public countRemotePortalsInRadius(
    x: number,
    z: number,
    radius: number,
    realm: 'dungeon' | 'city',
  ): number {
    const now = performance.now();
    let count = 0;
    for (const peer of this.remotePeers.values()) {
      if (now - peer.lastSeen > 5000) continue;
      const p = peer.homePortal?.payload;
      if (!p) continue;
      if (!p.visible && !p.hasAnchor) continue;
      if (p.realm !== realm) continue;
      if (Math.hypot(p.px - x, p.pz - z) <= radius) {
        count++;
      }
    }
    return count;
  }

  public isNearLockedRemotePortal(
    x: number,
    z: number,
    maxDist: number,
    realm: 'dungeon' | 'city',
  ): boolean {
    const now = performance.now();
    for (const peer of this.remotePeers.values()) {
      if (now - peer.lastSeen > 5000) continue;
      const p = peer.homePortal?.payload;
      if (!p || !p.visible || p.realm !== realm) continue;
      if (Math.hypot(p.px - x, p.pz - z) < maxDist) {
        return true;
      }
    }
    return false;
  }

  public getCoopStrengthForProp(
    propId: string,
    propPos: THREE.Vector3,
    maxPeerReach = 3.2,
  ): number {
    const now = performance.now();
    let total = 0;
    for (const peer of this.remotePeers.values()) {
      if (now - peer.lastSeen > 1800) continue;
      if (peer.coopPropId !== propId && peer.heldPropPose?.id !== propId) continue;
      const distXZ = Math.hypot(peer.targetPos.x - propPos.x, peer.targetPos.z - propPos.z);
      if (distXZ <= maxPeerReach) {
        const hands =
          peer.heldPropPose?.id === propId && peer.heldPropPose.heldHands === 2 ? 2 : 1;
        total += hands === 2 ? peer.strengthKg : Math.round(peer.strengthKg * 0.5 * 10) / 10;
      }
    }
    return total;
  }

  public getRemoteHeldPropPose(propId: string): SharedPropPose | null {
    const now = performance.now();
    for (const peer of this.remotePeers.values()) {
      if (now - peer.lastSeen > 1500) continue;
      if (peer.heldPropPose && peer.heldPropPose.id === propId) {
        return peer.heldPropPose;
      }
    }
    return null;
  }

  public getCoopBarbellPartner(
    propId: string,
    localEnd?: 'neg' | 'pos' | null,
  ): {
    peerId: string;
    strengthKg: number;
    endSide: 'neg' | 'pos';
    handPos: THREE.Vector3;
  } | null {
    const now = performance.now();
    for (const peer of this.remotePeers.values()) {
      if (now - peer.lastSeen > 1800 || peer.inPrivateHome) continue;
      const hp = peer.heldPropPose;
      if (!hp || hp.id !== propId || !hp.barbellEnd) continue;
      if (localEnd && hp.barbellEnd === localEnd) continue;
      if (hp.handX === undefined || hp.handY === undefined || hp.handZ === undefined) continue;
      return {
        peerId: peer.id,
        strengthKg:
          hp.heldHands === 2 ? peer.strengthKg : Math.round(peer.strengthKg * 0.5 * 10) / 10,
        endSide: hp.barbellEnd,
        handPos: new THREE.Vector3(hp.handX, hp.handY, hp.handZ),
      };
    }
    return null;
  }

  private handleMessage(data: {
    type?: string;
    id?: string;
    x?: number;
    y?: number;
    z?: number;
    yaw?: number;
    inPrivateHome?: boolean;
    customization?: AvatarCustomization;
    langCode?: LanguageCode;
    hasSoulCrystal?: boolean;
    completedQuests?: string[];
    declinedQuests?: string[];
    activeQuestId?: string | null;
    strengthKg?: number;
    coopPropId?: string | null;
    heldPropPose?: SharedPropPose | null;
    publicPanels?: SharedUiPanelPayload[];
    publicLootCards?: SharedLootCardPayload[];
    homePortal?: SharedHomePortalPayload | null;
  }) {
    if (!data || data.type !== 'pose' || !data.id || data.id === this.localId) return;
    const now = performance.now();
    let peer = this.remotePeers.get(data.id);
    if (!peer) {
      if (this.activePlayerCount >= MAX_ROOM_PLAYERS) return;
      const custom = data.customization ?? {
        headRace: 'aurelian',
        torsoSet: 'paladin',
        armsSet: 'paladin',
        legsSet: 'paladin',
      };
      const rig = new PlayerRigIK(custom, false);
      this.group.add(rig.group);
      peer = {
        id: data.id,
        rig,
        lastSeen: now,
        targetPos: new THREE.Vector3(data.x ?? 0, data.y ?? 1.65, data.z ?? 0),
        targetYaw: data.yaw ?? 0,
        inPrivateHome: Boolean(data.inPrivateHome),
        customization: custom,
        langCode: data.langCode ?? 'ru',
        hasSoulCrystal: Boolean(data.hasSoulCrystal),
        completedQuests: Array.isArray(data.completedQuests) ? data.completedQuests : [],
        declinedQuests: Array.isArray(data.declinedQuests) ? data.declinedQuests : [],
        activeQuestId: data.activeQuestId ?? null,
        strengthKg: data.strengthKg ?? 56,
        coopPropId: data.coopPropId ?? null,
        heldPropPose: data.heldPropPose ?? null,
        remotePanels: new Map(),
        remoteCards: new Map(),
        homePortal: null,
      };
      this.remotePeers.set(data.id, peer);
    }
    peer.lastSeen = now;
    peer.targetPos.set(data.x ?? 0, data.y ?? 1.65, data.z ?? 0);
    peer.targetYaw = data.yaw ?? 0;
    peer.inPrivateHome = Boolean(data.inPrivateHome);
    peer.rig.group.visible = !peer.inPrivateHome;
    if (data.langCode) peer.langCode = data.langCode;
    if (typeof data.hasSoulCrystal === 'boolean') peer.hasSoulCrystal = data.hasSoulCrystal;
    if (Array.isArray(data.completedQuests)) peer.completedQuests = data.completedQuests;
    if (Array.isArray(data.declinedQuests)) peer.declinedQuests = data.declinedQuests;
    if (data.activeQuestId !== undefined) peer.activeQuestId = data.activeQuestId;
    peer.strengthKg = data.strengthKg ?? peer.strengthKg;
    peer.coopPropId = data.coopPropId ?? null;
    peer.heldPropPose = data.heldPropPose ?? null;
    if (
      data.customization &&
      (data.customization.headRace !== peer.customization.headRace ||
        data.customization.torsoSet !== peer.customization.torsoSet ||
        data.customization.armsSet !== peer.customization.armsSet ||
        data.customization.legsSet !== peer.customization.legsSet)
    ) {
      peer.customization = { ...data.customization };
      peer.rig.applyCustomization(peer.customization);
    }

    this.syncRemotePanels(peer, data.publicPanels ?? []);
    this.syncRemoteCards(peer, data.publicLootCards ?? []);
    this.syncRemoteHomePortal(peer, data.homePortal ?? null);
  }

  private syncRemoteHomePortal(peer: RemotePlayerState, incoming: SharedHomePortalPayload | null) {
    if (!incoming || (!incoming.visible && !incoming.hasAnchor)) {
      if (peer.homePortal) {
        this.disposeRemoteHomePortal(peer.homePortal);
        peer.homePortal = null;
      }
      return;
    }

    if (!peer.homePortal) {
      const grp = new THREE.Group();
      grp.name = `RemoteHomePortal_${peer.id}`;
      grp.xb = { pointerEvents: 'none' };

      const frameW = 2.1;
      const frameH = 2.5;
      const frameMat = new THREE.MeshStandardMaterial({
        color: 0xf7db86,
        roughness: 0.28,
        metalness: 0.85,
      });
      const vortexMat = new THREE.MeshBasicMaterial({
        color: 0x3ba8ff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

      const pillarGeo = new THREE.BoxGeometry(0.18, frameH, 0.22);
      const lintelGeo = new THREE.BoxGeometry(frameW + 0.36, 0.22, 0.26);
      const leftP = new THREE.Mesh(pillarGeo, frameMat);
      leftP.position.set(-frameW * 0.5, frameH * 0.5, 0);
      const rightP = new THREE.Mesh(pillarGeo, frameMat);
      rightP.position.set(frameW * 0.5, frameH * 0.5, 0);
      const topL = new THREE.Mesh(lintelGeo, frameMat);
      topL.position.set(0, frameH + 0.08, 0);
      const botL = new THREE.Mesh(lintelGeo, frameMat);
      botL.position.set(0, 0.07, 0);
      const vortex = new THREE.Mesh(
        new THREE.PlaneGeometry(frameW - 0.16, frameH - 0.16),
        vortexMat,
      );
      vortex.position.set(0, frameH * 0.5 + 0.04, 0);
      grp.add(leftP, rightP, topL, botL, vortex);

      this.group.add(grp);
      peer.homePortal = {
        group: grp,
        vortexMat,
        payload: { ...incoming },
      };
    }

    peer.homePortal.payload = { ...incoming };
    peer.homePortal.group.position.set(incoming.px, incoming.py, incoming.pz);
    peer.homePortal.group.rotation.y = incoming.rotY;
    peer.homePortal.group.visible = incoming.visible;
  }

  private disposeRemoteHomePortal(vis: RemoteHomePortalVisual) {
    this.group.remove(vis.group);
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    vis.group.traverse((c) => {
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

  private syncRemotePanels(peer: RemotePlayerState, incoming: SharedUiPanelPayload[]) {
    const activeIds = new Set<string>();
    for (const p of incoming) {
      activeIds.add(p.id);
      let vis = peer.remotePanels.get(p.id);
      if (!vis) {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = Math.max(256, Math.round(512 * (p.h / Math.max(0.1, p.w))));
        const ctx = canvas.getContext('2d')!;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.h), mat);
        mesh.name = `RemoteUiPanel_${peer.id}_${p.id}`;
        mesh.position.set(p.px, p.py, p.pz);
        mesh.quaternion.set(p.qx, p.qy, p.qz, p.qw);
        mesh.visible = false;
        mesh.xb = { pointerEvents: 'none' };
        this.group.add(mesh);

        vis = {
          id: p.id,
          mesh,
          canvas,
          ctx,
          tex,
          mat,
          lastRev: -1,
          pendingRev: -1,
          hasImage: false,
          targetPos: new THREE.Vector3(p.px, p.py, p.pz),
          targetQuat: new THREE.Quaternion(p.qx, p.qy, p.qz, p.qw),
        };
        peer.remotePanels.set(p.id, vis);
      }

      vis.targetPos.set(p.px, p.py, p.pz);
      vis.targetQuat.set(p.qx, p.qy, p.qz, p.qw);

      if (p.imgDataUrl && (p.rev !== vis.lastRev || !vis.hasImage) && p.rev !== vis.pendingRev) {
        vis.pendingRev = p.rev;
        const peerId = peer.id;
        const panelId = p.id;
        const rev = p.rev;
        const img = new Image();
        img.onload = () => {
          const curPeer = this.remotePeers.get(peerId);
          const curVis = curPeer?.remotePanels.get(panelId);
          if (!curVis) return;
          curVis.ctx.clearRect(0, 0, curVis.canvas.width, curVis.canvas.height);
          curVis.ctx.drawImage(img, 0, 0, curVis.canvas.width, curVis.canvas.height);
          curVis.tex.needsUpdate = true;
          curVis.lastRev = rev;
          curVis.hasImage = true;
          curVis.mesh.visible = true;
        };
        img.src = p.imgDataUrl;
      }
    }

    for (const [panelId, vis] of peer.remotePanels.entries()) {
      if (!activeIds.has(panelId)) {
        this.disposeRemotePanel(vis);
        peer.remotePanels.delete(panelId);
      }
    }
  }

  private syncRemoteCards(peer: RemotePlayerState, incoming: SharedLootCardPayload[]) {
    const activeIds = new Set<number>();
    for (const c of incoming) {
      activeIds.add(c.id);
      let vis = peer.remoteCards.get(c.id);
      const sig = `${c.itemVisual.templateId}|${c.meta.count}|${c.meta.title}|${c.meta.propertiesText}`;
      if (!vis) {
        const canvas = document.createElement('canvas');
        canvas.width = REMOTE_CARD_CW;
        canvas.height = REMOTE_CARD_CH;
        const ctx = canvas.getContext('2d')!;
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          opacity: c.opacity,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(this.sharedCardGeo, mat);
        mesh.name = `RemoteLootCard_${peer.id}_${c.id}`;
        mesh.position.set(c.px, c.py, c.pz);
        mesh.quaternion.set(c.qx, c.qy, c.qz, c.qw);
        mesh.scale.setScalar(c.scale);
        mesh.xb = { pointerEvents: 'none' };
        this.group.add(mesh);

        vis = {
          id: c.id,
          mesh,
          canvas,
          ctx,
          tex,
          mat,
          signature: '',
          lastPayload: c,
          targetPos: new THREE.Vector3(c.px, c.py, c.pz),
          targetQuat: new THREE.Quaternion(c.qx, c.qy, c.qz, c.qw),
          targetScale: c.scale,
          targetOpacity: c.opacity,
        };
        peer.remoteCards.set(c.id, vis);
      }

      vis.lastPayload = c;
      vis.targetPos.set(c.px, c.py, c.pz);
      vis.targetQuat.set(c.qx, c.qy, c.qz, c.qw);
      vis.targetScale = c.scale;
      vis.targetOpacity = c.opacity;

      if (sig !== vis.signature) {
        vis.signature = sig;
        drawLootCardCanvas(vis.ctx, REMOTE_CARD_CW, REMOTE_CARD_CH, c.meta, c.itemVisual);
        vis.tex.needsUpdate = true;
      }
    }

    for (const [cardId, vis] of peer.remoteCards.entries()) {
      if (!activeIds.has(cardId)) {
        this.disposeRemoteCard(vis);
        peer.remoteCards.delete(cardId);
      }
    }
  }

  private disposeRemotePanel(vis: RemoteUiPanelVisual) {
    this.group.remove(vis.mesh);
    vis.mesh.geometry.dispose();
    vis.mat.dispose();
    vis.tex.dispose();
  }

  private disposeRemoteCard(vis: RemoteLootCardVisual) {
    this.group.remove(vis.mesh);
    vis.mat.dispose();
    vis.tex.dispose();
  }

  private disposePeerExtras(peer: RemotePlayerState) {
    for (const vis of peer.remotePanels.values()) {
      this.disposeRemotePanel(vis);
    }
    peer.remotePanels.clear();
    for (const vis of peer.remoteCards.values()) {
      this.disposeRemoteCard(vis);
    }
    peer.remoteCards.clear();
    if (peer.homePortal) {
      this.disposeRemoteHomePortal(peer.homePortal);
      peer.homePortal = null;
    }
  }

  public update(
    dt: number,
    getFloorY?: (x: number, z: number) => number,
    currentRealm: 'dungeon' | 'city' = 'dungeon',
  ) {
    const now = performance.now();
    const smoothT = Math.min(1, dt * 16);
    // Clean stale remote human tabs
    for (const [id, peer] of this.remotePeers.entries()) {
      if (now - peer.lastSeen > 5000) {
        this.disposePeerExtras(peer);
        this.group.remove(peer.rig.group);
        this.remotePeers.delete(id);
      } else {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), peer.targetYaw);
        const lh = new THREE.Vector3(-0.28, -0.35, -0.3).applyQuaternion(q).add(peer.targetPos);
        const rh = new THREE.Vector3(0.28, -0.35, -0.3).applyQuaternion(q).add(peer.targetPos);
        const fy = getFloorY ? getFloorY(peer.targetPos.x, peer.targetPos.z) : 0;
        peer.rig.updateKinematics(peer.targetPos, q, lh, q, rh, q, 0.5, fy, dt);

        for (const panelVis of peer.remotePanels.values()) {
          panelVis.mesh.position.lerp(panelVis.targetPos, smoothT);
          panelVis.mesh.quaternion.slerp(panelVis.targetQuat, smoothT);
        }
        for (const cardVis of peer.remoteCards.values()) {
          cardVis.mesh.position.lerp(cardVis.targetPos, smoothT);
          cardVis.mesh.quaternion.slerp(cardVis.targetQuat, smoothT);
          const nextS = THREE.MathUtils.lerp(cardVis.mesh.scale.x, cardVis.targetScale, smoothT);
          cardVis.mesh.scale.setScalar(nextS);
          cardVis.mat.opacity = THREE.MathUtils.lerp(cardVis.mat.opacity, cardVis.targetOpacity, smoothT);
        }
        if (peer.homePortal) {
          peer.homePortal.group.visible =
            peer.homePortal.payload.visible && peer.homePortal.payload.realm === currentRealm;
        }
      }
    }
  }

  public dispose() {
    this.unsubArt?.();
    for (const peer of this.remotePeers.values()) {
      this.disposePeerExtras(peer);
    }
    this.remotePeers.clear();
    this.sharedCardGeo.dispose();
    this.channel?.close();
  }
}
