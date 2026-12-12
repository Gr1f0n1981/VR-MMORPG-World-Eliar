import * as THREE from 'three';

const _camPos = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _offset = new THREE.Vector3();
const _hudQuat = new THREE.Quaternion();
const _hudEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export class PlayerVitalsHUD {
  public readonly group = new THREE.Group();

  private mesh: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;

  private hp = 120;
  private maxHp = 120;
  private displayHp = 120;

  private aether = 10;
  private maxAether = 10;
  private displayAether = 10;

  private lastDrawnHp = -1;
  private lastDrawnAether = -1;
  private goldCoins = 0;
  private silverCoins = 0;
  private lastDrawnGold = -1;
  private lastDrawnSilver = -1;
  private vaultTimerSec: number | null = null;
  private lastDrawnTimerSec: number | null = null;

  // Smooth head-following state
  private initializedPose = false;
  private smoothHeadPos = new THREE.Vector3();
  private smoothYaw = 0;
  private smoothPitch = 0;

  constructor() {
    this.group.name = 'PlayerVitalsHUD';

    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 192;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const geo = new THREE.PlaneGeometry(0.64, 0.12);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = 999;
    this.mesh.xb = { pointerEvents: 'none' };
    this.group.xb = { pointerEvents: 'none' };
    this.group.add(this.mesh);

    this.redraw();
  }

  public setVisible(visible: boolean) {
    this.group.visible = visible;
  }

  public setVitals(hp: number, aether: number, maxHp = this.maxHp, maxAether = this.maxAether) {
    this.maxHp = Math.max(1, maxHp);
    this.maxAether = Math.max(1, maxAether);
    this.hp = THREE.MathUtils.clamp(hp, 0, this.maxHp);
    this.aether = THREE.MathUtils.clamp(aether, 0, this.maxAether);
  }

  public setCoins(gold: number, silver: number) {
    this.goldCoins = Math.max(0, Math.round(gold));
    this.silverCoins = Math.max(0, Math.round(silver));
  }

  public setVaultTimer(sec: number | null) {
    const quantized = sec === null ? null : Math.max(0, Math.ceil(sec));
    if (this.vaultTimerSec !== quantized) {
      this.vaultTimerSec = quantized;
    }
  }

  public snapToCamera(camera: THREE.Camera) {
    camera.getWorldPosition(_camPos);
    camera.getWorldQuaternion(_camQuat);
    _euler.setFromQuaternion(_camQuat, 'YXZ');

    this.smoothHeadPos.copy(_camPos);
    this.smoothYaw = _euler.y;
    this.smoothPitch = THREE.MathUtils.clamp(_euler.x * 0.8, -0.45, 0.5);
    this.initializedPose = true;
    this.applyTransform();
  }

  public update(camera: THREE.Camera, dt: number) {
    if (!this.group.visible) return;

    camera.getWorldPosition(_camPos);
    camera.getWorldQuaternion(_camQuat);
    _euler.setFromQuaternion(_camQuat, 'YXZ');

    const targetPitch = THREE.MathUtils.clamp(_euler.x * 0.8, -0.45, 0.5);
    const targetYaw = _euler.y;

    if (!this.initializedPose || this.smoothHeadPos.distanceTo(_camPos) > 3.0) {
      this.smoothHeadPos.copy(_camPos);
      this.smoothYaw = targetYaw;
      this.smoothPitch = targetPitch;
      this.initializedPose = true;
    } else {
      // Smoothly catch up to player walking/running without clipping into the camera
      const posAlpha = 1 - Math.exp(-15.5 * dt);
      this.smoothHeadPos.lerp(_camPos, posAlpha);

      const lagVec = this.smoothHeadPos.clone().sub(_camPos);
      const maxLag = 0.24;
      if (lagVec.length() > maxLag) {
        lagVec.setLength(maxLag);
        this.smoothHeadPos.copy(_camPos).add(lagVec);
      }

      // Smoothly catch up to VR head turns
      const rotAlpha = 1 - Math.exp(-9.5 * dt);
      const yawDiff = Math.atan2(Math.sin(targetYaw - this.smoothYaw), Math.cos(targetYaw - this.smoothYaw));
      this.smoothYaw += yawDiff * rotAlpha;
      this.smoothPitch += (targetPitch - this.smoothPitch) * rotAlpha;
    }

    this.applyTransform();

    // Smooth value interpolation & redraw only when changed
    const valAlpha = Math.min(1, dt * 10);
    this.displayHp = THREE.MathUtils.lerp(this.displayHp, this.hp, valAlpha);
    this.displayAether = THREE.MathUtils.lerp(this.displayAether, this.aether, valAlpha);

    if (
      Math.abs(this.displayHp - this.lastDrawnHp) > 0.05 ||
      Math.abs(this.displayAether - this.lastDrawnAether) > 0.05 ||
      this.goldCoins !== this.lastDrawnGold ||
      this.silverCoins !== this.lastDrawnSilver ||
      this.vaultTimerSec !== this.lastDrawnTimerSec
    ) {
      this.redraw();
    }
  }

  private applyTransform() {
    _hudEuler.set(this.smoothPitch, this.smoothYaw, 0, 'YXZ');
    _hudQuat.setFromEuler(_hudEuler);

    // Top-center position in front of the player's head
    _offset.set(0, 0.26, -1.08).applyQuaternion(_hudQuat);
    this.group.position.copy(this.smoothHeadPos).add(_offset);
    this.group.quaternion.copy(_hudQuat);
  }

  private traceTaperedWing(
    ctx: CanvasRenderingContext2D,
    innerX: number,
    outerX: number,
    cy: number,
    innerHalfH: number,
    outerHalfH: number,
    dir: -1 | 1,
  ) {
    // Inner edge has a crisp angled bevel; outer edge tapers down to a fine point
    const bevel = 10 * dir;
    ctx.beginPath();
    ctx.moveTo(innerX, cy);
    ctx.lineTo(innerX + bevel, cy - innerHalfH);
    ctx.lineTo(outerX, cy - outerHalfH);
    ctx.lineTo(outerX + 8 * dir, cy);
    ctx.lineTo(outerX, cy + outerHalfH);
    ctx.lineTo(innerX + bevel, cy + innerHalfH);
    ctx.closePath();
  }

  private drawWingBar(
    ctx: CanvasRenderingContext2D,
    innerX: number,
    outerX: number,
    cy: number,
    dir: -1 | 1,
    ratio: number,
    colors: {
      fillInner: string;
      fillMid: string;
      fillOuter: string;
      glow: string;
      borderInner: string;
      borderOuter: string;
    },
  ) {
    const innerHalfH = 13;
    const outerHalfH = 2.6;

    // 1. Subtle dark tapered background track
    ctx.save();
    this.traceTaperedWing(ctx, innerX, outerX, cy, innerHalfH, outerHalfH, dir);
    const trackGrad = ctx.createLinearGradient(innerX, cy, outerX, cy);
    trackGrad.addColorStop(0, 'rgba(10, 12, 22, 0.62)');
    trackGrad.addColorStop(0.65, 'rgba(10, 12, 22, 0.28)');
    trackGrad.addColorStop(1, 'rgba(10, 12, 22, 0.02)');
    ctx.fillStyle = trackGrad;
    ctx.fill();
    ctx.restore();

    // 2. Active gradient fill (wide at center -> nearly transparent at outer tip)
    if (ratio > 0.005) {
      ctx.save();
      this.traceTaperedWing(ctx, innerX, outerX, cy, innerHalfH - 2, Math.max(1.6, outerHalfH - 0.8), dir);
      ctx.clip();

      const span = Math.abs(outerX - innerX) + 8;
      const fillEnd = innerX + dir * span * ratio;

      const fillGrad = ctx.createLinearGradient(innerX, cy, outerX, cy);
      fillGrad.addColorStop(0, colors.fillInner);
      fillGrad.addColorStop(0.52, colors.fillMid);
      fillGrad.addColorStop(0.84, colors.fillOuter);
      fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');

      ctx.shadowColor = colors.glow;
      ctx.shadowBlur = 14;
      ctx.fillStyle = fillGrad;
      const minX = Math.min(innerX, fillEnd);
      const width = Math.abs(fillEnd - innerX);
      ctx.fillRect(minX, cy - innerHalfH, width, innerHalfH * 2);
      ctx.shadowBlur = 0;

      // Delicate upper specular highlight fading outward
      const sheenGrad = ctx.createLinearGradient(innerX, cy, outerX, cy);
      sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
      sheenGrad.addColorStop(0.7, 'rgba(255, 255, 255, 0.14)');
      sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheenGrad;
      ctx.fillRect(minX, cy - innerHalfH + 2, width, 3.5);

      ctx.restore();
    }

    // 3. Fine rim border fading toward tip
    ctx.save();
    this.traceTaperedWing(ctx, innerX, outerX, cy, innerHalfH, outerHalfH, dir);
    const rimGrad = ctx.createLinearGradient(innerX, cy, outerX, cy);
    rimGrad.addColorStop(0, colors.borderInner);
    rimGrad.addColorStop(0.75, colors.borderOuter);
    rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  private redraw() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;

    const hpRatio = THREE.MathUtils.clamp(this.displayHp / this.maxHp, 0, 1);
    const aetherRatio = THREE.MathUtils.clamp(this.displayAether / this.maxAether, 0, 1);

    // Left Wing: Red HP bar going from center-left outward to the left
    this.drawWingBar(ctx, cx - 122, 46, cy, -1, hpRatio, {
      fillInner: 'rgba(255, 72, 92, 0.96)',
      fillMid: 'rgba(239, 35, 60, 0.72)',
      fillOuter: 'rgba(220, 38, 38, 0.18)',
      glow: 'rgba(255, 56, 84, 0.85)',
      borderInner: 'rgba(254, 202, 202, 0.75)',
      borderOuter: 'rgba(248, 113, 113, 0.14)',
    });

    // Right Wing: Purple Aether bar going from center-right outward to the right
    this.drawWingBar(ctx, cx + 122, w - 46, cy, 1, aetherRatio, {
      fillInner: 'rgba(208, 132, 255, 0.96)',
      fillMid: 'rgba(147, 51, 234, 0.74)',
      fillOuter: 'rgba(126, 34, 206, 0.18)',
      glow: 'rgba(168, 85, 247, 0.85)',
      borderInner: 'rgba(233, 213, 255, 0.75)',
      borderOuter: 'rgba(192, 132, 252, 0.14)',
    });

    // Subtle central diamond separator between the two numbers
    ctx.save();
    const divGrad = ctx.createLinearGradient(cx, cy - 30, cx, cy + 30);
    divGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    divGrad.addColorStop(0.5, 'rgba(226, 232, 240, 0.85)');
    divGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.strokeStyle = divGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 28);
    ctx.lineTo(cx, cy + 28);
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx + 5, cy);
    ctx.lineTo(cx, cy + 6);
    ctx.lineTo(cx - 5, cy);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Center Numbers: Left = HP (120), Right = Aether (100)
    const hpVal = String(Math.round(this.displayHp));
    const aetherVal = String(Math.round(this.displayAether));

    ctx.save();
    ctx.font = 'italic 900 48px "Segoe UI", Inter, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    // Left number: HP
    ctx.textAlign = 'right';
    ctx.shadowColor = 'rgba(239, 68, 68, 0.85)';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = 'rgba(42, 7, 15, 0.92)';
    ctx.lineWidth = 7;
    ctx.strokeText(hpVal, cx - 18, cy + 2);
    ctx.fillStyle = '#ffe4e6';
    ctx.fillText(hpVal, cx - 18, cy + 2);

    // Right number: Aether
    ctx.textAlign = 'left';
    ctx.shadowColor = 'rgba(168, 85, 247, 0.85)';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = 'rgba(30, 10, 52, 0.92)';
    ctx.lineWidth = 7;
    ctx.strokeText(aetherVal, cx + 18, cy + 2);
    ctx.fillStyle = '#f3e8ff';
    ctx.fillText(aetherVal, cx + 18, cy + 2);
    ctx.restore();

    // Top-center Gold & Silver octagonal coin counter bar
    ctx.save();
    ctx.fillStyle = 'rgba(8, 13, 28, 0.72)';
    ctx.strokeStyle = 'rgba(212, 175, 95, 0.52)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(cx - 122, 8, 244, 34, 10);
    ctx.fill();
    ctx.stroke();

    const drawOctaCoin = (x: number, y: number, r: number, fill: string, stroke: string) => {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = x + Math.cos(a) * r;
        const py = y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    };

    const coinRowY = 25;
    drawOctaCoin(cx - 86, coinRowY, 9, '#fbbf24', '#fef08a');
    ctx.font = 'bold 21px "Segoe UI", Inter, Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fde047';
    ctx.fillText(String(this.goldCoins), cx - 70, coinRowY + 1);

    drawOctaCoin(cx + 14, coinRowY, 9, '#cbd5e1', '#f8fafc');
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(String(this.silverCoins), cx + 30, coinRowY + 1);
    ctx.restore();

    if (this.vaultTimerSec !== null) {
      const s = this.vaultTimerSec;
      const mins = Math.floor(s / 60);
      const secs = s % 60;
      const timerTxt = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      const urgent = s <= 30;
      const warn = s <= 120;
      const fg = s === 0 ? '#4ade80' : urgent ? '#fca5a5' : warn ? '#fde68a' : '#bae6fd';
      const border = s === 0 ? '#22c55e' : urgent ? '#ef4444' : warn ? '#f59e0b' : '#38bdf8';

      ctx.save();
      ctx.fillStyle = 'rgba(6, 12, 26, 0.84)';
      ctx.strokeStyle = border;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(cx - 66, cy + 40, 132, 36, 12);
      ctx.fill();
      ctx.stroke();

      ctx.font = 'bold 24px "Segoe UI", Inter, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = fg;
      ctx.fillText(s === 0 ? `☠ ${timerTxt}` : `⏳ ${timerTxt}`, cx, cy + 59);
      ctx.restore();
    }

    this.lastDrawnHp = this.displayHp;
    this.lastDrawnAether = this.displayAether;
    this.lastDrawnGold = this.goldCoins;
    this.lastDrawnSilver = this.silverCoins;
    this.lastDrawnTimerSec = this.vaultTimerSec;
    this.texture.needsUpdate = true;
  }

  public dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}
