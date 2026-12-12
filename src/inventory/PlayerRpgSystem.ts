import * as THREE from 'three';
import { AvatarCustomization } from '../avatar/PlayerRigIK';
import { getBodySetSpec, getHeadRaceSpec } from '../avatar/AvatarCatalog';
import { i18n } from '../i18n/translations';
import type { MobDiet } from '../entities/MobBehaviorSystem';

export type WeaponKind =
  | 'sword'
  | 'dagger'
  | 'staff'
  | 'axe'
  | 'mace'
  | 'shield'
  | 'orb'
  | 'bow';

export type SkillKey =
  | 'sword'
  | 'dagger'
  | 'staff'
  | 'axe'
  | 'mace'
  | 'shield'
  | 'fireMagic'
  | 'bow'
  | 'lockpicking';

export type MobId = 'slime';
export type LearnedSkillId = 'aether_gather' | 'mob_summon';
export type SkillCategoryTab = 'passive' | 'combat' | 'magic';
export type MasteryConstructedSkillKey =
  | 'sword'
  | 'axe'
  | 'bow'
  | 'mace'
  | 'dagger'
  | 'shield'
  | 'staff'
  | 'fireMagic';
export type ConstructedSkillId = LearnedSkillId | MasteryConstructedSkillKey;
export type CodexInteractionType = 'hit' | 'attackedBy' | 'healed';

export interface CodexEntry {
  mobId: MobId;
  encountered: boolean;
  hitCount: number;
  attackedByCount: number;
  healedCount: number;
  killCount: number;
  studyTarget: number;
}

export interface MobCombatSpec {
  mobId: MobId;
  diet: MobDiet;
  attackType: 'physical' | 'magic' | 'acid';
  damageMin: number;
  damageMax: number;
  attackIntervalSec: number;
  maxHp: number;
  massKg: number;
  level: number;
  colorVariant: 'green' | 'purple' | 'acid' | 'yellow' | 'red' | 'black';
}

export const MOB_CODEX_SPECS: Record<MobId, MobCombatSpec> = {
  slime: {
    mobId: 'slime',
    diet: 'herbivore',
    attackType: 'physical',
    damageMin: 22,
    damageMax: 32,
    attackIntervalSec: 1.5,
    maxHp: 260,
    massKg: 50,
    level: 2,
    colorVariant: 'green',
  },
};

export type AchievementId =
  | 'slime_kills_10'
  | 'bow_streak_10'
  | 'bow_dist_30'
  | 'bow_dist_40'
  | 'bow_dist_50'
  | 'bow_dist_60'
  | 'bow_dist_70'
  | 'bow_dist_80'
  | 'bow_dist_90'
  | 'bow_dist_100'
  | 'strength_80'
  | 'strength_90'
  | 'strength_100'
  | 'plants_10'
  | 'plants_25'
  | 'plants_50'
  | 'plants_75'
  | 'plants_100';

export type AchievementCategory = 'combat' | 'bow' | 'strength' | 'gather';

export interface AchievementDefinition {
  id: AchievementId;
  category: AchievementCategory;
  target: number;
  accentHex: string;
  getTitle: () => string;
  getDesc: () => string;
}

const BOW_DISTANCE_MILESTONES = [30, 40, 50, 60, 70, 80, 90, 100] as const;
const STRENGTH_MILESTONES = [80, 90, 100] as const;
const PLANT_MILESTONES = [10, 25, 50, 75, 100] as const;

export const ACHIEVEMENT_CATALOG: readonly AchievementDefinition[] = [
  {
    id: 'slime_kills_10',
    category: 'combat',
    target: 10,
    accentHex: '#22c55e',
    getTitle: () => i18n.lang.achievements.slime10Title,
    getDesc: () => i18n.lang.achievements.slime10Desc,
  },
  {
    id: 'bow_streak_10',
    category: 'bow',
    target: 10,
    accentHex: '#38bdf8',
    getTitle: () => i18n.lang.achievements.bowStreak10Title,
    getDesc: () => i18n.lang.achievements.bowStreak10Desc,
  },
  ...BOW_DISTANCE_MILESTONES.map((dist): AchievementDefinition => ({
    id: `bow_dist_${dist}` as AchievementId,
    category: 'bow',
    target: dist,
    accentHex: dist >= 80 ? '#fbbf24' : '#0ea5e9',
    getTitle: () => i18n.lang.achievements.bowDistTitle.replace('{dist}', String(dist)),
    getDesc: () => i18n.lang.achievements.bowDistDesc.replace('{dist}', String(dist)),
  })),
  ...STRENGTH_MILESTONES.map((kg): AchievementDefinition => ({
    id: `strength_${kg}` as AchievementId,
    category: 'strength',
    target: kg,
    accentHex: '#f97316',
    getTitle: () => i18n.lang.achievements.strTitle.replace('{kg}', String(kg)),
    getDesc: () => i18n.lang.achievements.strDesc.replace('{kg}', String(kg)),
  })),
  ...PLANT_MILESTONES.map((cnt): AchievementDefinition => ({
    id: `plants_${cnt}` as AchievementId,
    category: 'gather',
    target: cnt,
    accentHex: '#10b981',
    getTitle: () => i18n.lang.achievements.plantsTitle.replace('{count}', String(cnt)),
    getDesc: () => i18n.lang.achievements.plantsDesc.replace('{count}', String(cnt)),
  })),
];

export function getAchievementDefinition(id: AchievementId): AchievementDefinition {
  return ACHIEVEMENT_CATALOG.find((a) => a.id === id) ?? ACHIEVEMENT_CATALOG[0];
}

export type LyraQuestId = 'slime5' | 'herbs5' | 'slime10';

export type LyraQuestStage =
  | 'none'
  | 'slime5_active'
  | 'slime5_ready_handin'
  | 'slime5_handed_book'
  | 'herbs5_active'
  | 'herbs5_ready_handin'
  | 'slime10_active'
  | 'slime10_ready_handin'
  | 'all_done';

export interface LyraQuestDefinition {
  id: LyraQuestId;
  targetKills: number;
  prerequisiteId?: string;
  rewardKind: 'book' | 'bag_small_15';
  rewardSkillId?: LearnedSkillId;
}

export const LYRA_QUEST_CATALOG: readonly LyraQuestDefinition[] = [
  { id: 'slime5', targetKills: 5, rewardKind: 'book', rewardSkillId: 'aether_gather' },
  { id: 'herbs5', targetKills: 5, prerequisiteId: 'slime5', rewardKind: 'bag_small_15' },
  { id: 'slime10', targetKills: 10, prerequisiteId: 'slime5', rewardKind: 'book', rewardSkillId: 'mob_summon' },
];

export type SecretRarity = 'white' | 'green' | 'blue' | 'purple' | 'gold';
export type ItemRarity = 'white' | 'green' | 'blue' | 'purple' | 'gold' | 'mythic';

export const RARITY_COLORS: Record<ItemRarity, { hex: string; num: number }> = {
  white: { hex: '#f8fafc', num: 0xffffff },
  green: { hex: '#22c55e', num: 0x22c55e },
  blue: { hex: '#38bdf8', num: 0x38bdf8 },
  purple: { hex: '#a855f7', num: 0xa855f7 },
  gold: { hex: '#fbbf24', num: 0xfbbf24 },
  mythic: { hex: '#ff4d1a', num: 0xff4d1a }, // Orange-red top tier ("оранжевые, почти красные")
};

export type EquipmentTab = 'clothing' | 'armor';

export type HandGripMode = 'magnet' | 'gripHold';

export type BodyHolsterSlotId = 'leftBack' | 'rightBack' | 'leftWaist' | 'rightWaist';

export function isWaistWeaponKind(kind?: WeaponKind): boolean {
  return kind === 'dagger' || kind === 'orb';
}

export type EquipSlotId =
  | 'head'
  | 'necklace'
  | 'shoulders'
  | 'chest'
  | 'lumbar'
  | 'belt'
  | 'leftHand'
  | 'rightHand'
  | 'leftBack'
  | 'rightBack'
  | 'leftWaist'
  | 'rightWaist'
  | 'thighs'
  | 'shins'
  | 'feet'
  | 'ring1'
  | 'ring2'
  | 'ring3'
  | 'ring4'
  | 'ring5';

export type ArmorWeightClass = 'light' | 'medium' | 'heavy';

export const SHIELD_BASH_IMPACT_KG = 250;

export type CardThemeKind = 'emerald' | 'crimson' | 'amber' | 'arcane' | 'cyan';

export interface ItemCardMeta {
  templateId: string;
  title: string;
  count: number;
  durationSec?: number; // undefined = permanent (∞)
  priceGold: number;
  priceSilver: number;
  usageText: string;
  propertiesText: string;
  theme: CardThemeKind;
  accentColor: string;
  rarity?: ItemRarity;
}

export interface RpgItem {
  uid: string;
  templateId: string;
  category: 'weapon' | 'ammo' | 'armor' | 'clothing' | 'accessory' | 'loot' | 'bag';
  weaponKind?: WeaponKind;
  armorClass?: ArmorWeightClass;
  rarity?: ItemRarity;
  bagCols?: number;
  bagRows?: number;
  bagCapacity?: number;
  count: number;
  maxStack: number;
  allowedTabs: EquipmentTab[];
  allowedSlots: EquipSlotId[];
  damageMin?: number;
  damageMax?: number;
  defense?: number;
  impactForceKg?: number;
  weightKg: number;
  accentColor: string;
  priceGold?: number;
  priceSilver?: number;
  durationSec?: number;
  cardTheme?: CardThemeKind;
  getCardUsage?: () => string;
  getCardProperties?: () => string;
  getName: () => string;
  getDesc: () => string;
}

export interface WeaponSkillProgress {
  key: SkillKey;
  unlocked: boolean;
  level: number;
  xp: number;
  nextLevelXp: number;
  getName: () => string;
}

export type ItemLocation =
  | { kind: 'inventory'; bag: number; index: number }
  | { kind: 'equipment'; tab: EquipmentTab; slot: EquipSlotId };

export interface PickupForgeResult {
  ok: boolean;
  reason?: 'alreadyOwned' | 'orbLimit' | 'inventoryFull';
  autoEquippedSlot?: 'leftHand' | 'rightHand';
  addedArrows?: number;
  item?: RpgItem;
}

export interface WeaponSpecMeta {
  kind: WeaponKind;
  dmgMin: number;
  dmgMax: number;
  weightKg: number;
  impactForceKg: number;
  priceGold: number;
  priceSilver: number;
  durationSec?: number;
  cardTheme: CardThemeKind;
  accentColor: string;
  rarity: ItemRarity;
  preferredHand: 'leftHand' | 'rightHand';
  skillKey: SkillKey;
  getName: () => string;
}

export const WEAPON_SPECS: Record<WeaponKind, WeaponSpecMeta> = {
  sword: {
    kind: 'sword',
    dmgMin: 36,
    dmgMax: 48,
    weightKg: 2.6,
    impactForceKg: 38,
    priceGold: 3,
    priceSilver: 0,
    cardTheme: 'cyan',
    accentColor: '#38bdf8',
    rarity: 'white',
    preferredHand: 'rightHand',
    skillKey: 'sword',
    getName: () => i18n.lang.items.aetherSword,
  },
  dagger: {
    kind: 'dagger',
    dmgMin: 24,
    dmgMax: 34,
    weightKg: 0.8,
    impactForceKg: 14,
    priceGold: 1,
    priceSilver: 40,
    cardTheme: 'cyan',
    accentColor: '#67e8f9',
    rarity: 'white',
    preferredHand: 'rightHand',
    skillKey: 'dagger',
    getName: () => i18n.lang.items.crystalDagger,
  },
  staff: {
    kind: 'staff',
    dmgMin: 40,
    dmgMax: 54,
    weightKg: 2.2,
    impactForceKg: 32,
    priceGold: 3,
    priceSilver: 80,
    cardTheme: 'arcane',
    accentColor: '#a855f7',
    rarity: 'white',
    preferredHand: 'rightHand',
    skillKey: 'staff',
    getName: () => i18n.lang.items.crystalStaff,
  },
  axe: {
    kind: 'axe',
    dmgMin: 46,
    dmgMax: 62,
    weightKg: 4.5,
    impactForceKg: 62,
    priceGold: 3,
    priceSilver: 20,
    cardTheme: 'amber',
    accentColor: '#f59e0b',
    rarity: 'white',
    preferredHand: 'rightHand',
    skillKey: 'axe',
    getName: () => i18n.lang.items.battleAxe,
  },
  mace: {
    kind: 'mace',
    dmgMin: 44,
    dmgMax: 58,
    weightKg: 5.0,
    impactForceKg: 75,
    priceGold: 3,
    priceSilver: 50,
    cardTheme: 'amber',
    accentColor: '#eab308',
    rarity: 'white',
    preferredHand: 'rightHand',
    skillKey: 'mace',
    getName: () => i18n.lang.items.runicMace,
  },
  shield: {
    kind: 'shield',
    dmgMin: 22,
    dmgMax: 34,
    weightKg: 3.2,
    impactForceKg: SHIELD_BASH_IMPACT_KG,
    priceGold: 2,
    priceSilver: 60,
    cardTheme: 'cyan',
    accentColor: '#60a5fa',
    rarity: 'white',
    preferredHand: 'leftHand',
    skillKey: 'shield',
    getName: () => i18n.lang.items.aegisShield,
  },
  orb: {
    kind: 'orb',
    dmgMin: 25,
    dmgMax: 35,
    weightKg: 1.2,
    impactForceKg: 18,
    priceGold: 0,
    priceSilver: 85,
    durationSec: 4,
    cardTheme: 'crimson',
    accentColor: '#f97316',
    rarity: 'white',
    preferredHand: 'rightHand',
    skillKey: 'fireMagic',
    getName: () => i18n.lang.items.energyOrb,
  },
  bow: {
    kind: 'bow',
    dmgMin: 34,
    dmgMax: 50,
    weightKg: 1.4,
    impactForceKg: 28,
    priceGold: 2,
    priceSilver: 90,
    cardTheme: 'emerald',
    accentColor: '#34d399',
    rarity: 'white',
    preferredHand: 'leftHand',
    skillKey: 'bow',
    getName: () => i18n.lang.items.aetherBow,
  },
};

const ARMOR_SLOT_BASE_KG: Partial<Record<EquipSlotId, number>> = {
  head: 2.2,
  shoulders: 2.6,
  chest: 6.4,
  lumbar: 2.4,
  belt: 1.2,
  thighs: 3.2,
  shins: 2.6,
  feet: 1.8,
  necklace: 0.25,
};

const ARMOR_CLASS_FACTOR: Record<ArmorWeightClass, number> = {
  light: 0.45,
  medium: 1.0,
  heavy: 1.9,
};

export function calculateArmorWeightKg(
  slot: EquipSlotId,
  armorClass: ArmorWeightClass,
  sizeScale = 1.0,
): number {
  const base = ARMOR_SLOT_BASE_KG[slot] ?? 0.5;
  return Math.round(base * ARMOR_CLASS_FACTOR[armorClass] * Math.pow(sizeScale, 3) * 10) / 10;
}

export const SKILL_ORDER: SkillKey[] = [
  'sword',
  'dagger',
  'staff',
  'axe',
  'mace',
  'shield',
  'fireMagic',
  'bow',
  'lockpicking',
];

export const INVENTORY_COLS = 5;
export const INVENTORY_ROWS = 6;
export const INVENTORY_SIZE = INVENTORY_COLS * INVENTORY_ROWS; // 30
export const MAX_BAG_TABS = 5;

export interface EquippedBagSlot {
  bagItem: RpgItem | null;
  cols: number;
  rows: number;
  slots: (RpgItem | null)[];
}

export class PlayerRpgSystem {
  public readonly inventory: (RpgItem | null)[] = new Array(INVENTORY_SIZE).fill(null);
  public readonly extraBags: EquippedBagSlot[] = Array.from(
    { length: MAX_BAG_TABS - 1 },
    () => ({ bagItem: null, cols: 0, rows: 0, slots: [] }),
  );
  public activeBagIdx = 0;
  public activeEquipTab: EquipmentTab = 'clothing';

  public get activeBagsUnlocked(): number {
    let n = 1;
    for (const b of this.extraBags) {
      if (b.bagItem) n++;
    }
    return n;
  }

  public isBagSlotUnlocked(bagIdx: number): boolean {
    if (bagIdx === 0) return true;
    const extra = this.extraBags[bagIdx - 1];
    return Boolean(extra && extra.bagItem);
  }

  public getBagInfo(bagIdx: number): {
    unlocked: boolean;
    cols: number;
    rows: number;
    slots: (RpgItem | null)[];
    bagItem: RpgItem | null;
  } {
    if (bagIdx === 0) {
      return {
        unlocked: true,
        cols: INVENTORY_COLS,
        rows: INVENTORY_ROWS,
        slots: this.inventory,
        bagItem: null,
      };
    }
    const extra = this.extraBags[bagIdx - 1];
    if (!extra || !extra.bagItem) {
      return { unlocked: false, cols: 0, rows: 0, slots: [], bagItem: null };
    }
    return {
      unlocked: true,
      cols: extra.cols,
      rows: extra.rows,
      slots: extra.slots,
      bagItem: extra.bagItem,
    };
  }

  private getUnlockedBagEntries(): { bag: number; slots: (RpgItem | null)[] }[] {
    const out: { bag: number; slots: (RpgItem | null)[] }[] = [{ bag: 0, slots: this.inventory }];
    for (let i = 0; i < this.extraBags.length; i++) {
      if (this.extraBags[i].bagItem) {
        out.push({ bag: i + 1, slots: this.extraBags[i].slots });
      }
    }
    return out;
  }

  private findFirstEmptyBagCell(): { bag: number; index: number; slots: (RpgItem | null)[] } | null {
    for (const entry of this.getUnlockedBagEntries()) {
      const idx = entry.slots.findIndex((x) => x === null);
      if (idx >= 0) return { bag: entry.bag, index: idx, slots: entry.slots };
    }
    return null;
  }

  private countEmptyBagCells(): number {
    let total = 0;
    for (const entry of this.getUnlockedBagEntries()) {
      for (const it of entry.slots) {
        if (it === null) total++;
      }
    }
    return total;
  }

  // Shared hand slots visible on both Clothing and Armor tabs
  public readonly handSlots: Record<'leftHand' | 'rightHand', RpgItem | null> = {
    leftHand: null,
    rightHand: null,
  };

  // Per-hand grip behavior: 'magnet' (green: stays magnetized in hand) vs 'gripHold' (red: drop on release)
  public readonly handGripModes: Record<'leftHand' | 'rightHand', HandGripMode> = {
    leftHand: 'magnet',
    rightHand: 'magnet',
  };

  // Two invisible shoulder-blade weapon slots on player's upper back (sword, axe, mace, staff, bow, shield)
  public readonly backSlots: Record<'leftBack' | 'rightBack', RpgItem | null> = {
    leftBack: null,
    rightBack: null,
  };

  // Two invisible lower rear-belt weapon slots on player's waist (daggers & magic orbs)
  public readonly waistSlots: Record<'leftWaist' | 'rightWaist', RpgItem | null> = {
    leftWaist: null,
    rightWaist: null,
  };

  // Armor tab slots (all empty initially)
  public readonly armorSlots: Partial<Record<EquipSlotId, RpgItem | null>> = {
    head: null,
    necklace: null,
    shoulders: null,
    chest: null,
    lumbar: null,
    belt: null,
    thighs: null,
    shins: null,
    feet: null,
    ring1: null,
    ring2: null,
    ring3: null,
    ring4: null,
    ring5: null,
  };

  // Clothing tab accessory slots (rings + necklace) + exclusive clothing items (future)
  public readonly clothingExtraSlots: Partial<Record<EquipSlotId, RpgItem | null>> = {
    necklace: null,
    ring1: null,
    ring2: null,
    ring3: null,
    ring4: null,
    ring5: null,
  };

  public readonly claimedForgeWeapons = new Set<WeaponKind>();
  public readonly skills: Record<SkillKey, WeaponSkillProgress>;

  // Strength stat (initial 56 kg max lift; 50 kg x 100 reps = 5,000 kg-work -> +1 kg, then +15%/level)
  public strengthKg = 56;
  public strengthXp = 0;
  public strengthNextXp = 5000;

  // Agility stat (initial 20 -> 2.0% base dodge, 30 -> 3.0% dodge; trained by sharp strikes, +15% faster armed)
  public agility = 20;
  public agilityXp = 0;
  public agilityNextXp = 3000;

  // Classic currency (Gold & Silver) & Lockpicks
  public goldCoins = 0;
  public silverCoins = 0;
  public lockpicks = 0;

  // Learned & Mastery Dwelling Skills (unlocked via ancient books or reaching Lv.2+ with weapon/magic)
  public readonly learnedSkills = new Set<LearnedSkillId>();
  public activeConstructedSkill: ConstructedSkillId | null = null;
  public boundSummonMob: MobId | null = null;

  // Bestiary / Monster Codex (unlocks ONLY upon active interaction: hit, attackedBy, healed)
  public readonly mobCodex: Record<MobId, CodexEntry> = {
    slime: {
      mobId: 'slime',
      encountered: false,
      hitCount: 0,
      attackedByCount: 0,
      healedCount: 0,
      killCount: 0,
      studyTarget: 30,
    },
  };

  // Lyra NPC Mini-Quest state machine + extensible per-player quest tags
  public lyraQuestStage: LyraQuestStage = 'none';
  public slimeQuestKills = 0;
  public slimeQuestTarget = 5;
  public readonly completedQuestTags = new Set<string>();
  public readonly declinedQuestTags = new Set<string>();
  public activeQuestId: string | null = null;

  // Player Achievements, Bow Record & Home Shelf Trophies
  public readonly unlockedAchievements = new Set<AchievementId>();
  public totalSlimesKilled = 0;
  public bowHitStreak = 0;
  public bestBowHitStreak = 0;
  public bestBowHitMeters = 0;
  public plantsHarvested = 0;
  public readonly homeShelfAchievements = new Map<string, AchievementId>();

  private itemSeq = 0;
  private customizationRef: AvatarCustomization = {
    headRace: 'aurelian',
    torsoSet: 'paladin',
    armsSet: 'paladin',
    legsSet: 'paladin',
  };
  private listeners = new Set<() => void>();

  constructor() {
    this.skills = {
      sword: this.makeSkill('sword', () => i18n.lang.rpg.skillSword),
      dagger: this.makeSkill('dagger', () => i18n.lang.rpg.skillDagger),
      staff: this.makeSkill('staff', () => i18n.lang.rpg.skillStaff),
      axe: this.makeSkill('axe', () => i18n.lang.rpg.skillAxe),
      mace: this.makeSkill('mace', () => i18n.lang.rpg.skillMace),
      shield: this.makeSkill('shield', () => i18n.lang.rpg.skillShield),
      fireMagic: this.makeSkill('fireMagic', () => i18n.lang.rpg.skillFireMagic),
      bow: this.makeSkill('bow', () => i18n.lang.rpg.skillBow),
      lockpicking: this.makeSkill('lockpicking', () => i18n.lang.stats.skillLockpicking, 150),
    };
  }

  private makeSkill(key: SkillKey, getName: () => string, nextLevelXp = 250): WeaponSkillProgress {
    return {
      key,
      unlocked: false,
      level: 1,
      xp: 0,
      nextLevelXp,
      getName,
    };
  }

  public unlockLockpickingSkill(): boolean {
    if (this.skills.lockpicking.unlocked) return false;
    this.skills.lockpicking.unlocked = true;
    this.notifyChanged();
    return true;
  }

  public addCoins(gold: number, silver: number) {
    if (gold <= 0 && silver <= 0) return;
    this.goldCoins += Math.max(0, Math.round(gold));
    this.silverCoins += Math.max(0, Math.round(silver));
    this.notifyChanged();
  }

  public addLockpicks(count: number) {
    if (count <= 0) return;
    this.lockpicks += Math.round(count);
    this.notifyChanged();
  }

  public consumeLockpick(): boolean {
    if (this.lockpicks <= 0) return false;
    this.lockpicks -= 1;
    this.notifyChanged();
    return true;
  }

  public getSecretChestCoins(rarity: SecretRarity): { gold: number; silver: number } {
    switch (rarity) {
      case 'white':
        return { gold: 3, silver: 15 };
      case 'green':
        return { gold: 7, silver: 35 };
      case 'blue':
        return { gold: 14, silver: 60 };
      case 'purple':
        return { gold: 25, silver: 95 };
      case 'gold':
        return { gold: 50, silver: 150 };
    }
  }

  public grantSecretChestLoot(rarity: SecretRarity): RpgItem | null {
    const emptySpot = this.findFirstEmptyBagCell();
    if (!emptySpot) return null;

    const rarityAccent: Record<SecretRarity, string> = {
      white: '#e2e8f0',
      green: '#34d399',
      blue: '#38bdf8',
      purple: '#c084fc',
      gold: '#fbbf24',
    };
    const defenseBonus: Record<SecretRarity, number> = {
      white: 4,
      green: 7,
      blue: 12,
      purple: 18,
      gold: 26,
    };
    const armorClsMap: Record<SecretRarity, ArmorWeightClass> = {
      white: 'light',
      green: 'light',
      blue: 'medium',
      purple: 'medium',
      gold: 'heavy',
    };

    const rarityLabel = (): string => {
      switch (rarity) {
        case 'white': return i18n.lang.secret.rarityWhite;
        case 'green': return i18n.lang.secret.rarityGreen;
        case 'blue': return i18n.lang.secret.rarityBlue;
        case 'purple': return i18n.lang.secret.rarityPurple;
        case 'gold': return i18n.lang.secret.rarityGold;
      }
    };

    type LootSpec = {
      templateId: string;
      category: 'armor' | 'accessory';
      allowedTabs: EquipmentTab[];
      allowedSlots: EquipSlotId[];
      slotForWeight: EquipSlotId;
      defMult: number;
      getName: () => string;
    };

    const specs: LootSpec[] = [
      {
        templateId: `chest_ring_${rarity}`,
        category: 'accessory',
        allowedTabs: ['clothing', 'armor'],
        allowedSlots: ['ring1', 'ring2', 'ring3', 'ring4', 'ring5'],
        slotForWeight: 'ring1',
        defMult: 0.45,
        getName: () => i18n.lang.secret.lootRing,
      },
      {
        templateId: `chest_necklace_${rarity}`,
        category: 'accessory',
        allowedTabs: ['clothing', 'armor'],
        allowedSlots: ['necklace'],
        slotForWeight: 'necklace',
        defMult: 0.6,
        getName: () => i18n.lang.secret.lootNecklace,
      },
      {
        templateId: `chest_belt_${rarity}`,
        category: 'armor',
        allowedTabs: ['armor'],
        allowedSlots: ['belt'],
        slotForWeight: 'belt',
        defMult: 0.75,
        getName: () => i18n.lang.secret.lootBelt,
      },
      {
        templateId: `chest_helmet_${rarity}`,
        category: 'armor',
        allowedTabs: ['armor'],
        allowedSlots: ['head'],
        slotForWeight: 'head',
        defMult: 0.9,
        getName: () => i18n.lang.secret.lootHelmet,
      },
      {
        templateId: `chest_cuirass_${rarity}`,
        category: 'armor',
        allowedTabs: ['armor'],
        allowedSlots: ['chest'],
        slotForWeight: 'chest',
        defMult: 1.45,
        getName: () => i18n.lang.secret.lootCuirass,
      },
      {
        templateId: `chest_pauldrons_${rarity}`,
        category: 'armor',
        allowedTabs: ['armor'],
        allowedSlots: ['shoulders'],
        slotForWeight: 'shoulders',
        defMult: 0.95,
        getName: () => i18n.lang.secret.lootPauldrons,
      },
      {
        templateId: `chest_greaves_${rarity}`,
        category: 'armor',
        allowedTabs: ['armor'],
        allowedSlots: ['thighs'],
        slotForWeight: 'thighs',
        defMult: 1.05,
        getName: () => i18n.lang.secret.lootGreaves,
      },
      {
        templateId: `chest_boots_${rarity}`,
        category: 'armor',
        allowedTabs: ['armor'],
        allowedSlots: ['feet'],
        slotForWeight: 'feet',
        defMult: 0.85,
        getName: () => i18n.lang.secret.lootBoots,
      },
    ];

    const pick = specs[Math.floor(Math.random() * specs.length)];
    const armorCls = armorClsMap[rarity];
    const weightKg =
      pick.category === 'accessory'
        ? pick.slotForWeight === 'necklace'
          ? 0.2
          : 0.1
        : calculateArmorWeightKg(pick.slotForWeight, armorCls, 1.0);
    const defense = Math.max(1, Math.round(defenseBonus[rarity] * pick.defMult));

    const priceGoldByRarity: Record<SecretRarity, number> = {
      white: 1,
      green: 2,
      blue: 5,
      purple: 10,
      gold: 20,
    };
    const priceSilverByRarity: Record<SecretRarity, number> = {
      white: 20,
      green: 50,
      blue: 40,
      purple: 0,
      gold: 50,
    };
    const themeByRarity: Record<SecretRarity, CardThemeKind> = {
      white: 'cyan',
      green: 'emerald',
      blue: 'cyan',
      purple: 'arcane',
      gold: 'amber',
    };

    const item: RpgItem = {
      uid: `item_${++this.itemSeq}`,
      templateId: pick.templateId,
      category: pick.category,
      armorClass: pick.category === 'armor' ? armorCls : undefined,
      rarity,
      count: 1,
      maxStack: 1,
      allowedTabs: pick.allowedTabs,
      allowedSlots: pick.allowedSlots,
      defense,
      weightKg,
      accentColor: rarityAccent[rarity],
      priceGold: priceGoldByRarity[rarity],
      priceSilver: priceSilverByRarity[rarity],
      cardTheme: themeByRarity[rarity],
      getCardUsage: () =>
        pick.category === 'accessory' ? i18n.lang.loot.usageAccessory : i18n.lang.loot.usageArmor,
      getCardProperties: () => {
        const clsLabel =
          armorCls === 'heavy'
            ? i18n.lang.rpg.armorClassHeavy
            : armorCls === 'medium'
              ? i18n.lang.rpg.armorClassMedium
              : i18n.lang.rpg.armorClassLight;
        return i18n.lang.loot.propArmor
          .replace('{def}', String(defense))
          .replace('{cls}', clsLabel)
          .replace('{wt}', String(weightKg));
      },
      getName: () => `${pick.getName()} (${rarityLabel().split(' ')[0]})`,
      getDesc: () =>
        `${rarityLabel()} · ${i18n.lang.rpg.defenseLabel}: +${defense} · ${i18n.lang.rpg.weightLabel}: ${weightKg} ${i18n.lang.rpg.kgUnit}`,
    };

    emptySpot.slots[emptySpot.index] = item;
    this.notifyChanged();
    return item;
  }

  public countInventoryTemplate(templateId: string): number {
    let total = 0;
    for (const entry of this.getUnlockedBagEntries()) {
      for (const it of entry.slots) {
        if (it && it.templateId === templateId && it.count > 0) {
          total += it.count;
        }
      }
    }
    return total;
  }

  public consumeInventoryTemplateCount(templateId: string, qty: number): boolean {
    if (qty <= 0) return true;
    if (this.countInventoryTemplate(templateId) < qty) return false;
    let remaining = qty;
    for (const entry of this.getUnlockedBagEntries()) {
      for (let i = 0; i < entry.slots.length && remaining > 0; i++) {
        const it = entry.slots[i];
        if (it && it.templateId === templateId && it.count > 0) {
          const take = Math.min(remaining, it.count);
          it.count -= take;
          remaining -= take;
          if (it.count <= 0) {
            entry.slots[i] = null;
          }
        }
      }
    }
    this.syncHerbQuestProgressInternal();
    this.notifyChanged();
    return true;
  }

  private willFreeSlotAfterConsumingTemplate(templateId: string, qty: number): boolean {
    if (this.findFirstEmptyBagCell() !== null) return true;
    let remaining = qty;
    let freed = 0;
    for (const entry of this.getUnlockedBagEntries()) {
      for (const it of entry.slots) {
        if (it && it.templateId === templateId && it.count > 0 && remaining > 0) {
          const take = Math.min(remaining, it.count);
          remaining -= take;
          if (it.count - take <= 0) freed++;
        }
      }
    }
    return freed > 0;
  }

  public addLootToInventory(newItem: RpgItem): boolean {
    let remaining = newItem.count;
    // First stack into existing matching templateId slots across all equipped bags
    for (const entry of this.getUnlockedBagEntries()) {
      for (const existing of entry.slots) {
        if (existing && existing.templateId === newItem.templateId && existing.count < existing.maxStack) {
          const addAmt = Math.min(remaining, existing.maxStack - existing.count);
          existing.count += addAmt;
          remaining -= addAmt;
          if (remaining <= 0) {
            this.syncHerbQuestProgressInternal();
            this.notifyChanged();
            return true;
          }
        }
      }
    }
    const emptySpot = this.findFirstEmptyBagCell();
    if (!emptySpot) {
      if (remaining < newItem.count) {
        this.syncHerbQuestProgressInternal();
        this.notifyChanged();
      }
      return false;
    }
    emptySpot.slots[emptySpot.index] = { ...newItem, count: remaining };
    this.syncHerbQuestProgressInternal();
    this.notifyChanged();
    return true;
  }

  /**
   * Consumes 1 unit of an inventory item (matched first by exact uid, then by templateId across all unlocked bags).
   * Updates both the live inventory stack and any card snapshot reference.
   */
  public consumeInventoryItem(
    targetItem: RpgItem | null,
    templateFallback?: string,
  ): { consumed: boolean; remainingCount: number } {
    const tpl = targetItem?.templateId ?? templateFallback;
    let foundSlots: (RpgItem | null)[] | null = null;
    let foundIdx = -1;

    if (targetItem) {
      for (const entry of this.getUnlockedBagEntries()) {
        const idx = entry.slots.findIndex((x) => x !== null && x.uid === targetItem.uid && x.count > 0);
        if (idx >= 0) {
          foundSlots = entry.slots;
          foundIdx = idx;
          break;
        }
      }
    }
    if (foundIdx < 0 && tpl) {
      for (const entry of this.getUnlockedBagEntries()) {
        const idx = entry.slots.findIndex((x) => x !== null && x.templateId === tpl && x.count > 0);
        if (idx >= 0) {
          foundSlots = entry.slots;
          foundIdx = idx;
          break;
        }
      }
    }
    if (!foundSlots || foundIdx < 0) {
      return { consumed: false, remainingCount: 0 };
    }

    const invItem = foundSlots[foundIdx]!;
    invItem.count = Math.max(0, invItem.count - 1);
    if (targetItem && targetItem !== invItem && targetItem.count > 0) {
      targetItem.count = Math.max(0, targetItem.count - 1);
    }
    if (invItem.count <= 0) {
      foundSlots[foundIdx] = null;
    }
    this.syncHerbQuestProgressInternal();
    this.notifyChanged();
    return {
      consumed: true,
      remainingCount: targetItem ? targetItem.count : invItem.count,
    };
  }

  /**
   * Rolls Slime Loot on kill and stores collected items directly in inventory:
   * - Monster Soul Crystal (Малый/Средний/Большой кристалл силы): 100% guaranteed, 1 pc per slime (tier by monsterLevel)
   * - Slime Fragment (Часть слизи): 90% chance, random 1..3 pcs (0G 6S, ∞, Ingredient)
   * - Slime Core (Ядро слизи): 15% rarity, max 1 per slime (0G 30S, ∞, Not edible / Mixable / Ingredient)
   */
  public rollAndCollectSlimeLoot(
    monsterLevel = 2,
    affinity: 'strength' | 'magic' = 'strength',
  ): { droppedCards: RpgItem[]; inventoryFull: boolean } {
    const droppedCards: RpgItem[] = [];
    let inventoryFull = false;

    const pushLoot = (item: RpgItem) => {
      // Clone a card-snapshot with exact rolled quantity before inventory merges stacks
      const cardSnapshot: RpgItem = { ...item };
      const added = this.addLootToInventory(item);
      if (!added) inventoryFull = true;
      droppedCards.push(cardSnapshot);
    };

    // 1. Monster Soul Crystal / Life Heart (100% guaranteed 1 per monster, tier depends on monster level)
    const tier = monsterLevel >= 50 ? 'large' : monsterLevel >= 20 ? 'medium' : 'small';
    const tplId = `crystal_${affinity}_${tier}`;
    pushLoot(this.createSlimeLootItem(tplId, 1));

    // 2. Slime Fragment (optional 90%, qty 1..3)
    if (Math.random() < 0.90) {
      const qty = 1 + Math.floor(Math.random() * 3);
      pushLoot(this.createSlimeLootItem('slime_piece', qty));
    }

    // 3. Slime Core (rare optional 15%, strictly max 1 per slime)
    if (Math.random() < 0.15) {
      pushLoot(this.createSlimeLootItem('slime_core', 1));
    }

    return { droppedCards, inventoryFull };
  }

  public createSlimeLootItem(templateId: string, count = 1): RpgItem {
    if (templateId === 'slime_core') {
      return {
        uid: `item_${++this.itemSeq}`,
        templateId: 'slime_core',
        category: 'loot',
        count,
        maxStack: 99,
        allowedTabs: [],
        allowedSlots: [],
        weightKg: 0.4,
        accentColor: '#22c55e',
        priceGold: 0,
        priceSilver: 30,
        cardTheme: 'emerald',
        getCardUsage: () => i18n.lang.loot.usageNotEdibleMix,
        getCardProperties: () => i18n.lang.loot.propIngredient,
        getName: () => i18n.lang.loot.slimeCoreName,
        getDesc: () => `${i18n.lang.loot.usageNotEdibleMix} · ${i18n.lang.loot.propIngredient}`,
      };
    }

    if (templateId === 'slime_piece') {
      return {
        uid: `item_${++this.itemSeq}`,
        templateId: 'slime_piece',
        category: 'loot',
        count,
        maxStack: 99,
        allowedTabs: [],
        allowedSlots: [],
        weightKg: 0.15,
        accentColor: '#4ade80',
        priceGold: 0,
        priceSilver: 6,
        cardTheme: 'emerald',
        getCardUsage: () => '',
        getCardProperties: () => i18n.lang.loot.propNotEdibleIngredient,
        getName: () => i18n.lang.loot.slimePieceName,
        getDesc: () => `${i18n.lang.loot.usageNotEdibleMix} · ${i18n.lang.loot.propIngredient}`,
      };
    }

    const isMagic = templateId.includes('magic');
    const isLarge = templateId.endsWith('large');
    const isMedium = templateId.endsWith('medium');
    const silverVal = isLarge ? 120 : isMedium ? 60 : 25;
    return {
      uid: `item_${++this.itemSeq}`,
      templateId,
      category: 'loot',
      count,
      maxStack: 99,
      allowedTabs: [],
      allowedSlots: [],
      weightKg: isLarge ? 0.6 : isMedium ? 0.4 : 0.25,
      accentColor: isMagic ? '#38bdf8' : '#ef4444',
      priceGold: isLarge ? 1 : 0,
      priceSilver: isLarge ? 20 : silverVal,
      cardTheme: isMagic ? 'cyan' : 'crimson',
      getCardUsage: () => '',
      getCardProperties: () => i18n.lang.loot.propUndefined,
      getName: () => {
        if (isMagic) {
          return isLarge
            ? i18n.lang.loot.crystalMagicLargeName
            : isMedium
              ? i18n.lang.loot.crystalMagicMediumName
              : i18n.lang.loot.crystalMagicSmallName;
        }
        return isLarge
          ? i18n.lang.loot.crystalStrengthLargeName
          : isMedium
            ? i18n.lang.loot.crystalStrengthMediumName
            : i18n.lang.loot.crystalStrengthSmallName;
      },
      getDesc: () => `${i18n.lang.loot.propSoulCrystalDesc} · ${i18n.lang.loot.propUndefined}`,
    };
  }

  /**
   * Rolls Moon Grass harvest count:
   * - 20% -> 3 pcs
   * - 40% -> 2 pcs
   * - 40% -> 1 pc
   */
  public rollMoonGrassQuantity(): number {
    const r = Math.random();
    if (r < 0.2) return 3;
    if (r < 0.6) return 2;
    return 1;
  }

  public createMoonGrassItem(count = 1): RpgItem {
    return {
      uid: `item_${++this.itemSeq}`,
      templateId: 'moon_grass',
      category: 'loot',
      count,
      maxStack: 99,
      allowedTabs: [],
      allowedSlots: [],
      weightKg: 0.1,
      accentColor: '#22c55e',
      priceGold: 0,
      priceSilver: 23,
      durationSec: 12,
      cardTheme: 'emerald',
      getCardUsage: () => i18n.lang.loot.usageCanMix,
      getCardProperties: () => i18n.lang.loot.propMoonGrass,
      getName: () => i18n.lang.loot.moonGrassName,
      getDesc: () => `${i18n.lang.loot.usageCanMix} · ${i18n.lang.loot.propMoonGrass.replace(/\n/g, ' ')}`,
    };
  }

  public createSkillBookItem(skillId: LearnedSkillId, count = 1): RpgItem {
    const isGather = skillId === 'aether_gather';
    return {
      uid: `item_${++this.itemSeq}`,
      templateId: isGather ? 'book_aether_gather' : 'book_summon_mob',
      category: 'loot',
      rarity: isGather ? 'purple' : 'gold',
      count,
      maxStack: 5,
      allowedTabs: [],
      allowedSlots: [],
      weightKg: 0.6,
      accentColor: isGather ? '#a855f7' : '#fbbf24',
      priceGold: isGather ? 1 : 15,
      priceSilver: 0,
      durationSec: 3,
      cardTheme: isGather ? 'arcane' : 'amber',
      getCardUsage: () =>
        isGather ? i18n.lang.loot.bookAetherGatherUsage : i18n.lang.loot.bookSummonMobUsage,
      getCardProperties: () =>
        isGather ? i18n.lang.loot.bookAetherGatherProp : i18n.lang.loot.bookSummonMobProp,
      getName: () =>
        isGather ? i18n.lang.loot.bookAetherGatherName : i18n.lang.loot.bookSummonMobName,
      getDesc: () =>
        isGather
          ? `${i18n.lang.loot.bookAetherGatherUsage} · ${i18n.lang.loot.bookAetherGatherProp.replace(/\n/g, ' ')}`
          : `${i18n.lang.loot.bookSummonMobUsage} · ${i18n.lang.loot.bookSummonMobProp.replace(/\n/g, ' ')}`,
    };
  }

  public createSmallBagItem(): RpgItem {
    return {
      uid: `item_${++this.itemSeq}`,
      templateId: 'bag_small_15',
      category: 'bag',
      rarity: 'green',
      bagCols: 5,
      bagRows: 3,
      bagCapacity: 15,
      count: 1,
      maxStack: 1,
      allowedTabs: [],
      allowedSlots: [],
      weightKg: 0.8,
      accentColor: '#10b981',
      priceGold: 2,
      priceSilver: 0,
      cardTheme: 'emerald',
      getCardUsage: () => i18n.lang.loot.bagSmall15Usage,
      getCardProperties: () => i18n.lang.loot.bagSmall15Prop,
      getName: () => i18n.lang.loot.bagSmall15Name,
      getDesc: () => `${i18n.lang.loot.bagSmall15Usage} · ${i18n.lang.loot.bagSmall15Prop.replace(/\n/g, ' ')}`,
    };
  }

  public equipBagFromLocation(
    from: ItemLocation,
    targetBagIdx: number,
  ): {
    ok: boolean;
    reason?: 'bagSlot1Permanent' | 'invalidSlot' | 'bagNotEmpty' | 'notABag';
    equippedBagItem?: RpgItem;
    replacedBagItem?: RpgItem | null;
  } {
    if (targetBagIdx === 0) {
      return { ok: false, reason: 'bagSlot1Permanent' };
    }
    if (targetBagIdx < 1 || targetBagIdx >= MAX_BAG_TABS) {
      return { ok: false, reason: 'invalidSlot' };
    }
    const extra = this.extraBags[targetBagIdx - 1];
    if (!extra) return { ok: false, reason: 'invalidSlot' };
    if (from.kind !== 'inventory') {
      return { ok: false, reason: 'notABag' };
    }
    if (from.bag === targetBagIdx) {
      return { ok: false, reason: 'invalidSlot' };
    }
    const bagInfo = this.getBagInfo(from.bag);
    if (!bagInfo.unlocked || from.index < 0 || from.index >= bagInfo.slots.length) {
      return { ok: false, reason: 'invalidSlot' };
    }
    const item = bagInfo.slots[from.index];
    if (!item || item.category !== 'bag' || (item.bagCapacity ?? 0) <= 0) {
      return { ok: false, reason: 'notABag' };
    }
    const prevBag = extra.bagItem;
    if (prevBag !== null && extra.slots.some((s) => s !== null)) {
      return { ok: false, reason: 'bagNotEmpty' };
    }

    const cols = Math.max(1, item.bagCols ?? 5);
    const rows = Math.max(1, item.bagRows ?? 3);
    bagInfo.slots[from.index] = prevBag ?? null;
    extra.bagItem = item;
    extra.cols = cols;
    extra.rows = rows;
    extra.slots = new Array(cols * rows).fill(null);
    this.activeBagIdx = targetBagIdx;
    this.notifyChanged();
    return { ok: true, equippedBagItem: item, replacedBagItem: prevBag };
  }

  public learnSkillFromBook(
    skillId: LearnedSkillId,
    targetItem: RpgItem | null,
    templateFallback?: string,
  ): { learned: boolean; consumed: boolean; alreadyLearned: boolean } {
    const cons = this.consumeInventoryItem(
      targetItem,
      templateFallback ?? (skillId === 'aether_gather' ? 'book_aether_gather' : 'book_summon_mob'),
    );
    if (!cons.consumed) {
      return { learned: false, consumed: false, alreadyLearned: this.learnedSkills.has(skillId) };
    }
    const alreadyLearned = this.learnedSkills.has(skillId);
    this.learnedSkills.add(skillId);
    if (!this.activeConstructedSkill) {
      this.activeConstructedSkill = skillId;
    }
    this.notifyChanged();
    return { learned: true, consumed: true, alreadyLearned };
  }

  public isConstructedSkillUnlocked(skillId: ConstructedSkillId): boolean {
    if (skillId === 'aether_gather' || skillId === 'mob_summon') {
      return this.learnedSkills.has(skillId);
    }
    return this.skills[skillId].level >= 2;
  }

  public getConstructedSkillCategory(skillId: ConstructedSkillId): SkillCategoryTab {
    if (skillId === 'aether_gather') return 'passive';
    if (skillId === 'fireMagic' || skillId === 'mob_summon') return 'magic';
    return 'combat';
  }

  public getConstructedSkillsByTab(tab: SkillCategoryTab): ConstructedSkillId[] {
    const order: Record<SkillCategoryTab, ConstructedSkillId[]> = {
      passive: ['aether_gather'],
      combat: ['sword', 'axe', 'bow', 'mace', 'dagger', 'shield', 'staff'],
      magic: ['fireMagic', 'mob_summon'],
    };
    return order[tab].filter((id) => this.isConstructedSkillUnlocked(id));
  }

  public selectConstructedSkill(skillId: ConstructedSkillId | null): boolean {
    if (skillId !== null && !this.isConstructedSkillUnlocked(skillId)) return false;
    this.activeConstructedSkill = skillId;
    this.notifyChanged();
    return true;
  }

  public selectBoundSummonMob(mobId: MobId | null): boolean {
    if (mobId === null) {
      this.boundSummonMob = null;
      this.notifyChanged();
      return true;
    }
    if (!this.isMobFullyStudied(mobId)) return false;
    this.boundSummonMob = mobId;
    this.notifyChanged();
    return true;
  }

  public recordMobInteraction(
    mobId: MobId,
    kind: CodexInteractionType,
  ): { newlyDiscovered: boolean } {
    const entry = this.mobCodex[mobId];
    const wasDiscovered = entry.encountered;
    entry.encountered = true;
    if (kind === 'hit') entry.hitCount += 1;
    else if (kind === 'attackedBy') entry.attackedByCount += 1;
    else if (kind === 'healed') entry.healedCount += 1;
    this.notifyChanged();
    return { newlyDiscovered: !wasDiscovered };
  }

  public recordMobKill(mobId: MobId): {
    newlyDiscovered: boolean;
    newlyFullyStudied: boolean;
    kills: number;
    target: number;
    unlockedAchievements: AchievementId[];
  } {
    const entry = this.mobCodex[mobId];
    const wasDiscovered = entry.encountered;
    const wasStudied = entry.killCount >= entry.studyTarget;
    entry.encountered = true;
    entry.killCount = Math.min(entry.studyTarget, entry.killCount + 1);
    const nowStudied = entry.killCount >= entry.studyTarget;

    const unlockedAchievements: AchievementId[] = [];
    if (mobId === 'slime') {
      this.totalSlimesKilled += 1;
      if (this.totalSlimesKilled >= 10) {
        this.tryUnlockAchievement('slime_kills_10', unlockedAchievements);
      }
    }

    this.notifyChanged();
    return {
      newlyDiscovered: !wasDiscovered,
      newlyFullyStudied: !wasStudied && nowStudied,
      kills: entry.killCount,
      target: entry.studyTarget,
      unlockedAchievements,
    };
  }

  private tryUnlockAchievement(id: AchievementId, out: AchievementId[]) {
    if (!this.unlockedAchievements.has(id)) {
      this.unlockedAchievements.add(id);
      out.push(id);
    }
  }

  public recordBowArrowResult(
    hit: boolean,
    distanceMeters: number,
  ): {
    unlocked: AchievementId[];
    isNewRecord: boolean;
    bestMeters: number;
    streak: number;
  } {
    const unlocked: AchievementId[] = [];
    let isNewRecord = false;

    if (!hit) {
      if (this.bowHitStreak !== 0) {
        this.bowHitStreak = 0;
        this.notifyChanged();
      }
      return {
        unlocked,
        isNewRecord: false,
        bestMeters: this.bestBowHitMeters,
        streak: this.bowHitStreak,
      };
    }

    this.bowHitStreak += 1;
    if (this.bowHitStreak > this.bestBowHitStreak) {
      this.bestBowHitStreak = this.bowHitStreak;
    }
    if (this.bowHitStreak >= 10) {
      this.tryUnlockAchievement('bow_streak_10', unlocked);
    }

    const roundedDist = Math.round(Math.max(0, distanceMeters) * 10) / 10;
    if (roundedDist > this.bestBowHitMeters) {
      this.bestBowHitMeters = roundedDist;
      isNewRecord = true;
    }

    for (const d of BOW_DISTANCE_MILESTONES) {
      if (distanceMeters >= d) {
        this.tryUnlockAchievement(`bow_dist_${d}` as AchievementId, unlocked);
      }
    }

    this.notifyChanged();
    return {
      unlocked,
      isNewRecord,
      bestMeters: this.bestBowHitMeters,
      streak: this.bowHitStreak,
    };
  }

  public recordPlantHarvested(qty: number): AchievementId[] {
    const unlocked: AchievementId[] = [];
    const add = Math.max(0, Math.round(qty));
    if (add <= 0) return unlocked;
    this.plantsHarvested += add;
    for (const c of PLANT_MILESTONES) {
      if (this.plantsHarvested >= c) {
        this.tryUnlockAchievement(`plants_${c}` as AchievementId, unlocked);
      }
    }
    this.notifyChanged();
    return unlocked;
  }

  public getAchievementProgress(id: AchievementId): {
    current: number;
    target: number;
    unlocked: boolean;
  } {
    const def = getAchievementDefinition(id);
    const unlocked = this.unlockedAchievements.has(id);
    let current = 0;
    if (id === 'slime_kills_10') {
      current = Math.min(def.target, this.totalSlimesKilled);
    } else if (id === 'bow_streak_10') {
      current = Math.min(def.target, Math.max(this.bowHitStreak, this.bestBowHitStreak));
    } else if (id.startsWith('bow_dist_')) {
      current = Math.min(def.target, Math.floor(this.bestBowHitMeters));
    } else if (id.startsWith('strength_')) {
      current = Math.min(def.target, Math.floor(this.strengthKg));
    } else if (id.startsWith('plants_')) {
      current = Math.min(def.target, this.plantsHarvested);
    }
    return { current, target: def.target, unlocked };
  }

  public getUnlockedAchievementIds(): AchievementId[] {
    return ACHIEVEMENT_CATALOG.filter((a) => this.unlockedAchievements.has(a.id)).map((a) => a.id);
  }

  public setHomeShelfAchievement(slotId: string, achId: AchievementId | null): boolean {
    if (!slotId) return false;
    if (achId === null) {
      const deleted = this.homeShelfAchievements.delete(slotId);
      if (deleted) this.notifyChanged();
      return deleted;
    }
    if (!this.unlockedAchievements.has(achId)) return false;
    this.homeShelfAchievements.set(slotId, achId);
    this.notifyChanged();
    return true;
  }

  public getHomeShelfAchievement(slotId: string): AchievementId | null {
    return this.homeShelfAchievements.get(slotId) ?? null;
  }

  public isMobFullyStudied(mobId: MobId): boolean {
    const entry = this.mobCodex[mobId];
    return entry.encountered && entry.killCount >= entry.studyTarget;
  }

  public getDiscoveredCodexEntries(): CodexEntry[] {
    return Object.values(this.mobCodex).filter((e) => e.encountered);
  }

  public getCompletedQuestTags(): string[] {
    return Array.from(this.completedQuestTags);
  }

  public getDeclinedQuestTags(): string[] {
    return Array.from(this.declinedQuestTags);
  }

  public hasCompletedAllLyraQuests(): boolean {
    return LYRA_QUEST_CATALOG.every((q) => this.completedQuestTags.has(q.id));
  }

  public getNextAvailableLyraQuest(includeDeclined = false): LyraQuestDefinition | null {
    if (this.activeQuestId) return null;
    if (
      this.lyraQuestStage === 'slime5_ready_handin' ||
      this.lyraQuestStage === 'herbs5_ready_handin' ||
      this.lyraQuestStage === 'slime10_ready_handin'
    ) {
      return null;
    }
    for (const q of LYRA_QUEST_CATALOG) {
      if (this.completedQuestTags.has(q.id)) continue;
      if (q.prerequisiteId && !this.completedQuestTags.has(q.prerequisiteId)) continue;
      if (!includeDeclined && this.declinedQuestTags.has(q.id)) continue;
      return q;
    }
    return null;
  }

  public isLyraQuestDeclined(questId: string): boolean {
    return this.declinedQuestTags.has(questId);
  }

  private resolveIdleQuestStage(): LyraQuestStage {
    if (this.hasCompletedAllLyraQuests()) return 'all_done';
    if (this.completedQuestTags.has('slime5')) return 'slime5_handed_book';
    return 'none';
  }

  private syncHerbQuestProgressInternal(): {
    justCompleted: boolean;
    count: number;
    target: number;
    stage: LyraQuestStage;
  } {
    if (this.lyraQuestStage !== 'herbs5_active' && this.lyraQuestStage !== 'herbs5_ready_handin') {
      return {
        justCompleted: false,
        count: this.slimeQuestKills,
        target: this.slimeQuestTarget,
        stage: this.lyraQuestStage,
      };
    }
    const prevStage = this.lyraQuestStage;
    const count = this.countInventoryTemplate('moon_grass');
    this.slimeQuestKills = Math.min(5, count);
    this.slimeQuestTarget = 5;
    this.lyraQuestStage = count >= 5 ? 'herbs5_ready_handin' : 'herbs5_active';
    const justCompleted = prevStage === 'herbs5_active' && this.lyraQuestStage === 'herbs5_ready_handin';
    return {
      justCompleted,
      count: this.slimeQuestKills,
      target: 5,
      stage: this.lyraQuestStage,
    };
  }

  public syncHerbQuestProgress(): {
    justCompleted: boolean;
    count: number;
    target: number;
    stage: LyraQuestStage;
  } {
    const res = this.syncHerbQuestProgressInternal();
    if (res.justCompleted) {
      this.notifyChanged();
    }
    return res;
  }

  public acceptLyraQuest(quest: LyraQuestId) {
    if (this.completedQuestTags.has(quest)) return;
    if (quest === 'slime5' && (this.lyraQuestStage === 'none' || !this.activeQuestId)) {
      this.activeQuestId = 'slime5';
      this.declinedQuestTags.delete('slime5');
      this.lyraQuestStage = 'slime5_active';
      this.slimeQuestKills = 0;
      this.slimeQuestTarget = 5;
      this.notifyChanged();
    } else if (
      quest === 'herbs5' &&
      (this.lyraQuestStage === 'slime5_handed_book' ||
        (this.completedQuestTags.has('slime5') && !this.activeQuestId))
    ) {
      this.activeQuestId = 'herbs5';
      this.declinedQuestTags.delete('herbs5');
      const count = this.countInventoryTemplate('moon_grass');
      this.slimeQuestKills = Math.min(5, count);
      this.slimeQuestTarget = 5;
      this.lyraQuestStage = count >= 5 ? 'herbs5_ready_handin' : 'herbs5_active';
      this.notifyChanged();
    } else if (
      quest === 'slime10' &&
      (this.lyraQuestStage === 'slime5_handed_book' ||
        (this.completedQuestTags.has('slime5') && !this.activeQuestId))
    ) {
      this.activeQuestId = 'slime10';
      this.declinedQuestTags.delete('slime10');
      this.lyraQuestStage = 'slime10_active';
      this.slimeQuestKills = 0;
      this.slimeQuestTarget = 10;
      this.notifyChanged();
    }
  }

  public declineLyraQuest(questId: string) {
    if (!questId || this.completedQuestTags.has(questId) || this.activeQuestId === questId) return;
    this.declinedQuestTags.add(questId);
    this.notifyChanged();
  }

  public startLyraQuest(quest: LyraQuestId) {
    this.acceptLyraQuest(quest);
  }

  public recordSlimeQuestKill(): {
    justCompleted: boolean;
    kills: number;
    target: number;
    stage: LyraQuestStage;
  } {
    if (this.lyraQuestStage === 'slime5_active') {
      this.slimeQuestKills = Math.min(5, this.slimeQuestKills + 1);
      const justCompleted = this.slimeQuestKills >= 5;
      if (justCompleted) {
        this.lyraQuestStage = 'slime5_ready_handin';
      }
      this.notifyChanged();
      return {
        justCompleted,
        kills: this.slimeQuestKills,
        target: 5,
        stage: this.lyraQuestStage,
      };
    }
    if (this.lyraQuestStage === 'slime10_active') {
      this.slimeQuestKills = Math.min(10, this.slimeQuestKills + 1);
      const justCompleted = this.slimeQuestKills >= 10;
      if (justCompleted) {
        this.lyraQuestStage = 'slime10_ready_handin';
      }
      this.notifyChanged();
      return {
        justCompleted,
        kills: this.slimeQuestKills,
        target: 10,
        stage: this.lyraQuestStage,
      };
    }
    return {
      justCompleted: false,
      kills: this.slimeQuestKills,
      target: this.slimeQuestTarget,
      stage: this.lyraQuestStage,
    };
  }

  public claimLyraBookReward(): {
    ok: boolean;
    reason?: 'inventoryFull' | 'notEnoughHerbs';
    bookItem?: RpgItem;
    rewardKind?: 'book' | 'bag';
    skillId?: LearnedSkillId;
    questCompleted?: LyraQuestId;
  } {
    if (this.lyraQuestStage === 'slime5_ready_handin') {
      const bookItem = this.createSkillBookItem('aether_gather', 1);
      const snapshot: RpgItem = { ...bookItem };
      const added = this.addLootToInventory(bookItem);
      if (!added) return { ok: false, reason: 'inventoryFull' };
      this.completedQuestTags.add('slime5');
      this.declinedQuestTags.delete('slime5');
      this.activeQuestId = null;
      this.lyraQuestStage = this.resolveIdleQuestStage();
      this.slimeQuestKills = 0;
      this.slimeQuestTarget = 5;
      this.notifyChanged();
      return {
        ok: true,
        bookItem: snapshot,
        rewardKind: 'book',
        skillId: 'aether_gather',
        questCompleted: 'slime5',
      };
    }
    if (this.lyraQuestStage === 'herbs5_ready_handin') {
      const herbCount = this.countInventoryTemplate('moon_grass');
      if (herbCount < 5) {
        this.lyraQuestStage = 'herbs5_active';
        this.slimeQuestKills = Math.min(5, herbCount);
        this.notifyChanged();
        return { ok: false, reason: 'notEnoughHerbs' };
      }
      if (!this.willFreeSlotAfterConsumingTemplate('moon_grass', 5)) {
        return { ok: false, reason: 'inventoryFull' };
      }
      this.consumeInventoryTemplateCount('moon_grass', 5);
      const bagItem = this.createSmallBagItem();
      const snapshot: RpgItem = { ...bagItem };
      const added = this.addLootToInventory(bagItem);
      if (!added) return { ok: false, reason: 'inventoryFull' };
      this.completedQuestTags.add('herbs5');
      this.declinedQuestTags.delete('herbs5');
      this.activeQuestId = null;
      this.lyraQuestStage = this.resolveIdleQuestStage();
      this.slimeQuestKills = 0;
      this.slimeQuestTarget = 10;
      this.notifyChanged();
      return {
        ok: true,
        bookItem: snapshot,
        rewardKind: 'bag',
        questCompleted: 'herbs5',
      };
    }
    if (this.lyraQuestStage === 'slime10_ready_handin') {
      const bookItem = this.createSkillBookItem('mob_summon', 1);
      const snapshot: RpgItem = { ...bookItem };
      const added = this.addLootToInventory(bookItem);
      if (!added) return { ok: false, reason: 'inventoryFull' };
      this.completedQuestTags.add('slime10');
      this.declinedQuestTags.delete('slime10');
      this.activeQuestId = null;
      this.lyraQuestStage = this.resolveIdleQuestStage();
      this.slimeQuestKills = 10;
      this.slimeQuestTarget = 10;
      this.notifyChanged();
      return {
        ok: true,
        bookItem: snapshot,
        rewardKind: 'book',
        skillId: 'mob_summon',
        questCompleted: 'slime10',
      };
    }
    return { ok: false };
  }

  public getItemCardMeta(item: RpgItem): ItemCardMeta {
    return {
      templateId: item.templateId,
      title: item.getName(),
      count: item.count,
      durationSec: item.durationSec,
      priceGold: item.priceGold ?? 0,
      priceSilver: item.priceSilver ?? 10,
      usageText: item.getCardUsage ? item.getCardUsage() : '',
      propertiesText: item.getCardProperties ? item.getCardProperties() : item.getDesc(),
      theme: item.cardTheme ?? 'cyan',
      accentColor: item.accentColor,
      rarity: item.rarity ?? 'white',
    };
  }

  /**
   * Removes 1 unit of an item (from inventory, hands, back/waist holsters, armor, or clothing)
   * so it can be physically dropped into the 3D world as a weapon or Loot Capsule.
   */
  public extractItemForWorldDrop(targetItem: RpgItem): {
    removed: RpgItem | null;
    remainingCount: number;
    wasEquipped: boolean;
  } {
    const extractFromRef = (
      liveItem: RpgItem,
      clearSlot: () => void,
      wasEquipped: boolean,
    ) => {
      if (liveItem.count > 1) {
        liveItem.count -= 1;
        if (targetItem !== liveItem && targetItem.count > 0) {
          targetItem.count = Math.max(0, targetItem.count - 1);
        }
        const singleDrop: RpgItem = {
          ...liveItem,
          uid: `item_${++this.itemSeq}`,
          count: 1,
        };
        this.notifyChanged();
        return {
          removed: singleDrop,
          remainingCount: targetItem.count,
          wasEquipped,
        };
      }
      clearSlot();
      targetItem.count = 0;
      this.syncHerbQuestProgressInternal();
      this.notifyChanged();
      return {
        removed: liveItem,
        remainingCount: 0,
        wasEquipped,
      };
    };

    // 1. Check hand slots
    for (const hs of ['leftHand', 'rightHand'] as const) {
      const it = this.handSlots[hs];
      if (it && it.uid === targetItem.uid) {
        return extractFromRef(it, () => {
          this.handSlots[hs] = null;
        }, true);
      }
    }

    // 2. Check back & waist holster slots
    for (const bs of ['leftBack', 'rightBack'] as const) {
      const it = this.backSlots[bs];
      if (it && it.uid === targetItem.uid) {
        return extractFromRef(it, () => {
          this.backSlots[bs] = null;
        }, true);
      }
    }
    for (const ws of ['leftWaist', 'rightWaist'] as const) {
      const it = this.waistSlots[ws];
      if (it && it.uid === targetItem.uid) {
        return extractFromRef(it, () => {
          this.waistSlots[ws] = null;
        }, true);
      }
    }

    // 3. Check armor & extra clothing slots
    for (const slotKey of Object.keys(this.armorSlots) as EquipSlotId[]) {
      const it = this.armorSlots[slotKey];
      if (it && it.uid === targetItem.uid) {
        return extractFromRef(it, () => {
          this.armorSlots[slotKey] = null;
        }, true);
      }
    }
    for (const slotKey of Object.keys(this.clothingExtraSlots) as EquipSlotId[]) {
      const it = this.clothingExtraSlots[slotKey];
      if (it && it.uid === targetItem.uid) {
        return extractFromRef(it, () => {
          this.clothingExtraSlots[slotKey] = null;
        }, true);
      }
    }

    // 4. Check all unlocked inventory bag slots (exact uid first, then templateId fallback)
    for (const entry of this.getUnlockedBagEntries()) {
      const idx = entry.slots.findIndex((x) => x !== null && x.uid === targetItem.uid && x.count > 0);
      if (idx >= 0) {
        const liveItem = entry.slots[idx]!;
        return extractFromRef(liveItem, () => {
          entry.slots[idx] = null;
        }, false);
      }
    }
    for (const entry of this.getUnlockedBagEntries()) {
      const idx = entry.slots.findIndex(
        (x) => x !== null && x.templateId === targetItem.templateId && x.count > 0,
      );
      if (idx >= 0) {
        const liveItem = entry.slots[idx]!;
        return extractFromRef(liveItem, () => {
          entry.slots[idx] = null;
        }, false);
      }
    }

    return { removed: null, remainingCount: 0, wasEquipped: false };
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public notifyChanged() {
    for (const cb of this.listeners) cb();
  }

  public syncCustomization(c: AvatarCustomization) {
    this.customizationRef = { ...c };
    this.notifyChanged();
  }

  /**
   * Returns a live display entry for any Clothing slot (linked to player's Room 4 / initial customization).
   */
  public getClothingSlotDisplay(slot: EquipSlotId): {
    label: string;
    colorHex: string;
    linkedFromCustomization: boolean;
    item: RpgItem | null;
  } {
    if (slot === 'leftHand' || slot === 'rightHand') {
      const it = this.handSlots[slot];
      return {
        label: it ? it.getName() : '',
        colorHex: it ? it.accentColor : '#64748b',
        linkedFromCustomization: false,
        item: it,
      };
    }
    if (slot === 'leftBack' || slot === 'rightBack') {
      const it = this.backSlots[slot];
      return {
        label: it ? it.getName() : '',
        colorHex: it ? it.accentColor : '#64748b',
        linkedFromCustomization: false,
        item: it,
      };
    }
    if (slot === 'leftWaist' || slot === 'rightWaist') {
      const it = this.waistSlots[slot];
      return {
        label: it ? it.getName() : '',
        colorHex: it ? it.accentColor : '#64748b',
        linkedFromCustomization: false,
        item: it,
      };
    }
    if (slot === 'necklace' || slot.startsWith('ring')) {
      const it = this.clothingExtraSlots[slot] ?? null;
      return {
        label: it ? it.getName() : '',
        colorHex: it ? it.accentColor : '#64748b',
        linkedFromCustomization: false,
        item: it,
      };
    }

    const c = this.customizationRef;
    if (slot === 'head') {
      const race = getHeadRaceSpec(c.headRace);
      return {
        label: race.getName(),
        colorHex: '#' + new THREE.Color(race.skinColor).getHexString(),
        linkedFromCustomization: true,
        item: null,
      };
    }

    const setId =
      slot === 'chest'
        ? (c.chestSet ?? c.torsoSet)
        : slot === 'shoulders'
          ? (c.shouldersSet ?? c.armsSet)
          : slot === 'lumbar'
            ? (c.lumbarSet ?? c.torsoSet)
            : slot === 'thighs'
              ? (c.thighsSet ?? c.legsSet)
              : slot === 'shins' || slot === 'feet'
                ? (c.shinsSet ?? c.legsSet)
                : c.torsoSet;
    const spec = getBodySetSpec(setId);
    return {
      label: spec.getName(),
      colorHex: '#' + new THREE.Color(spec.glowColor).getHexString(),
      linkedFromCustomization: true,
      item: null,
    };
  }

  public getEquipSlotItem(tab: EquipmentTab, slot: EquipSlotId): RpgItem | null {
    if (slot === 'leftHand' || slot === 'rightHand') {
      return this.handSlots[slot];
    }
    if (slot === 'leftBack' || slot === 'rightBack') {
      return this.backSlots[slot];
    }
    if (slot === 'leftWaist' || slot === 'rightWaist') {
      return this.waistSlots[slot];
    }
    if (tab === 'armor') {
      return this.armorSlots[slot] ?? null;
    }
    return this.clothingExtraSlots[slot] ?? null;
  }

  public setEquipSlotItem(tab: EquipmentTab, slot: EquipSlotId, item: RpgItem | null) {
    if (slot === 'leftHand' || slot === 'rightHand') {
      this.handSlots[slot] = item;
      return;
    }
    if (slot === 'leftBack' || slot === 'rightBack') {
      this.backSlots[slot] = item;
      return;
    }
    if (slot === 'leftWaist' || slot === 'rightWaist') {
      this.waistSlots[slot] = item;
      return;
    }
    if (tab === 'armor') {
      this.armorSlots[slot] = item;
    } else {
      this.clothingExtraSlots[slot] = item;
    }
  }

  public isSlotEditable(tab: EquipmentTab, slot: EquipSlotId): boolean {
    if (
      slot === 'leftHand' ||
      slot === 'rightHand' ||
      slot === 'leftBack' ||
      slot === 'rightBack' ||
      slot === 'leftWaist' ||
      slot === 'rightWaist'
    ) {
      return true;
    }
    if (tab === 'armor') return true;
    // On Clothing tab: necklace & 5 rings can take inventory items; body slots mirror Room 4 appearance
    return slot === 'necklace' || slot.startsWith('ring');
  }

  public canPlaceItemInSlot(item: RpgItem, tab: EquipmentTab, slot: EquipSlotId): boolean {
    if (!this.isSlotEditable(tab, slot)) return false;
    if (
      slot === 'leftHand' ||
      slot === 'rightHand' ||
      slot === 'leftBack' ||
      slot === 'rightBack' ||
      slot === 'leftWaist' ||
      slot === 'rightWaist'
    ) {
      return item.allowedSlots.includes(slot);
    }
    return item.allowedTabs.includes(tab) && item.allowedSlots.includes(slot);
  }

  public toggleHandGripMode(slot: 'leftHand' | 'rightHand'): HandGripMode {
    const next: HandGripMode = this.handGripModes[slot] === 'magnet' ? 'gripHold' : 'magnet';
    this.handGripModes[slot] = next;
    this.notifyChanged();
    return next;
  }

  public drawFromBodySlot(
    sourceSlot: BodyHolsterSlotId,
    handSlot: 'leftHand' | 'rightHand',
  ): RpgItem | null {
    if (this.handSlots[handSlot]) return null;
    if (sourceSlot === 'leftWaist' || sourceSlot === 'rightWaist') {
      const item = this.waistSlots[sourceSlot];
      if (!item) return null;
      if (item.weaponKind === 'orb' && item.count > 1) {
        item.count -= 1;
        const single = this.createWeaponItem('orb');
        this.handSlots[handSlot] = single;
        this.notifyChanged();
        return single;
      }
      this.waistSlots[sourceSlot] = null;
      this.handSlots[handSlot] = item;
      this.notifyChanged();
      return item;
    }

    const item = this.backSlots[sourceSlot];
    if (!item) return null;
    this.backSlots[sourceSlot] = null;
    this.handSlots[handSlot] = item;
    this.notifyChanged();
    return item;
  }

  public drawFromBackSlot(
    backSide: 'leftBack' | 'rightBack',
    handSlot: 'leftHand' | 'rightHand',
  ): RpgItem | null {
    return this.drawFromBodySlot(backSide, handSlot);
  }

  public holsterToBodySlot(
    handSlot: 'leftHand' | 'rightHand',
    preferredSlot?: BodyHolsterSlotId,
  ): BodyHolsterSlotId | null {
    const item = this.handSlots[handSlot];
    if (!item) return null;

    if (isWaistWeaponKind(item.weaponKind)) {
      const first: 'leftWaist' | 'rightWaist' =
        preferredSlot === 'leftWaist' || preferredSlot === 'rightWaist'
          ? preferredSlot
          : handSlot === 'leftHand'
            ? 'leftWaist'
            : 'rightWaist';
      const second: 'leftWaist' | 'rightWaist' = first === 'leftWaist' ? 'rightWaist' : 'leftWaist';

      if (item.weaponKind === 'orb') {
        for (const wSlot of [first, second]) {
          const cur = this.waistSlots[wSlot];
          if (cur && cur.weaponKind === 'orb' && cur.count < cur.maxStack) {
            const moveAmt = Math.min(item.count, cur.maxStack - cur.count);
            cur.count += moveAmt;
            item.count -= moveAmt;
            if (item.count <= 0) this.handSlots[handSlot] = null;
            this.notifyChanged();
            return wSlot;
          }
          if (!cur) {
            this.handSlots[handSlot] = null;
            this.waistSlots[wSlot] = item;
            this.notifyChanged();
            return wSlot;
          }
        }
        return null;
      }

      const target = !this.waistSlots[first] ? first : !this.waistSlots[second] ? second : null;
      if (!target) return null;
      this.handSlots[handSlot] = null;
      this.waistSlots[target] = item;
      this.notifyChanged();
      return target;
    }

    const first: 'leftBack' | 'rightBack' =
      preferredSlot === 'leftBack' || preferredSlot === 'rightBack'
        ? preferredSlot
        : handSlot === 'leftHand'
          ? 'leftBack'
          : 'rightBack';
    const second: 'leftBack' | 'rightBack' = first === 'leftBack' ? 'rightBack' : 'leftBack';

    const target = !this.backSlots[first] ? first : !this.backSlots[second] ? second : null;
    if (!target) return null;

    this.handSlots[handSlot] = null;
    this.backSlots[target] = item;
    this.notifyChanged();
    return target;
  }

  public holsterToBackSlot(
    handSlot: 'leftHand' | 'rightHand',
    preferredBack?: 'leftBack' | 'rightBack',
  ): BodyHolsterSlotId | null {
    return this.holsterToBodySlot(handSlot, preferredBack);
  }

  public storeWeaponInBodySlot(
    item: RpgItem,
    preferredSide: 'left' | 'right' = 'right',
  ): BodyHolsterSlotId | 'inventory' | null {
    if (isWaistWeaponKind(item.weaponKind)) {
      const first: 'leftWaist' | 'rightWaist' = preferredSide === 'left' ? 'leftWaist' : 'rightWaist';
      const second: 'leftWaist' | 'rightWaist' = first === 'leftWaist' ? 'rightWaist' : 'leftWaist';
      if (item.weaponKind === 'orb') {
        for (const wSlot of [first, second]) {
          const cur = this.waistSlots[wSlot];
          if (cur && cur.weaponKind === 'orb' && cur.count < cur.maxStack) {
            const addAmt = Math.min(item.count, cur.maxStack - cur.count);
            cur.count += addAmt;
            item.count -= addAmt;
            if (item.count <= 0) {
              this.notifyChanged();
              return wSlot;
            }
          }
        }
      }
      if (!this.waistSlots[first]) {
        this.waistSlots[first] = item;
        this.notifyChanged();
        return first;
      }
      if (!this.waistSlots[second]) {
        this.waistSlots[second] = item;
        this.notifyChanged();
        return second;
      }
    } else {
      const first: 'leftBack' | 'rightBack' = preferredSide === 'left' ? 'leftBack' : 'rightBack';
      const second: 'leftBack' | 'rightBack' = first === 'leftBack' ? 'rightBack' : 'leftBack';
      if (!this.backSlots[first]) {
        this.backSlots[first] = item;
        this.notifyChanged();
        return first;
      }
      if (!this.backSlots[second]) {
        this.backSlots[second] = item;
        this.notifyChanged();
        return second;
      }
    }

    if (item.weaponKind === 'orb') {
      for (const entry of this.getUnlockedBagEntries()) {
        const invOrb = entry.slots.find((x) => x?.weaponKind === 'orb' && x.count < x.maxStack);
        if (invOrb) {
          const addAmt = Math.min(item.count, invOrb.maxStack - invOrb.count);
          invOrb.count += addAmt;
          item.count -= addAmt;
          if (item.count <= 0) {
            this.notifyChanged();
            return 'inventory';
          }
        }
      }
    }
    const emptySpot = this.findFirstEmptyBagCell();
    if (emptySpot) {
      emptySpot.slots[emptySpot.index] = item;
      this.notifyChanged();
      return 'inventory';
    }
    return null;
  }

  public storeWeaponInBackSlot(
    item: RpgItem,
    preferredBack: 'leftBack' | 'rightBack' = 'rightBack',
  ): BodyHolsterSlotId | 'inventory' | null {
    return this.storeWeaponInBodySlot(item, preferredBack === 'leftBack' ? 'left' : 'right');
  }

  public takeSingleWeaponForDrop(slot: 'leftHand' | 'rightHand'): RpgItem | null {
    const item = this.handSlots[slot];
    if (!item) return null;
    if (item.weaponKind === 'orb' && item.count > 1) {
      item.count -= 1;
      this.notifyChanged();
      return this.createWeaponItem('orb');
    }
    this.handSlots[slot] = null;
    this.notifyChanged();
    return item;
  }

  public moveOrSwap(from: ItemLocation, to: ItemLocation): boolean {
    return this.moveOrSwapDetailed(from, to).ok;
  }

  public moveOrSwapDetailed(
    from: ItemLocation,
    to: ItemLocation,
  ): { ok: boolean; routedHolsterSlot?: BodyHolsterSlotId; movedItem?: RpgItem } {
    if (from.kind === 'inventory' && to.kind === 'inventory') {
      const fromBag = this.getBagInfo(from.bag);
      const toBag = this.getBagInfo(to.bag);
      if (
        !fromBag.unlocked ||
        !toBag.unlocked ||
        from.index < 0 ||
        from.index >= fromBag.slots.length ||
        to.index < 0 ||
        to.index >= toBag.slots.length
      ) {
        return { ok: false };
      }
      if (from.bag === to.bag && from.index === to.index) return { ok: true };
      const a = fromBag.slots[from.index];
      if (!a) return { ok: false };
      const b = toBag.slots[to.index];
      // Prevent placing an equipped bag inside itself if somehow referenced
      if (b && b.templateId === a.templateId && b.count < b.maxStack) {
        const moveAmt = Math.min(a.count, b.maxStack - b.count);
        b.count += moveAmt;
        a.count -= moveAmt;
        if (a.count <= 0) fromBag.slots[from.index] = null;
      } else {
        toBag.slots[to.index] = a;
        fromBag.slots[from.index] = b;
      }
      this.notifyChanged();
      return { ok: true, movedItem: a };
    }

    if (from.kind === 'inventory' && to.kind === 'equipment') {
      const fromBag = this.getBagInfo(from.bag);
      if (!fromBag.unlocked || from.index < 0 || from.index >= fromBag.slots.length) {
        return { ok: false };
      }
      const item = fromBag.slots[from.index];
      if (!item) return { ok: false };

      // Assigning a weapon/orb to Left/Right Hand in the menu equips it to that side's behind-body holster!
      let targetSlot: EquipSlotId = to.slot;
      let routedHolsterSlot: BodyHolsterSlotId | undefined;
      if (
        (to.slot === 'leftHand' || to.slot === 'rightHand') &&
        item.category === 'weapon' &&
        item.weaponKind
      ) {
        routedHolsterSlot = isWaistWeaponKind(item.weaponKind)
          ? to.slot === 'leftHand'
            ? 'leftWaist'
            : 'rightWaist'
          : to.slot === 'leftHand'
            ? 'leftBack'
            : 'rightBack';
        targetSlot = routedHolsterSlot;
      } else if (
        to.slot === 'leftBack' ||
        to.slot === 'rightBack' ||
        to.slot === 'leftWaist' ||
        to.slot === 'rightWaist'
      ) {
        routedHolsterSlot = to.slot;
      }

      if (!this.canPlaceItemInSlot(item, to.tab, targetSlot)) return { ok: false };
      const prevEquipped = this.getEquipSlotItem(to.tab, targetSlot);
      if (prevEquipped && prevEquipped.templateId === item.templateId && prevEquipped.count < prevEquipped.maxStack) {
        const moveAmt = Math.min(item.count, prevEquipped.maxStack - prevEquipped.count);
        prevEquipped.count += moveAmt;
        item.count -= moveAmt;
        if (item.count <= 0) fromBag.slots[from.index] = null;
      } else {
        this.setEquipSlotItem(to.tab, targetSlot, item);
        fromBag.slots[from.index] = prevEquipped;
      }
      this.notifyChanged();
      return { ok: true, routedHolsterSlot, movedItem: item };
    }

    if (from.kind === 'equipment' && to.kind === 'inventory') {
      const toBag = this.getBagInfo(to.bag);
      if (!toBag.unlocked || to.index < 0 || to.index >= toBag.slots.length) {
        return { ok: false };
      }
      if (!this.isSlotEditable(from.tab, from.slot)) return { ok: false };
      const equipped = this.getEquipSlotItem(from.tab, from.slot);
      if (!equipped) return { ok: false };
      const invTarget = toBag.slots[to.index];
      if (invTarget) {
        if (invTarget.templateId === equipped.templateId && invTarget.count < invTarget.maxStack) {
          const moveAmt = Math.min(equipped.count, invTarget.maxStack - invTarget.count);
          invTarget.count += moveAmt;
          equipped.count -= moveAmt;
          if (equipped.count <= 0) this.setEquipSlotItem(from.tab, from.slot, null);
        } else {
          if (!this.canPlaceItemInSlot(invTarget, from.tab, from.slot)) return { ok: false };
          this.setEquipSlotItem(from.tab, from.slot, invTarget);
          toBag.slots[to.index] = equipped;
        }
      } else {
        this.setEquipSlotItem(from.tab, from.slot, null);
        toBag.slots[to.index] = equipped;
      }
      this.notifyChanged();
      return { ok: true, movedItem: equipped };
    }

    if (from.kind === 'equipment' && to.kind === 'equipment') {
      if (from.slot === to.slot && from.tab === to.tab) return { ok: true };
      const a = this.getEquipSlotItem(from.tab, from.slot);
      if (!a) return { ok: false };

      let targetSlot: EquipSlotId = to.slot;
      let routedHolsterSlot: BodyHolsterSlotId | undefined;
      if (
        (to.slot === 'leftHand' || to.slot === 'rightHand') &&
        from.slot !== 'leftHand' &&
        from.slot !== 'rightHand' &&
        a.category === 'weapon' &&
        a.weaponKind
      ) {
        routedHolsterSlot = isWaistWeaponKind(a.weaponKind)
          ? to.slot === 'leftHand'
            ? 'leftWaist'
            : 'rightWaist'
          : to.slot === 'leftHand'
            ? 'leftBack'
            : 'rightBack';
        targetSlot = routedHolsterSlot;
      } else if (
        to.slot === 'leftBack' ||
        to.slot === 'rightBack' ||
        to.slot === 'leftWaist' ||
        to.slot === 'rightWaist'
      ) {
        routedHolsterSlot = to.slot;
      }

      if (from.slot === targetSlot && from.tab === to.tab) return { ok: true };
      if (!this.canPlaceItemInSlot(a, to.tab, targetSlot)) return { ok: false };
      const b = this.getEquipSlotItem(to.tab, targetSlot);
      if (b && b.templateId === a.templateId && b.count < b.maxStack) {
        const moveAmt = Math.min(a.count, b.maxStack - b.count);
        b.count += moveAmt;
        a.count -= moveAmt;
        if (a.count <= 0) this.setEquipSlotItem(from.tab, from.slot, null);
      } else {
        if (b && !this.canPlaceItemInSlot(b, from.tab, from.slot)) return { ok: false };
        this.setEquipSlotItem(to.tab, targetSlot, a);
        this.setEquipSlotItem(from.tab, from.slot, b);
      }
      this.notifyChanged();
      return { ok: true, routedHolsterSlot, movedItem: a };
    }

    return { ok: false };
  }

  public getTotalOrbCount(): number {
    let total = 0;
    if (this.handSlots.leftHand?.weaponKind === 'orb') total += this.handSlots.leftHand.count;
    if (this.handSlots.rightHand?.weaponKind === 'orb') total += this.handSlots.rightHand.count;
    if (this.waistSlots.leftWaist?.weaponKind === 'orb') total += this.waistSlots.leftWaist.count;
    if (this.waistSlots.rightWaist?.weaponKind === 'orb') total += this.waistSlots.rightWaist.count;
    if (this.backSlots.leftBack?.weaponKind === 'orb') total += this.backSlots.leftBack.count;
    if (this.backSlots.rightBack?.weaponKind === 'orb') total += this.backSlots.rightBack.count;
    for (const entry of this.getUnlockedBagEntries()) {
      for (const item of entry.slots) {
        if (item?.weaponKind === 'orb') total += item.count;
      }
    }
    return total;
  }

  public getArrowCount(): number {
    let total = 0;
    for (const entry of this.getUnlockedBagEntries()) {
      for (const item of entry.slots) {
        if (item?.templateId === 'arrows') total += item.count;
      }
    }
    return total;
  }

  public consumeArrow(): boolean {
    for (const entry of this.getUnlockedBagEntries()) {
      for (let i = 0; i < entry.slots.length; i++) {
        const it = entry.slots[i];
        if (it && it.templateId === 'arrows' && it.count > 0) {
          it.count -= 1;
          if (it.count <= 0) entry.slots[i] = null;
          this.notifyChanged();
          return true;
        }
      }
    }
    return false;
  }

  public consumeOrbFromHand(preferredHand?: 'leftHand' | 'rightHand'): boolean {
    const order: ('leftHand' | 'rightHand')[] = preferredHand
      ? [preferredHand, preferredHand === 'leftHand' ? 'rightHand' : 'leftHand']
      : ['rightHand', 'leftHand'];

    const takeOrbFromAnyBag = (): RpgItem | null => {
      for (const entry of this.getUnlockedBagEntries()) {
        const idx = entry.slots.findIndex((x) => x?.weaponKind === 'orb' && x.count > 0);
        if (idx >= 0) {
          const picked = entry.slots[idx]!;
          entry.slots[idx] = null;
          return picked;
        }
      }
      return null;
    };

    for (const side of order) {
      const it = this.handSlots[side];
      if (it && it.weaponKind === 'orb' && it.count > 0) {
        it.count -= 1;
        if (it.count <= 0) {
          this.handSlots[side] = takeOrbFromAnyBag();
        }
        this.notifyChanged();
        return true;
      }
    }

    for (const entry of this.getUnlockedBagEntries()) {
      const invIdx = entry.slots.findIndex((x) => x?.weaponKind === 'orb' && x.count > 0);
      if (invIdx >= 0) {
        const it = entry.slots[invIdx]!;
        it.count -= 1;
        if (it.count <= 0) entry.slots[invIdx] = null;
        this.notifyChanged();
        return true;
      }
    }
    return false;
  }

  public addArrows(amount: number): boolean {
    for (const entry of this.getUnlockedBagEntries()) {
      const existing = entry.slots.find((x) => x?.templateId === 'arrows' && x.count < x.maxStack);
      if (existing) {
        const add = Math.min(amount, existing.maxStack - existing.count);
        existing.count += add;
        const rem = amount - add;
        if (rem > 0) {
          const emptySpot = this.findFirstEmptyBagCell();
          if (emptySpot) {
            emptySpot.slots[emptySpot.index] = this.createArrowsItem(rem);
          }
        }
        this.notifyChanged();
        return true;
      }
    }
    const emptySpot = this.findFirstEmptyBagCell();
    if (!emptySpot) return false;
    emptySpot.slots[emptySpot.index] = this.createArrowsItem(amount);
    this.notifyChanged();
    return true;
  }

  private createArrowsItem(count: number): RpgItem {
    return {
      uid: `item_${++this.itemSeq}`,
      templateId: 'arrows',
      category: 'ammo',
      count,
      maxStack: 999,
      allowedTabs: [],
      allowedSlots: [],
      weightKg: 0.5,
      accentColor: '#34d399',
      priceGold: 0,
      priceSilver: 15,
      cardTheme: 'emerald',
      getCardUsage: () => i18n.lang.loot.usageAmmo,
      getCardProperties: () => i18n.lang.loot.propAmmo.replace('{wt}', '0.5'),
      getName: () => i18n.lang.items.arrows,
      getDesc: () => i18n.lang.rpg.arrowsDesc,
    };
  }

  private createWeaponItem(kind: WeaponKind): RpgItem {
    const meta = WEAPON_SPECS[kind];
    const waistWeapon = isWaistWeaponKind(kind);
    return {
      uid: `item_${++this.itemSeq}`,
      templateId: `weapon_${kind}`,
      category: 'weapon',
      weaponKind: kind,
      rarity: meta.rarity,
      count: 1,
      maxStack: kind === 'orb' ? 3 : 1,
      allowedTabs: ['clothing', 'armor'],
      allowedSlots: waistWeapon
        ? ['rightHand', 'leftHand', 'rightWaist', 'leftWaist']
        : ['rightHand', 'leftHand', 'rightBack', 'leftBack'],
      damageMin: meta.dmgMin,
      damageMax: meta.dmgMax,
      impactForceKg: meta.impactForceKg,
      weightKg: meta.weightKg,
      accentColor: meta.accentColor,
      priceGold: meta.priceGold,
      priceSilver: meta.priceSilver,
      durationSec: meta.durationSec,
      cardTheme: meta.cardTheme,
      getCardUsage: () =>
        kind === 'orb'
          ? i18n.lang.loot.usageFireMagic
          : waistWeapon
            ? i18n.lang.loot.usageWeaponWaist
            : i18n.lang.loot.usageWeaponBack,
      getCardProperties: () => {
        const dmgStr = `${meta.dmgMin}–${meta.dmgMax}`;
        if (kind === 'orb') {
          return i18n.lang.loot.propFireOrb
            .replace('{sec}', String(meta.durationSec ?? 4))
            .replace('{dmg}', dmgStr);
        }
        if (kind === 'shield') {
          return i18n.lang.loot.propShield
            .replace('{imp}', String(meta.impactForceKg))
            .replace('{wt}', String(meta.weightKg))
            .replace('{dmg}', dmgStr);
        }
        return i18n.lang.loot.propWeapon
          .replace('{dmg}', dmgStr)
          .replace('{imp}', String(meta.impactForceKg))
          .replace('{wt}', String(meta.weightKg));
      },
      getName: meta.getName,
      getDesc: () =>
        kind === 'orb'
          ? i18n.lang.rpg.orbPoolDesc
          : kind === 'shield'
            ? i18n.lang.rpg.shieldBashDesc
            : `${i18n.lang.ui.damageLabel}: ${meta.dmgMin}–${meta.dmgMax} · ${i18n.lang.rpg.impactForceLabel}: ${meta.impactForceKg} ${i18n.lang.rpg.kgUnit}`,
    };
  }

  public tryPickupForgeWeapon(
    kind: WeaponKind,
    preferredHand?: 'left' | 'right',
  ): PickupForgeResult {
    const meta = WEAPON_SPECS[kind];

    // Special case: Fire Orbs (max 3 per player; 1st in hand if free, reserves stack on rear waist belt!)
    if (kind === 'orb') {
      if (this.getTotalOrbCount() >= 3) {
        return { ok: false, reason: 'orbLimit' };
      }
      this.skills.fireMagic.unlocked = true;

      const handKey: 'leftHand' | 'rightHand' =
        preferredHand === 'left' ? 'leftHand' : 'rightHand';
      const waistKey: 'leftWaist' | 'rightWaist' =
        preferredHand === 'left' ? 'leftWaist' : 'rightWaist';
      const otherWaist: 'leftWaist' | 'rightWaist' =
        waistKey === 'rightWaist' ? 'leftWaist' : 'rightWaist';
      const otherHand: 'leftHand' | 'rightHand' =
        handKey === 'rightHand' ? 'leftHand' : 'rightHand';

      // 1. If preferred hand is completely empty and waist isn't holding orbs yet, take 1 orb in hand
      if (!this.handSlots[handKey] && !this.waistSlots[waistKey]) {
        const newOrb = this.createWeaponItem('orb');
        this.handSlots[handKey] = newOrb;
        this.notifyChanged();
        return { ok: true, autoEquippedSlot: handKey, item: newOrb };
      }

      // 2. Stack or place orbs onto matching rear waist slot so player can reach back and pull them!
      if (this.waistSlots[waistKey]?.weaponKind === 'orb' && this.waistSlots[waistKey]!.count < 3) {
        this.waistSlots[waistKey]!.count += 1;
        this.notifyChanged();
        return { ok: true, item: this.waistSlots[waistKey]! };
      }
      if (!this.waistSlots[waistKey]) {
        const beltOrb = this.createWeaponItem('orb');
        this.waistSlots[waistKey] = beltOrb;
        this.notifyChanged();
        return { ok: true, item: beltOrb };
      }

      // 3. Fallback to opposite rear waist slot -> opposite hand -> stack in hand -> inventory
      if (this.waistSlots[otherWaist]?.weaponKind === 'orb' && this.waistSlots[otherWaist]!.count < 3) {
        this.waistSlots[otherWaist]!.count += 1;
        this.notifyChanged();
        return { ok: true, item: this.waistSlots[otherWaist]! };
      }
      if (!this.waistSlots[otherWaist]) {
        const beltOrb = this.createWeaponItem('orb');
        this.waistSlots[otherWaist] = beltOrb;
        this.notifyChanged();
        return { ok: true, item: beltOrb };
      }
      if (!this.handSlots[otherHand]) {
        const newOrb = this.createWeaponItem('orb');
        this.handSlots[otherHand] = newOrb;
        this.notifyChanged();
        return { ok: true, autoEquippedSlot: otherHand, item: newOrb };
      }
      if (this.handSlots[handKey]?.weaponKind === 'orb' && this.handSlots[handKey]!.count < 3) {
        this.handSlots[handKey]!.count += 1;
        this.notifyChanged();
        return { ok: true, autoEquippedSlot: handKey, item: this.handSlots[handKey]! };
      }
      for (const entry of this.getUnlockedBagEntries()) {
        const invOrb = entry.slots.find((x) => x?.weaponKind === 'orb' && x.count < 3);
        if (invOrb) {
          invOrb.count += 1;
          this.notifyChanged();
          return { ok: true, item: invOrb };
        }
      }
      const emptySpot = this.findFirstEmptyBagCell();
      if (!emptySpot) return { ok: false, reason: 'inventoryFull' };
      const newOrb = this.createWeaponItem('orb');
      emptySpot.slots[emptySpot.index] = newOrb;
      this.notifyChanged();
      return { ok: true, item: newOrb };
    }

    // Bow podium when player already has a bow -> grants +25 arrows into inventory!
    if (kind === 'bow' && this.claimedForgeWeapons.has('bow')) {
      const added = this.addArrows(25);
      if (!added) return { ok: false, reason: 'inventoryFull' };
      return { ok: true, addedArrows: 25 };
    }

    // All other weapons: 1 instance per player
    if (this.claimedForgeWeapons.has(kind)) {
      return { ok: false, reason: 'alreadyOwned' };
    }

    // Ensure enough inventory capacity before committing (bow also adds 1 arrow slot if needed)
    const primarySlot: 'leftHand' | 'rightHand' =
      preferredHand === 'left'
        ? 'leftHand'
        : preferredHand === 'right'
          ? 'rightHand'
          : meta.preferredHand;
    const secondarySlot: 'leftHand' | 'rightHand' =
      primarySlot === 'rightHand' ? 'leftHand' : 'rightHand';

    let equipTarget: 'leftHand' | 'rightHand' | null = null;
    if (!this.handSlots[primarySlot]) equipTarget = primarySlot;
    else if (!this.handSlots[secondarySlot]) equipTarget = secondarySlot;

    const emptyCells = this.countEmptyBagCells();
    const needsInvCellForWeapon = equipTarget === null ? 1 : 0;
    const needsInvCellForArrows =
      kind === 'bow' && this.countInventoryTemplate('arrows') === 0 ? 1 : 0;
    if (emptyCells < needsInvCellForWeapon + needsInvCellForArrows) {
      return { ok: false, reason: 'inventoryFull' };
    }

    this.claimedForgeWeapons.add(kind);
    this.skills[meta.skillKey].unlocked = true;

    const weaponItem = this.createWeaponItem(kind);
    if (equipTarget) {
      this.handSlots[equipTarget] = weaponItem;
    } else {
      const spot = this.findFirstEmptyBagCell();
      if (spot) spot.slots[spot.index] = weaponItem;
    }

    let addedArrows = 0;
    if (kind === 'bow') {
      this.addArrows(25);
      addedArrows = 25;
    }

    this.notifyChanged();
    return {
      ok: true,
      autoEquippedSlot: equipTarget ?? undefined,
      addedArrows,
      item: weaponItem,
    };
  }

  public addSkillXp(
    skillKey: SkillKey,
    damageDealt: number,
  ): { leveledUp: boolean; newLevel: number; skillName: string; unlockedSanctuary: boolean } {
    const sk = this.skills[skillKey];
    const prevLevel = sk.level;
    if (!sk.unlocked) sk.unlocked = true;
    const gained = Math.max(0, Math.round(damageDealt));
    sk.xp += gained;
    let leveledUp = false;
    while (sk.xp >= sk.nextLevelXp) {
      sk.xp -= sk.nextLevelXp;
      sk.level += 1;
      sk.nextLevelXp *= 2;
      leveledUp = true;
    }
    const unlockedSanctuary =
      leveledUp && prevLevel < 2 && sk.level >= 2 && skillKey !== 'lockpicking';
    this.notifyChanged();
    return { leveledUp, newLevel: sk.level, skillName: sk.getName(), unlockedSanctuary };
  }

  /**
   * Awards Strength progress in kg-work (lifting reps & heavy throws).
   * Base 5,000 (= 50 kg x 100 lifts) yields +1 Strength (56 -> 57 kg),
   * with +15% requirement per subsequent Strength level.
   */
  public addStrengthWork(kgWork: number): {
    leveledUp: boolean;
    newStrength: number;
    gained: number;
    unlockedAchievements: AchievementId[];
  } {
    const unlockedAchievements: AchievementId[] = [];
    const gained = Math.max(0, Math.round(kgWork));
    if (gained <= 0) {
      return {
        leveledUp: false,
        newStrength: this.strengthKg,
        gained: 0,
        unlockedAchievements,
      };
    }
    this.strengthXp += gained;
    let leveledUp = false;
    while (this.strengthXp >= this.strengthNextXp) {
      this.strengthXp -= this.strengthNextXp;
      this.strengthKg += 1;
      this.strengthNextXp = Math.round(this.strengthNextXp * 1.15);
      leveledUp = true;
    }
    for (const kg of STRENGTH_MILESTONES) {
      if (this.strengthKg >= kg) {
        this.tryUnlockAchievement(`strength_${kg}` as AchievementId, unlockedAchievements);
      }
    }
    this.notifyChanged();
    return { leveledUp, newStrength: this.strengthKg, gained, unlockedAchievements };
  }

  /**
   * Single-hand lifting capacity is strictly half of total Strength (28 kg at 56 kg Strength,
   * scaling proportionally as Strength increases). Gripping with both hands unlocks full strengthKg.
   */
  public getSingleHandStrengthKg(): number {
    return Math.round(this.strengthKg * 0.5 * 10) / 10;
  }

  public getLiftCapacityKg(handsCount: 1 | 2): number {
    return handsCount === 2 ? this.strengthKg : this.getSingleHandStrengthKg();
  }

  /**
   * Awards Agility XP from sharp strike motions (punches or sharp weapon/item slashes).
   * Base sharp bare-hand strike = 100 XP; holding a weapon, glove, or prop grants +15% (115 XP).
   */
  public addAgilityStrike(
    armedOrHoldingItem: boolean,
    baseStrikeXp = 100,
  ): {
    leveledUp: boolean;
    newAgility: number;
    gained: number;
  } {
    const raw = armedOrHoldingItem ? baseStrikeXp * 1.15 : baseStrikeXp;
    const gained = Math.max(0, Math.round(raw));
    if (gained <= 0) {
      return { leveledUp: false, newAgility: this.agility, gained: 0 };
    }
    this.agilityXp += gained;
    let leveledUp = false;
    while (this.agilityXp >= this.agilityNextXp) {
      this.agilityXp -= this.agilityNextXp;
      this.agility += 1;
      this.agilityNextXp = Math.round(this.agilityNextXp * 1.15);
      leveledUp = true;
    }
    this.notifyChanged();
    return { leveledUp, newAgility: this.agility, gained };
  }

  /**
   * Overall adventurer level derived from combat skill progress and trained Strength/Agility.
   * Starts at Level 1 and scales up smoothly as skills and attributes grow.
   */
  public getPlayerLevel(): number {
    let skillBonus = 0;
    for (const sk of Object.values(this.skills)) {
      if (sk.unlocked) {
        skillBonus += Math.max(0, sk.level - 1);
      }
    }
    const strBonus = Math.max(0, this.strengthKg - 56) * 0.5;
    const agiBonus = Math.max(0, this.agility - 20) * 0.5;
    return 1 + Math.floor((skillBonus + strBonus + agiBonus) / 2);
  }

  /**
   * Dodge chance in %: Agility * 0.1% when enemy level <= player level (20 -> 2.0%, 30 -> 3.0%).
   * If enemy is higher level, dodge scales down smoothly so +10 enemy levels reduces dodge by 50%.
   */
  public getDodgeChancePct(enemyLevel?: number): number {
    const basePct = this.agility * 0.1;
    if (enemyLevel === undefined) return basePct;
    const diff = enemyLevel - this.getPlayerLevel();
    if (diff <= 0) return basePct;
    const scale = Math.max(0.05, 1.0 / (1.0 + diff * 0.1));
    return basePct * scale;
  }

  public getEquippedArmorWeightKg(): number {
    let total = 0;
    for (const item of Object.values(this.armorSlots)) {
      if (item) total += item.weightKg * Math.max(1, item.count);
    }
    return Math.round(total * 10) / 10;
  }

  public getEquippedWeightKg(): number {
    let total = this.getEquippedArmorWeightKg();
    for (const slot of [
      this.handSlots.leftHand,
      this.handSlots.rightHand,
      this.backSlots.leftBack,
      this.backSlots.rightBack,
      this.waistSlots.leftWaist,
      this.waistSlots.rightWaist,
    ]) {
      if (slot) total += slot.weightKg * Math.max(1, slot.count);
    }
    for (const item of Object.values(this.clothingExtraSlots)) {
      if (item) total += item.weightKg * Math.max(1, item.count);
    }
    return Math.round(total * 10) / 10;
  }

  public getInventoryWeightKg(): number {
    let total = 0;
    for (const entry of this.getUnlockedBagEntries()) {
      for (const item of entry.slots) {
        if (item) {
          const unit =
            item.templateId === 'arrows'
              ? item.weightKg * (item.count / 25)
              : item.weightKg * Math.max(1, item.count);
          total += unit;
        }
      }
    }
    return Math.round(total * 10) / 10;
  }

  public getEquippedBagsWeightKg(): number {
    let total = 0;
    for (const extra of this.extraBags) {
      if (extra.bagItem) total += extra.bagItem.weightKg;
    }
    return Math.round(total * 10) / 10;
  }

  /**
   * Maximum total carried weight (Переносимый вес):
   * Derived from physical lifting Strength via `strengthKg * 2 - 60`
   * (e.g. 56 kg Strength -> 52 kg carry weight; increases smoothly as Strength grows).
   */
  public getMaxCarryWeightKg(): number {
    return Math.max(10, Math.round((this.strengthKg * 2 - 60) * 10) / 10);
  }

  /**
   * Total carried weight across equipped gear/weapons, all bags (Bag 1 + equipped Bags 2-5),
   * and equipped extra bag pouches themselves.
   */
  public getTotalCarriedWeightKg(): number {
    return (
      Math.round(
        (this.getEquippedWeightKg() +
          this.getInventoryWeightKg() +
          this.getEquippedBagsWeightKg()) *
          10,
      ) / 10
    );
  }

  public isCarryOverloaded(extraCarriedPropKg = 0): boolean {
    return this.getTotalCarriedWeightKg() + extraCarriedPropKg > this.getMaxCarryWeightKg();
  }

  public getArmorWeightClass(): ArmorWeightClass {
    let hasHeavy = false;
    let hasMedium = false;
    let armorKg = 0;
    for (const item of Object.values(this.armorSlots)) {
      if (!item) continue;
      armorKg += item.weightKg;
      if (item.armorClass === 'heavy') hasHeavy = true;
      else if (item.armorClass === 'medium') hasMedium = true;
    }
    if (hasHeavy || armorKg >= 22) return 'heavy';
    if (hasMedium || armorKg >= 9) return 'medium';
    return 'light';
  }

  /**
   * Normal movement speed (1.0x) while total carried weight is within `getMaxCarryWeightKg()`.
   * Exceeding carry weight drops movement speed by 3x (1/3 speed).
   */
  public getEncumbranceSpeedMultiplier(extraCarriedPropKg = 0): number {
    return this.isCarryOverloaded(extraCarriedPropKg) ? 1 / 3 : 1.0;
  }

  /**
   * Every 300 Agility grants +5% bonus to current movement speed.
   */
  public getAgilitySpeedMultiplier(): number {
    const tiers = Math.floor(Math.max(0, this.agility) / 300);
    return 1 + tiers * 0.05;
  }

  public getAgilitySpeedBonusPct(): number {
    return Math.floor(Math.max(0, this.agility) / 300) * 5;
  }

  /**
   * Combined movement speed multiplier: current encumbrance multiplier scaled by Agility bonus.
   */
  public getMoveSpeedMultiplier(extraCarriedPropKg = 0): number {
    return this.getEncumbranceSpeedMultiplier(extraCarriedPropKg) * this.getAgilitySpeedMultiplier();
  }

  public getWeaponCombatStats(): { attackMin: number; attackMax: number; defense: number } {
    let attackMin = 0;
    let attackMax = 0;
    let defense = 0;
    for (const slot of [this.handSlots.leftHand, this.handSlots.rightHand]) {
      if (slot?.damageMin) attackMin += slot.damageMin;
      if (slot?.damageMax) attackMax += slot.damageMax;
      if (slot?.weaponKind === 'shield') defense += 15;
    }
    for (const item of Object.values(this.armorSlots)) {
      if (item?.defense) defense += item.defense;
    }
    for (const item of Object.values(this.clothingExtraSlots)) {
      if (item?.defense) defense += item.defense;
    }
    return { attackMin, attackMax, defense };
  }
}
