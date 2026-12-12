import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

export type Ktx2TextureKey =
  | 'blueCrystalTex'
  | 'purpleCrystalTex'
  | 'columnTex'
  | 'corridorFloorTex'
  | 'corridorWallTex'
  | 'hallFloorTex'
  | 'rectWallTex'
  | 'spawnPodiumTopTex'
  | 'corridorColumnTex'
  | 'whiteVaseTex'
  | 'blackVaseTex'
  | 'goldTex';

type TexField = 'map' | 'emissiveMap';

interface BoundMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  fields: TexField[];
}

export interface ProceduralTexturePack {
  whiteMarble: THREE.CanvasTexture;
  darkMarble: THREE.CanvasTexture;
  floorTile: THREE.CanvasTexture;
  brushedGold: THREE.Texture;
  goldTex: THREE.Texture;
  magicStone: THREE.CanvasTexture;
  bannerTex: THREE.CanvasTexture;
  dustParticle: THREE.CanvasTexture;
  goldenDustParticle: THREE.CanvasTexture;
  blueCrystalTex: THREE.Texture;
  purpleCrystalTex: THREE.Texture;
  columnTex: THREE.Texture;
  corridorFloorTex: THREE.Texture;
  corridorWallTex: THREE.Texture;
  hallFloorTex: THREE.Texture;
  rectWallTex: THREE.Texture;
  spawnPodiumTopTex: THREE.Texture;
  corridorColumnTex: THREE.Texture;
  whiteVaseTex: THREE.Texture;
  blackVaseTex: THREE.Texture;
  bindMaterialTex: (
    mat: THREE.MeshStandardMaterial,
    key: Ktx2TextureKey,
    fields: TexField[],
  ) => void;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTexture(tex: THREE.CanvasTexture, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makePlaceholderTexture(
  r: number,
  g: number,
  b: number,
  wrapS: THREE.Wrapping,
  wrapT: THREE.Wrapping,
  repeatX = 1,
  repeatY = 1,
): THREE.DataTexture {
  const data = new Uint8Array([r, g, b, 255]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function drawMarbleVeins(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  veinColor: string,
  goldVeinColor: string,
  count: number,
) {
  for (let i = 0; i < count; i++) {
    ctx.beginPath();
    let x = Math.random() * w;
    let y = Math.random() * h;
    ctx.moveTo(x, y);
    const steps = 14;
    for (let s = 0; s < steps; s++) {
      x += (Math.random() - 0.35) * (w / 7);
      y += (Math.random() - 0.5) * (h / 7);
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i % 4 === 0 ? goldVeinColor : veinColor;
    ctx.lineWidth = i % 4 === 0 ? 1.4 : 0.8 + Math.random() * 1.8;
    ctx.stroke();
  }
}

export function createProceduralTextures(renderer?: THREE.WebGLRenderer): ProceduralTexturePack {
  // 1. White veined marble (walls & columns)
  const [wc, wctx] = makeCanvas(512, 512);
  wctx.fillStyle = '#e7ebf2';
  wctx.fillRect(0, 0, 512, 512);
  const wGrad = wctx.createLinearGradient(0, 0, 512, 512);
  wGrad.addColorStop(0, 'rgba(255,255,255,0.4)');
  wGrad.addColorStop(0.5, 'rgba(210,220,235,0.25)');
  wGrad.addColorStop(1, 'rgba(235,240,248,0.4)');
  wctx.fillStyle = wGrad;
  wctx.fillRect(0, 0, 512, 512);
  drawMarbleVeins(wctx, 512, 512, 'rgba(130, 148, 175, 0.34)', 'rgba(198, 160, 82, 0.28)', 22);
  wctx.strokeStyle = 'rgba(186, 150, 74, 0.45)';
  wctx.lineWidth = 4;
  wctx.strokeRect(8, 8, 496, 496);
  const whiteMarble = configureTexture(new THREE.CanvasTexture(wc), 1, 1);

  // 2. Dark obsidian veined marble
  const [dc, dctx] = makeCanvas(512, 512);
  dctx.fillStyle = '#181e2c';
  dctx.fillRect(0, 0, 512, 512);
  drawMarbleVeins(dctx, 512, 512, 'rgba(90, 120, 165, 0.26)', 'rgba(212, 175, 95, 0.32)', 24);
  dctx.strokeStyle = 'rgba(212, 175, 95, 0.55)';
  dctx.lineWidth = 4;
  dctx.strokeRect(6, 6, 500, 500);
  const darkMarble = configureTexture(new THREE.CanvasTexture(dc), 1, 1);

  // 3. Floor inlay tile (white+dark marble octagonal border with cyan-gold filigree)
  const [fc, fctx] = makeCanvas(512, 512);
  fctx.fillStyle = '#1b2232';
  fctx.fillRect(0, 0, 512, 512);
  drawMarbleVeins(fctx, 512, 512, 'rgba(120, 145, 185, 0.25)', 'rgba(212, 175, 95, 0.25)', 18);
  fctx.strokeStyle = '#dde4ef';
  fctx.lineWidth = 22;
  fctx.strokeRect(16, 16, 480, 480);
  fctx.strokeStyle = '#d4af5f';
  fctx.lineWidth = 5;
  fctx.strokeRect(32, 32, 448, 448);
  fctx.strokeStyle = '#38bdf8';
  fctx.lineWidth = 3;
  fctx.strokeRect(42, 42, 428, 428);
  fctx.save();
  fctx.translate(256, 256);
  fctx.strokeStyle = 'rgba(212, 175, 95, 0.65)';
  fctx.lineWidth = 3;
  fctx.beginPath();
  fctx.arc(0, 0, 90, 0, Math.PI * 2);
  fctx.stroke();
  fctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  fctx.beginPath();
  fctx.arc(0, 0, 62, 0, Math.PI * 2);
  fctx.stroke();
  fctx.restore();
  const floorTile = configureTexture(new THREE.CanvasTexture(fc), 4, 4);

  // 4. Magic Stone
  const [mc, mctx] = makeCanvas(512, 512);
  mctx.fillStyle = '#242936';
  mctx.fillRect(0, 0, 512, 512);
  drawMarbleVeins(mctx, 512, 512, 'rgba(139, 92, 246, 0.65)', 'rgba(56, 189, 248, 0.55)', 28);
  const magicStone = configureTexture(new THREE.CanvasTexture(mc), 1, 1);

  // 6. Royal cobalt banner with golden star emblem
  const [bc, bctx] = makeCanvas(256, 512);
  const bGrad = bctx.createLinearGradient(0, 0, 0, 512);
  bGrad.addColorStop(0, '#162c66');
  bGrad.addColorStop(0.5, '#1e3a8a');
  bGrad.addColorStop(1, '#111f4a');
  bctx.fillStyle = bGrad;
  bctx.fillRect(0, 0, 256, 512);
  bctx.strokeStyle = '#e2be69';
  bctx.lineWidth = 10;
  bctx.strokeRect(10, 10, 236, 492);
  bctx.save();
  bctx.translate(128, 220);
  bctx.strokeStyle = '#e2be69';
  bctx.fillStyle = '#38bdf8';
  bctx.lineWidth = 4;
  bctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? 58 : 20;
    if (i === 0) bctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else bctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  bctx.closePath();
  bctx.fill();
  bctx.stroke();
  bctx.restore();
  const bannerTex = configureTexture(new THREE.CanvasTexture(bc), 1, 1);

  // 7. Soft glowing dust particle sprite
  const [pc, pctx] = makeCanvas(64, 64);
  const pGrad = pctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  pGrad.addColorStop(0, 'rgba(215, 242, 255, 1)');
  pGrad.addColorStop(0.35, 'rgba(96, 195, 255, 0.7)');
  pGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  pctx.fillStyle = pGrad;
  pctx.fillRect(0, 0, 64, 64);
  const dustParticle = new THREE.CanvasTexture(pc);
  dustParticle.colorSpace = THREE.SRGBColorSpace;

  // 7b. Fine golden dust particle sprite for spawn light columns
  const [gpc, gpctx] = makeCanvas(64, 64);
  const gpGrad = gpctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gpGrad.addColorStop(0, 'rgba(255, 252, 232, 1)');
  gpGrad.addColorStop(0.28, 'rgba(253, 224, 71, 0.92)');
  gpGrad.addColorStop(0.65, 'rgba(245, 158, 11, 0.35)');
  gpGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  gpctx.fillStyle = gpGrad;
  gpctx.fillRect(0, 0, 64, 64);
  const goldenDustParticle = new THREE.CanvasTexture(gpc);
  goldenDustParticle.colorSpace = THREE.SRGBColorSpace;

  // 8. GPU-compressed KTX2 textures (with automatic fallback to PNG/JPG)
  const ktxSpecs: Record<
    Ktx2TextureKey,
    {
      ktx2: string;
      fallback: string;
      wrapS: THREE.Wrapping;
      wrapT: THREE.Wrapping;
      repeatX: number;
      repeatY: number;
      placeholderRGB: [number, number, number];
    }
  > = {
    blueCrystalTex: {
      ktx2: '/assets/ktx2/blue_crystal.ktx2',
      fallback: '/assets/aistudio/445_9e86159c.jpg',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [56, 189, 248],
    },
    purpleCrystalTex: {
      ktx2: '/assets/ktx2/purple_crystal.ktx2',
      fallback: '/assets/aistudio/5564556_c72a14fa.jpg',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [168, 85, 247],
    },
    columnTex: {
      ktx2: '/assets/ktx2/column_pillar.ktx2',
      fallback: '/assets/aistudio/77869_3657a92d.jpg',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1,
      repeatY: 3,
      placeholderRGB: [40, 82, 160],
    },
    corridorFloorTex: {
      ktx2: '/assets/ktx2/corridor_floor.ktx2',
      fallback: '/assets/aistudio/Pol_006_66c33a7d.png',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [32, 42, 66],
    },
    corridorWallTex: {
      ktx2: '/assets/ktx2/corridor_wall.ktx2',
      fallback: '/assets/aistudio/Elegante_Marmoroberfl_che_mit_feinen_Adern_354be4f1.png',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [224, 224, 228],
    },
    hallFloorTex: {
      ktx2: '/assets/ktx2/hall_floor.ktx2',
      fallback: '/assets/aistudio/Pol_100Black_db0ecee6.jpg',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [22, 26, 38],
    },
    rectWallTex: {
      ktx2: '/assets/ktx2/rect_wall.ktx2',
      fallback: '/assets/aistudio/____________1_43e5ac1c.jpg',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [36, 54, 96],
    },
    spawnPodiumTopTex: {
      ktx2: '/assets/ktx2/spawn_podium_top.ktx2',
      fallback: '/assets/aistudio/Spaun_001_f2476463.png',
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [48, 92, 180],
    },
    corridorColumnTex: {
      ktx2: '/assets/ktx2/corridor_column.ktx2',
      fallback: '/assets/aistudio/________________________________________323c7f77.png',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [32, 68, 148],
    },
    whiteVaseTex: {
      ktx2: '/assets/ktx2/vase_white.ktx2',
      fallback: '/assets/aistudio/___________2f7d05a8.png',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [220, 225, 234],
    },
    blackVaseTex: {
      ktx2: '/assets/ktx2/vase_black.ktx2',
      fallback: '/assets/aistudio/____________42076cdf.png',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [28, 34, 48],
    },
    goldTex: {
      ktx2: '/assets/ktx2/gold_11.ktx2',
      fallback: '/assets/aistudio/Gold11_fca1baf1.png',
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      repeatX: 1,
      repeatY: 1,
      placeholderRGB: [212, 168, 72],
    },
  };

  const boundMaterials = new Map<Ktx2TextureKey, BoundMaterialEntry[]>();
  const externalTextures = new Map<Ktx2TextureKey, THREE.Texture>();

  for (const key of Object.keys(ktxSpecs) as Ktx2TextureKey[]) {
    const s = ktxSpecs[key];
    boundMaterials.set(key, []);
    externalTextures.set(
      key,
      makePlaceholderTexture(
        s.placeholderRGB[0],
        s.placeholderRGB[1],
        s.placeholderRGB[2],
        s.wrapS,
        s.wrapT,
        s.repeatX,
        s.repeatY,
      ),
    );
  }

  let ktx2Loader: KTX2Loader | null = null;
  let disposed = false;

  const pack: ProceduralTexturePack = {
    whiteMarble,
    darkMarble,
    floorTile,
    brushedGold: externalTextures.get('goldTex')!,
    goldTex: externalTextures.get('goldTex')!,
    magicStone,
    bannerTex,
    dustParticle,
    goldenDustParticle,
    blueCrystalTex: externalTextures.get('blueCrystalTex')!,
    purpleCrystalTex: externalTextures.get('purpleCrystalTex')!,
    columnTex: externalTextures.get('columnTex')!,
    corridorFloorTex: externalTextures.get('corridorFloorTex')!,
    corridorWallTex: externalTextures.get('corridorWallTex')!,
    hallFloorTex: externalTextures.get('hallFloorTex')!,
    rectWallTex: externalTextures.get('rectWallTex')!,
    spawnPodiumTopTex: externalTextures.get('spawnPodiumTopTex')!,
    corridorColumnTex: externalTextures.get('corridorColumnTex')!,
    whiteVaseTex: externalTextures.get('whiteVaseTex')!,
    blackVaseTex: externalTextures.get('blackVaseTex')!,
    bindMaterialTex: (mat, key, fields) => {
      const currentTex = externalTextures.get(key)!;
      for (const f of fields) {
        mat[f] = currentTex;
      }
      mat.needsUpdate = true;
      boundMaterials.get(key)!.push({ mat, fields });
    },
    dispose: () => {
      disposed = true;
      whiteMarble.dispose();
      darkMarble.dispose();
      floorTile.dispose();
      magicStone.dispose();
      bannerTex.dispose();
      dustParticle.dispose();
      goldenDustParticle.dispose();
      for (const tex of externalTextures.values()) {
        tex.dispose();
      }
      externalTextures.clear();
      boundMaterials.clear();
      ktx2Loader?.dispose();
      ktx2Loader = null;
    },
  };

  const applyLoadedTexture = (key: Ktx2TextureKey, loadedTex: THREE.Texture) => {
    if (disposed) {
      loadedTex.dispose();
      return;
    }
    const spec = ktxSpecs[key];
    loadedTex.colorSpace = THREE.SRGBColorSpace;
    loadedTex.wrapS = spec.wrapS;
    loadedTex.wrapT = spec.wrapT;
    loadedTex.repeat.set(spec.repeatX, spec.repeatY);
    loadedTex.minFilter =
      loadedTex.mipmaps && loadedTex.mipmaps.length > 1
        ? THREE.LinearMipmapLinearFilter
        : THREE.LinearFilter;
    loadedTex.magFilter = THREE.LinearFilter;
    loadedTex.anisotropy = 4;
    loadedTex.needsUpdate = true;

    const prev = externalTextures.get(key);
    externalTextures.set(key, loadedTex);
    pack[key] = loadedTex;
    if (key === 'goldTex') {
      pack.brushedGold = loadedTex;
    }

    const bindings = boundMaterials.get(key);
    if (bindings) {
      for (const { mat, fields } of bindings) {
        for (const f of fields) {
          mat[f] = loadedTex;
        }
        mat.needsUpdate = true;
      }
    }
    prev?.dispose();
  };

  const fallbackLoader = new THREE.TextureLoader();
  if (renderer) {
    ktx2Loader = new KTX2Loader();
    ktx2Loader.setTranscoderPath('/basis/');
    ktx2Loader.detectSupport(renderer);
  }

  for (const key of Object.keys(ktxSpecs) as Ktx2TextureKey[]) {
    const spec = ktxSpecs[key];
    if (ktx2Loader) {
      ktx2Loader.load(
        spec.ktx2,
        (compressedTex) => applyLoadedTexture(key, compressedTex),
        undefined,
        () => {
          if (disposed) return;
          fallbackLoader.load(spec.fallback, (tex) => applyLoadedTexture(key, tex));
        },
      );
    } else {
      fallbackLoader.load(spec.fallback, (tex) => applyLoadedTexture(key, tex));
    }
  }

  return pack;
}

export function createAdScreenTexture(text: string, vertical: boolean): THREE.CanvasTexture {
  const w = vertical ? 512 : 1024;
  const h = vertical ? 820 : 580;
  const [c, ctx] = makeCanvas(w, h);

  // Deep holographic blue background
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#091836');
  bg.addColorStop(0.5, '#0f2b5c');
  bg.addColorStop(1, '#08152e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle sci-fi grid lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.lineWidth = 1.5;
  const step = 48;
  for (let x = 0; x < w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Glowing frame
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = '#d4af5f';
  ctx.lineWidth = 3;
  ctx.strokeRect(30, 30, w - 60, h - 60);

  // Header badge
  ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.fillRect(w * 0.2, 54, w * 0.6, 44);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 22px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ELIAR · HOLOGRAM DISPLAY', w / 2, 76);

  // Wrapped main message
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 18;
  const fontSize = vertical ? 44 : 54;
  ctx.font = `bold ${fontSize}px Inter, Arial, sans-serif`;
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  const maxWidth = w - 110;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const lh = fontSize * 1.3;
  const startY = h / 2 - ((lines.length - 1) * lh) / 2 + 12;
  lines.forEach((l, i) => {
    ctx.fillText(l, w / 2, startY + i * lh);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createLanguageCubeTexture(code: string, label: string, accent: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const bg = ctx.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, '#0f1c3a');
  bg.addColorStop(1, '#192f60');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 232, 232);

  ctx.strokeStyle = '#d4af5f';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 208, 208);

  ctx.fillStyle = accent;
  ctx.font = 'bold 68px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code.toUpperCase(), 128, 108);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px Inter, Arial, sans-serif';
  ctx.fillText(label, 128, 178);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
