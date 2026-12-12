import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { i18n } from '../i18n/translations';
import { ProceduralTexturePack } from '../textures/proceduralTextures';

export type HistoryCinemaState = 'idle' | 'dimming' | 'playing';

export type HistoryInteractHit =
  | { kind: 'seat'; index: number }
  | { kind: 'console' }
  | { kind: 'exit' };

export const HISTORY_DIM_DURATION_SEC = 3.0;

const _raycaster = new THREE.Raycaster();
const SEAT_XS = [-1.23, -0.41, 0.41, 1.23] as const;
const SOFA_Z = 2.05;
const SEAT_EYE_Y = 1.18;
const SEAT_Z = 1.98;
const CONSOLE_POS = new THREE.Vector3(0, 0, -2.25);
const WEST_EXIT_CRYSTAL_POS = new THREE.Vector3(-6.35, 0, -0.35);

interface SeatIconEntry {
  index: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  basePos: THREE.Vector3;
  hovered: boolean;
  occupied: boolean;
}

export class HistoryRoom {
  public readonly group = new THREE.Group();
  public readonly halfW = 8.0; // 16.0m W x 12.0m D (exact 4:3 blueprint ratio)
  public readonly halfD = 6.0;
  public readonly ceilingHeight = 8.0;

  public readonly arrivalPos = new THREE.Vector3(0, 0, 4.55);
  public readonly consolePos = CONSOLE_POS.clone();
  public readonly exitPortalPos = new THREE.Vector3(-5.85, 0, -0.35);
  public readonly sofaSeatPositions: THREE.Vector3[] = SEAT_XS.map(
    (sx) => new THREE.Vector3(sx, SEAT_EYE_Y, SEAT_Z),
  );
  public readonly sofaStandUpPositions: THREE.Vector3[] = SEAT_XS.map(
    (sx) => new THREE.Vector3(sx, 0, SOFA_Z + 1.12),
  );

  private textures: ProceduralTexturePack;
  private floorTex!: THREE.CanvasTexture;
  private emeraldTex!: THREE.CanvasTexture;

  // Materials modulated during 3-second theater dimming
  private energyCyanMat!: THREE.MeshStandardMaterial;
  private emeraldMat!: THREE.MeshStandardMaterial;
  private purpleMat!: THREE.MeshStandardMaterial;
  private consoleScreenMat!: THREE.MeshStandardMaterial;

  // Lighting rig
  private ceilingFillLight!: THREE.PointLight;
  private screenAmbientLight!: THREE.PointLight;
  private westEmeraldLight!: THREE.PointLight;
  private consoleGlowLight!: THREE.PointLight;
  private nwPurpleLight!: THREE.PointLight;
  private nePurpleLight!: THREE.PointLight;
  private swPurpleLight!: THREE.PointLight;
  private sePurpleLight!: THREE.PointLight;

  // Giant West-wall Green Exit Crystal Alcove
  private exitCrystalCollider!: THREE.Mesh;
  private exitMainShard!: THREE.Mesh;
  private exitSparks!: THREE.Points;
  private exitSparkMeta: { angle: number; radius: number; speed: number; phase: number; baseY: number }[] = [];
  private exitSignSprite!: THREE.Sprite;
  private exitSignCanvas!: HTMLCanvasElement;
  private exitSignCtx!: CanvasRenderingContext2D;
  private exitSignTex!: THREE.CanvasTexture;

  // Control Console Lectern in front of North screen
  private consoleCollider!: THREE.Mesh;

  // 4-Seat Ornate Sofa + 4 Floating Seat Icons
  private seatIcons: SeatIconEntry[] = [];
  private seatIconMeshes: THREE.Mesh[] = [];
  private occupiedSeatIdx: number | null = null;
  private hoveredHit: HistoryInteractHit | null = null;

  // North Giant Screen (CanvasTexture placeholder + optional VideoTexture support)
  private screenMesh!: THREE.Mesh;
  private screenMat!: THREE.MeshBasicMaterial;
  private screenCanvas!: HTMLCanvasElement;
  private screenCtx!: CanvasRenderingContext2D;
  private screenTex!: THREE.CanvasTexture;
  private screenRedrawAccum = 0;

  private videoElement: HTMLVideoElement | null = null;
  private videoTex: THREE.VideoTexture | null = null;
  private videoUrl: string | null = null;
  private videoBlobUrl: string | null = null;
  private videoAbort: AbortController | null = null;
  private videoLoadState: 'none' | 'loading' | 'ready' | 'error' = 'none';
  private videoLoadPercent = 0;

  // Cinema dimming state
  private cinemaState: HistoryCinemaState = 'idle';
  private dimProgress = 0; // 0 = bright room, 1 = dark cinema theater
  private dimClock = 0;
  private touchCooldown = 0;

  // Circular collision obstacles (urns, corner pedestals, console, west emerald alcove)
  private obstacles: { cx: number; cz: number; radius: number }[] = [];
  private disposables: { dispose: () => void }[] = [];

  constructor(textures: ProceduralTexturePack) {
    this.textures = textures;
    this.group.name = 'HistoryRoom';
    this.group.visible = false;

    this.emeraldTex = this.createEmeraldCrystalTexture();
    this.floorTex = this.createHistoryFloorTexture();

    this.buildArchitecture();
    this.buildWestEmeraldExitAlcove();
    this.buildControlConsole();
    this.buildSofaAndSeatIcons();
    this.buildGiantNorthScreen();
    this.applyDimmingFactor(0);
  }

  public getCinemaState(): HistoryCinemaState {
    return this.cinemaState;
  }

  public getDimProgress(): number {
    return this.dimProgress;
  }

  public getOccupiedSeat(): number | null {
    return this.occupiedSeatIdx;
  }

  public setOccupiedSeat(index: number | null) {
    if (this.occupiedSeatIdx === index) return;
    this.occupiedSeatIdx = index;
    for (const s of this.seatIcons) {
      const occ = index === s.index;
      if (s.occupied !== occ) {
        s.occupied = occ;
        this.redrawSeatIcon(s);
      }
    }
  }

  /**
   * Multiplier applied to global scene HemisphereLight / DirectionalLight
   * while inside the History Room (1.0 when lit, 0.06 when dimmed like a theater).
   */
  public getGlobalLightMultiplier(): number {
    const smooth = this.dimProgress * this.dimProgress * (3 - 2 * this.dimProgress);
    return THREE.MathUtils.lerp(1.0, 0.06, smooth);
  }

  public hasVideoSource(): boolean {
    return Boolean(this.videoUrl);
  }

  /**
   * Attach a direct MP4/WebM video file URL (works natively in both Browser & WebXR VR).
   * Streams download progress (0–100%) and displays a loading indicator on screen until ready.
   */
  public setVideoSource(url: string | null) {
    this.cleanupVideo();
    this.videoUrl = url;

    if (!url) {
      this.videoLoadState = 'none';
      this.videoLoadPercent = 0;
      this.updateScreenMaterial();
      this.redrawScreenCanvas(0, true);
      return;
    }

    this.videoLoadState = 'loading';
    this.videoLoadPercent = 0;
    this.updateScreenMaterial();
    this.redrawScreenCanvas(0, true);

    const abort = new AbortController();
    this.videoAbort = abort;

    const attachVideoElement = (playableSrc: string) => {
      if (abort.signal.aborted) return;
      const video = document.createElement('video');
      video.src = playableSrc;
      video.crossOrigin = 'anonymous';
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';

      const syncBufferProgress = () => {
        if (this.videoElement !== video) return;
        if (video.readyState >= 3) {
          this.videoLoadPercent = 100;
          this.videoLoadState = 'ready';
          this.updateScreenMaterial();
          if (this.cinemaState === 'playing') {
            this.playVideoSafe();
          }
          return;
        }
        if (video.duration && Number.isFinite(video.duration) && video.buffered.length > 0) {
          const end = video.buffered.end(video.buffered.length - 1);
          const pct = Math.min(99, Math.round((end / video.duration) * 100));
          if (pct > this.videoLoadPercent) this.videoLoadPercent = pct;
        }
      };

      video.addEventListener('progress', syncBufferProgress);
      video.addEventListener('loadedmetadata', syncBufferProgress);
      video.addEventListener('loadeddata', () => {
        if (this.videoElement !== video) return;
        this.videoLoadPercent = 100;
        this.videoLoadState = 'ready';
        this.updateScreenMaterial();
        if (this.cinemaState === 'playing') {
          this.playVideoSafe();
        }
      });
      video.addEventListener('canplay', () => {
        if (this.videoElement !== video) return;
        this.videoLoadPercent = 100;
        this.videoLoadState = 'ready';
        this.updateScreenMaterial();
        if (this.cinemaState === 'playing') {
          this.playVideoSafe();
        }
      });
      video.addEventListener('waiting', () => {
        if (this.videoElement !== video) return;
        this.videoLoadState = 'loading';
        this.updateScreenMaterial();
        this.redrawScreenCanvas(0, true);
      });
      video.addEventListener('playing', () => {
        if (this.videoElement !== video) return;
        this.videoLoadPercent = 100;
        this.videoLoadState = 'ready';
        this.updateScreenMaterial();
      });
      video.addEventListener('error', () => {
        if (this.videoElement !== video) return;
        this.videoLoadState = 'error';
        this.updateScreenMaterial();
        this.redrawScreenCanvas(0, true);
      });

      const vTex = new THREE.VideoTexture(video);
      vTex.colorSpace = THREE.SRGBColorSpace;
      vTex.minFilter = THREE.LinearFilter;
      vTex.magFilter = THREE.LinearFilter;
      this.videoElement = video;
      this.videoTex = vTex;
      video.load();
    };

    void (async () => {
      try {
        const res = await fetch(url, { signal: abort.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const totalBytes = Number(res.headers.get('content-length') || 0);
        if (res.body && totalBytes > 0) {
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (abort.signal.aborted) return;
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              this.videoLoadPercent = Math.min(99, Math.round((received / totalBytes) * 100));
            }
          }
          if (abort.signal.aborted) return;
          const mime = res.headers.get('content-type') || 'video/mp4';
          const blob = new Blob(chunks as BlobPart[], { type: mime });
          this.videoBlobUrl = URL.createObjectURL(blob);
          this.videoLoadPercent = 99;
          attachVideoElement(this.videoBlobUrl);
          return;
        }
        attachVideoElement(url);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || abort.signal.aborted) return;
        attachVideoElement(url);
      }
    })();
  }

  private cleanupVideo() {
    if (this.videoAbort) {
      this.videoAbort.abort();
      this.videoAbort = null;
    }
    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.removeAttribute('src');
      this.videoElement.load();
      this.videoElement = null;
    }
    if (this.videoTex) {
      this.videoTex.dispose();
      this.videoTex = null;
    }
    if (this.videoBlobUrl) {
      URL.revokeObjectURL(this.videoBlobUrl);
      this.videoBlobUrl = null;
    }
  }

  public resetState() {
    this.cinemaState = 'idle';
    this.dimProgress = 0;
    this.dimClock = 0;
    this.touchCooldown = 0.35;
    this.setOccupiedSeat(null);
    this.clearHover();
    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.currentTime = 0;
    }
    this.updateScreenMaterial();
    this.redrawScreenCanvas(0, true);
    this.applyDimmingFactor(0);
  }

  private playVideoSafe() {
    const v = this.videoElement;
    if (!v) return;
    v.muted = false;
    v.volume = 0.85;
    void v.play().catch(() => {
      if (this.videoElement !== v) return;
      v.muted = true;
      void v.play().catch(() => {});
    });
  }

  public triggerCenterCrystal(): boolean {
    if (this.touchCooldown > 0) return false;
    this.touchCooldown = 0.65;

    if (this.cinemaState === 'idle') {
      this.cinemaState = 'dimming';
      this.dimClock = 0;
      sfx.playChime(392.0);
      // Unlock HTMLVideoElement audio+video playback inside the user gesture before 3s dimming finishes
      if (this.videoElement && this.videoLoadState === 'ready') {
        const v = this.videoElement;
        v.muted = false;
        v.volume = 0;
        void v
          .play()
          .then(() => {
            if (this.cinemaState !== 'playing') {
              v.pause();
              v.currentTime = 0;
              v.volume = 0.85;
            }
          })
          .catch(() => {});
      }
      this.redrawScreenCanvas(0, true);
      return true;
    }

    // Triggering again restores house lights smoothly
    this.cinemaState = 'idle';
    this.dimClock = 0;
    this.dimProgress = 0;
    if (this.videoElement) {
      this.videoElement.pause();
    }
    sfx.playChime(523.25);
    this.updateScreenMaterial();
    this.redrawScreenCanvas(0, true);
    this.applyDimmingFactor(0);
    return true;
  }

  public refreshLanguage() {
    this.redrawExitSign();
    this.redrawScreenCanvas(0, true);
    for (const s of this.seatIcons) {
      this.redrawSeatIcon(s);
    }
  }

  private createEmeraldCrystalTexture(): THREE.CanvasTexture {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#064e3b');
    grad.addColorStop(0.45, '#10b981');
    grad.addColorStop(0.75, '#6ee7b7');
    grad.addColorStop(1, '#047857');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(209, 250, 229, 0.55)';
    for (let i = 0; i < 24; i++) {
      ctx.lineWidth = 1 + Math.random() * 2.5;
      ctx.beginPath();
      ctx.moveTo(Math.random() * size, Math.random() * size);
      ctx.lineTo(Math.random() * size, Math.random() * size);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    this.disposables.push(tex);
    return tex;
  }

  private createHistoryFloorTexture(): THREE.CanvasTexture {
    const w = 1024;
    const h = 768;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const cx = w * 0.5;
    const cy = h * 0.5;

    // 1. Bright white-grey marble foundation
    const baseGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, w * 0.65);
    baseGrad.addColorStop(0, '#eef3fa');
    baseGrad.addColorStop(0.65, '#d5dfed');
    baseGrad.addColorStop(1, '#b8c7dc');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle marble veining
    ctx.strokeStyle = 'rgba(100, 116, 148, 0.22)';
    for (let i = 0; i < 40; i++) {
      ctx.beginPath();
      let vx = Math.random() * w;
      let vy = Math.random() * h;
      ctx.moveTo(vx, vy);
      for (let s = 0; s < 10; s++) {
        vx += (Math.random() - 0.4) * 85;
        vy += (Math.random() - 0.5) * 70;
        ctx.lineTo(vx, vy);
      }
      ctx.lineWidth = 0.8 + Math.random() * 1.5;
      ctx.stroke();
    }

    // 2. Dark obsidian outer & inner framing matching 4:3 blueprint
    const pad = 54;
    ctx.strokeStyle = '#172136';
    ctx.lineWidth = 34;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(cx, pad);
    ctx.lineTo(cx, h - pad);
    ctx.moveTo(pad, cy);
    ctx.lineTo(w - pad, cy);
    ctx.stroke();

    ctx.strokeStyle = '#d4af5f';
    ctx.lineWidth = 4;
    ctx.strokeRect(pad - 18, pad - 18, w - (pad - 18) * 2, h - (pad - 18) * 2);
    ctx.strokeRect(pad + 18, pad + 18, w - (pad + 18) * 2, h - (pad + 18) * 2);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    // 3. Open central concentric marble & gold mandala (matches reference without center pillar)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#152033';
    ctx.beginPath();
    ctx.ellipse(0, 0, 235, 185, 0, 0, Math.PI * 2);
    ctx.fill();

    const rings: [number, number, string, number][] = [
      [235, 185, '#d4af5f', 6],
      [212, 166, '#38bdf8', 4],
      [164, 128, '#d4af5f', 4],
      [118, 92, '#38bdf8', 3.5],
    ];
    for (const [rx, ry, col, lw] of rings) {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.disposables.push(tex);
    return tex;
  }

  private buildArchitecture() {
    const W = this.halfW * 2;
    const D = this.halfD * 2;
    const H = this.ceilingHeight;

    const whiteMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.whiteMarble,
      roughness: 0.28,
      metalness: 0.1,
    });
    const darkMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.darkMarble,
      roughness: 0.24,
      metalness: 0.22,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: this.textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    this.textures.bindMaterialTex(goldMat, 'goldTex', ['map']);
    this.energyCyanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.1,
      roughness: 0.15,
      metalness: 0.1,
    });
    this.emeraldMat = new THREE.MeshStandardMaterial({
      map: this.emeraldTex,
      emissiveMap: this.emeraldTex,
      emissive: 0x10b981,
      emissiveIntensity: 1.9,
      roughness: 0.12,
      metalness: 0.22,
    });
    this.purpleMat = new THREE.MeshStandardMaterial({
      map: this.textures.purpleCrystalTex,
      emissiveMap: this.textures.purpleCrystalTex,
      emissive: 0xa855f7,
      emissiveIntensity: 1.65,
      roughness: 0.14,
      metalness: 0.22,
    });
    this.textures.bindMaterialTex(this.purpleMat, 'purpleCrystalTex', ['map', 'emissiveMap']);

    const bannerMat = new THREE.MeshStandardMaterial({
      map: this.textures.bannerTex,
      roughness: 0.65,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x164e34,
      roughness: 0.72,
      metalness: 0.05,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorTex,
      roughness: 0.16,
      metalness: 0.32,
      envMapIntensity: 1.2,
    });

    this.disposables.push(
      whiteMarbleMat,
      darkMarbleMat,
      goldMat,
      this.energyCyanMat,
      this.emeraldMat,
      this.purpleMat,
      bannerMat,
      foliageMat,
      floorMat,
    );

    // 1. Floor & Ceiling
    const floorGeo = new THREE.PlaneGeometry(W, D);
    floorGeo.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.receiveShadow = true;
    this.group.add(floor);
    this.disposables.push(floorGeo);

    const ceilGeo = new THREE.PlaneGeometry(W + 0.6, D + 0.6);
    ceilGeo.rotateX(Math.PI / 2);
    const ceiling = new THREE.Mesh(ceilGeo, darkMarbleMat);
    ceiling.position.y = H;
    this.group.add(ceiling);
    this.disposables.push(ceilGeo);

    // 2. Perimeter Walls + Seamless Tiled Gold Plinth + Cornice
    const makeTiledBox = (w: number, h: number, d: number, tileM = 1.2) => {
      const box = new THREE.BoxGeometry(w, h, d);
      const uv = box.attributes.uv as THREE.BufferAttribute;
      const norm = box.attributes.normal as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const nx = Math.abs(norm.getX(i));
        const ny = Math.abs(norm.getY(i));
        const uScale = nx > 0.5 ? d / tileM : w / tileM;
        const vScale = ny > 0.5 ? d / tileM : h / tileM;
        uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale);
      }
      uv.needsUpdate = true;
      return box;
    };

    const wallT = 0.5;
    const makeWall = (w: number, d: number, x: number, z: number) => {
      const geo = new THREE.BoxGeometry(w, H, d);
      const wall = new THREE.Mesh(geo, whiteMarbleMat);
      wall.position.set(x, H * 0.5, z);
      this.group.add(wall);

      const plinthGeo = makeTiledBox(w + 0.1, 0.42, d + 0.16, 1.2);
      const plinth = new THREE.Mesh(plinthGeo, goldMat);
      plinth.position.set(x, 0.21, z);
      this.group.add(plinth);

      const corniceGeo = makeTiledBox(w + 0.12, 0.38, d + 0.18, 1.2);
      const cornice = new THREE.Mesh(corniceGeo, goldMat);
      cornice.position.set(x, H - 0.19, z);
      this.group.add(cornice);

      this.disposables.push(geo, plinthGeo, corniceGeo);
    };
    makeWall(W + 0.5, wallT, 0, -this.halfD); // North (Screen wall)
    makeWall(W + 0.5, wallT, 0, this.halfD); // South (Entrance wall)
    makeWall(wallT, D + 0.5, -this.halfW, 0); // West (Giant Green Exit Crystal wall)
    makeWall(wallT, D + 0.5, this.halfW, 0); // East

    // Chamfered obsidian corner piers
    const chamferGeo = new THREE.BoxGeometry(3.1, H, 0.52);
    const corners: [number, number, number][] = [
      [-this.halfW + 0.98, -this.halfD + 0.98, Math.PI / 4],
      [this.halfW - 0.98, -this.halfD + 0.98, -Math.PI / 4],
      [-this.halfW + 0.98, this.halfD - 0.98, -Math.PI / 4],
      [this.halfW - 0.98, this.halfD - 0.98, Math.PI / 4],
    ];
    for (const [cx, cz, ry] of corners) {
      const m = new THREE.Mesh(chamferGeo, darkMarbleMat);
      m.position.set(cx, H * 0.5, cz);
      m.rotation.y = ry;
      this.group.add(m);
    }
    this.disposables.push(chamferGeo);

    // 3. Fluted Marble Columns with glowing cyan rings
    const colBaseGeo = new THREE.CylinderGeometry(0.36, 0.44, 0.58, 12);
    const colShaftGeo = new THREE.CylinderGeometry(0.26, 0.3, H - 1.3, 14);
    const colCapGeo = new THREE.CylinderGeometry(0.46, 0.3, 0.56, 12);
    const colRingGeo = new THREE.TorusGeometry(0.33, 0.036, 8, 20);
    this.disposables.push(colBaseGeo, colShaftGeo, colCapGeo, colRingGeo);

    const colCoords: [number, number][] = [
      [-4.9, -5.5],
      [4.9, -5.5],
      [-7.45, -2.55],
      [-7.45, 2.0],
      [7.45, -2.0],
      [7.45, 2.0],
      [-2.1, 5.5],
      [2.1, 5.5],
    ];
    for (const [cx, cz] of colCoords) {
      const col = new THREE.Group();
      col.position.set(cx, 0, cz);
      const b = new THREE.Mesh(colBaseGeo, darkMarbleMat);
      b.position.y = 0.29;
      const s = new THREE.Mesh(colShaftGeo, whiteMarbleMat);
      s.position.y = H * 0.5;
      const cap = new THREE.Mesh(colCapGeo, goldMat);
      cap.position.y = H - 0.45;
      const ring = new THREE.Mesh(colRingGeo, this.energyCyanMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = H * 0.54;
      col.add(b, s, cap, ring);
      this.group.add(col);
    }

    // 4. Side Wall Glow Niches + Royal Blue Banners (North flanking + East/West walls)
    const makeGlowNiche = (x: number, z: number, rotY: number, w: number, h: number) => {
      const g = new THREE.Group();
      g.position.set(x, h * 0.5 + 0.52, z);
      g.rotation.y = rotY;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.32, h + 0.32, 0.14), goldMat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.16), darkMarbleMat);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.72, h * 0.8), this.energyCyanMat);
      glow.position.z = 0.1;
      g.add(frame, back, glow);
      this.group.add(g);
      this.disposables.push(frame.geometry, back.geometry, glow.geometry);
    };
    makeGlowNiche(7.72, 0, -Math.PI / 2, 2.0, 2.65);

    const bannerGeo = new THREE.PlaneGeometry(1.0, 2.45);
    const rodGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.18, 10);
    rodGeo.rotateZ(Math.PI / 2);
    this.disposables.push(bannerGeo, rodGeo);
    for (const [bx, by, bz, ry] of [
      [-5.35, 4.95, -5.66, 0],
      [5.35, 4.95, -5.66, 0],
      [7.62, 5.05, 0, -Math.PI / 2],
      [-7.62, 5.15, 2.6, Math.PI / 2],
    ] as [number, number, number, number][]) {
      const bg = new THREE.Group();
      bg.position.set(bx, by, bz);
      bg.rotation.y = ry;
      const bm = new THREE.Mesh(bannerGeo, bannerMat);
      const rod = new THREE.Mesh(rodGeo, goldMat);
      rod.position.set(0, 1.25, 0.02);
      bg.add(bm, rod);
      this.group.add(bg);
    }

    // 5. Marble-and-Gold Urns with Foliage flanking Screen & Side Bays (matching blueprint)
    const makeUrn = (ux: number, uz: number) => {
      const g = new THREE.Group();
      g.position.set(ux, 0, uz);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.54, 0.74), darkMarbleMat);
      plinth.position.y = 0.27;
      const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), whiteMarbleMat);
      bowl.scale.set(1, 1.24, 1);
      bowl.position.y = 0.94;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.042, 8, 20), goldMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 1.32;
      const bush1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.37, 1), foliageMat);
      bush1.position.y = 1.64;
      const bush2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.27, 1), foliageMat);
      bush2.position.set(0.14, 1.82, -0.08);
      g.add(plinth, bowl, rim, bush1, bush2);
      this.group.add(g);
      this.obstacles.push({ cx: ux, cz: uz, radius: 0.6 });
      this.disposables.push(
        plinth.geometry,
        bowl.geometry,
        rim.geometry,
        bush1.geometry,
        bush2.geometry,
      );
    };
    makeUrn(-5.35, -4.75);
    makeUrn(5.35, -4.75);
    makeUrn(-6.65, 2.35);
    makeUrn(6.65, 2.35);

    // 6. Purple Crystal Pedestals in all 4 Corner Bays (NW, NE, SW, SE matching reference)
    const purpleCoords: [number, number][] = [
      [-6.85, -4.15],
      [6.85, -4.15],
      [-6.65, 4.35],
      [6.65, 4.35],
    ];
    for (const [px, pz] of purpleCoords) {
      const ped = new THREE.Group();
      ped.position.set(px, 0, pz);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, 0.32, 10), darkMarbleMat);
      base.position.y = 0.16;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.62, 10), whiteMarbleMat);
      col.position.y = 0.62;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.38, 0.14, 10), goldMat);
      cap.position.y = 0.98;
      const c1 = this.makeCrystalSpike(0.16, 0.72, this.purpleMat);
      c1.position.y = 1.36;
      const c2 = this.makeCrystalSpike(0.1, 0.44, this.purpleMat);
      c2.position.set(0.14, 1.22, 0.08);
      c2.rotation.z = -0.35;
      const c3 = this.makeCrystalSpike(0.09, 0.38, this.purpleMat);
      c3.position.set(-0.13, 1.2, -0.08);
      c3.rotation.z = 0.38;
      ped.add(base, col, cap, c1, c2, c3);
      this.group.add(ped);
      this.obstacles.push({ cx: px, cz: pz, radius: 0.65 });
      this.disposables.push(
        base.geometry,
        col.geometry,
        cap.geometry,
        c1.geometry,
        c2.geometry,
        c3.geometry,
      );
    }

    // 7. South Entrance Arch Frame (decorative portal threshold behind sofa)
    const archMat = darkMarbleMat;
    const postGeo = new THREE.BoxGeometry(0.52, 3.6, 0.42);
    const lintelGeo = new THREE.BoxGeometry(3.4, 0.45, 0.48);
    const doorGlowGeo = new THREE.PlaneGeometry(2.3, 3.2);
    const doorGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const postL = new THREE.Mesh(postGeo, archMat);
    postL.position.set(-1.38, 1.8, this.halfD - 0.3);
    const postR = new THREE.Mesh(postGeo, archMat);
    postR.position.set(1.38, 1.8, this.halfD - 0.3);
    const lintel = new THREE.Mesh(lintelGeo, goldMat);
    lintel.position.set(0, 3.65, this.halfD - 0.3);
    const doorGlow = new THREE.Mesh(doorGlowGeo, doorGlowMat);
    doorGlow.position.set(0, 1.65, this.halfD - 0.32);
    this.group.add(postL, postR, lintel, doorGlow);
    this.disposables.push(postGeo, lintelGeo, doorGlowGeo, doorGlowMat);

    // 8. Ceiling Dome Concentric Halo Rings above Hall Center
    for (const [r, tube, mat] of [
      [3.9, 0.12, goldMat],
      [2.65, 0.08, this.energyCyanMat],
      [1.5, 0.06, goldMat],
    ] as [number, number, THREE.Material][]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 48), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = H - 0.14;
      this.group.add(ring);
      this.disposables.push(ring.geometry);
    }

    // 9. Lighting Rig (House lights vs persistent crystal corner glow)
    this.ceilingFillLight = new THREE.PointLight(0xdbeafe, 24, 24, 1.15);
    this.ceilingFillLight.position.set(0, 6.8, 0.4);

    this.screenAmbientLight = new THREE.PointLight(0x60a5fa, 15, 16, 1.2);
    this.screenAmbientLight.position.set(0, 4.1, -3.5);

    this.westEmeraldLight = new THREE.PointLight(0x10b981, 20, 14, 1.25);
    this.westEmeraldLight.position.set(-5.1, 2.3, -0.35);

    this.consoleGlowLight = new THREE.PointLight(0x38bdf8, 8, 8, 1.4);
    this.consoleGlowLight.position.set(0, 1.5, -2.0);

    this.nwPurpleLight = new THREE.PointLight(0xa855f7, 8, 10, 1.35);
    this.nwPurpleLight.position.set(-5.8, 2.0, -3.6);

    this.nePurpleLight = new THREE.PointLight(0xa855f7, 8, 10, 1.35);
    this.nePurpleLight.position.set(5.8, 2.0, -3.6);

    this.swPurpleLight = new THREE.PointLight(0xa855f7, 8, 10, 1.35);
    this.swPurpleLight.position.set(-5.8, 2.0, 3.8);

    this.sePurpleLight = new THREE.PointLight(0xa855f7, 8, 10, 1.35);
    this.sePurpleLight.position.set(5.8, 2.0, 3.8);

    this.group.add(
      this.ceilingFillLight,
      this.screenAmbientLight,
      this.westEmeraldLight,
      this.consoleGlowLight,
      this.nwPurpleLight,
      this.nePurpleLight,
      this.swPurpleLight,
      this.sePurpleLight,
    );
  }

  /**
   * Giant Emerald Crystal Cluster on the West (left) wall = EXIT back to Hall 1.
   */
  private buildWestEmeraldExitAlcove() {
    const darkRockMat = new THREE.MeshStandardMaterial({
      map: this.textures.darkMarble,
      color: 0x111827,
      roughness: 0.42,
      metalness: 0.25,
    });
    this.disposables.push(darkRockMat);

    const alcove = new THREE.Group();
    alcove.position.copy(WEST_EXIT_CRYSTAL_POS);
    alcove.rotation.y = Math.PI / 2; // Facing East into the room

    const rocks: [number, number, number, number][] = [
      [0, 0.28, 0, 1.05],
      [-0.78, 0.22, 0.28, 0.65],
      [0.75, 0.22, 0.24, 0.68],
      [-0.38, 0.2, 0.68, 0.54],
      [0.42, 0.2, 0.64, 0.56],
      [0, 0.16, 0.92, 0.45],
    ];
    for (const [rx, ry, rz, rad] of rocks) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 0), darkRockMat);
      rock.scale.set(1.22, 0.65, 1.05);
      rock.position.set(rx, ry, rz);
      rock.rotation.set(rx * 0.4, rz * 0.7, rx * 0.3);
      alcove.add(rock);
      this.disposables.push(rock.geometry);
    }

    // Tall towering green emerald cluster shards
    this.exitMainShard = this.makeCrystalSpike(0.52, 3.55, this.emeraldMat);
    this.exitMainShard.position.set(0, 2.05, -0.1);
    this.exitMainShard.rotation.x = 0.08;
    alcove.add(this.exitMainShard);
    this.disposables.push(this.exitMainShard.geometry);

    const sideSpikes: [number, number, number, number, number, number, number][] = [
      [-0.58, 1.55, 0.14, 0.34, 2.45, 0.28, 0.12],
      [0.56, 1.62, 0.12, 0.35, 2.55, -0.26, 0.1],
      [-0.28, 1.25, 0.44, 0.25, 1.75, 0.18, 0.22],
      [0.32, 1.28, 0.42, 0.26, 1.82, -0.2, 0.2],
      [-0.86, 1.05, 0.38, 0.22, 1.4, 0.42, 0.18],
      [0.85, 1.08, 0.34, 0.22, 1.44, -0.4, 0.18],
      [0, 0.95, 0.62, 0.21, 1.25, 0.04, 0.28],
    ];
    for (const [sx, sy, sz, sr, sh, rz, rx] of sideSpikes) {
      const sp = this.makeCrystalSpike(sr, sh, this.emeraldMat);
      sp.position.set(sx, sy, sz);
      sp.rotation.set(rx, 0, rz);
      alcove.add(sp);
      this.disposables.push(sp.geometry);
    }

    // Invisible generous collider cylinder for raycast click/hover
    const colMat = new THREE.MeshBasicMaterial({ visible: false });
    this.exitCrystalCollider = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.48, 3.6, 12), colMat);
    this.exitCrystalCollider.position.set(0, 1.8, 0.25);
    alcove.add(this.exitCrystalCollider);
    this.disposables.push(colMat, this.exitCrystalCollider.geometry);

    // Floating Exit Sign Sprite above the giant green crystal cluster
    this.exitSignCanvas = document.createElement('canvas');
    this.exitSignCanvas.width = 512;
    this.exitSignCanvas.height = 128;
    this.exitSignCtx = this.exitSignCanvas.getContext('2d')!;
    this.exitSignTex = new THREE.CanvasTexture(this.exitSignCanvas);
    this.exitSignTex.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.SpriteMaterial({
      map: this.exitSignTex,
      transparent: true,
      depthWrite: false,
    });
    this.exitSignSprite = new THREE.Sprite(signMat);
    this.exitSignSprite.position.set(0, 4.15, 0.25);
    this.exitSignSprite.scale.set(2.35, 0.58, 1);
    alcove.add(this.exitSignSprite);
    this.disposables.push(this.exitSignTex, signMat);

    // Emerald sparkles rising around the giant West crystal
    const spCount = 38;
    const spPos = new Float32Array(spCount * 3);
    for (let i = 0; i < spCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.4 + Math.random() * 0.95;
      const by = 0.4 + Math.random() * 3.1;
      spPos[i * 3] = Math.cos(a) * r;
      spPos[i * 3 + 1] = by;
      spPos[i * 3 + 2] = Math.sin(a) * r * 0.65 + 0.2;
      this.exitSparkMeta.push({
        angle: a,
        radius: r,
        speed: 0.45 + Math.random() * 0.6,
        phase: Math.random() * Math.PI * 2,
        baseY: by,
      });
    }
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    const spMat = new THREE.PointsMaterial({
      size: 0.1,
      map: this.textures.dustParticle,
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.exitSparks = new THREE.Points(spGeo, spMat);
    this.exitSparks.xb = { pointerEvents: 'none' };
    alcove.add(this.exitSparks);
    this.disposables.push(spGeo, spMat);

    this.group.add(alcove);
    this.obstacles.push({ cx: WEST_EXIT_CRYSTAL_POS.x, cz: WEST_EXIT_CRYSTAL_POS.z, radius: 1.4 });
    this.redrawExitSign();
  }

  /**
   * Sculpted Holographic Control Console Lectern centered in front of the North Giant Screen.
   */
  private buildControlConsole() {
    const whiteMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.whiteMarble,
      roughness: 0.25,
      metalness: 0.12,
    });
    const darkMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.darkMarble,
      roughness: 0.22,
      metalness: 0.26,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: this.textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    this.textures.bindMaterialTex(goldMat, 'goldTex', ['map']);
    this.consoleScreenMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.8,
      roughness: 0.12,
      metalness: 0.15,
    });
    this.disposables.push(whiteMarbleMat, darkMarbleMat, goldMat, this.consoleScreenMat);

    const g = new THREE.Group();
    g.position.copy(CONSOLE_POS);

    // Tiered octagonal base
    const base1 = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.14, 0.92), darkMarbleMat);
    base1.position.y = 0.07;
    const baseRim = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 0.96), goldMat);
    baseRim.position.y = 0.16;

    // Pedestal trunk with vertical cyan strips
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.84, 0.56), darkMarbleMat);
    body.position.y = 0.6;
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.86, 0.62), whiteMarbleMat);
    wingL.position.set(-0.54, 0.61, 0);
    const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.86, 0.62), whiteMarbleMat);
    wingR.position.set(0.54, 0.61, 0);

    const stripGeo = new THREE.BoxGeometry(0.06, 0.66, 0.6);
    const stripL = new THREE.Mesh(stripGeo, this.energyCyanMat);
    stripL.position.set(-0.14, 0.58, 0);
    const stripR = new THREE.Mesh(stripGeo, this.energyCyanMat);
    stripR.position.set(0.14, 0.58, 0);

    // Sloped top console deck angled toward the sofa (South)
    const deck = new THREE.Group();
    deck.position.set(0, 1.08, 0);
    deck.rotation.x = 0.28;
    const tray = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.1, 0.78), darkMarbleMat);
    const trayRim = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.05, 0.84), goldMat);
    trayRim.position.y = -0.02;
    const screenPanel = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.04, 0.56), this.consoleScreenMat);
    screenPanel.position.y = 0.05;
    const holoBar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.12), this.emeraldMat);
    holoBar.position.set(0, 0.09, 0.14);
    deck.add(trayRim, tray, screenPanel, holoBar);

    const colMat = new THREE.MeshBasicMaterial({ visible: false });
    this.consoleCollider = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.5, 1.05), colMat);
    this.consoleCollider.position.y = 0.78;

    g.add(base1, baseRim, body, wingL, wingR, stripL, stripR, deck, this.consoleCollider);
    this.group.add(g);
    this.obstacles.push({ cx: CONSOLE_POS.x, cz: CONSOLE_POS.z, radius: 0.72 });

    this.disposables.push(
      base1.geometry,
      baseRim.geometry,
      body.geometry,
      wingL.geometry,
      wingR.geometry,
      stripGeo,
      tray.geometry,
      trayRim.geometry,
      screenPanel.geometry,
      holoBar.geometry,
      colMat,
      this.consoleCollider.geometry,
    );
  }

  /**
   * 4-Seat Ornate Sofa near the South wall facing North toward the screen +
   * 4 Floating Holographic Interactive Seat Icons directly above it.
   */
  private buildSofaAndSeatIcons() {
    const whiteMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.whiteMarble,
      roughness: 0.25,
      metalness: 0.12,
    });
    const darkMarbleMat = new THREE.MeshStandardMaterial({
      map: this.textures.darkMarble,
      roughness: 0.24,
      metalness: 0.24,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: this.textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    this.textures.bindMaterialTex(goldMat, 'goldTex', ['map']);
    const cushionMat = new THREE.MeshStandardMaterial({
      color: 0x16243f,
      roughness: 0.58,
      metalness: 0.08,
    });
    const cushionPipingMat = new THREE.MeshStandardMaterial({
      color: 0x263f6b,
      roughness: 0.5,
      metalness: 0.12,
    });
    this.disposables.push(whiteMarbleMat, darkMarbleMat, goldMat, cushionMat, cushionPipingMat);

    const sofa = new THREE.Group();
    sofa.position.set(0, 0, SOFA_Z);

    // Ornate marble & gold lower plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.86, 0.24, 1.04), darkMarbleMat);
    plinth.position.y = 0.12;
    const trimLower = new THREE.Mesh(new THREE.BoxGeometry(3.92, 0.06, 1.08), goldMat);
    trimLower.position.y = 0.26;
    const frameBody = new THREE.Mesh(new THREE.BoxGeometry(3.72, 0.24, 0.96), whiteMarbleMat);
    frameBody.position.y = 0.36;

    // Backrest spine wall (South side, so player sits facing North toward -Z screen)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(3.64, 0.56, 0.22), darkMarbleMat);
    backWall.position.set(0, 0.68, 0.38);
    const backTopTrim = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.07, 0.26), goldMat);
    backTopTrim.position.set(0, 0.98, 0.38);

    // Sculpted armrests & glowing vertical cyan strips on left/right corners
    const armGeo = new THREE.BoxGeometry(0.32, 0.72, 1.04);
    const armCapGeo = new THREE.BoxGeometry(0.36, 0.08, 1.08);
    const armGlowGeo = new THREE.BoxGeometry(0.08, 0.56, 0.06);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(armGeo, whiteMarbleMat);
      arm.position.set(sx * 1.82, 0.42, 0);
      const armCap = new THREE.Mesh(armCapGeo, goldMat);
      armCap.position.set(sx * 1.82, 0.78, 0);

      const gFront = new THREE.Mesh(armGlowGeo, this.energyCyanMat);
      gFront.position.set(sx * 1.82, 0.42, -0.53);
      const gBack = new THREE.Mesh(armGlowGeo, this.energyCyanMat);
      gBack.position.set(sx * 1.82, 0.42, 0.53);
      sofa.add(arm, armCap, gFront, gBack);
    }

    // Rear centered glowing blue diamond crystal emblem (matching blueprint sofa back!)
    const emblemGroup = new THREE.Group();
    emblemGroup.position.set(0, 0.5, 0.53);
    const emblemGold = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), goldMat);
    emblemGold.scale.set(1.0, 1.25, 0.28);
    const emblemGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), this.energyCyanMat);
    emblemGem.scale.set(1.0, 1.25, 0.36);
    emblemGem.position.z = 0.03;
    emblemGroup.add(emblemGold, emblemGem);

    // 4 Padded Navy Cobalt Seat & Back Cushions
    const seatCushGeo = new THREE.BoxGeometry(0.79, 0.16, 0.72);
    const backCushGeo = new THREE.BoxGeometry(0.79, 0.44, 0.16);
    for (let i = 0; i < SEAT_XS.length; i++) {
      const sx = SEAT_XS[i];
      const sc = new THREE.Mesh(seatCushGeo, cushionMat);
      sc.position.set(sx, 0.48, -0.04);
      const bc = new THREE.Mesh(backCushGeo, cushionPipingMat);
      bc.position.set(sx, 0.72, 0.22);
      bc.rotation.x = -0.14;
      sofa.add(sc, bc);
    }

    sofa.add(plinth, trimLower, frameBody, backWall, backTopTrim, emblemGroup);
    this.group.add(sofa);

    this.disposables.push(
      plinth.geometry,
      trimLower.geometry,
      frameBody.geometry,
      backWall.geometry,
      backTopTrim.geometry,
      armGeo,
      armCapGeo,
      armGlowGeo,
      emblemGold.geometry,
      emblemGem.geometry,
      seatCushGeo,
      backCushGeo,
    );

    // 4 Floating Interactive Seat Icons directly above the 4 cushions
    const iconGeo = new THREE.PlaneGeometry(0.42, 0.42);
    this.disposables.push(iconGeo);

    for (let i = 0; i < SEAT_XS.length; i++) {
      const sx = SEAT_XS[i];
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d')!;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;

      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(iconGeo, mat);
      const basePos = new THREE.Vector3(sx, 1.48, SOFA_Z);
      mesh.position.copy(basePos);
      mesh.userData.seatIndex = i;

      this.group.add(mesh);
      this.disposables.push(tex, mat);

      const entry: SeatIconEntry = {
        index: i,
        mesh,
        mat,
        canvas,
        ctx,
        tex,
        basePos,
        hovered: false,
        occupied: false,
      };
      this.seatIcons.push(entry);
      this.seatIconMeshes.push(mesh);
      this.redrawSeatIcon(entry);
    }
  }

  private redrawSeatIcon(s: SeatIconEntry) {
    const ctx = s.ctx;
    const w = s.canvas.width;
    const h = s.canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Outer hexagonal/rounded holographic card badge
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(14, 14, w - 28, h - 28, 34);
    if (s.occupied) {
      ctx.fillStyle = s.hovered ? 'rgba(16, 185, 129, 0.92)' : 'rgba(6, 78, 59, 0.88)';
      ctx.strokeStyle = '#6ee7b7';
    } else if (s.hovered) {
      ctx.fillStyle = 'rgba(14, 116, 144, 0.94)';
      ctx.strokeStyle = '#fde047';
    } else {
      ctx.fillStyle = 'rgba(8, 25, 56, 0.85)';
      ctx.strokeStyle = '#38bdf8';
    }
    ctx.fill();
    ctx.lineWidth = s.hovered ? 8 : 5;
    ctx.stroke();

    // Inner gold corner accent border
    ctx.strokeStyle = s.occupied ? '#34d399' : '#d4af5f';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(24, 24, w - 48, h - 48, 24);
    ctx.stroke();

    // Armchair / seat silhouette glyph
    const glyphCol = s.occupied ? '#ecfdf5' : s.hovered ? '#fef08a' : '#bae6fd';
    ctx.fillStyle = glyphCol;
    ctx.strokeStyle = glyphCol;
    ctx.lineWidth = 4;

    // Backrest
    ctx.beginPath();
    ctx.roundRect(82, 54, 92, 58, 12);
    ctx.fill();
    // Seat cushion
    ctx.beginPath();
    ctx.roundRect(72, 118, 112, 26, 8);
    ctx.fill();
    // Left & right armrests + legs
    ctx.beginPath();
    ctx.roundRect(56, 90, 18, 68, 7);
    ctx.roundRect(182, 90, 18, 68, 7);
    ctx.fill();

    // Seat number + localized action word
    ctx.fillStyle = s.occupied ? '#a7f3d0' : '#ffffff';
    ctx.font = 'bold 34px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = s.occupied
      ? i18n.lang.secret.historyStandAction
      : `${s.index + 1} · ${i18n.lang.secret.historySeatAction}`;
    ctx.fillText(label, w * 0.5, 200, w - 52);

    ctx.restore();
    s.tex.needsUpdate = true;
  }

  private buildGiantNorthScreen() {
    const screenW = 8.8;
    const screenH = 4.1;
    const zPos = -this.halfD + 0.38;
    const yPos = 3.75;

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.28,
      metalness: 0.78,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      map: this.textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    this.textures.bindMaterialTex(goldMat, 'goldTex', ['map']);
    this.disposables.push(frameMat, goldMat);

    const frameOuter = new THREE.Mesh(
      new THREE.BoxGeometry(screenW + 0.55, screenH + 0.55, 0.22),
      frameMat,
    );
    frameOuter.position.set(0, yPos, zPos - 0.08);

    const trimGlow = new THREE.Mesh(
      new THREE.BoxGeometry(screenW + 0.22, screenH + 0.22, 0.18),
      this.energyCyanMat,
    );
    trimGlow.position.set(0, yPos, zPos - 0.04);

    // Corner gold brackets
    const bracketGeo = new THREE.BoxGeometry(0.55, 0.55, 0.26);
    this.disposables.push(frameOuter.geometry, trimGlow.geometry, bracketGeo);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const b = new THREE.Mesh(bracketGeo, goldMat);
        b.position.set(
          sx * (screenW * 0.5 + 0.16),
          yPos + sy * (screenH * 0.5 + 0.16),
          zPos - 0.02,
        );
        this.group.add(b);
      }
    }

    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 1280;
    this.screenCanvas.height = 600;
    this.screenCtx = this.screenCanvas.getContext('2d')!;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenTex.anisotropy = 4;

    this.screenMat = new THREE.MeshBasicMaterial({
      map: this.screenTex,
    });
    const screenGeo = new THREE.PlaneGeometry(screenW, screenH);
    this.screenMesh = new THREE.Mesh(screenGeo, this.screenMat);
    this.screenMesh.position.set(0, yPos, zPos + 0.08);

    this.group.add(frameOuter, trimGlow, this.screenMesh);
    this.disposables.push(this.screenTex, this.screenMat, screenGeo);
    this.redrawScreenCanvas(0, true);
  }

  private updateScreenMaterial() {
    if (!this.screenMat) return;
    if (this.cinemaState === 'playing' && this.videoTex && this.videoLoadState === 'ready') {
      this.screenMat.map = this.videoTex;
    } else {
      this.screenMat.map = this.screenTex;
    }
    this.screenMat.needsUpdate = true;
  }

  private redrawScreenCanvas(elapsed: number, force = false) {
    if (!this.screenCtx) return;
    if (!force && this.cinemaState === 'playing' && this.videoTex && this.videoLoadState === 'ready') {
      return;
    }

    const ctx = this.screenCtx;
    const w = this.screenCanvas.width;
    const h = this.screenCanvas.height;

    // Deep holographic blue blueprint background
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, w * 0.65);
    bg.addColorStop(0, this.cinemaState === 'playing' ? '#0b2547' : '#081b38');
    bg.addColorStop(0.65, '#051126');
    bg.addColorStop(1, '#030816');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle astrolabe/blueprint grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1.5;
    for (let x = 80; x < w; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x, 28);
      ctx.lineTo(x, h - 28);
      ctx.stroke();
    }
    for (let y = 60; y < h; y += 60) {
      ctx.beginPath();
      ctx.moveTo(28, y);
      ctx.lineTo(w - 28, y);
      ctx.stroke();
    }

    // Concentric astrolabe rings
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 210, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
    ctx.beginPath();
    ctx.arc(0, 0, 155, elapsed * 0.35, elapsed * 0.35 + Math.PI * 1.4);
    ctx.stroke();
    ctx.restore();

    // Glowing holographic frame border
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.strokeStyle = '#d4af5f';
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 34, w - 68, h - 68);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const drawLoadingBar = (pct: number, label: string, indeterminate = false) => {
      const barW = 760;
      const barH = 26;
      const bx = (w - barW) * 0.5;
      const by = h * 0.72;
      const clampedPct = Math.max(0, Math.min(100, Math.round(pct)));

      const ringR = 26;
      const ringX = w * 0.5 - 220;
      const ringY = by - 52;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(ringX, ringY, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#34d399';
      ctx.lineCap = 'round';
      ctx.lineWidth = 5;
      ctx.beginPath();
      if (indeterminate) {
        const a0 = elapsed * 4.0;
        ctx.arc(ringX, ringY, ringR, a0, a0 + Math.PI * 1.15);
      } else {
        ctx.arc(ringX, ringY, ringR, -Math.PI / 2, -Math.PI / 2 + (clampedPct / 100) * Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 28px Inter, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${label}: ${clampedPct}%`, ringX + 44, ringY);
      ctx.textAlign = 'center';

      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fillRect(bx, by, barW, barH);

      if (indeterminate && clampedPct === 0) {
        const segW = 190;
        const pos = ((elapsed * 0.65) % 1) * (barW + segW) - segW;
        const grad = ctx.createLinearGradient(bx + pos, by, bx + pos + segW, by);
        grad.addColorStop(0, 'rgba(52, 211, 153, 0)');
        grad.addColorStop(0.5, '#34d399');
        grad.addColorStop(1, 'rgba(52, 211, 153, 0)');
        ctx.save();
        ctx.beginPath();
        ctx.rect(bx, by, barW, barH);
        ctx.clip();
        ctx.fillStyle = grad;
        ctx.fillRect(bx + pos, by, segW, barH);
        ctx.restore();
      } else {
        const fillW = (barW * clampedPct) / 100;
        const grad = ctx.createLinearGradient(bx, by, bx + Math.max(1, fillW), by);
        grad.addColorStop(0, '#0ea5e9');
        grad.addColorStop(1, '#34d399');
        ctx.fillStyle = grad;
        ctx.fillRect(bx, by, fillW, barH);
      }

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(bx, by, barW, barH);
    };

    if (this.cinemaState === 'dimming') {
      const rem = Math.max(0.1, HISTORY_DIM_DURATION_SEC - this.dimClock).toFixed(1);
      ctx.fillStyle = '#6ee7b7';
      ctx.font = 'bold 48px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.secret.historyScreenTitle, w * 0.5, h * 0.34, w - 140);

      ctx.fillStyle = '#bae6fd';
      ctx.font = '600 28px Inter, Arial, sans-serif';
      ctx.fillText(`${i18n.lang.secret.historyDimmingPrompt} (${rem}s)`, w * 0.5, h * 0.49, w - 140);

      if (this.videoLoadState !== 'none') {
        const prepPct =
          this.videoLoadState === 'loading'
            ? this.videoLoadPercent
            : Math.round(this.dimProgress * 100);
        drawLoadingBar(prepPct, i18n.lang.secret.historyVideoLoading, false);
      } else {
        ctx.fillStyle = '#fde68a';
        ctx.font = '600 30px Inter, Arial, sans-serif';
        ctx.fillText(i18n.lang.secret.historyVideoNoFile, w * 0.5, h * 0.67, w - 140);
      }
    } else if (this.cinemaState === 'playing') {
      const pulse = 0.72 + Math.sin(elapsed * 3.0) * 0.28;
      ctx.fillStyle = `rgba(52, 211, 153, ${pulse.toFixed(2)})`;
      ctx.font = 'bold 30px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.secret.historyScreenPlaying, w * 0.5, h * 0.24, w - 140);

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 54px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.secret.historyScreenTitle, w * 0.5, h * 0.45, w - 140);

      if (this.videoLoadState === 'error') {
        ctx.fillStyle = '#f87171';
        ctx.font = 'bold 30px Inter, Arial, sans-serif';
        ctx.fillText(i18n.lang.secret.historyVideoError, w * 0.5, h * 0.66, w - 140);
      } else if (this.videoLoadState === 'loading') {
        drawLoadingBar(this.videoLoadPercent, i18n.lang.secret.historyVideoLoading, false);
      } else {
        ctx.fillStyle = '#bae6fd';
        ctx.font = '600 26px Inter, Arial, sans-serif';
        ctx.fillText(i18n.lang.secret.historyScreenSub, w * 0.5, h * 0.64, w - 140);
      }
    } else {
      ctx.fillStyle = '#e0f2fe';
      ctx.font = 'bold 54px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.secret.historyScreenTitle, w * 0.5, h * 0.42, w - 140);

      ctx.fillStyle = '#6ee7b7';
      ctx.font = '600 26px Inter, Arial, sans-serif';
      ctx.fillText(i18n.lang.secret.historyScreenSub, w * 0.5, h * 0.57, w - 140);

      if (this.videoLoadState === 'loading') {
        drawLoadingBar(this.videoLoadPercent, i18n.lang.secret.historyVideoLoading, false);
      }
    }

    this.screenTex.needsUpdate = true;
  }

  private redrawExitSign() {
    if (!this.exitSignCtx) return;
    const ctx = this.exitSignCtx;
    const w = this.exitSignCanvas.width;
    const h = this.exitSignCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(4, 34, 26, 0.88)';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(14, 16, w - 28, h - 32, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 42px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(i18n.lang.secret.exitSign, w * 0.5, h * 0.52);
    this.exitSignTex.needsUpdate = true;
  }

  private applyDimmingFactor(dim: number) {
    const t = dim * dim * (3 - 2 * dim);

    this.ceilingFillLight.intensity = THREE.MathUtils.lerp(24, 0.8, t);
    this.screenAmbientLight.intensity = THREE.MathUtils.lerp(15, 4.4, t);
    this.energyCyanMat.emissiveIntensity = THREE.MathUtils.lerp(2.1, 0.25, t);
    this.consoleGlowLight.intensity = THREE.MathUtils.lerp(8, 2.2, t);
    this.consoleScreenMat.emissiveIntensity = THREE.MathUtils.lerp(1.8, 0.55, t);

    // West Exit Giant Emerald Crystal & Corner Purple Crystals stay gently illuminated
    this.westEmeraldLight.intensity = THREE.MathUtils.lerp(20, 7.5, t);
    this.nwPurpleLight.intensity = THREE.MathUtils.lerp(8, 2.6, t);
    this.nePurpleLight.intensity = THREE.MathUtils.lerp(8, 2.6, t);
    this.swPurpleLight.intensity = THREE.MathUtils.lerp(8, 2.4, t);
    this.sePurpleLight.intensity = THREE.MathUtils.lerp(8, 2.4, t);

    this.emeraldMat.emissiveIntensity = THREE.MathUtils.lerp(1.9, 0.92, t);
    this.purpleMat.emissiveIntensity = THREE.MathUtils.lerp(1.65, 0.65, t);
  }

  private makeCrystalSpike(radius: number, height: number, material: THREE.Material): THREE.Mesh {
    const topY = height * 0.5;
    const midY = height * 0.16;
    const botY = -height * 0.5;
    const sides = 6;
    const positions: number[] = [];
    const uvs: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;
      positions.push(0, topY, 0, x1, midY, z1, x0, midY, z0);
      uvs.push(0.5, 0.96, 0.82, 0.62, 0.18, 0.62);
      positions.push(0, botY, 0, x0, midY, z0, x1, midY, z1);
      uvs.push(0.5, 0.04, 0.18, 0.62, 0.82, 0.62);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, material);
  }

  public getFloorHeightAt(_x: number, _z: number): number {
    return 0;
  }

  public resolveMovement(
    prevX: number,
    prevZ: number,
    nextX: number,
    nextZ: number,
    playerRadius = 0.48,
    isSeated = false,
  ): { x: number; z: number } {
    const limX = this.halfW - playerRadius - 0.35;
    const limZ = this.halfD - playerRadius - 0.35;
    let rx = THREE.MathUtils.clamp(nextX, -limX, limX);
    let rz = THREE.MathUtils.clamp(nextZ, -limZ, limZ);

    // Keep clear of chamfered corners
    const cornerDiag = this.halfW + this.halfD - 2.25;
    if (Math.abs(rx) + Math.abs(rz) > cornerDiag) {
      if (Math.abs(prevX) + Math.abs(rz) <= cornerDiag) {
        rx = prevX;
      } else if (Math.abs(rx) + Math.abs(prevZ) <= cornerDiag) {
        rz = prevZ;
      } else {
        rx = prevX;
        rz = prevZ;
      }
    }

    for (const obs of this.obstacles) {
      const dx = rx - obs.cx;
      const dz = rz - obs.cz;
      const d = Math.hypot(dx, dz);
      const minD = obs.radius + playerRadius;
      if (d < minD && d > 0.0001) {
        rx = obs.cx + (dx / d) * minD;
        rz = obs.cz + (dz / d) * minD;
      }
    }

    // Ornate 4-seat sofa collision box when standing
    if (!isSeated) {
      const sMinX = -2.02 - playerRadius;
      const sMaxX = 2.02 + playerRadius;
      const sMinZ = SOFA_Z - 0.56 - playerRadius;
      const sMaxZ = SOFA_Z + 0.56 + playerRadius;
      if (rx > sMinX && rx < sMaxX && rz > sMinZ && rz < sMaxZ) {
        if (prevX <= sMinX || prevX >= sMaxX) {
          rx = prevX <= sMinX ? sMinX : sMaxX;
        } else {
          rz = prevZ <= (sMinZ + sMaxZ) * 0.5 ? sMinZ : sMaxZ;
        }
      }
    }

    return { x: rx, z: rz };
  }

  public isNearConsole(pos: THREE.Vector3, maxDist = 2.15): boolean {
    return Math.hypot(pos.x - CONSOLE_POS.x, pos.z - CONSOLE_POS.z) <= maxDist;
  }

  public isNearExit(pos: THREE.Vector3, maxDist = 2.25): boolean {
    return Math.hypot(pos.x - WEST_EXIT_CRYSTAL_POS.x, pos.z - WEST_EXIT_CRYSTAL_POS.z) <= maxDist;
  }

  public isPointingAtConsole(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    _raycaster.set(origin, dir);
    _raycaster.near = 0.1;
    _raycaster.far = 8.5;
    return _raycaster.intersectObject(this.consoleCollider, false).length > 0;
  }

  public raycastInteractive(origin: THREE.Vector3, dir: THREE.Vector3): HistoryInteractHit | null {
    _raycaster.set(origin, dir);
    _raycaster.near = 0.08;
    _raycaster.far = 11.5;

    const targets: THREE.Object3D[] = [
      ...this.seatIconMeshes,
      this.consoleCollider,
      this.exitCrystalCollider,
    ];
    // Allow clicking the giant screen directly when seated on the sofa
    if (this.occupiedSeatIdx !== null) {
      targets.push(this.screenMesh);
    }

    const hits = _raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const hitObj = hits[0].object;
    if (hitObj === this.exitCrystalCollider) return { kind: 'exit' };
    if (hitObj === this.consoleCollider || hitObj === this.screenMesh) return { kind: 'console' };
    if (typeof hitObj.userData.seatIndex === 'number') {
      return { kind: 'seat', index: hitObj.userData.seatIndex };
    }
    return null;
  }

  public updateRayHover(origin: THREE.Vector3, dir: THREE.Vector3): HistoryInteractHit | null {
    const hit = this.raycastInteractive(origin, dir);
    this.hoveredHit = hit;
    const hoverSeat = hit?.kind === 'seat' ? hit.index : -1;
    for (const s of this.seatIcons) {
      const h = s.index === hoverSeat;
      if (s.hovered !== h) {
        s.hovered = h;
        this.redrawSeatIcon(s);
      }
    }
    return hit;
  }

  public clearHover() {
    this.hoveredHit = null;
    for (const s of this.seatIcons) {
      if (s.hovered) {
        s.hovered = false;
        this.redrawSeatIcon(s);
      }
    }
  }

  public tryTouchSeatIconNear(handPos: THREE.Vector3, maxRadius = 0.34): number | null {
    let bestIdx: number | null = null;
    let bestD = maxRadius;
    for (const s of this.seatIcons) {
      const d = handPos.distanceTo(s.mesh.position);
      if (d < bestD) {
        bestD = d;
        bestIdx = s.index;
      }
    }
    return bestIdx;
  }

  public getBrowserPrompt(playerPos: THREE.Vector3, rayOrigin?: THREE.Vector3, rayDir?: THREE.Vector3): string {
    const hit =
      this.hoveredHit ?? (rayOrigin && rayDir ? this.raycastInteractive(rayOrigin, rayDir) : null);

    if (hit?.kind === 'seat') {
      if (this.occupiedSeatIdx === hit.index) {
        return i18n.lang.secret.historyStandPrompt;
      }
      return i18n.lang.secret.historySeatPrompt.replace('{n}', String(hit.index + 1));
    }
    if (hit?.kind === 'exit' || this.isNearExit(playerPos, 2.35)) {
      return i18n.lang.secret.historyExitPrompt;
    }
    if (hit?.kind === 'console' || this.isNearConsole(playerPos, 2.15)) {
      if (this.cinemaState === 'dimming') {
        return i18n.lang.secret.historyDimmingPrompt;
      }
      if (this.cinemaState === 'playing') {
        return i18n.lang.secret.historyCrystalRestorePrompt;
      }
      return i18n.lang.secret.historyCrystalPrompt;
    }
    if (this.occupiedSeatIdx !== null) {
      if (this.cinemaState === 'dimming') {
        return `${i18n.lang.secret.historyDimmingPrompt} · ${i18n.lang.secret.historyStandPrompt}`;
      }
      if (this.cinemaState === 'playing') {
        return `${i18n.lang.secret.historyCrystalRestorePrompt} · ${i18n.lang.secret.historyStandPrompt}`;
      }
      return `${i18n.lang.secret.historyConsolePrompt} · ${i18n.lang.secret.historyStandPrompt}`;
    }
    return '';
  }

  public update(
    elapsed: number,
    dt: number,
    vrHands?: {
      left: { pos: THREE.Vector3; triggerPressed: boolean };
      right: { pos: THREE.Vector3; triggerPressed: boolean };
    },
    onCrystalTriggered?: (state: HistoryCinemaState) => void,
    onExitTouch?: () => void,
    onSeatSelected?: (seatIdx: number) => void,
  ) {
    if (this.touchCooldown > 0) this.touchCooldown = Math.max(0, this.touchCooldown - dt);

    // 1. Animate floating seat icons gently above the 4 sofa cushions
    for (const s of this.seatIcons) {
      const bob = Math.sin(elapsed * 2.1 + s.index * 0.85) * 0.045;
      s.mesh.position.y = s.basePos.y + bob;
      const targetScale = s.hovered || s.occupied ? 1.14 : 1.0;
      const curScale = THREE.MathUtils.lerp(s.mesh.scale.x, targetScale, Math.min(1, dt * 12));
      s.mesh.scale.set(curScale, curScale, 1);
    }

    // 2. Animate West Giant Green Exit Crystal aura sparkles
    const spAttr = this.exitSparks.geometry.attributes.position as THREE.BufferAttribute;
    const spArr = spAttr.array as Float32Array;
    for (let i = 0; i < spAttr.count; i++) {
      const m = this.exitSparkMeta[i];
      let y = spArr[i * 3 + 1] + m.speed * dt;
      if (y > 3.6) y = 0.35;
      const a = m.angle + elapsed * 0.65 + m.phase;
      spArr[i * 3] = Math.cos(a) * m.radius;
      spArr[i * 3 + 1] = y;
      spArr[i * 3 + 2] = Math.sin(a) * m.radius * 0.65 + 0.2;
    }
    spAttr.needsUpdate = true;

    // 3. Cinema 3-second dimming & playback loop
    if (this.cinemaState === 'dimming') {
      this.dimClock += dt;
      this.dimProgress = THREE.MathUtils.clamp(this.dimClock / HISTORY_DIM_DURATION_SEC, 0, 1);
      this.applyDimmingFactor(this.dimProgress);

      this.screenRedrawAccum += dt;
      if (this.screenRedrawAccum >= 0.12) {
        this.screenRedrawAccum = 0;
        this.redrawScreenCanvas(elapsed, true);
      }

      if (this.dimClock >= HISTORY_DIM_DURATION_SEC) {
        this.cinemaState = 'playing';
        this.dimProgress = 1;
        this.applyDimmingFactor(1);
        this.updateScreenMaterial();
        if (this.videoElement && this.videoLoadState === 'ready') {
          this.playVideoSafe();
        } else {
          this.redrawScreenCanvas(elapsed, true);
        }
        onCrystalTriggered?.('playing');
      }
    } else if (
      (this.cinemaState === 'playing' && this.videoLoadState !== 'ready') ||
      this.videoLoadState === 'loading'
    ) {
      this.screenRedrawAccum += dt;
      if (this.screenRedrawAccum >= 0.08) {
        this.screenRedrawAccum = 0;
        this.redrawScreenCanvas(elapsed, true);
      }
    }

    // 4. VR direct hand poke detection on seat icons, console lectern & West giant exit crystal
    if (vrHands && this.touchCooldown <= 0) {
      const checkHand = (h: { pos: THREE.Vector3; triggerPressed: boolean }) => {
        if (h.pos.y < -50) return false;

        // Direct hand touch on any floating sofa seat icon
        const touchedSeat = this.tryTouchSeatIconNear(h.pos, 0.3);
        if (touchedSeat !== null && onSeatSelected) {
          this.touchCooldown = 0.7;
          onSeatSelected(touchedSeat);
          return true;
        }

        // Direct hand touch on control console lectern
        if (
          Math.hypot(h.pos.x - CONSOLE_POS.x, h.pos.z - CONSOLE_POS.z) <= 0.95 &&
          h.pos.y >= 0.7 &&
          h.pos.y <= 1.65
        ) {
          if (this.triggerCenterCrystal()) {
            onCrystalTriggered?.(this.cinemaState);
            return true;
          }
        }

        // Direct hand touch on giant West-wall green exit crystal cluster
        if (
          Math.hypot(h.pos.x - WEST_EXIT_CRYSTAL_POS.x, h.pos.z - WEST_EXIT_CRYSTAL_POS.z) < 1.65 &&
          h.pos.y >= 0.25 &&
          h.pos.y <= 3.5
        ) {
          this.touchCooldown = 0.8;
          onExitTouch?.();
          return true;
        }
        return false;
      };
      if (!checkHand(vrHands.left)) {
        checkHand(vrHands.right);
      }
    }
  }

  public dispose() {
    this.cleanupVideo();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
