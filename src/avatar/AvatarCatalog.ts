import * as THREE from 'three';
import { i18n } from '../i18n/translations';

export type HeadRaceId =
  | 'aurelian'
  | 'kharOrc'
  | 'umbral'
  | 'crystallid'
  | 'drakonid'
  | 'forgeTitan';

export type BodySetId = 'paladin' | 'shadow' | 'aether';
export type GranularSlot =
  | 'head'
  | 'chest'
  | 'lumbar'
  | 'pelvis'
  | 'shoulders'
  | 'forearms'
  | 'hands'
  | 'thighs'
  | 'shins';

export type BodySlot = 'torso' | 'arms' | 'legs' | GranularSlot;

export const GRANULAR_SLOTS: GranularSlot[] = [
  'head',
  'chest',
  'lumbar',
  'pelvis',
  'shoulders',
  'forearms',
  'hands',
  'thighs',
  'shins',
];

export interface HeadRaceSpec {
  id: HeadRaceId;
  getName: () => string;
  skinColor: number;
  accentColor: number;
  eyeColor: number;
  /** Optional external GLTF/GLB URL hook for future 3D model replacement */
  customModelUrl?: string;
}

export interface BodySetSpec {
  id: BodySetId;
  getName: () => string;
  primaryColor: number;
  secondaryColor: number;
  trimColor: number;
  glowColor: number;
  customModelUrl?: string;
}

export interface CustomizationItemSpec {
  id: string;
  slot: GranularSlot;
  variantId: HeadRaceId | BodySetId;
  primaryColor: number;
  accentColor: number;
  glowColor: number;
  getSlotLabel: () => string;
  getName: () => string;
}

export const HEAD_RACES: HeadRaceSpec[] = [
  {
    id: 'aurelian',
    getName: () => i18n.lang.races.aurelian,
    skinColor: 0xead8c7,
    accentColor: 0xe6be68,
    eyeColor: 0x38bdf8,
  },
  {
    id: 'kharOrc',
    getName: () => i18n.lang.races.kharOrc,
    skinColor: 0x3f6e42,
    accentColor: 0x8b6a3b,
    eyeColor: 0xf97316,
  },
  {
    id: 'umbral',
    getName: () => i18n.lang.races.umbral,
    skinColor: 0x161925,
    accentColor: 0x581c87,
    eyeColor: 0xc084fc,
  },
  {
    id: 'crystallid',
    getName: () => i18n.lang.races.crystallid,
    skinColor: 0x1e40af,
    accentColor: 0x60a5fa,
    eyeColor: 0xe0f2fe,
  },
  {
    id: 'drakonid',
    getName: () => i18n.lang.races.drakonid,
    skinColor: 0x881337,
    accentColor: 0xf59e0b,
    eyeColor: 0xfef08a,
  },
  {
    id: 'forgeTitan',
    getName: () => i18n.lang.races.forgeTitan,
    skinColor: 0x64748b,
    accentColor: 0xd4af5f,
    eyeColor: 0x22d3ee,
  },
];

export const BODY_SETS: BodySetSpec[] = [
  {
    id: 'paladin',
    getName: () => i18n.lang.sets.paladin,
    primaryColor: 0xdce4f2,
    secondaryColor: 0x1e3a8a,
    trimColor: 0xe2be69,
    glowColor: 0x38bdf8,
  },
  {
    id: 'shadow',
    getName: () => i18n.lang.sets.shadow,
    primaryColor: 0x151926,
    secondaryColor: 0x312e81,
    trimColor: 0x94a3b8,
    glowColor: 0xa855f7,
  },
  {
    id: 'aether',
    getName: () => i18n.lang.sets.aether,
    primaryColor: 0x0f294a,
    secondaryColor: 0x0284c7,
    trimColor: 0xf0d27a,
    glowColor: 0x67e8f9,
  },
];

export function getSlotDisplayName(slot: GranularSlot): string {
  return i18n.lang.partSlots[slot];
}

export const CUSTOMIZATION_ITEM_DB: CustomizationItemSpec[] = [
  ...HEAD_RACES.map((race) => ({
    id: `head_${race.id}`,
    slot: 'head' as GranularSlot,
    variantId: race.id,
    primaryColor: race.skinColor,
    accentColor: race.accentColor,
    glowColor: race.eyeColor,
    getSlotLabel: () => getSlotDisplayName('head'),
    getName: race.getName,
  })),
  ...GRANULAR_SLOTS.filter((s): s is Exclude<GranularSlot, 'head'> => s !== 'head').flatMap(
    (slot) =>
      BODY_SETS.map((setSpec) => ({
        id: `${slot}_${setSpec.id}`,
        slot,
        variantId: setSpec.id,
        primaryColor: setSpec.primaryColor,
        accentColor: setSpec.trimColor,
        glowColor: setSpec.glowColor,
        getSlotLabel: () => getSlotDisplayName(slot),
        getName: setSpec.getName,
      })),
  ),
];

export function getItemsForSlot(slot: GranularSlot): CustomizationItemSpec[] {
  return CUSTOMIZATION_ITEM_DB.filter((item) => item.slot === slot);
}

export function getHeadRaceSpec(id: HeadRaceId): HeadRaceSpec {
  return HEAD_RACES.find((r) => r.id === id) ?? HEAD_RACES[0];
}

export function getBodySetSpec(id: BodySetId): BodySetSpec {
  return BODY_SETS.find((s) => s.id === id) ?? BODY_SETS[0];
}

/**
 * Modular 3D Head builder per race.
 * To replace any race with a custom .glb model in the future, swap the mesh build for that `raceId`.
 */
export function buildHeadMesh(raceId: HeadRaceId): THREE.Group {
  const spec = getHeadRaceSpec(raceId);
  const g = new THREE.Group();
  g.name = `head_${raceId}`;

  const skinMat = new THREE.MeshStandardMaterial({
    color: spec.skinColor,
    roughness: raceId === 'crystallid' ? 0.15 : raceId === 'forgeTitan' ? 0.3 : 0.55,
    metalness: raceId === 'forgeTitan' ? 0.8 : raceId === 'crystallid' ? 0.25 : 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.25,
    metalness: 0.78,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: spec.eyeColor,
    emissive: spec.eyeColor,
    emissiveIntensity: 2.2,
  });

  // Base skull
  const skullGeo =
    raceId === 'crystallid'
      ? new THREE.OctahedronGeometry(0.145, 0)
      : raceId === 'forgeTitan'
        ? new THREE.BoxGeometry(0.21, 0.25, 0.22)
        : new THREE.SphereGeometry(0.13, 18, 14);
  const skull = new THREE.Mesh(skullGeo, skinMat);
  if (raceId === 'aurelian' || raceId === 'umbral') {
    skull.scale.set(0.92, 1.12, 1.0);
  } else if (raceId === 'kharOrc') {
    skull.scale.set(1.08, 1.05, 1.05);
  } else if (raceId === 'drakonid') {
    skull.scale.set(0.95, 1.0, 1.2);
  }
  g.add(skull);

  // Glowing eyes (facing -Z forward in Three.js)
  const eyeGeo = raceId === 'forgeTitan' ? new THREE.BoxGeometry(0.14, 0.032, 0.03) : new THREE.SphereGeometry(0.02, 8, 8);
  if (raceId === 'forgeTitan') {
    const visor = new THREE.Mesh(eyeGeo, eyeMat);
    visor.position.set(0, 0.02, -0.11);
    g.add(visor);
  } else {
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.044, 0.02, -0.115);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.044;
    g.add(eyeL, eyeR);
  }

  // Distinct race silhouettes
  if (raceId === 'aurelian') {
    // Pointed elven ears + golden circlet
    const earGeo = new THREE.ConeGeometry(0.025, 0.11, 6);
    const earL = new THREE.Mesh(earGeo, skinMat);
    earL.position.set(-0.135, 0.02, 0);
    earL.rotation.z = 1.1;
    const earR = earL.clone();
    earR.position.x = 0.135;
    earR.rotation.z = -1.1;
    const circlet = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.012, 8, 24), accentMat);
    circlet.rotation.x = Math.PI / 2;
    circlet.position.y = 0.075;
    g.add(earL, earR, circlet);
  } else if (raceId === 'kharOrc') {
    // Heavy jaw + tusks + war crest
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.16), skinMat);
    jaw.position.set(0, -0.07, -0.04);
    const tuskGeo = new THREE.ConeGeometry(0.016, 0.065, 6);
    const tuskL = new THREE.Mesh(tuskGeo, new THREE.MeshStandardMaterial({ color: 0xf5f0e1, roughness: 0.4 }));
    tuskL.position.set(-0.048, -0.045, -0.12);
    tuskL.rotation.x = -0.35;
    const tuskR = tuskL.clone();
    tuskR.position.x = 0.048;
    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.18), accentMat);
    crest.position.set(0, 0.13, 0.02);
    g.add(jaw, tuskL, tuskR, crest);
  } else if (raceId === 'umbral') {
    // Sleek backward-swept shadow horns
    const hornGeo = new THREE.ConeGeometry(0.028, 0.18, 8);
    const hornL = new THREE.Mesh(hornGeo, accentMat);
    hornL.position.set(-0.075, 0.12, 0.02);
    hornL.rotation.set(-0.55, 0, 0.35);
    const hornR = hornL.clone();
    hornR.position.x = 0.075;
    hornR.rotation.z = -0.35;
    g.add(hornL, hornR);
  } else if (raceId === 'crystallid') {
    // Crown of glowing crystal shards
    for (let i = 0; i < 4; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), accentMat);
      shard.scale.set(0.6, 2.0, 0.6);
      const a = (i / 4) * Math.PI * 2;
      shard.position.set(Math.cos(a) * 0.07, 0.13, Math.sin(a) * 0.07);
      shard.rotation.z = -Math.cos(a) * 0.3;
      shard.rotation.x = Math.sin(a) * 0.3;
      g.add(shard);
    }
  } else if (raceId === 'drakonid') {
    // Armored snout + twin dragon horns
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.12), skinMat);
    snout.position.set(0, -0.03, -0.13);
    const hornGeo = new THREE.ConeGeometry(0.024, 0.16, 6);
    const hL = new THREE.Mesh(hornGeo, accentMat);
    hL.position.set(-0.07, 0.11, 0.04);
    hL.rotation.x = -0.75;
    const hR = hL.clone();
    hR.position.x = 0.07;
    g.add(snout, hL, hR);
  } else if (raceId === 'forgeTitan') {
    // Runic forehead gem + ear vents
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 0), eyeMat);
    gem.position.set(0, 0.085, -0.11);
    const ventL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 8), accentMat);
    ventL.rotation.z = Math.PI / 2;
    ventL.position.set(-0.115, 0, 0);
    const ventR = ventL.clone();
    ventR.position.x = 0.115;
    g.add(gem, ventL, ventR);
  }

  return g;
}

/** Preview miniature for museum pedestals & console materialization podiums */
export function buildSetPreviewMesh(slot: Exclude<BodySlot, 'head'>, setId: BodySetId): THREE.Group {
  const spec = getBodySetSpec(setId);
  const g = new THREE.Group();
  const matPrimary = new THREE.MeshStandardMaterial({
    color: spec.primaryColor,
    roughness: 0.3,
    metalness: 0.55,
  });
  const matTrim = new THREE.MeshStandardMaterial({
    color: spec.trimColor,
    roughness: 0.25,
    metalness: 0.85,
  });
  const matGlow = new THREE.MeshStandardMaterial({
    color: spec.glowColor,
    emissive: spec.glowColor,
    emissiveIntensity: 1.8,
  });

  if (slot === 'torso' || slot === 'chest') {
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.18), matPrimary);
    chest.position.y = slot === 'chest' ? 0.02 : 0.08;
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.2), matTrim);
    collar.position.y = slot === 'chest' ? 0.11 : 0.16;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), matGlow);
    core.position.set(0, slot === 'chest' ? 0.03 : 0.09, -0.1);
    g.add(chest, collar, core);
    if (slot === 'torso') {
      const lumbar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.15), matTrim);
      lumbar.position.y = -0.09;
      g.add(lumbar);
    }
  } else if (slot === 'lumbar') {
    const waist = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.16), matPrimary);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.07, 0.18), matTrim);
    belt.position.y = -0.03;
    const buckle = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), matGlow);
    buckle.position.set(0, -0.03, -0.095);
    g.add(waist, belt, buckle);
  } else if (slot === 'pelvis') {
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.18), matPrimary);
    const tassetL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.19), matTrim);
    tassetL.position.set(-0.11, -0.04, 0);
    const tassetR = tassetL.clone();
    tassetR.position.x = 0.11;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), matGlow);
    gem.position.set(0, 0.02, -0.1);
    g.add(pelvis, tassetL, tassetR, gem);
  } else if (slot === 'arms' || slot === 'shoulders') {
    const pauldronL = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), matTrim);
    pauldronL.position.set(-0.12, 0.08, 0);
    const pauldronR = pauldronL.clone();
    pauldronR.position.x = 0.12;
    const gem = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.09), matGlow);
    gem.position.set(0, 0.04, 0);
    g.add(pauldronL, pauldronR, gem);
    if (slot === 'arms') {
      const armL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.08), matPrimary);
      armL.position.set(-0.12, -0.06, 0);
      const armR = armL.clone();
      armR.position.x = 0.12;
      g.add(armL, armR);
    } else {
      const upperL = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.14, 0.085), matPrimary);
      upperL.position.set(-0.12, -0.03, 0);
      const upperR = upperL.clone();
      upperR.position.x = 0.12;
      g.add(upperL, upperR);
    }
  } else if (slot === 'forearms') {
    const vambraceL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.08), matPrimary);
    vambraceL.position.set(-0.085, 0, 0);
    const cuffL = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.06, 0.095), matTrim);
    cuffL.position.set(-0.085, 0.08, 0);
    const vambraceR = vambraceL.clone();
    vambraceR.position.x = 0.085;
    const cuffR = cuffL.clone();
    cuffR.position.x = 0.085;
    const rune = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.12, 0.04), matGlow);
    rune.position.set(0, 0, 0);
    g.add(vambraceL, cuffL, vambraceR, cuffR, rune);
  } else if (slot === 'hands') {
    const palmL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.11), matPrimary);
    palmL.position.set(-0.085, 0, 0);
    const knuckleL = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.048, 0.04), matTrim);
    knuckleL.position.set(-0.085, 0.01, -0.05);
    const palmR = palmL.clone();
    palmR.position.x = 0.085;
    const knuckleR = knuckleL.clone();
    knuckleR.position.x = 0.085;
    const sigil = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), matGlow);
    sigil.position.set(0, 0.04, 0);
    g.add(palmL, knuckleL, palmR, knuckleR, sigil);
  } else if (slot === 'thighs') {
    const cuisseL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.11), matPrimary);
    cuisseL.position.set(-0.085, 0, 0);
    const trimL = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.055, 0.125), matTrim);
    trimL.position.set(-0.085, 0.08, 0);
    const cuisseR = cuisseL.clone();
    cuisseR.position.x = 0.085;
    const trimR = trimL.clone();
    trimR.position.x = 0.085;
    g.add(cuisseL, trimL, cuisseR, trimR);
  } else if (slot === 'shins') {
    const greaveL = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.22, 0.1), matPrimary);
    greaveL.position.set(-0.085, 0.04, 0);
    const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.075, 0.17), matTrim);
    bootL.position.set(-0.085, -0.09, -0.03);
    const greaveR = greaveL.clone();
    greaveR.position.x = 0.085;
    const bootR = bootL.clone();
    bootR.position.x = 0.085;
    g.add(greaveL, bootL, greaveR, bootR);
  } else {
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.11), matPrimary);
    legL.position.set(-0.08, 0.02, 0);
    const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.17), matTrim);
    bootL.position.set(-0.08, -0.14, -0.03);
    const legR = legL.clone();
    legR.position.x = 0.08;
    const bootR = bootL.clone();
    bootR.position.x = 0.08;
    g.add(legL, bootL, legR, bootR);
  }

  return g;
}
