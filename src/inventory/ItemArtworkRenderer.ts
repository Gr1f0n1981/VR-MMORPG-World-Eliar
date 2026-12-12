import { i18n } from '../i18n/translations';
import {
  AchievementCategory,
  AchievementId,
  CardThemeKind,
  getAchievementDefinition,
  ItemCardMeta,
  RARITY_COLORS,
  RpgItem,
  WeaponKind,
} from './PlayerRpgSystem';

const USER_ART_URLS: Record<string, string> = {
  slime_core: '/assets/aistudio/____________________________fe55579a.png',
  crystal_strength_small: '/assets/aistudio/_______________________________RPG-______dd8019e3.png',
  slime_piece: '/assets/aistudio/________________________________18a93565.png',
  moon_grass: '/assets/aistudio/____________________________730eeadd.png',
  book_aether_gather: '/assets/aistudio/___________________________2a8e53f3.png',
};

const loadedImages: Record<string, HTMLImageElement> = {};
const artLoadListeners = new Set<() => void>();
let preloadStarted = false;

export function ensureItemArtPreloaded() {
  if (preloadStarted || typeof Image === 'undefined') return;
  preloadStarted = true;
  for (const [key, url] of Object.entries(USER_ART_URLS)) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      for (const cb of artLoadListeners) cb();
    };
    img.src = url;
    loadedImages[key] = img;
  }
}

export function onItemArtworkLoaded(cb: () => void): () => void {
  ensureItemArtPreloaded();
  artLoadListeners.add(cb);
  return () => artLoadListeners.delete(cb);
}

interface ThemeColors {
  edgeGlow: string;
  edgeBright: string;
  edgeMid: string;
  edgeDark: string;
  bezelBlue: string;
  bezelGold: string;
  bezelGoldDark: string;
  innerGlow: string;
}

const CARD_THEMES: Record<CardThemeKind, ThemeColors> = {
  emerald: {
    edgeGlow: '#22c55e',
    edgeBright: '#86efac',
    edgeMid: '#16a34a',
    edgeDark: '#052e16',
    bezelBlue: '#38bdf8',
    bezelGold: '#fbbf24',
    bezelGoldDark: '#92400e',
    innerGlow: 'rgba(34, 197, 94, 0.25)',
  },
  crimson: {
    edgeGlow: '#ef4444',
    edgeBright: '#fca5a5',
    edgeMid: '#dc2626',
    edgeDark: '#450a0a',
    bezelBlue: '#38bdf8',
    bezelGold: '#fbbf24',
    bezelGoldDark: '#92400e',
    innerGlow: 'rgba(239, 68, 68, 0.24)',
  },
  amber: {
    edgeGlow: '#f59e0b',
    edgeBright: '#fde68a',
    edgeMid: '#d97706',
    edgeDark: '#451a03',
    bezelBlue: '#38bdf8',
    bezelGold: '#fcd34d',
    bezelGoldDark: '#78350f',
    innerGlow: 'rgba(245, 158, 11, 0.24)',
  },
  arcane: {
    edgeGlow: '#a855f7',
    edgeBright: '#e9d5ff',
    edgeMid: '#9333ea',
    edgeDark: '#2e1065',
    bezelBlue: '#60a5fa',
    bezelGold: '#fbbf24',
    bezelGoldDark: '#78350f',
    innerGlow: 'rgba(168, 85, 247, 0.24)',
  },
  cyan: {
    edgeGlow: '#38bdf8',
    edgeBright: '#bae6fd',
    edgeMid: '#0284c7',
    edgeDark: '#082f49',
    bezelBlue: '#38bdf8',
    bezelGold: '#fbbf24',
    bezelGoldDark: '#78350f',
    innerGlow: 'rgba(56, 189, 248, 0.24)',
  },
};

function drawSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.fill();
  ctx.restore();
}

function drawFacetedGem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  topLeft: string,
  topRight: string,
  botLeft: string,
  botRight: string,
  glowColor: string,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 12;

  ctx.fillStyle = topLeft;
  ctx.beginPath();
  ctx.moveTo(0, -ry);
  ctx.lineTo(0, 0);
  ctx.lineTo(-rx, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = topRight;
  ctx.beginPath();
  ctx.moveTo(0, -ry);
  ctx.lineTo(rx, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = botLeft;
  ctx.beginPath();
  ctx.moveTo(-rx, 0);
  ctx.lineTo(0, 0);
  ctx.lineTo(0, ry);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = botRight;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(rx, 0);
  ctx.lineTo(0, ry);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -ry);
  ctx.lineTo(rx, 0);
  ctx.lineTo(0, ry);
  ctx.lineTo(-rx, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a rich, square framed item illustration at (x, y, size, size).
 * Used BOTH inside the floating RPG Loot/Inspect Cards AND inside 5x6 Inventory Grid Cells
 * so every inventory icon matches its full card artwork 1-to-1!
 */
export function drawSquareItemArt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  item: Pick<RpgItem, 'templateId' | 'weaponKind' | 'accentColor' | 'allowedSlots'>,
  radius = 12,
) {
  ensureItemArtPreloaded();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, radius);
  ctx.clip();

  // Check if one of the user's reference card artworks applies directly
  const refImgKey =
    item.templateId === 'slime_core'
      ? 'slime_core'
      : item.templateId === 'slime_piece'
        ? 'slime_piece'
        : item.templateId === 'moon_grass'
          ? 'moon_grass'
          : item.templateId === 'book_aether_gather'
            ? 'book_aether_gather'
            : item.templateId.startsWith('crystal_strength')
              ? 'crystal_strength_small'
              : null;

  const refImg = refImgKey ? loadedImages[refImgKey] : undefined;
  if (refImg && refImg.complete && refImg.naturalWidth > 0) {
    // Exact inner square art window inside the 941x1672 reference card PNGs
    ctx.drawImage(refImg, 132, 246, 677, 622, x, y, size, size);
    if (item.templateId.startsWith('crystal_magic')) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.fillRect(x, y, size, size);
    }
    ctx.restore();
    return;
  }

  // Procedural high-detail painted square artwork matching the exact style of the 3 reference cards
  const cx = x + size * 0.5;
  const cy = y + size * 0.5;
  const s = size * 0.5;

  const bgGrad = ctx.createRadialGradient(cx, cy * 0.96, s * 0.08, cx, cy, s * 1.35);
  if (item.templateId === 'slime_core' || item.templateId === 'slime_piece') {
    bgGrad.addColorStop(0, '#14532d');
    bgGrad.addColorStop(0.5, '#062c1b');
    bgGrad.addColorStop(1, '#020b07');
  } else if (item.templateId.startsWith('crystal_strength') || item.weaponKind === 'orb') {
    bgGrad.addColorStop(0, '#450a0a');
    bgGrad.addColorStop(0.55, '#1f080d');
    bgGrad.addColorStop(1, '#070308');
  } else if (item.weaponKind === 'mace' || item.weaponKind === 'axe') {
    bgGrad.addColorStop(0, '#422006');
    bgGrad.addColorStop(0.55, '#1c1008');
    bgGrad.addColorStop(1, '#07070c');
  } else if (item.weaponKind === 'staff') {
    bgGrad.addColorStop(0, '#3b0764');
    bgGrad.addColorStop(0.55, '#170a2b');
    bgGrad.addColorStop(1, '#060512');
  } else if (item.templateId.startsWith('book_')) {
    bgGrad.addColorStop(0, '#4c1d95');
    bgGrad.addColorStop(0.55, '#1e1038');
    bgGrad.addColorStop(1, '#090414');
  } else if (item.weaponKind === 'bow' || item.templateId === 'arrows' || item.templateId.startsWith('bag_')) {
    bgGrad.addColorStop(0, '#064e3b');
    bgGrad.addColorStop(0.55, '#082621');
    bgGrad.addColorStop(1, '#030d0b');
  } else {
    bgGrad.addColorStop(0, '#0c2d48');
    bgGrad.addColorStop(0.55, '#0b162c');
    bgGrad.addColorStop(1, '#030712');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(x, y, size, size);

  // Subtle dark jagged stone floor silhouette at bottom (matches reference cards!)
  ctx.fillStyle = 'rgba(2, 6, 16, 0.72)';
  ctx.beginPath();
  ctx.moveTo(x, y + size);
  ctx.lineTo(x, y + size * 0.84);
  ctx.lineTo(x + size * 0.22, y + size * 0.78);
  ctx.lineTo(x + size * 0.45, y + size * 0.85);
  ctx.lineTo(x + size * 0.72, y + size * 0.77);
  ctx.lineTo(x + size, y + size * 0.84);
  ctx.lineTo(x + size, y + size);
  ctx.closePath();
  ctx.fill();

  // Atmospheric radial aura behind item
  const aura = ctx.createRadialGradient(cx, cy, s * 0.04, cx, cy, s * 0.88);
  aura.addColorStop(0, item.accentColor + 'aa');
  aura.addColorStop(0.45, item.accentColor + '33');
  aura.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(x, y, size, size);

  // Ambient floating magic motes
  const moteOffsets: [number, number, number][] = [
    [-0.58, -0.52, 0.045],
    [0.54, -0.44, 0.04],
    [-0.48, 0.46, 0.035],
    [0.56, 0.36, 0.05],
    [0.12, -0.64, 0.038],
  ];
  for (const [ox, oy, mr] of moteOffsets) {
    drawSparkle(ctx, cx + ox * s, cy + oy * s, mr * s * 2.2, '#ffffffcc');
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = item.accentColor;
  ctx.shadowBlur = Math.max(8, size * 0.08);

  if (item.templateId === 'slime_core') {
    const g = ctx.createRadialGradient(-s * 0.2, -s * 0.22, s * 0.04, 0, 0, s * 0.62);
    g.addColorStop(0, '#ecfccb');
    g.addColorStop(0.35, '#4ade80');
    g.addColorStop(0.8, '#15803d');
    g.addColorStop(1, '#052e16');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.56, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(-s * 0.18, -s * 0.22, s * 0.14, s * 0.08, -0.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (item.templateId === 'slime_piece') {
    const g = ctx.createLinearGradient(-s * 0.4, -s * 0.5, s * 0.5, s * 0.5);
    g.addColorStop(0, '#bef264');
    g.addColorStop(0.5, '#22c55e');
    g.addColorStop(1, '#14532d');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(s * 0.18, -s * 0.55);
    ctx.quadraticCurveTo(s * 0.6, -s * 0.1, s * 0.36, s * 0.44);
    ctx.quadraticCurveTo(-s * 0.15, s * 0.52, -s * 0.52, s * 0.18);
    ctx.quadraticCurveTo(-s * 0.35, -s * 0.28, s * 0.18, -s * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#dcfce7';
    ctx.lineWidth = Math.max(1.5, s * 0.03);
    ctx.stroke();
  } else if (item.templateId.startsWith('crystal_')) {
    const isMagic = item.templateId.includes('magic');
    drawFacetedGem(
      ctx,
      0,
      0,
      s * 0.38,
      s * 0.62,
      isMagic ? '#bae6fd' : '#fecaca',
      isMagic ? '#38bdf8' : '#ef4444',
      isMagic ? '#0284c7' : '#b91c1c',
      isMagic ? '#0c4a6e' : '#450a0a',
      isMagic ? '#38bdf8' : '#ef4444',
    );
  } else if (item.templateId === 'arrows') {
    ctx.rotate(-0.65);
    for (const off of [-s * 0.22, 0, s * 0.22]) {
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = Math.max(2, s * 0.06);
      ctx.beginPath();
      ctx.moveTo(off, -s * 0.42);
      ctx.lineTo(off, s * 0.62);
      ctx.stroke();
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(off, -s * 0.72);
      ctx.lineTo(off + s * 0.11, -s * 0.38);
      ctx.lineTo(off - s * 0.11, -s * 0.38);
      ctx.closePath();
      ctx.fill();
    }
  } else if (item.templateId.startsWith('book_')) {
    const isGather = item.templateId === 'book_aether_gather';
    ctx.rotate(-0.14);
    // Book spine & dark backing
    ctx.fillStyle = '#1e1b4b';
    ctx.beginPath();
    ctx.roundRect(-s * 0.56, -s * 0.66, s * 1.12, s * 1.32, s * 0.08);
    ctx.fill();

    // Glowing parchment pages edge
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.roundRect(-s * 0.44, -s * 0.62, s * 0.96, s * 1.24, s * 0.06);
    ctx.fill();

    // Rich ornate leather cover (purple-indigo for Aether Gather, royal amber-plum for Summon)
    const covGrad = ctx.createLinearGradient(-s * 0.52, -s * 0.64, s * 0.48, s * 0.64);
    if (isGather) {
      covGrad.addColorStop(0, '#7e22ce');
      covGrad.addColorStop(0.5, '#4c1d95');
      covGrad.addColorStop(1, '#2e1065');
    } else {
      covGrad.addColorStop(0, '#b45309');
      covGrad.addColorStop(0.5, '#6b21a8');
      covGrad.addColorStop(1, '#311042');
    }
    ctx.fillStyle = covGrad;
    ctx.beginPath();
    ctx.roundRect(-s * 0.54, -s * 0.66, s * 0.96, s * 1.32, s * 0.07);
    ctx.fill();

    // Gold filigree border & corner clasps
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(2, s * 0.045);
    ctx.strokeRect(-s * 0.44, -s * 0.56, s * 0.78, s * 1.12);

    ctx.fillStyle = '#fde047';
    for (const [cxOff, cyOff] of [
      [-s * 0.48, -s * 0.6],
      [s * 0.34, -s * 0.6],
      [-s * 0.48, s * 0.52],
      [s * 0.34, s * 0.52],
    ]) {
      ctx.fillRect(cxOff, cyOff, s * 0.1, s * 0.08);
    }

    // Center arcane emblem
    const orbG = ctx.createRadialGradient(-s * 0.05, 0, s * 0.02, -s * 0.05, 0, s * 0.32);
    orbG.addColorStop(0, '#fef08a');
    orbG.addColorStop(0.45, isGather ? '#d084ff' : '#fbbf24');
    orbG.addColorStop(1, 'rgba(168, 85, 247, 0)');
    ctx.fillStyle = orbG;
    ctx.beginPath();
    ctx.arc(-s * 0.05, 0, s * 0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(1.5, s * 0.035);
    ctx.beginPath();
    ctx.arc(-s * 0.05, 0, s * 0.2, 0, Math.PI * 2);
    ctx.stroke();

    if (isGather) {
      drawSparkle(ctx, -s * 0.05, 0, s * 0.28, '#fef9c3');
    } else {
      // Summon triangle inside circle
      ctx.beginPath();
      ctx.moveTo(-s * 0.05, -s * 0.16);
      ctx.lineTo(s * 0.11, s * 0.12);
      ctx.lineTo(-s * 0.21, s * 0.12);
      ctx.closePath();
      ctx.stroke();
    }
  } else if (item.templateId.startsWith('bag_')) {
    // Traveler's Leather & Emerald Satchel Bag (15 slots: 5x3)
    // Leather shoulder strap / handle arch
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = Math.max(2.4, s * 0.11);
    ctx.beginPath();
    ctx.arc(0, -s * 0.24, s * 0.42, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();

    // Brass strap rings
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(-s * 0.41, -s * 0.28, s * 0.075, 0, Math.PI * 2);
    ctx.arc(s * 0.41, -s * 0.28, s * 0.075, 0, Math.PI * 2);
    ctx.fill();

    // Main padded leather pouch body
    const pouchGrad = ctx.createLinearGradient(-s * 0.58, -s * 0.3, s * 0.58, s * 0.62);
    pouchGrad.addColorStop(0, '#92400e');
    pouchGrad.addColorStop(0.55, '#78350f');
    pouchGrad.addColorStop(1, '#451a03');
    ctx.fillStyle = pouchGrad;
    ctx.beginPath();
    ctx.roundRect(-s * 0.58, -s * 0.34, s * 1.16, s * 0.94, s * 0.2);
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(1.8, s * 0.045);
    ctx.stroke();

    // Emerald cloth side gussets / trim accent
    ctx.fillStyle = '#065f46';
    ctx.beginPath();
    ctx.roundRect(-s * 0.5, s * 0.14, s * 1.0, s * 0.34, s * 0.1);
    ctx.fill();

    // Upper folded leather flap
    const flapGrad = ctx.createLinearGradient(0, -s * 0.38, 0, s * 0.22);
    flapGrad.addColorStop(0, '#b45309');
    flapGrad.addColorStop(1, '#78350f');
    ctx.fillStyle = flapGrad;
    ctx.beginPath();
    ctx.moveTo(-s * 0.56, -s * 0.28);
    ctx.quadraticCurveTo(0, -s * 0.42, s * 0.56, -s * 0.28);
    ctx.lineTo(s * 0.52, s * 0.08);
    ctx.quadraticCurveTo(0, s * 0.26, -s * 0.52, s * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(1.5, s * 0.036);
    ctx.stroke();

    // Vertical twin leather buckle straps
    ctx.fillStyle = '#451a03';
    ctx.fillRect(-s * 0.36, -s * 0.28, s * 0.12, s * 0.52);
    ctx.fillRect(s * 0.24, -s * 0.28, s * 0.12, s * 0.52);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(-s * 0.38, s * 0.02, s * 0.16, s * 0.12);
    ctx.fillRect(s * 0.22, s * 0.02, s * 0.16, s * 0.12);

    // Central glowing emerald clasp gem
    drawFacetedGem(
      ctx,
      0,
      s * 0.11,
      s * 0.15,
      s * 0.19,
      '#a7f3d0',
      '#34d399',
      '#059669',
      '#064e3b',
      '#34d399',
    );
  } else {
    drawPaintedWeaponOrGear(ctx, item, s * 0.86);
  }
  ctx.restore();

  // Crisp square framing inner sheen
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = Math.max(1, size * 0.014);
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, size - 1, size - 1, radius);
  ctx.stroke();

  ctx.restore();
}

function drawPaintedWeaponOrGear(
  ctx: CanvasRenderingContext2D,
  item: Pick<RpgItem, 'weaponKind' | 'accentColor' | 'allowedSlots'>,
  s: number,
) {
  const kind: WeaponKind | undefined = item.weaponKind;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (kind) {
    case 'sword': {
      ctx.rotate(-0.66);
      const blade = ctx.createLinearGradient(-s * 0.18, 0, s * 0.18, 0);
      blade.addColorStop(0, '#e0f2fe');
      blade.addColorStop(0.5, '#38bdf8');
      blade.addColorStop(1, '#0284c7');
      ctx.fillStyle = blade;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.92);
      ctx.lineTo(s * 0.16, -s * 0.58);
      ctx.lineTo(s * 0.13, s * 0.36);
      ctx.lineTo(-s * 0.13, s * 0.36);
      ctx.lineTo(-s * 0.16, -s * 0.58);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, s * 0.03);
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.78);
      ctx.lineTo(0, s * 0.3);
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(-s * 0.42, s * 0.32, s * 0.84, s * 0.12);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(-s * 0.07, s * 0.44, s * 0.14, s * 0.36);
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(0, s * 0.82, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'dagger': {
      ctx.rotate(-0.68);
      const blade = ctx.createLinearGradient(-s * 0.14, -s * 0.8, s * 0.14, s * 0.25);
      blade.addColorStop(0, '#ecfeff');
      blade.addColorStop(0.45, '#67e8f9');
      blade.addColorStop(1, '#0891b2');
      ctx.fillStyle = blade;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.86);
      ctx.lineTo(s * 0.16, s * 0.22);
      ctx.lineTo(0, s * 0.16);
      ctx.lineTo(-s * 0.16, s * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffffcc';
      ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.74);
      ctx.lineTo(0, s * 0.15);
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.roundRect(-s * 0.34, s * 0.2, s * 0.68, s * 0.12, 4);
      ctx.fill();
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-s * 0.07, s * 0.32, s * 0.14, s * 0.34);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, s * 0.68, s * 0.09, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'axe': {
      ctx.rotate(-0.56);
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-s * 0.06, -s * 0.78, s * 0.12, s * 1.56);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(-s * 0.09, -s * 0.82, s * 0.18, s * 0.12);
      const bladeGrad = ctx.createLinearGradient(-s * 0.65, -s * 0.5, s * 0.65, -s * 0.1);
      bladeGrad.addColorStop(0, '#fef08a');
      bladeGrad.addColorStop(0.5, '#f59e0b');
      bladeGrad.addColorStop(1, '#b45309');
      ctx.fillStyle = bladeGrad;
      ctx.beginPath();
      ctx.moveTo(-s * 0.07, -s * 0.52);
      ctx.quadraticCurveTo(-s * 0.76, -s * 0.78, -s * 0.64, -s * 0.04);
      ctx.lineTo(-s * 0.07, -s * 0.2);
      ctx.moveTo(s * 0.07, -s * 0.52);
      ctx.quadraticCurveTo(s * 0.76, -s * 0.78, s * 0.64, -s * 0.04);
      ctx.lineTo(s * 0.07, -s * 0.2);
      ctx.fill();
      ctx.strokeStyle = '#fef9c3';
      ctx.lineWidth = Math.max(1.2, s * 0.03);
      ctx.stroke();
      break;
    }
    case 'mace': {
      ctx.rotate(-0.58);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-s * 0.065, -s * 0.28, s * 0.13, s * 1.08);
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-s * 0.08, s * 0.32, s * 0.16, s * 0.44);
      // Spiked runic mace head
      const headGrad = ctx.createRadialGradient(-s * 0.1, -s * 0.52, s * 0.04, 0, -s * 0.48, s * 0.36);
      headGrad.addColorStop(0, '#fef08a');
      headGrad.addColorStop(0.55, '#eab308');
      headGrad.addColorStop(1, '#854d0e');
      ctx.fillStyle = headGrad;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * s * 0.42, -s * 0.48 + Math.sin(a) * s * 0.42);
        ctx.lineTo(Math.cos(a + 0.3) * s * 0.24, -s * 0.48 + Math.sin(a + 0.3) * s * 0.24);
        ctx.lineTo(Math.cos(a - 0.3) * s * 0.24, -s * 0.48 + Math.sin(a - 0.3) * s * 0.24);
        ctx.closePath();
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(0, -s * 0.48, s * 0.31, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, -s * 0.48, s * 0.13, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'orb': {
      // Blazing Fiery Molten Energy Orb with flame halo
      const outerFlame = ctx.createRadialGradient(0, 0, s * 0.15, 0, 0, s * 0.78);
      outerFlame.addColorStop(0, '#fef9c3');
      outerFlame.addColorStop(0.32, '#fb923c');
      outerFlame.addColorStop(0.68, '#dc2626');
      outerFlame.addColorStop(1, 'rgba(153, 27, 27, 0)');
      ctx.fillStyle = outerFlame;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.76, 0, Math.PI * 2);
      ctx.fill();

      const core = ctx.createRadialGradient(-s * 0.16, -s * 0.18, s * 0.04, 0, 0, s * 0.48);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.28, '#fef08a');
      core.addColorStop(0.62, '#f97316');
      core.addColorStop(1, '#9a3412');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.48, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = Math.max(1.5, s * 0.055);
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.68, s * 0.24, 0.48, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.64, s * 0.22, -0.55, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'staff': {
      ctx.rotate(-0.52);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = Math.max(2.5, s * 0.11);
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.42);
      ctx.lineTo(0, s * 0.85);
      ctx.stroke();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = Math.max(1.5, s * 0.07);
      ctx.beginPath();
      ctx.arc(0, -s * 0.58, s * 0.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#c084fc';
      ctx.beginPath();
      ctx.arc(0, -s * 0.58, s * 0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'bow': {
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = Math.max(2.5, s * 0.11);
      ctx.beginPath();
      ctx.arc(-s * 0.2, 0, s * 0.72, -1.15, 1.15);
      ctx.stroke();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = Math.max(1.2, s * 0.03);
      ctx.beginPath();
      const topX = -s * 0.2 + Math.cos(-1.15) * s * 0.72;
      const topY = Math.sin(-1.15) * s * 0.72;
      const botX = -s * 0.2 + Math.cos(1.15) * s * 0.72;
      const botY = Math.sin(1.15) * s * 0.72;
      ctx.moveTo(topX, topY);
      ctx.lineTo(botX, botY);
      ctx.stroke();
      break;
    }
    case 'shield': {
      ctx.fillStyle = '#1e3a8a';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = Math.max(2, s * 0.1);
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.72);
      ctx.lineTo(s * 0.58, -s * 0.42);
      ctx.lineTo(s * 0.46, s * 0.3);
      ctx.lineTo(0, s * 0.74);
      ctx.lineTo(-s * 0.46, s * 0.3);
      ctx.lineTo(-s * 0.58, -s * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    default: {
      // Armor & Accessories
      ctx.strokeStyle = item.accentColor;
      ctx.fillStyle = item.accentColor;
      const slot = item.allowedSlots[0] ?? 'chest';
      if (slot.startsWith('ring')) {
        ctx.lineWidth = Math.max(2, s * 0.14);
        ctx.beginPath();
        ctx.arc(0, s * 0.06, s * 0.4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.6);
        ctx.lineTo(s * 0.18, -s * 0.35);
        ctx.lineTo(0, -s * 0.14);
        ctx.lineTo(-s * 0.18, -s * 0.35);
        ctx.closePath();
        ctx.fill();
      } else if (slot === 'necklace') {
        ctx.lineWidth = Math.max(2, s * 0.11);
        ctx.beginPath();
        ctx.arc(0, -s * 0.1, s * 0.46, 0.25, Math.PI - 0.25);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, s * 0.14);
        ctx.lineTo(s * 0.18, s * 0.42);
        ctx.lineTo(0, s * 0.68);
        ctx.lineTo(-s * 0.18, s * 0.42);
        ctx.closePath();
        ctx.fill();
      } else if (slot === 'head') {
        ctx.beginPath();
        ctx.arc(0, -s * 0.06, s * 0.46, Math.PI, 0);
        ctx.lineTo(s * 0.48, s * 0.46);
        ctx.lineTo(s * 0.14, s * 0.46);
        ctx.lineTo(0, s * 0.18);
        ctx.lineTo(-s * 0.14, s * 0.46);
        ctx.lineTo(-s * 0.48, s * 0.46);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.lineWidth = Math.max(1.5, s * 0.08);
        ctx.beginPath();
        ctx.moveTo(-s * 0.5, -s * 0.5);
        ctx.lineTo(-s * 0.18, -s * 0.58);
        ctx.lineTo(0, -s * 0.36);
        ctx.lineTo(s * 0.18, -s * 0.58);
        ctx.lineTo(s * 0.5, -s * 0.5);
        ctx.lineTo(s * 0.38, s * 0.56);
        ctx.lineTo(-s * 0.38, s * 0.56);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fbbf24';
        ctx.stroke();
      }
      break;
    }
  }
}

export interface LootCardRenderFlags {
  hoverClose?: boolean;
  hoverDrop?: boolean;
  canDrop?: boolean;
  hoverLeftEdge?: boolean;
  hoverRightEdge?: boolean;
  hoverArtwork?: boolean;
  activateProgress?: number;
  isHeld?: boolean;
}

function drawOctaCoin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  rim: string,
  symbolColor: string,
) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Rune emblem in center
  ctx.strokeStyle = symbolColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.48);
  ctx.lineTo(cx, cy + r * 0.48);
  ctx.moveTo(cx - r * 0.36, cy - r * 0.25);
  ctx.lineTo(cx + r * 0.36, cy + r * 0.25);
  ctx.moveTo(cx + r * 0.36, cy - r * 0.25);
  ctx.lineTo(cx - r * 0.36, cy + r * 0.25);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws the complete 512x910 ornate sci-fi RPG Loot / Item Inspection Card
 * faithful to the user's 3 reference card PNGs, with glowing Left/Right Grab Rails
 * and interactive bottom-center Close Crystal Gem.
 */
export function drawLootCardCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  meta: ItemCardMeta,
  item: Pick<RpgItem, 'templateId' | 'weaponKind' | 'accentColor' | 'allowedSlots'>,
  flags: LootCardRenderFlags = {},
) {
  const th = CARD_THEMES[meta.theme];
  const rarityHex = meta.rarity ? RARITY_COLORS[meta.rarity].hex : th.bezelGold;
  ctx.clearRect(0, 0, w, h);

  // 1. Card Outer Obsidian Metallic Chassis
  const bodyGrad = ctx.createLinearGradient(0, 0, 0, h);
  bodyGrad.addColorStop(0, '#09111f');
  bodyGrad.addColorStop(0.5, '#050b16');
  bodyGrad.addColorStop(1, '#070e1c');

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(14, 10, w - 28, h - 20, 22);
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = meta.rarity ? rarityHex : th.bezelGold;
  ctx.stroke();
  ctx.restore();

  // Subtle circuit inner border
  ctx.strokeStyle = th.bezelBlue;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(24, 20, w - 48, h - 40, 16);
  ctx.stroke();

  // 1b. Top-Left Interactive "Drop Loot" Icon Button (x: 32..106, y: 24..88)
  if (flags.canDrop !== false) {
    const dx = 32;
    const dy = 24;
    const dw = 74;
    const dh = 64;
    const isHov = Boolean(flags.hoverDrop);
    ctx.save();
    ctx.shadowColor = isHov ? '#fb923c' : '#38bdf8';
    ctx.shadowBlur = isHov ? 18 : 7;
    ctx.fillStyle = isHov ? 'rgba(154, 52, 18, 0.94)' : 'rgba(11, 25, 52, 0.9)';
    ctx.strokeStyle = isHov ? '#fdba74' : '#60a5fa';
    ctx.lineWidth = isHov ? 3 : 2.2;
    ctx.beginPath();
    ctx.roundRect(dx, dy, dw, dh, 13);
    ctx.fill();
    ctx.stroke();

    // Stylized Capsule + Outward Drop Arrow icon inside button
    const icx = dx + dw * 0.5;
    const icy = dy + dh * 0.5;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = isHov ? '#fff7ed' : '#bae6fd';
    ctx.fillStyle = isHov ? '#fb923c' : '#38bdf8';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Tiny rounded capsule on upper-left of icon + arrow down-out onto ground tray
    ctx.beginPath();
    ctx.roundRect(icx - 15, icy - 16, 18, 12, 6);
    ctx.fill();
    ctx.stroke();

    // Curved drop arrow pointing down-right
    ctx.beginPath();
    ctx.moveTo(icx + 4, icy - 8);
    ctx.quadraticCurveTo(icx + 15, icy - 6, icx + 13, icy + 9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(icx + 7, icy + 4);
    ctx.lineTo(icx + 13, icy + 11);
    ctx.lineTo(icx + 19, icy + 4);
    ctx.stroke();

    // Small ground line at bottom
    ctx.beginPath();
    ctx.moveTo(icx - 16, icy + 16);
    ctx.lineTo(icx + 18, icy + 16);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Interactive LEFT & RIGHT Green Grab Rails (highlight brighter when hovered/held!)
  const drawEdgeRail = (isLeft: boolean, active: boolean) => {
    const rx = isLeft ? 8 : w - 26;
    const ry = 135;
    const rw = 18;
    const rh = h - 270;
    ctx.save();
    ctx.shadowColor = active || flags.isHeld ? '#86efac' : '#22c55e';
    ctx.shadowBlur = active || flags.isHeld ? 24 : 12;
    const railGrad = ctx.createLinearGradient(rx, ry, rx, ry + rh);
    railGrad.addColorStop(0, '#4ade80');
    railGrad.addColorStop(0.5, active || flags.isHeld ? '#bbf7d0' : '#22c55e');
    railGrad.addColorStop(1, '#15803d');
    ctx.fillStyle = railGrad;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 8);
    ctx.fill();

    // Small gold grip notch mid-rail
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(rx + rw * 0.5, ry + rh * 0.5 - 12);
    ctx.lineTo(rx + rw + 2, ry + rh * 0.5);
    ctx.lineTo(rx + rw * 0.5, ry + rh * 0.5 + 12);
    ctx.lineTo(rx - 2, ry + rh * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawEdgeRail(true, Boolean(flags.hoverLeftEdge));
  drawEdgeRail(false, Boolean(flags.hoverRightEdge));

  // 3. Top Header: Count Badge (Red Hex) + Duration/Infinity Badge (Blue Box)
  ctx.save();
  const cntX = 122;
  const cntY = 26;
  const cntW = 196;
  const cntH = 62;
  const cntGrad = ctx.createLinearGradient(cntX, cntY, cntX, cntY + cntH);
  cntGrad.addColorStop(0, 'rgba(153, 27, 27, 0.86)');
  cntGrad.addColorStop(1, 'rgba(69, 10, 10, 0.92)');
  ctx.shadowColor = '#ef4444';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.moveTo(cntX + 22, cntY);
  ctx.lineTo(cntX + cntW - 22, cntY);
  ctx.lineTo(cntX + cntW, cntY + cntH * 0.5);
  ctx.lineTo(cntX + cntW - 22, cntY + cntH);
  ctx.lineTo(cntX + 22, cntY + cntH);
  ctx.lineTo(cntX, cntY + cntH * 0.5);
  ctx.closePath();
  ctx.fillStyle = cntGrad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ef4444';
  ctx.stroke();

  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 38px Inter, "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(meta.count), cntX + cntW * 0.5, cntY + cntH * 0.52);
  ctx.restore();

  // Duration / Permanence Badge (Top-Right: ∞ or e.g. 4с)
  ctx.save();
  const durX = 330;
  const durY = 26;
  const durW = 142;
  const durH = 62;
  ctx.fillStyle = 'rgba(8, 30, 56, 0.88)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(durX, durY, durW, durH, 12);
  ctx.fill();
  ctx.stroke();

  if (meta.durationSec !== undefined && meta.durationSec > 0) {
    // Draw small glowing cyan hourglass icon on left + "12 сек." text
    const hgX = durX + 26;
    const hgY = durY + durH * 0.5;
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(hgX - 9, hgY - 12);
    ctx.lineTo(hgX + 9, hgY - 12);
    ctx.lineTo(hgX + 2, hgY);
    ctx.lineTo(hgX + 9, hgY + 12);
    ctx.lineTo(hgX - 9, hgY + 12);
    ctx.lineTo(hgX - 2, hgY);
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 25px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `${meta.durationSec} ${i18n.lang.loot.secLongUnit}`,
      durX + durW * 0.61,
      durY + durH * 0.52,
      durW - 44,
    );
  } else {
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#bae6fd';
    ctx.font = 'bold 48px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('∞', durX + durW * 0.5, durY + durH * 0.52);
  }
  ctx.restore();

  // Top Center Small Red Gem
  drawFacetedGem(ctx, w * 0.5, 102, 13, 16, '#fecaca', '#ef4444', '#b91c1c', '#450a0a', '#ef4444');

  // 4. Square Item Artwork Window (identical 1:1 image shown in Inventory cells!)
  const artSize = 376;
  const artX = (w - artSize) * 0.5;
  const artY = 122;

  const isBook = item.templateId.startsWith('book_');
  const isActivatableCard = item.templateId === 'moon_grass' || isBook;

  const artBorderActive = Boolean(
    flags.hoverArtwork || (flags.activateProgress && flags.activateProgress > 0),
  );
  ctx.save();
  ctx.shadowColor = artBorderActive ? (isBook ? '#d084ff' : '#4ade80') : th.bezelBlue;
  ctx.shadowBlur = artBorderActive ? 22 : 14;
  ctx.strokeStyle = artBorderActive ? (isBook ? '#fbbf24' : '#4ade80') : th.bezelBlue;
  ctx.lineWidth = artBorderActive ? 4.5 : 3.5;
  ctx.beginPath();
  ctx.roundRect(artX - 4, artY - 4, artSize + 8, artSize + 8, 18);
  ctx.stroke();
  ctx.restore();

  drawSquareItemArt(ctx, artX, artY, artSize, item, 14);

  // Subtle hover ring or sweeping 2s (herb) / 3s (book) circular progress bar directly on center artwork
  const actProg = Math.max(0, Math.min(1, flags.activateProgress ?? 0));
  if (isActivatableCard && (flags.hoverArtwork || actProg > 0)) {
    const cx = artX + artSize * 0.5;
    const cy = artY + artSize * 0.5;
    const ringR = 76;

    ctx.save();
    if (actProg > 0) {
      // Soft dark backdrop circle so circular gauge pops over artwork
      ctx.fillStyle = isBook ? 'rgba(18, 8, 34, 0.72)' : 'rgba(4, 15, 26, 0.62)';
      ctx.beginPath();
      ctx.arc(cx, cy, ringR + 18, 0, Math.PI * 2);
      ctx.fill();

      // Track ring
      ctx.strokeStyle = isBook ? 'rgba(208, 132, 255, 0.28)' : 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // Sweeping glowing arc (gold+violet for books, emerald-cyan for Moon Grass)
      const startAng = -Math.PI * 0.5;
      const endAng = startAng + actProg * Math.PI * 2;
      const arcGrad = ctx.createLinearGradient(cx - ringR, cy - ringR, cx + ringR, cy + ringR);
      if (isBook) {
        arcGrad.addColorStop(0, '#fbbf24');
        arcGrad.addColorStop(0.5, '#d084ff');
        arcGrad.addColorStop(1, '#a855f7');
      } else {
        arcGrad.addColorStop(0, '#22c55e');
        arcGrad.addColorStop(0.55, '#4ade80');
        arcGrad.addColorStop(1, '#67e8f9');
      }

      ctx.shadowColor = isBook ? '#d084ff' : '#4ade80';
      ctx.shadowBlur = 18;
      ctx.strokeStyle = arcGrad;
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, startAng, endAng);
      ctx.stroke();

      // Bright leading orb at tip of sweeping arc
      const tipX = cx + Math.cos(endAng) * ringR;
      const tipY = cy + Math.sin(endAng) * ringR;
      ctx.fillStyle = isBook ? '#fef08a' : '#ecfeff';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 7.5, 0, Math.PI * 2);
      ctx.fill();

      // Percentage & status label inside ring
      ctx.shadowColor = isBook ? '#a855f7' : '#22c55e';
      ctx.shadowBlur = 10;
      ctx.fillStyle = isBook ? '#fef3c7' : '#f0fdf4';
      ctx.font = 'bold 34px Inter, "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(actProg * 100)}%`, cx, cy - 8);

      ctx.shadowBlur = 6;
      ctx.fillStyle = isBook ? '#e9d5ff' : '#86efac';
      ctx.font = 'bold 16px Inter, "Segoe UI", Arial, sans-serif';
      ctx.fillText(
        isBook ? i18n.lang.loot.cardStudyingLabel : i18n.lang.loot.cardApplyingLabel,
        cx,
        cy + 26,
        ringR * 1.65,
      );
    } else if (flags.hoverArtwork) {
      // Subtle dashed guide ring on artwork hover
      ctx.strokeStyle = isBook ? 'rgba(251, 191, 36, 0.65)' : 'rgba(74, 222, 128, 0.52)';
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.arc(cx, cy, ringR - 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // Mid Center Gem between Art and Name Banner
  drawFacetedGem(ctx, w * 0.5, 514, 14, 17, '#fecaca', '#ef4444', '#7e22ce', '#3b0764', '#ef4444');

  // 5. Name Banner
  const nameY = 532;
  const nameH = 56;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(42, nameY + nameH * 0.5);
  ctx.lineTo(66, nameY);
  ctx.lineTo(w - 66, nameY);
  ctx.lineTo(w - 42, nameY + nameH * 0.5);
  ctx.lineTo(w - 66, nameY + nameH);
  ctx.lineTo(66, nameY + nameH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(9, 22, 46, 0.92)';
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = th.bezelGold;
  ctx.stroke();

  ctx.shadowColor = '#38bdf8';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#e0f2fe';
  ctx.font = 'bold 31px Inter, "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(meta.title, w * 0.5, nameY + nameH * 0.52, w - 128);
  ctx.restore();

  // 6. Currency Value Bar (Gold | Silver)
  const priceY = 598;
  const priceH = 52;
  ctx.save();
  ctx.fillStyle = 'rgba(7, 17, 36, 0.88)';
  ctx.strokeStyle = th.bezelGoldDark;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(74, priceY, w - 148, priceH, 12);
  ctx.fill();
  ctx.stroke();

  // Vertical divider
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, priceY + 10);
  ctx.lineTo(w * 0.5, priceY + priceH - 10);
  ctx.stroke();

  // Gold side
  if (meta.priceGold > 0 || meta.priceSilver === 0) {
    drawOctaCoin(ctx, w * 0.5 - 92, priceY + priceH * 0.5, 17, '#f59e0b', '#fef08a', '#78350f');
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(meta.priceGold), w * 0.5 - 64, priceY + priceH * 0.52);
  } else {
    drawOctaCoin(ctx, w * 0.5 - 92, priceY + priceH * 0.5, 17, '#f59e0b', '#fef08a', '#78350f');
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('0', w * 0.5 - 64, priceY + priceH * 0.52);
  }

  // Silver side (omit right side when priceGold > 0 and priceSilver === 0, matching reference card)
  if (meta.priceSilver > 0 || meta.priceGold === 0) {
    drawOctaCoin(ctx, w * 0.5 + 36, priceY + priceH * 0.5, 17, '#94a3b8', '#e0f2fe', '#1e3a8a');
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px Inter, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(meta.priceSilver), w * 0.5 + 64, priceY + priceH * 0.52);
  }
  ctx.restore();

  // 7. Usage Ribbon Bar
  const useY = 660;
  const useH = 38;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(56, useY + useH * 0.5);
  ctx.lineTo(74, useY);
  ctx.lineTo(w - 74, useY);
  ctx.lineTo(w - 56, useY + useH * 0.5);
  ctx.lineTo(w - 74, useY + useH);
  ctx.lineTo(74, useY + useH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8, 16, 32, 0.9)';
  ctx.fill();
  ctx.strokeStyle = th.bezelGoldDark;
  ctx.lineWidth = 2;
  ctx.stroke();

  if (meta.usageText) {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 19px Inter, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(meta.usageText, w * 0.5, useY + useH * 0.52, w - 150);
  }
  ctx.restore();

  // 8. Properties Box ("Свойства:")
  const propY = 708;
  const propH = 144;
  ctx.save();
  ctx.fillStyle = 'rgba(6, 15, 34, 0.9)';
  ctx.strokeStyle = th.bezelBlue;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(48, propY, w - 96, propH, 14);
  ctx.fill();
  ctx.stroke();

  // "Свойства:" label top-left
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 20px Inter, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(i18n.lang.loot.propertiesHeader, 68, propY + 12);

  // Properties multi-line text
  const lines = meta.propertiesText.split('\n').filter(Boolean);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = lines.length > 1 ? '600 20px Inter, Arial, sans-serif' : '600 24px Inter, Arial, sans-serif';
  const startTextY = propY + 78 - ((lines.length - 1) * 14);
  lines.forEach((ln, idx) => {
    const lower = ln.toLowerCase();
    const isIngredientLine =
      lower.includes('ингредиент') ||
      lower.includes('ingredient') ||
      lower.includes('zutat') ||
      lower.includes('ingrédient') ||
      lower.includes('ingrediente') ||
      ln.includes('素材');
    ctx.fillStyle = isIngredientLine
      ? meta.theme === 'arcane'
        ? '#e879f9'
        : '#4ade80'
      : meta.theme === 'crimson'
        ? '#fca5a5'
        : '#f1f5f9';
    ctx.fillText(ln, w * 0.5, startTextY + idx * 30, w - 130);
  });
  ctx.restore();

  // 9. Bottom Center Red/Blue Close Crystal Gem (Interactive Close Button!)
  const gemX = w * 0.5;
  const gemY = h - 32;
  ctx.save();
  // Red bottom bar flanking the crystal
  ctx.strokeStyle = flags.hoverClose ? '#fca5a5' : '#ef4444';
  ctx.lineWidth = flags.hoverClose ? 5 : 3.5;
  ctx.shadowColor = '#ef4444';
  ctx.shadowBlur = flags.hoverClose ? 18 : 8;
  ctx.beginPath();
  ctx.moveTo(86, gemY);
  ctx.lineTo(gemX - 30, gemY);
  ctx.moveTo(gemX + 30, gemY);
  ctx.lineTo(w - 86, gemY);
  ctx.stroke();

  if (flags.hoverClose) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
    ctx.beginPath();
    ctx.arc(gemX, gemY, 34, 0, Math.PI * 2);
    ctx.fill();
  }
  drawFacetedGem(
    ctx,
    gemX,
    gemY,
    flags.hoverClose ? 27 : 22,
    flags.hoverClose ? 27 : 22,
    '#fca5a5',
    '#60a5fa',
    '#dc2626',
    '#1d4ed8',
    flags.hoverClose ? '#ffffff' : '#ef4444',
  );
  ctx.restore();

  // 10. Floating Tooltip Bubble when hovering the top-left Drop Loot button
  if (flags.hoverDrop && flags.canDrop !== false) {
    const label = i18n.lang.loot.dropLootTooltip;
    ctx.save();
    ctx.font = 'bold 21px Inter, "Segoe UI", Arial, sans-serif';
    const tw = Math.min(280, Math.max(150, ctx.measureText(label).width + 32));
    const tx = 32;
    const ty = 96;
    const thBox = 42;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.96)';
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(tx, ty, tw, thBox, 10);
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffedd5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tx + tw * 0.5, ty + thBox * 0.52, tw - 18);
    ctx.restore();
  }
}

export function drawAchievementEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  category: AchievementCategory | 'record',
  accentHex: string,
  unlocked = true,
) {
  ctx.save();
  ctx.translate(cx, cy);

  // Outer medallion halo
  const bg = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.1, 0, 0, r);
  if (unlocked) {
    bg.addColorStop(0, '#fffbeb');
    bg.addColorStop(0.55, '#fde68a');
    bg.addColorStop(1, accentHex);
  } else {
    bg.addColorStop(0, '#334155');
    bg.addColorStop(1, '#0f172a');
  }
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.strokeStyle = unlocked ? '#ffffff' : 'rgba(148,163,184,0.45)';
  ctx.stroke();

  if (category === 'combat') {
    // Slime dome + crossed golden blade
    ctx.fillStyle = unlocked ? '#15803d' : '#475569';
    ctx.beginPath();
    ctx.moveTo(-r * 0.48, r * 0.34);
    ctx.quadraticCurveTo(-r * 0.52, -r * 0.36, 0, -r * 0.38);
    ctx.quadraticCurveTo(r * 0.52, -r * 0.36, r * 0.48, r * 0.34);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = unlocked ? '#fef08a' : '#94a3b8';
    ctx.lineWidth = Math.max(2.5, r * 0.11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, -r * 0.44);
    ctx.lineTo(r * 0.44, r * 0.42);
    ctx.moveTo(r * 0.12, -r * 0.36);
    ctx.lineTo(r * 0.36, -r * 0.12);
    ctx.stroke();
  } else if (category === 'bow') {
    // Golden Bow + flying arrow
    ctx.strokeStyle = unlocked ? '#0369a1' : '#64748b';
    ctx.lineWidth = Math.max(2.5, r * 0.11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(-r * 0.12, 0, r * 0.52, -Math.PI * 0.38, Math.PI * 0.38);
    ctx.stroke();

    ctx.strokeStyle = unlocked ? '#0f172a' : '#475569';
    ctx.lineWidth = Math.max(1.4, r * 0.045);
    ctx.beginPath();
    ctx.moveTo(r * 0.08, -r * 0.48);
    ctx.lineTo(r * 0.08, r * 0.48);
    ctx.stroke();

    ctx.strokeStyle = unlocked ? '#b45309' : '#94a3b8';
    ctx.lineWidth = Math.max(2.2, r * 0.09);
    ctx.beginPath();
    ctx.moveTo(-r * 0.42, 0);
    ctx.lineTo(r * 0.52, 0);
    ctx.lineTo(r * 0.32, -r * 0.18);
    ctx.moveTo(r * 0.52, 0);
    ctx.lineTo(r * 0.32, r * 0.18);
    ctx.stroke();
  } else if (category === 'strength') {
    // Barbell / Champion weights
    ctx.strokeStyle = unlocked ? '#7c2d12' : '#64748b';
    ctx.lineWidth = Math.max(2.5, r * 0.12);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.56, 0);
    ctx.lineTo(r * 0.56, 0);
    ctx.stroke();

    ctx.fillStyle = unlocked ? '#9a3412' : '#475569';
    for (const sx of [-r * 0.42, r * 0.42]) {
      ctx.beginPath();
      ctx.roundRect(sx - r * 0.12, -r * 0.38, r * 0.24, r * 0.76, r * 0.07);
      ctx.fill();
    }
    for (const sx of [-r * 0.57, r * 0.57]) {
      ctx.beginPath();
      ctx.roundRect(sx - r * 0.08, -r * 0.26, r * 0.16, r * 0.52, r * 0.05);
      ctx.fill();
    }
  } else if (category === 'gather') {
    // Crescent Moon-Grass triple-leaf sprout
    ctx.fillStyle = unlocked ? '#065f46' : '#475569';
    for (const ang of [-0.48, 0, 0.48]) {
      ctx.save();
      ctx.translate(0, r * 0.32);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-r * 0.2, -r * 0.45, 0, -r * 0.78);
      ctx.quadraticCurveTo(r * 0.2, -r * 0.45, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = unlocked ? '#fde047' : '#94a3b8';
    ctx.beginPath();
    ctx.arc(0, -r * 0.24, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Crown / 5-Pointed Record Star
    ctx.fillStyle = unlocked ? '#b45309' : '#64748b';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r * 0.56 : r * 0.25;
      if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

export interface SquareAchievementCardOptions {
  achievementId?: AchievementId;
  isRecord?: boolean;
  recordMeters?: number;
  includeRails?: boolean;
  includeCloseGem?: boolean;
  hoverClose?: boolean;
  hoverLeftEdge?: boolean;
  hoverRightEdge?: boolean;
  isHeld?: boolean;
}

/**
 * Renders a bright, self-lit 1:1 SQUARE achievement card (no dark card body)
 * used both for the 8-second floating celebration popup and Home shelf trophies.
 */
export function drawSquareAchievementCardCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  opts: SquareAchievementCardOptions,
) {
  const w = size;
  const h = size;
  const isRecord = Boolean(opts.isRecord);
  const def = opts.achievementId ? getAchievementDefinition(opts.achievementId) : null;
  const category: AchievementCategory | 'record' = isRecord
    ? 'record'
    : (def?.category ?? 'combat');
  const accentHex = isRecord ? '#38bdf8' : (def?.accentHex ?? '#fbbf24');
  const bannerText = isRecord
    ? i18n.lang.achievements.recordBeatenTitle
    : i18n.lang.achievements.cardBanner;
  const titleText = isRecord
    ? `${(opts.recordMeters ?? 0).toFixed(1)} м`
    : (def?.getTitle() ?? '');
  const descText = isRecord
    ? i18n.lang.achievements.recordBeatenDesc.replace(
        '{dist}',
        (opts.recordMeters ?? 0).toFixed(1),
      )
    : (def?.getDesc() ?? '');

  ctx.clearRect(0, 0, w, h);

  // Bright champagne-ivory / sun-gold card plate (explicitly bright by itself, zero dark fill)
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, size * 0.06, w * 0.5, h * 0.5, size * 0.68);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(0.45, '#fef9c3');
  bg.addColorStop(0.82, '#fde68a');
  bg.addColorStop(1, '#f59e0b');

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(14, 14, w - 28, h - 28, 34);
  ctx.fillStyle = bg;
  ctx.fill();

  // Subtle celebratory radial rays
  ctx.save();
  ctx.clip();
  ctx.translate(w * 0.5, h * 0.42);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  for (let i = 0; i < 12; i++) {
    ctx.rotate((Math.PI * 2) / 12);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size * 0.08, -size * 0.72);
    ctx.lineTo(size * 0.08, -size * 0.72);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Crisp gold & accent double bezel
  ctx.lineWidth = 7;
  ctx.strokeStyle = accentHex;
  ctx.beginPath();
  ctx.roundRect(14, 14, w - 28, h - 28, 34);
  ctx.stroke();

  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(24, 24, w - 48, h - 48, 26);
  ctx.stroke();
  ctx.restore();

  // Interactive left/right green grip rails (same normalized UV zones as LootCardManager)
  if (opts.includeRails) {
    const railY = h * 0.14;
    const railH = h * 0.72;
    const drawRail = (x: number, active: boolean) => {
      ctx.save();
      ctx.fillStyle = active ? '#16a34a' : 'rgba(22, 163, 74, 0.75)';
      ctx.strokeStyle = active ? '#ffffff' : '#bbf7d0';
      ctx.lineWidth = active ? 4 : 2.5;
      ctx.beginPath();
      ctx.roundRect(x, railY, 16, railH, 8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawRail(18, Boolean(opts.hoverLeftEdge || opts.isHeld));
    drawRail(w - 34, Boolean(opts.hoverRightEdge || opts.isHeld));
  }

  // Top luminous ribbon banner
  const banW = w - 104;
  const banX = (w - banW) * 0.5;
  const banY = 38;
  const banH = 44;
  ctx.save();
  ctx.fillStyle = accentHex;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(banX, banY, banW, banH, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(size * 0.043)}px Inter, "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(bannerText.toUpperCase(), w * 0.5, banY + banH * 0.52, banW - 24);
  ctx.restore();

  // Sparkles around the trophy medallion
  drawSparkle(ctx, w * 0.24, h * 0.34, size * 0.032, '#ffffff');
  drawSparkle(ctx, w * 0.76, h * 0.32, size * 0.028, accentHex);
  drawSparkle(ctx, w * 0.22, h * 0.56, size * 0.024, '#f59e0b');
  drawSparkle(ctx, w * 0.78, h * 0.54, size * 0.03, '#ffffff');

  // Center Trophy Medallion
  drawAchievementEmblem(ctx, w * 0.5, h * 0.43, size * 0.175, category, accentHex, true);

  // Title Plaque
  const boxX = 46;
  const boxW = w - 92;
  const boxY = h * 0.64;
  const boxH = h * 0.25;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = `bold ${Math.round(size * 0.058)}px Inter, "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(titleText, w * 0.5, boxY + boxH * 0.34, boxW - 26);

  ctx.fillStyle = '#334155';
  ctx.font = `600 ${Math.round(size * 0.04)}px Inter, "Segoe UI", Arial, sans-serif`;
  ctx.fillText(descText, w * 0.5, boxY + boxH * 0.71, boxW - 28);
  ctx.restore();

  // Bottom Close Crystal Gem (interactive close button on floating unlock popup)
  if (opts.includeCloseGem) {
    const gemX = w * 0.5;
    const gemY = h - 26;
    drawFacetedGem(
      ctx,
      gemX,
      gemY,
      opts.hoverClose ? 22 : 18,
      opts.hoverClose ? 22 : 18,
      '#fca5a5',
      '#60a5fa',
      '#dc2626',
      '#1d4ed8',
      opts.hoverClose ? '#ffffff' : '#ef4444',
    );
  }
}
