import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';

export type CorePanelPointerKey = 'left' | 'right' | 'mouse';

interface CoreHitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  action:
    | { type: 'close' }
    | { type: 'coreSlot'; index: number }
    | { type: 'toggleVisibility' };
}

const _raycaster = new THREE.Raycaster();
const _worldPt = new THREE.Vector3();
const _localPt = new THREE.Vector3();
const _headFwd = new THREE.Vector3();
const _headRight = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

const CANVAS_W = 1040;
const CANVAS_H = 820;
const PANEL_W_METERS = 1.04;
const PANEL_H_METERS = 0.82;

export class CoreMatrixPanel {
  public readonly group = new THREE.Group();
  private onRequestClose: () => void;
  public isPublic = false;
  public revision = 0;
  public onVisibilityChanged?: (isPublic: boolean) => void;

  private mesh: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private hits: CoreHitRect[] = [];

  private selectedCoreIdx = 0; // Core 1 (index 0) is active; Cores 2..5 (indices 1..4) are locked
  private hoverBtn: string | null = null;
  private pointerHoverState: Record<
    CorePanelPointerKey,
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
    this.group.name = 'CoreMatrixPanel';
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
    this.mesh.name = 'CoreMatrixPanelSurface';
    this.mesh.xb = { pointerEvents: 'none' };
    this.group.add(this.mesh);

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

  public get visible(): boolean {
    return this.group.visible;
  }

  public getPublicPanelDescriptor(): {
    id: 'cores';
    mesh: THREE.Mesh;
    canvas: HTMLCanvasElement;
    widthMeters: number;
    heightMeters: number;
    rev: number;
  } | null {
    if (!this.group.visible || !this.isPublic) return null;
    return {
      id: 'cores',
      mesh: this.mesh,
      canvas: this.canvas,
      widthMeters: PANEL_W_METERS,
      heightMeters: PANEL_H_METERS,
      rev: this.revision,
    };
  }

  public markDirty() {
    this.dirty = true;
  }

  /**
   * Opens floating clearly to the LEFT side of the player (~66° left of gaze at 1.88m)
   * so it stays to the left of the player and never overlaps the front-facing 3-panel HUD.
   */
  public openToLeftOf(camera: THREE.Camera) {
    const headPos = camera.getWorldPosition(_worldPt);
    const forward = _headFwd
      .set(0, 0, -1)
      .applyQuaternion(camera.getWorldQuaternion(_camQuat))
      .setY(0);
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();

    const right = _headRight.crossVectors(forward, _up).normalize();

    // Place -66° to the left of forward at 1.88m radius so front 3-panel & left core panel stay cleanly apart
    const angleRad = (66 * Math.PI) / 180;
    const dist = 1.88;
    this.group.position
      .copy(headPos)
      .addScaledVector(forward, Math.cos(angleRad) * dist)
      .addScaledVector(right, -Math.sin(angleRad) * dist);
    this.group.position.y = Math.max(1.12, headPos.y - 0.02);
    this.group.lookAt(headPos.x, this.group.position.y, headPos.z);

    this.group.visible = true;
    this.clearRayHover('left');
    this.clearRayHover('right');
    this.clearRayHover('mouse');
    this.dirty = true;
    this.redraw();
    sfx.playChime(783.99);
  }

  public close() {
    this.group.visible = false;
    this.hoverBtn = null;
    this.clearRayHover('left');
    this.clearRayHover('right');
    this.clearRayHover('mouse');
  }

  private raycastHit(
    rayOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
  ): { rect: CoreHitRect | null; point: THREE.Vector3 } | null {
    if (!this.group.visible) return null;
    _raycaster.set(rayOrigin, rayDir);
    _raycaster.near = 0.05;
    _raycaster.far = 6.0;
    const hits = _raycaster.intersectObject(this.mesh, false);
    if (hits.length === 0) return null;

    const first = hits[0];
    const uv = first.uv;
    let rect: CoreHitRect | null = null;
    if (uv) {
      const px = uv.x * CANVAS_W;
      const py = (1 - uv.y) * CANVAS_H;
      for (let i = this.hits.length - 1; i >= 0; i--) {
        const r = this.hits[i];
        if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
          rect = r;
          break;
        }
      }
    }
    return { rect, point: first.point };
  }

  public isRayHoveringPanel(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    return this.raycastHit(rayOrigin, rayDir) !== null;
  }

  public clearRayHover(pointerKey: CorePanelPointerKey) {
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
    pointerKey: CorePanelPointerKey = 'mouse',
  ): boolean {
    if (!this.group.visible) return false;
    const hit = this.raycastHit(rayOrigin, rayDir);

    let newBtn: string | null = null;
    if (hit?.rect) {
      const act = hit.rect.action;
      if (act.type === 'close') newBtn = 'close';
      else if (act.type === 'coreSlot') newBtn = `core:${act.index}`;
      else if (act.type === 'toggleVisibility') newBtn = 'vis';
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
        dot.quaternion.copy(this.mesh.quaternion);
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

  private triggerAction(act: CoreHitRect['action']) {
    if (act.type === 'close') {
      sfx.playConsoleClick(false);
      this.onRequestClose();
      return;
    }
    if (act.type === 'toggleVisibility') {
      this.isPublic = !this.isPublic;
      sfx.playChime(this.isPublic ? 698.46 : 415.3);
      this.dirty = true;
      this.onVisibilityChanged?.(this.isPublic);
      return;
    }
    if (act.type === 'coreSlot') {
      this.selectedCoreIdx = act.index;
      if (act.index === 0) {
        sfx.playConsoleClick(true);
      } else {
        sfx.playConsoleLocked();
      }
      this.dirty = true;
    }
  }

  public update(dt: number, vrHands?: { left?: THREE.Vector3; right?: THREE.Vector3 }) {
    if (!this.group.visible) return;
    if (this.pokeCooldownLeft > 0) this.pokeCooldownLeft = Math.max(0, this.pokeCooldownLeft - dt);
    if (this.pokeCooldownRight > 0) this.pokeCooldownRight = Math.max(0, this.pokeCooldownRight - dt);

    // Direct VR hand/finger poke onto panel controls
    if (vrHands) {
      const checkHandPoke = (pos: THREE.Vector3 | undefined, side: 'left' | 'right') => {
        if (!pos || pos.y < -100) return;
        const cd = side === 'left' ? this.pokeCooldownLeft : this.pokeCooldownRight;
        if (cd > 0) return;

        _localPt.copy(pos);
        this.mesh.worldToLocal(_localPt);
        if (Math.abs(_localPt.z) > 0.065) return;
        const halfW = PANEL_W_METERS * 0.5;
        const halfH = PANEL_H_METERS * 0.5;
        if (Math.abs(_localPt.x) > halfW || Math.abs(_localPt.y) > halfH) return;

        const px = ((_localPt.x + halfW) / PANEL_W_METERS) * CANVAS_W;
        const py = ((halfH - _localPt.y) / PANEL_H_METERS) * CANVAS_H;

        for (let i = this.hits.length - 1; i >= 0; i--) {
          const r = this.hits[i];
          if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
            if (side === 'left') this.pokeCooldownLeft = 0.35;
            else this.pokeCooldownRight = 0.35;
            this.triggerAction(r.action);
            return;
          }
        }
      };

      checkHandPoke(vrHands.left, 'left');
      checkHandPoke(vrHands.right, 'right');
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
    const cText = i18n.lang.cores;

    ctx.clearRect(0, 0, w, h);

    // Outer arcane dark-emerald glass frame
    this.roundRect(ctx, 10, 10, w - 20, h - 20, 26);
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, 'rgba(6, 20, 24, 0.95)');
    bgGrad.addColorStop(0.55, 'rgba(7, 26, 28, 0.95)');
    bgGrad.addColorStop(1, 'rgba(4, 15, 20, 0.96)');
    ctx.fillStyle = bgGrad;
    ctx.fill();

    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
    ctx.stroke();

    // Inner hairline trim
    this.roundRect(ctx, 22, 22, w - 44, h - 44, 18);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.3)';
    ctx.stroke();

    // Header
    this.drawDiamondIcon(ctx, 72, 74, 24, true);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 40px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cText.panelTitle, 114, 74, w - 530);

    // Close button
    const closeX = w - 168;
    const closeY = 44;
    const closeW = 128;
    const closeH = 56;
    const closeHover = this.hoverBtn === 'close';
    this.roundRect(ctx, closeX, closeY, closeW, closeH, 12);
    ctx.fillStyle = closeHover ? 'rgba(239, 68, 68, 0.35)' : 'rgba(15, 36, 40, 0.9)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = closeHover ? '#fca5a5' : 'rgba(148, 163, 184, 0.55)';
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`✕ ${cText.closeBtn}`, closeX + closeW * 0.5, closeY + closeH * 0.52);
    this.hits.push({ x: closeX, y: closeY, w: closeW, h: closeH, action: { type: 'close' } });

    // Top-right Red / Green Online Visibility Toggle
    const visW = 204;
    const visH = 56;
    const visX = closeX - visW - 18;
    const visY = 44;
    const visHover = this.hoverBtn === 'vis';
    ctx.save();
    const visGrad = ctx.createLinearGradient(visX, visY, visX + visW, visY);
    if (this.isPublic) {
      visGrad.addColorStop(0, visHover ? 'rgba(16, 185, 129, 0.92)' : 'rgba(6, 95, 70, 0.88)');
      visGrad.addColorStop(1, visHover ? 'rgba(52, 211, 153, 0.96)' : 'rgba(16, 185, 129, 0.86)');
    } else {
      visGrad.addColorStop(0, visHover ? 'rgba(239, 68, 68, 0.92)' : 'rgba(127, 29, 29, 0.88)');
      visGrad.addColorStop(1, visHover ? 'rgba(248, 113, 113, 0.95)' : 'rgba(220, 38, 38, 0.84)');
    }
    ctx.shadowColor = this.isPublic ? 'rgba(52, 211, 153, 0.55)' : 'rgba(248, 113, 113, 0.5)';
    ctx.shadowBlur = visHover ? 16 : 8;
    this.roundRect(ctx, visX, visY, visW, visH, visH * 0.5);
    ctx.fillStyle = visGrad;
    ctx.fill();
    ctx.lineWidth = visHover ? 3 : 2.2;
    ctx.strokeStyle = this.isPublic
      ? visHover
        ? '#bbf7d0'
        : '#4ade80'
      : visHover
        ? '#fecaca'
        : '#f87171';
    ctx.stroke();
    ctx.restore();

    const knobR = visH * 0.31;
    const knobX = this.isPublic ? visX + visW - knobR - 9 : visX + knobR + 9;
    const knobY = visY + visH * 0.5;
    ctx.fillStyle = this.isPublic ? '#dcfce7' : '#fee2e2';
    ctx.beginPath();
    ctx.arc(knobX, knobY, knobR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = this.isPublic ? '#16a34a' : '#dc2626';
    ctx.lineWidth = 2;
    ctx.stroke();

    const rText = i18n.lang.rpg;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const visTextX = this.isPublic
      ? visX + (visW - knobR * 2 - 12) * 0.5
      : visX + knobR * 2 + 12 + (visW - knobR * 2 - 12) * 0.5;
    ctx.fillText(
      this.isPublic ? rText.visibilityPublic : rText.visibilityPrivate,
      visTextX,
      visY + visH * 0.52,
      visW - knobR * 2 - 26,
    );
    this.hits.push({ x: visX, y: visY, w: visW, h: visH, action: { type: 'toggleVisibility' } });

    // Divider line
    ctx.beginPath();
    ctx.moveTo(40, 124);
    ctx.lineTo(w - 40, 124);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // TOP ROW: 5 Core Slot Windows (Ядро 1 .. Ядро 5)
    // Core 1 (index 0) is ACTIVE; Cores 2..5 (indices 1..4) are LOCKED.
    const padX = 44;
    const gap = 18;
    const totalRowW = w - padX * 2;
    const cardW = (totalRowW - gap * 4) / 5;
    const cardH = 278;
    const rowY = 152;

    for (let i = 0; i < 5; i++) {
      const cx = padX + i * (cardW + gap);
      const isActive = i === 0;
      const isSelected = this.selectedCoreIdx === i;
      const isHovered = this.hoverBtn === `core:${i}`;

      this.roundRect(ctx, cx, rowY, cardW, cardH, 16);
      if (isActive) {
        const cardGrad = ctx.createLinearGradient(cx, rowY, cx, rowY + cardH);
        cardGrad.addColorStop(0, isSelected ? 'rgba(16, 185, 129, 0.34)' : 'rgba(16, 185, 129, 0.22)');
        cardGrad.addColorStop(1, 'rgba(6, 78, 59, 0.42)');
        ctx.fillStyle = cardGrad;
      } else {
        ctx.fillStyle = isSelected
          ? 'rgba(30, 41, 59, 0.88)'
          : 'rgba(15, 23, 42, 0.78)';
      }
      ctx.fill();

      ctx.lineWidth = isSelected ? 4 : isHovered ? 3 : 2;
      if (isActive) {
        ctx.strokeStyle = isSelected ? '#6ee7b7' : '#34d399';
      } else {
        ctx.strokeStyle = isSelected
          ? '#94a3b8'
          : isHovered
            ? '#64748b'
            : 'rgba(100, 116, 139, 0.42)';
      }
      ctx.stroke();

      // Core Title ("Ядро 1" .. "Ядро 5")
      ctx.fillStyle = isActive ? '#ecfdf5' : '#94a3b8';
      ctx.font = 'bold 25px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${cText.coreLabel} ${i + 1}`, cx + cardW * 0.5, rowY + 36);

      // Center Core Emblem / Padlock
      const iconCy = rowY + 138;
      if (isActive) {
        const glow = ctx.createRadialGradient(
          cx + cardW * 0.5,
          iconCy,
          6,
          cx + cardW * 0.5,
          iconCy,
          62,
        );
        glow.addColorStop(0, 'rgba(74, 222, 128, 0.65)');
        glow.addColorStop(0.6, 'rgba(16, 185, 129, 0.2)');
        glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx + cardW * 0.5, iconCy, 62, 0, Math.PI * 2);
        ctx.fill();

        this.drawDiamondIcon(ctx, cx + cardW * 0.5, iconCy, 44, true);
      } else {
        this.drawDiamondIcon(ctx, cx + cardW * 0.5, iconCy, 38, false);
        this.drawPadlockIcon(ctx, cx + cardW * 0.5, iconCy + 2, 22);
      }

      // Status Badge Pill
      const badgeW = cardW - 24;
      const badgeH = 38;
      const badgeX = cx + 12;
      const badgeY = rowY + cardH - 54;
      this.roundRect(ctx, badgeX, badgeY, badgeW, badgeH, 10);
      ctx.fillStyle = isActive ? 'rgba(16, 185, 129, 0.34)' : 'rgba(51, 65, 85, 0.55)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isActive ? '#4ade80' : 'rgba(148, 163, 184, 0.35)';
      ctx.stroke();

      ctx.fillStyle = isActive ? '#a7f3d0' : '#94a3b8';
      ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.fillText(
        isActive ? cText.activeStatus : cText.lockedStatus,
        cx + cardW * 0.5,
        badgeY + badgeH * 0.52,
      );

      this.hits.push({
        x: cx,
        y: rowY,
        w: cardW,
        h: cardH,
        action: { type: 'coreSlot', index: i },
      });
    }

    // BOTTOM DETAILS PANEL
    const detX = 44;
    const detY = 460;
    const detW = w - 88;
    const detH = h - detY - 40;
    const selectedActive = this.selectedCoreIdx === 0;

    this.roundRect(ctx, detX, detY, detW, detH, 20);
    ctx.fillStyle = selectedActive ? 'rgba(6, 40, 34, 0.72)' : 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = selectedActive ? 'rgba(52, 211, 153, 0.6)' : 'rgba(100, 116, 139, 0.45)';
    ctx.stroke();

    // Left Emblem inside details
    const embX = detX + 130;
    const embY = detY + detH * 0.5;
    if (selectedActive) {
      const g = ctx.createRadialGradient(embX, embY, 8, embX, embY, 94);
      g.addColorStop(0, 'rgba(74, 222, 128, 0.55)');
      g.addColorStop(0.55, 'rgba(16, 185, 129, 0.16)');
      g.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(embX, embY, 94, 0, Math.PI * 2);
      ctx.fill();
      this.drawDiamondIcon(ctx, embX, embY, 70, true);
    } else {
      this.drawDiamondIcon(ctx, embX, embY, 62, false);
      this.drawPadlockIcon(ctx, embX, embY + 4, 34);
    }

    // Right Text inside details
    const txtX = detX + 260;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = selectedActive ? '#ecfdf5' : '#cbd5e1';
    ctx.font = 'bold 34px system-ui, sans-serif';
    const titleStr = selectedActive
      ? cText.firstCoreName
      : `${cText.coreLabel} ${this.selectedCoreIdx + 1} · ${cText.lockedStatus}`;
    ctx.fillText(titleStr, txtX, detY + 46);

    ctx.fillStyle = selectedActive ? '#a7f3d0' : '#94a3b8';
    ctx.font = '24px system-ui, sans-serif';
    const descLines = (selectedActive ? cText.firstCoreActiveDesc : cText.lockedCoreDesc).split('\n');
    descLines.forEach((line, idx) => {
      ctx.fillText(line, txtX, detY + 112 + idx * 38);
    });

    this.tex.needsUpdate = true;
    this.revision++;
  }

  private drawDiamondIcon(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    active: boolean,
  ) {
    const rx = radius * 0.56;
    const ry = radius;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry);
    ctx.lineTo(cx + rx, cy);
    ctx.lineTo(cx, cy + ry);
    ctx.lineTo(cx - rx, cy);
    ctx.closePath();

    if (active) {
      const grad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
      grad.addColorStop(0, '#bbf7d0');
      grad.addColorStop(0.45, '#22c55e');
      grad.addColorStop(1, '#047857');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#dcfce7';
      ctx.stroke();

      // Inner facet highlight
      ctx.beginPath();
      ctx.moveTo(cx, cy - ry * 0.62);
      ctx.lineTo(cx + rx * 0.5, cy);
      ctx.lineTo(cx, cy + ry * 0.62);
      ctx.lineTo(cx - rx * 0.5, cy);
      ctx.closePath();
      ctx.fillStyle = 'rgba(220, 252, 231, 0.35)';
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(51, 65, 85, 0.45)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPadlockIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
    ctx.save();
    ctx.strokeStyle = '#cbd5e1';
    ctx.fillStyle = '#475569';
    ctx.lineWidth = Math.max(2.5, size * 0.14);

    // Shackle
    ctx.beginPath();
    ctx.arc(cx, cy - size * 0.28, size * 0.32, Math.PI, 0);
    ctx.stroke();

    // Body
    const bw = size * 0.9;
    const bh = size * 0.72;
    this.roundRect(ctx, cx - bw * 0.5, cy - size * 0.2, bw, bh, 5);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.stroke();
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
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
    this.rayDotGeo.dispose();
    this.rayDotMats.left.dispose();
    this.rayDotMats.right.dispose();
  }
}
