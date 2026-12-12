import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';
import {
  CodexEntry,
  MOB_CODEX_SPECS,
  MobId,
  PlayerRpgSystem,
} from '../inventory/PlayerRpgSystem';

export type CodexPointerKey = 'left' | 'right' | 'mouse';

interface CodexHitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  action:
    | { type: 'close' }
    | { type: 'selectMob'; mobId: MobId }
    | { type: 'closeDetail' };
}

const _raycaster = new THREE.Raycaster();
const _worldPt = new THREE.Vector3();
const _localPt = new THREE.Vector3();
const _headFwd = new THREE.Vector3();
const _headRight = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

const CANVAS_W = 860;
const CANVAS_H = 820;
const PANEL_W_METERS = 0.86;
const PANEL_H_METERS = 0.82;

const DETAIL_W = 540;
const DETAIL_H = 740;
const DETAIL_W_METERS = 0.54;
const DETAIL_H_METERS = 0.74;

export class BestiaryCodexPanel {
  public readonly group = new THREE.Group();
  private rpg: PlayerRpgSystem | null = null;
  private unsubRpg: (() => void) | null = null;
  private onRequestClose: () => void;

  private mesh: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private hits: CodexHitRect[] = [];

  private detailGroup = new THREE.Group();
  private detailMesh: THREE.Mesh;
  private detailCanvas: HTMLCanvasElement;
  private detailCtx: CanvasRenderingContext2D;
  private detailTex: THREE.CanvasTexture;
  private detailHits: CodexHitRect[] = [];
  private selectedMobId: MobId | null = null;

  private hoverBtn: string | null = null;
  private pointerHoverState: Record<
    CodexPointerKey,
    { overPanel: boolean; btn: string | null; hitSeq: number }
  > = {
    left: { overPanel: false, btn: null, hitSeq: 0 },
    right: { overPanel: false, btn: null, hitSeq: 0 },
    mouse: { overPanel: false, btn: null, hitSeq: 0 },
  };
  private hoverSeqCounter = 0;
  private dirty = true;

  private rayDots: Record<'left' | 'right', THREE.Mesh>;
  private rayDotGeo: THREE.CircleGeometry;
  private rayDotMats: Record<'left' | 'right', THREE.MeshBasicMaterial>;

  private pokeCooldownLeft = 0;
  private pokeCooldownRight = 0;

  constructor(onRequestClose: () => void) {
    this.onRequestClose = onRequestClose;
    this.group.name = 'BestiaryCodexPanel';
    this.group.visible = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;

    const mat = new THREE.MeshBasicMaterial({
      map: this.tex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W_METERS, PANEL_H_METERS), mat);
    this.mesh.name = 'BestiaryCodexSurface';
    this.mesh.xb = { pointerEvents: 'none' };
    this.group.add(this.mesh);

    // Docked Left-Side Creature Stat Card (opens to the left of Codex when a mob row is clicked)
    this.detailGroup.name = 'BestiaryCodexDetailPanel';
    this.detailGroup.position.set(-0.76, 0, 0.14);
    this.detailGroup.rotation.y = 0.24;
    this.detailGroup.visible = false;

    this.detailCanvas = document.createElement('canvas');
    this.detailCanvas.width = DETAIL_W;
    this.detailCanvas.height = DETAIL_H;
    this.detailCtx = this.detailCanvas.getContext('2d')!;
    this.detailTex = new THREE.CanvasTexture(this.detailCanvas);
    this.detailTex.colorSpace = THREE.SRGBColorSpace;
    this.detailTex.anisotropy = 4;

    const detailMat = new THREE.MeshBasicMaterial({
      map: this.detailTex,
      transparent: true,
      side: THREE.DoubleSide,
    });
    this.detailMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(DETAIL_W_METERS, DETAIL_H_METERS),
      detailMat,
    );
    this.detailMesh.name = 'BestiaryCodexDetailSurface';
    this.detailMesh.xb = { pointerEvents: 'none' };
    this.detailGroup.add(this.detailMesh);
    this.group.add(this.detailGroup);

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

    this.redraw();
  }

  public setRpgSystem(rpg: PlayerRpgSystem) {
    if (this.unsubRpg) {
      this.unsubRpg();
      this.unsubRpg = null;
    }
    this.rpg = rpg;
    this.unsubRpg = rpg.subscribe(() => {
      this.dirty = true;
    });
    this.dirty = true;
    this.redraw();
  }

  public get visible(): boolean {
    return this.group.visible;
  }

  public markDirty() {
    this.dirty = true;
  }

  /**
   * Opens to the left of CoreMatrixPanel (-103° left of gaze at 1.92m) so both windows sit
   * cleanly side-by-side on the player's left side without overlapping each other or the front HUD.
   */
  public openToLeftOfCore(camera: THREE.Camera) {
    const headPos = camera.getWorldPosition(_worldPt);
    const forward = _headFwd
      .set(0, 0, -1)
      .applyQuaternion(camera.getWorldQuaternion(_camQuat))
      .setY(0);
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();

    const right = _headRight.crossVectors(forward, _up).normalize();

    const angleRad = (103 * Math.PI) / 180;
    const dist = 1.92;
    this.group.position
      .copy(headPos)
      .addScaledVector(forward, Math.cos(angleRad) * dist)
      .addScaledVector(right, -Math.sin(angleRad) * dist);
    this.group.position.y = Math.max(1.12, headPos.y - 0.02);
    this.group.lookAt(headPos.x, this.group.position.y, headPos.z);

    this.group.visible = true;
    this.detailGroup.visible = this.selectedMobId !== null;
    this.clearRayHover('left');
    this.clearRayHover('right');
    this.clearRayHover('mouse');
    this.dirty = true;
    this.redraw();
  }

  public close() {
    this.group.visible = false;
    this.detailGroup.visible = false;
    this.hoverBtn = null;
    this.clearRayHover('left');
    this.clearRayHover('right');
    this.clearRayHover('mouse');
  }

  private raycastHit(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): { rect: CodexHitRect | null; point: THREE.Vector3; isDetail: boolean } | null {
    if (!this.group.visible) return null;
    const targets: THREE.Object3D[] = [this.mesh];
    if (this.detailGroup.visible) targets.push(this.detailMesh);

    _raycaster.set(rayOrigin, rayDir);
    _raycaster.near = 0.05;
    _raycaster.far = 6.0;
    const hits = _raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const first = hits[0];
    const isDetail = first.object === this.detailMesh;
    const cw = isDetail ? DETAIL_W : CANVAS_W;
    const ch = isDetail ? DETAIL_H : CANVAS_H;
    const hitList = isDetail ? this.detailHits : this.hits;

    const uv = first.uv;
    let rect: CodexHitRect | null = null;
    if (uv) {
      const px = uv.x * cw;
      const py = (1 - uv.y) * ch;
      for (let i = hitList.length - 1; i >= 0; i--) {
        const r = hitList[i];
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
          rect = r;
          break;
        }
      }
    }
    return { rect, point: first.point, isDetail };
  }

  public isRayHoveringPanel(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    return this.raycastHit(rayOrigin, rayDir) !== null;
  }

  public clearRayHover(pointerKey: CodexPointerKey) {
    const st = this.pointerHoverState[pointerKey];
    if (pointerKey === 'left' || pointerKey === 'right') {
      this.rayDots[pointerKey].visible = false;
    }
    if (st.overPanel || st.btn) {
      st.overPanel = false;
      st.btn = null;
      this.recomputeCombinedHover();
    }
  }

  private recomputeCombinedHover() {
    let bestBtn: string | null = null;
    let bestSeq = -1;
    for (const key of ['left', 'right', 'mouse'] as const) {
      const st = this.pointerHoverState[key];
      if (!st.overPanel) continue;
      if (st.btn && st.hitSeq > bestSeq) {
        bestBtn = st.btn;
        bestSeq = st.hitSeq;
      }
    }
    if (bestBtn !== this.hoverBtn) {
      this.hoverBtn = bestBtn;
      this.dirty = true;
    }
  }

  public updateRayHover(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    pointerKey: CodexPointerKey = 'mouse',
  ): boolean {
    if (!this.group.visible) return false;
    const hit = this.raycastHit(rayOrigin, rayDir);

    let newBtn: string | null = null;
    if (hit?.rect) {
      const act = hit.rect.action;
      if (act.type === 'close') newBtn = 'close';
      else if (act.type === 'closeDetail') newBtn = 'closeDetail';
      else newBtn = `mob:${act.mobId}`;
    }

    const st = this.pointerHoverState[pointerKey];
    const changed = newBtn !== st.btn;
    st.overPanel = hit !== null;
    st.btn = newBtn;
    if (newBtn && (changed || st.hitSeq === 0)) {
      st.hitSeq = ++this.hoverSeqCounter;
    } else if (!newBtn) {
      st.hitSeq = 0;
    }
    this.recomputeCombinedHover();

    if (pointerKey === 'left' || pointerKey === 'right') {
      const dot = this.rayDots[pointerKey];
      if (hit) {
        dot.position.copy(hit.point).addScaledVector(rayDir, -0.015);
        this.group.worldToLocal(dot.position);
        dot.quaternion.copy(hit.isDetail ? this.detailGroup.quaternion : this.mesh.quaternion);
        dot.visible = true;
      } else {
        dot.visible = false;
      }
    }
    return hit !== null;
  }

  public handlePointerDown(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    if (!this.group.visible) return false;
    const hit = this.raycastHit(rayOrigin, rayDir);
    if (!hit) return false;
    if (hit.rect) {
      this.triggerAction(hit.rect.action);
    }
    return true;
  }

  private triggerAction(act: CodexHitRect['action']) {
    if (act.type === 'close') {
      sfx.playConsoleClick(false);
      this.onRequestClose();
    } else if (act.type === 'closeDetail') {
      sfx.playConsoleClick(false);
      this.selectedMobId = null;
      this.detailGroup.visible = false;
      this.dirty = true;
      this.redraw();
    } else if (act.type === 'selectMob') {
      sfx.playConsoleClick(true);
      this.selectedMobId = this.selectedMobId === act.mobId ? null : act.mobId;
      this.detailGroup.visible = this.selectedMobId !== null;
      this.dirty = true;
      this.redraw();
    }
  }

  public update(dt: number, vrHands?: { left?: THREE.Vector3; right?: THREE.Vector3 }) {
    if (!this.group.visible) return;
    if (this.pokeCooldownLeft > 0) this.pokeCooldownLeft = Math.max(0, this.pokeCooldownLeft - dt);
    if (this.pokeCooldownRight > 0) this.pokeCooldownRight = Math.max(0, this.pokeCooldownRight - dt);

    if (vrHands) {
      const checkMeshPoke = (
        pos: THREE.Vector3 | undefined,
        side: 'left' | 'right',
        mesh: THREE.Mesh,
        wMeters: number,
        hMeters: number,
        cw: number,
        ch: number,
        hitList: CodexHitRect[],
      ): boolean => {
        if (!pos || pos.y < -100) return false;
        const cd = side === 'left' ? this.pokeCooldownLeft : this.pokeCooldownRight;
        if (cd > 0) return false;

        _localPt.copy(pos);
        mesh.worldToLocal(_localPt);
        if (Math.abs(_localPt.z) > 0.065) return false;
        const halfW = wMeters * 0.5;
        const halfH = hMeters * 0.5;
        if (Math.abs(_localPt.x) > halfW || Math.abs(_localPt.y) > halfH) return false;

        const px = ((_localPt.x + halfW) / wMeters) * cw;
        const py = ((halfH - _localPt.y) / hMeters) * ch;

        for (let i = hitList.length - 1; i >= 0; i--) {
          const r = hitList[i];
          if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
            if (side === 'left') this.pokeCooldownLeft = 0.35;
            else this.pokeCooldownRight = 0.35;
            this.triggerAction(r.action);
            return true;
          }
        }
        return false;
      };

      const checkSide = (pos: THREE.Vector3 | undefined, side: 'left' | 'right') => {
        if (
          this.detailGroup.visible &&
          checkMeshPoke(
            pos,
            side,
            this.detailMesh,
            DETAIL_W_METERS,
            DETAIL_H_METERS,
            DETAIL_W,
            DETAIL_H,
            this.detailHits,
          )
        ) {
          return;
        }
        checkMeshPoke(
          pos,
          side,
          this.mesh,
          PANEL_W_METERS,
          PANEL_H_METERS,
          CANVAS_W,
          CANVAS_H,
          this.hits,
        );
      };

      checkSide(vrHands.left, 'left');
      checkSide(vrHands.right, 'right');
    }

    if (this.dirty) {
      this.redraw();
    }
  }

  private redraw() {
    this.dirty = false;
    this.hits = [];

    const ctx = this.ctx;
    const w = CANVAS_W;
    const h = CANVAS_H;
    const cText = i18n.lang.codex;

    ctx.clearRect(0, 0, w, h);

    // Outer arcane dark-teal/emerald panel matching CoreMatrixPanel
    this.roundRect(ctx, 10, 10, w - 20, h - 20, 26);
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, 'rgba(6, 22, 26, 0.95)');
    bgGrad.addColorStop(0.55, 'rgba(8, 28, 30, 0.95)');
    bgGrad.addColorStop(1, 'rgba(4, 14, 22, 0.96)');
    ctx.fillStyle = bgGrad;
    ctx.fill();

    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
    ctx.stroke();

    this.roundRect(ctx, 22, 22, w - 44, h - 44, 18);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.3)';
    ctx.stroke();

    // Header Tome Icon + Title
    this.drawCodexBookIcon(ctx, 64, 74, 24);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cText.panelTitle, 102, 74, w - 280);

    // Close button
    const closeX = w - 156;
    const closeY = 44;
    const closeW = 116;
    const closeH = 54;
    const closeHover = this.hoverBtn === 'close';
    this.roundRect(ctx, closeX, closeY, closeW, closeH, 12);
    ctx.fillStyle = closeHover ? 'rgba(239, 68, 68, 0.35)' : 'rgba(15, 36, 40, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = closeHover ? '#fca5a5' : 'rgba(148, 163, 184, 0.55)';
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`✕ ${i18n.lang.cores.closeBtn}`, closeX + closeW * 0.5, closeY + closeH * 0.52);
    this.hits.push({ x: closeX, y: closeY, w: closeW, h: closeH, action: { type: 'close' } });

    // Divider
    ctx.beginPath();
    ctx.moveTo(40, 122);
    ctx.lineTo(w - 40, 122);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const entries = this.rpg ? this.rpg.getDiscoveredCodexEntries() : [];
    if (entries.length === 0) {
      this.selectedMobId = null;
      this.detailGroup.visible = false;

      // Empty Codex hint (zero mobs discovered until player actually interacts!)
      this.roundRect(ctx, 56, 170, w - 112, h - 240, 20);
      ctx.fillStyle = 'rgba(10, 26, 32, 0.72)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.25)';
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 28px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = cText.emptyHint.split('\n');
      const startY = h * 0.52 - ((lines.length - 1) * 42) * 0.5;
      lines.forEach((ln, idx) => {
        ctx.fillText(ln, w * 0.5, startY + idx * 42, w - 160);
      });
    } else {
      let curY = 148;
      for (const entry of entries) {
        const cardX = 44;
        const cardW = w - 88;
        const cardH = 264;
        const studied = entry.killCount >= entry.studyTarget;
        const isSelected = this.selectedMobId === entry.mobId;
        const isHovered = this.hoverBtn === `mob:${entry.mobId}`;

        this.roundRect(ctx, cardX, curY, cardW, cardH, 18);
        const cardGrad = ctx.createLinearGradient(cardX, curY, cardX, curY + cardH);
        cardGrad.addColorStop(
          0,
          isSelected
            ? 'rgba(16, 85, 74, 0.78)'
            : studied
              ? 'rgba(20, 83, 45, 0.55)'
              : 'rgba(12, 34, 42, 0.88)',
        );
        cardGrad.addColorStop(1, 'rgba(6, 20, 26, 0.92)');
        ctx.fillStyle = cardGrad;
        ctx.fill();
        ctx.lineWidth = isSelected ? 4.2 : isHovered ? 3.5 : studied ? 3.2 : 2.2;
        ctx.strokeStyle = isSelected
          ? '#67e8f9'
          : isHovered
            ? '#a7f3d0'
            : studied
              ? '#fbbf24'
              : 'rgba(52, 211, 153, 0.55)';
        ctx.stroke();

        // Left square creature portrait
        const artX = cardX + 24;
        const artY = curY + 24;
        const artSize = 152;
        this.roundRect(ctx, artX, artY, artSize, artSize, 16);
        ctx.fillStyle = 'rgba(4, 18, 22, 0.9)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isSelected ? '#67e8f9' : studied ? '#fbbf24' : '#34d399';
        ctx.stroke();
        this.drawSlimePortrait(ctx, artX + artSize * 0.5, artY + artSize * 0.56, 48);

        // Title + Studied badge
        const txtX = artX + artSize + 26;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#ecfdf5';
        ctx.font = 'bold 30px system-ui, sans-serif';
        ctx.fillText(cText.slimeName, txtX, curY + 24, cardW - 220);

        if (studied) {
          const bW = 176;
          const bH = 34;
          const bX = cardX + cardW - bW - 20;
          const bY = curY + 22;
          this.roundRect(ctx, bX, bY, bW, bH, 10);
          ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#fbbf24';
          ctx.stroke();
          ctx.fillStyle = '#fde047';
          ctx.font = 'bold 18px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(cText.fullyStudiedBadge, bX + bW * 0.5, bY + bH * 0.52, bW - 14);
        }

        // Description
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#94a3b8';
        ctx.font = '20px system-ui, sans-serif';
        ctx.fillText(cText.slimeDesc, txtX, curY + 66, cardW - artSize - 72);

        // Interaction badges (Hit / Attacked / Healed)
        let badgeX = txtX;
        const badgeY = curY + 102;
        const badges: { active: boolean; label: string; color: string }[] = [
          { active: entry.hitCount > 0, label: `${cText.badgeHit}: ${entry.hitCount}`, color: '#38bdf8' },
          { active: entry.attackedByCount > 0, label: `${cText.badgeAttacked}: ${entry.attackedByCount}`, color: '#f87171' },
          { active: entry.healedCount > 0, label: `${cText.badgeHealed}: ${entry.healedCount}`, color: '#4ade80' },
        ];
        for (const b of badges) {
          if (!b.active) continue;
          ctx.font = 'bold 17px system-ui, sans-serif';
          const tw = Math.min(180, ctx.measureText(b.label).width + 22);
          this.roundRect(ctx, badgeX, badgeY, tw, 32, 8);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = b.color;
          ctx.stroke();
          ctx.fillStyle = b.color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.label, badgeX + tw * 0.5, badgeY + 17, tw - 10);
          badgeX += tw + 10;
        }

        // Subtle click-to-open-params hint
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = isSelected || isHovered ? '#67e8f9' : '#6ee7b7';
        ctx.font = '600 17px system-ui, sans-serif';
        ctx.fillText(`◀ ${cText.clickDetailsHint}`, txtX, curY + 150, cardW - artSize - 60);

        // Progress bar (0 / 30 -> 30 / 30 = 100% studied)
        const barX = cardX + 24;
        const barY = curY + 196;
        const barW = cardW - 48;
        const barH = 42;
        const pct = Math.min(1, entry.killCount / Math.max(1, entry.studyTarget));

        this.roundRect(ctx, barX, barY, barW, barH, 12);
        ctx.fillStyle = 'rgba(2, 10, 16, 0.9)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = studied ? '#fbbf24' : 'rgba(52, 211, 153, 0.45)';
        ctx.stroke();

        if (pct > 0) {
          const fillW = Math.max(20, (barW - 8) * pct);
          this.roundRect(ctx, barX + 4, barY + 4, fillW, barH - 8, 9);
          const barG = ctx.createLinearGradient(barX, barY, barX + barW, barY);
          if (studied) {
            barG.addColorStop(0, '#f59e0b');
            barG.addColorStop(1, '#fde047');
          } else {
            barG.addColorStop(0, '#059669');
            barG.addColorStop(1, '#4ade80');
          }
          ctx.fillStyle = barG;
          ctx.fill();
        }

        const progLabel = `${cText.killsProgress
          .replace('{kills}', String(entry.killCount))
          .replace('{max}', String(entry.studyTarget))} (${Math.round(pct * 100)}%)`;
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 21px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(progLabel, barX + barW * 0.5, barY + barH * 0.52);

        this.hits.push({
          x: cardX,
          y: curY,
          w: cardW,
          h: cardH,
          action: { type: 'selectMob', mobId: entry.mobId },
        });

        curY += cardH + 20;
      }
    }

    this.tex.needsUpdate = true;

    if (this.selectedMobId) {
      this.redrawDetailCard(this.selectedMobId);
    }
  }

  private redrawDetailCard(mobId: MobId) {
    this.detailHits = [];
    const ctx = this.detailCtx;
    const w = DETAIL_W;
    const h = DETAIL_H;
    const cText = i18n.lang.codex;
    const spec = MOB_CODEX_SPECS[mobId];
    const entry = this.rpg?.mobCodex[mobId];

    ctx.clearRect(0, 0, w, h);

    // Background matching Codex with crisp cyan/emerald trim
    this.roundRect(ctx, 10, 10, w - 20, h - 20, 24);
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, 'rgba(6, 24, 30, 0.96)');
    bg.addColorStop(0.55, 'rgba(9, 32, 36, 0.96)');
    bg.addColorStop(1, 'rgba(4, 15, 22, 0.97)');
    ctx.fillStyle = bg;
    ctx.fill();

    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#67e8f9';
    ctx.stroke();

    this.roundRect(ctx, 20, 20, w - 40, h - 40, 18);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.35)';
    ctx.stroke();

    // Title
    ctx.fillStyle = '#a5f3fc';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cText.statCardTitle, 36, 56, w - 120);

    // Close Detail [X]
    const cx = w - 82;
    const cy = 32;
    const cw = 48;
    const ch = 48;
    const hoverClose = this.hoverBtn === 'closeDetail';
    this.roundRect(ctx, cx, cy, cw, ch, 12);
    ctx.fillStyle = hoverClose ? 'rgba(239, 68, 68, 0.45)' : 'rgba(15, 36, 44, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = hoverClose ? '#fca5a5' : 'rgba(148, 163, 184, 0.55)';
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✕', cx + cw * 0.5, cy + ch * 0.52);
    this.detailHits.push({ x: cx, y: cy, w: cw, h: ch, action: { type: 'closeDetail' } });

    // Portrait frame + Creature Name & Variant
    const artX = 36;
    const artY = 96;
    const artSize = 148;
    this.roundRect(ctx, artX, artY, artSize, artSize, 18);
    ctx.fillStyle = 'rgba(3, 16, 20, 0.92)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#4ade80';
    ctx.stroke();
    this.drawSlimePortrait(ctx, artX + artSize * 0.5, artY + artSize * 0.58, 52);

    const infoX = artX + artSize + 20;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.fillText(cText.slimeName, infoX, artY + 6, w - infoX - 32);

    // Variant badge
    this.roundRect(ctx, infoX, artY + 48, w - infoX - 36, 36, 10);
    ctx.fillStyle = 'rgba(20, 83, 45, 0.45)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#4ade80';
    ctx.stroke();
    ctx.fillStyle = '#bbf7d0';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `${cText.variantLabel}: ${cText.variantGreen}`,
      infoX + 12,
      artY + 66,
      w - infoX - 56,
    );

    // Level pill
    this.roundRect(ctx, infoX, artY + 96, 150, 38, 10);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(`${cText.levelStatLabel}: ${spec.level}`, infoX + 14, artY + 115, 128);

    // Parameter Stat Rows
    const attackTypeText = cText.physicalAttack;
    const rows: { label: string; value: string; accent: string }[] = [
      { label: cText.attackTypeLabel, value: attackTypeText, accent: '#38bdf8' },
      {
        label: cText.damageStatLabel,
        value: `${spec.damageMin}–${spec.damageMax}`,
        accent: '#f87171',
      },
      {
        label: cText.attackIntervalLabel,
        value: `${spec.attackIntervalSec.toFixed(1)} ${i18n.lang.loot.secUnit}`,
        accent: '#fbbf24',
      },
      { label: cText.hpStatLabel, value: `${spec.maxHp}`, accent: '#4ade80' },
      {
        label: cText.massStatLabel,
        value: `${spec.massKg} ${i18n.lang.rpg.kgUnit}`,
        accent: '#cbd5e1',
      },
    ];

    let ry = 272;
    const rowH = 66;
    const rowGap = 12;
    for (const r of rows) {
      this.roundRect(ctx, 34, ry, w - 68, rowH, 14);
      ctx.fillStyle = 'rgba(10, 26, 34, 0.86)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = `${r.accent}88`;
      ctx.stroke();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 20px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(r.label, 52, ry + rowH * 0.52, (w - 110) * 0.56);

      ctx.fillStyle = r.accent;
      ctx.font = 'bold 23px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(r.value, w - 52, ry + rowH * 0.52, (w - 110) * 0.44);

      ry += rowH + rowGap;
    }

    // Bottom Study Progress Footer
    if (entry) {
      const fy = h - 78;
      this.roundRect(ctx, 34, fy, w - 68, 44, 12);
      ctx.fillStyle = 'rgba(4, 18, 22, 0.9)';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = entry.killCount >= entry.studyTarget ? '#fbbf24' : '#34d399';
      ctx.stroke();

      ctx.fillStyle = '#ecfdf5';
      ctx.font = 'bold 19px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        cText.killsProgress
          .replace('{kills}', String(entry.killCount))
          .replace('{max}', String(entry.studyTarget)),
        w * 0.5,
        fy + 22,
        w - 92,
      );
    }

    this.detailTex.needsUpdate = true;
  }

  private drawCodexBookIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#065f46';
    ctx.strokeStyle = '#6ee7b7';
    ctx.lineWidth = 2.4;
    this.roundRect(ctx, -r * 0.78, -r * 0.92, r * 1.56, r * 1.84, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d1fae5';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSlimePortrait(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
    ctx.save();
    ctx.translate(cx, cy);
    const g = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.08, 0, 0, r * 1.05);
    g.addColorStop(0, '#d9f99d');
    g.addColorStop(0.45, '#4ade80');
    g.addColorStop(0.85, '#15803d');
    g.addColorStop(1, '#052e16');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-r, r * 0.45);
    ctx.quadraticCurveTo(-r * 1.05, -r * 0.9, 0, -r * 0.92);
    ctx.quadraticCurveTo(r * 1.05, -r * 0.9, r, r * 0.45);
    ctx.quadraticCurveTo(0, r * 0.65, -r, r * 0.45);
    ctx.closePath();
    ctx.fill();

    // Inner nucleus
    ctx.fillStyle = '#064e3b';
    ctx.beginPath();
    ctx.arc(0, -r * 0.06, r * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // Specular highlight
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.42, r * 0.16, r * 0.09, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  public dispose() {
    if (this.unsubRpg) {
      this.unsubRpg();
      this.unsubRpg = null;
    }
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
    this.detailMesh.geometry.dispose();
    (this.detailMesh.material as THREE.Material).dispose();
    this.detailTex.dispose();
    this.rayDotGeo.dispose();
    this.rayDotMats.left.dispose();
    this.rayDotMats.right.dispose();
  }
}
