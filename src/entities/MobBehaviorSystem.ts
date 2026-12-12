import * as THREE from 'three';

export type MobDiet = 'herbivore' | 'predator';
export type MobSpeciesId = 'slime' | 'goblin';

export type HerbivoreReaction = 'rush' | 'seek_ally' | 'flee';
export type PredatorReaction = 'rush' | 'call_pack';
export type MobEncounterReaction = HerbivoreReaction | PredatorReaction | 'rally_to_caller';

export interface MobSpeciesBehaviorSpec {
  species: MobSpeciesId;
  diet: MobDiet;
  foragesPlants: boolean;
  senseRadius: number;
  escapeResetRadius: number;
  packCallRadius: number;
  /** Probability (0..1) that a predator directly rushes instead of calling its pack. */
  predatorRushChance: number;
}

export const MOB_SPECIES_BEHAVIOR: Record<MobSpeciesId, MobSpeciesBehaviorSpec> = {
  slime: {
    species: 'slime',
    diet: 'herbivore',
    foragesPlants: true,
    senseRadius: 16.0,
    escapeResetRadius: 20.5,
    packCallRadius: 0,
    predatorRushChance: 1.0,
  },
  goblin: {
    species: 'goblin',
    diet: 'predator',
    foragesPlants: false,
    senseRadius: 17.0,
    escapeResetRadius: 22.0,
    packCallRadius: 24.0,
    predatorRushChance: 0.75,
  },
};

export interface MobBehaviorState {
  species: MobSpeciesId;
  diet: MobDiet;
  reaction: MobEncounterReaction | null;
  allyTargetId: number | null;
  callerId: number | null;
  dangerMemoryTimer: number;
  fleeJitterAngle: number;
  fleeJitterTimer: number;
  rallyWaitTimer: number;
  alertCallSent: boolean;
  encounterRollCount: number;
}

export interface MobBehaviorParticipant {
  id: number;
  alive: boolean;
  position: THREE.Vector3;
  behavior: MobBehaviorState;
}

export function createMobBehaviorState(species: MobSpeciesId): MobBehaviorState {
  const spec = MOB_SPECIES_BEHAVIOR[species];
  return {
    species,
    diet: spec.diet,
    reaction: null,
    allyTargetId: null,
    callerId: null,
    dangerMemoryTimer: 0,
    fleeJitterAngle: 0,
    fleeJitterTimer: 0,
    rallyWaitTimer: 0,
    alertCallSent: false,
    encounterRollCount: 0,
  };
}

export function shouldForagePlants(state: MobBehaviorState): boolean {
  return state.diet === 'herbivore' && MOB_SPECIES_BEHAVIOR[state.species].foragesPlants;
}

export function resetMobEncounter(state: MobBehaviorState): void {
  state.reaction = null;
  state.allyTargetId = null;
  state.callerId = null;
  state.dangerMemoryTimer = 0;
  state.fleeJitterAngle = 0;
  state.fleeJitterTimer = 0;
  state.rallyWaitTimer = 0;
  state.alertCallSent = false;
}

/**
 * Randomly rolls an encounter reaction each time a mob detects danger anew.
 * - Herbivores: 1/3 direct rush, 1/3 seek nearest conspecific ally, 1/3 flee (falls back to 50/50 rush/flee if alone).
 * - Predators: 75% direct rush, 25% call pack within hearing radius (falls back to rush if alone).
 */
export function rollMobEncounterReaction(
  state: MobBehaviorState,
  hasNearbyAlly: boolean,
): MobEncounterReaction {
  const spec = MOB_SPECIES_BEHAVIOR[state.species];
  state.encounterRollCount += 1;
  state.dangerMemoryTimer = 2.6;
  state.allyTargetId = null;
  state.callerId = null;
  state.alertCallSent = false;
  state.rallyWaitTimer = 0;

  if (spec.diet === 'herbivore') {
    const r = Math.random();
    if (r < 1 / 3) {
      state.reaction = 'rush';
    } else if (r < 2 / 3 && hasNearbyAlly) {
      state.reaction = 'seek_ally';
    } else if (r < 2 / 3) {
      state.reaction = Math.random() < 0.5 ? 'rush' : 'flee';
    } else {
      state.reaction = 'flee';
    }
  } else {
    if (Math.random() < spec.predatorRushChance || !hasNearbyAlly) {
      state.reaction = 'rush';
    } else {
      state.reaction = 'call_pack';
      state.rallyWaitTimer = 2.8;
    }
  }

  if (state.reaction === 'flee') {
    state.fleeJitterAngle = (Math.random() - 0.5) * 0.72;
    state.fleeJitterTimer = 1.1 + Math.random() * 1.0;
  }

  return state.reaction;
}

/**
 * Finds the nearest alive same-species mob (excluding self).
 */
export function findNearestSameSpeciesAlly<T extends MobBehaviorParticipant>(
  self: T,
  candidates: readonly T[],
  maxDistance = Infinity,
): T | null {
  let best: T | null = null;
  let bestDist = maxDistance;
  for (const other of candidates) {
    if (!other.alive || other.id === self.id) continue;
    if (other.behavior.species !== self.behavior.species) continue;
    const d = Math.hypot(
      other.position.x - self.position.x,
      other.position.z - self.position.z,
    );
    if (d < bestDist) {
      bestDist = d;
      best = other;
    }
  }
  return best;
}

/**
 * Herbivore 'seek_ally' escalation:
 * When aggression breaks out on `mob` (e.g. attacked or its partner attacks),
 * both `mob` and the ally it ran to (plus anyone huddled onto `mob`) switch to `'rush'` together.
 */
export function escalateAllyGroupToRush<T extends MobBehaviorParticipant>(
  triggerMob: T,
  sameSpeciesMobs: readonly T[],
): T[] {
  const newlyAggroed: T[] = [];

  if (triggerMob.behavior.reaction !== 'rush') {
    triggerMob.behavior.reaction = 'rush';
    triggerMob.behavior.dangerMemoryTimer = Math.max(triggerMob.behavior.dangerMemoryTimer, 4.0);
    newlyAggroed.push(triggerMob);
  }

  // Escalate the ally this mob was seeking
  if (triggerMob.behavior.allyTargetId !== null) {
    const partner = sameSpeciesMobs.find(
      (m) => m.alive && m.id === triggerMob.behavior.allyTargetId,
    );
    if (partner && partner.behavior.reaction !== 'rush') {
      partner.behavior.reaction = 'rush';
      partner.behavior.dangerMemoryTimer = Math.max(partner.behavior.dangerMemoryTimer, 4.0);
      partner.behavior.allyTargetId = null;
      newlyAggroed.push(partner);
    }
  }

  // Escalate any other mobs seeking `triggerMob`
  for (const other of sameSpeciesMobs) {
    if (!other.alive || other.id === triggerMob.id) continue;
    if (
      other.behavior.reaction === 'seek_ally' &&
      other.behavior.allyTargetId === triggerMob.id
    ) {
      other.behavior.reaction = 'rush';
      other.behavior.dangerMemoryTimer = Math.max(other.behavior.dangerMemoryTimer, 4.0);
      newlyAggroed.push(other);
    }
  }

  return newlyAggroed;
}

/**
 * Predator 'call_pack' rally helper (ready for Goblins & other carnivores):
 * Calls all same-species predators within `packCallRadius` so they run to the caller,
 * then charge the threat as a coordinated pack.
 */
export function callPredatorPack<T extends MobBehaviorParticipant>(
  caller: T,
  sameSpeciesMobs: readonly T[],
): T[] {
  const spec = MOB_SPECIES_BEHAVIOR[caller.behavior.species];
  const responders: T[] = [];
  if (spec.diet !== 'predator' || spec.packCallRadius <= 0) return responders;

  for (const other of sameSpeciesMobs) {
    if (!other.alive || other.id === caller.id) continue;
    if (other.behavior.species !== caller.behavior.species) continue;
    const d = Math.hypot(
      other.position.x - caller.position.x,
      other.position.z - caller.position.z,
    );
    if (d > spec.packCallRadius) continue;

    if (other.behavior.reaction === null || other.behavior.reaction === 'rally_to_caller') {
      other.behavior.reaction = 'rally_to_caller';
      other.behavior.callerId = caller.id;
      other.behavior.dangerMemoryTimer = 4.5;
      responders.push(other);
    }
  }
  caller.behavior.alertCallSent = true;
  return responders;
}

/**
 * Handles predator rally completion: once responders arrive near the caller (<= 3.2m)
 * or the rally timer expires, the caller and gathered responders switch into `'rush'`.
 */
export function updatePredatorPackRally<T extends MobBehaviorParticipant>(
  caller: T,
  sameSpeciesMobs: readonly T[],
  dt: number,
): boolean {
  if (caller.behavior.reaction !== 'call_pack') return false;
  caller.behavior.rallyWaitTimer -= dt;

  let anyArrived = false;
  let anyStillEnRoute = false;
  for (const other of sameSpeciesMobs) {
    if (!other.alive || other.id === caller.id) continue;
    if (other.behavior.reaction === 'rally_to_caller' && other.behavior.callerId === caller.id) {
      const d = Math.hypot(
        other.position.x - caller.position.x,
        other.position.z - caller.position.z,
      );
      if (d <= 3.2) {
        anyArrived = true;
      } else {
        anyStillEnRoute = true;
      }
    }
  }

  if (anyArrived || !anyStillEnRoute || caller.behavior.rallyWaitTimer <= 0) {
    caller.behavior.reaction = 'rush';
    caller.behavior.dangerMemoryTimer = Math.max(caller.behavior.dangerMemoryTimer, 4.5);
    for (const other of sameSpeciesMobs) {
      if (other.alive && other.behavior.reaction === 'rally_to_caller' && other.behavior.callerId === caller.id) {
        other.behavior.reaction = 'rush';
        other.behavior.callerId = null;
        other.behavior.dangerMemoryTimer = Math.max(other.behavior.dangerMemoryTimer, 4.5);
      }
    }
    return true;
  }
  return false;
}

const FLEE_CANDIDATE_OFFSETS = [0, 0.42, -0.42, 0.88, -0.88, 1.35, -1.35, 1.85, -1.85, 2.35, -2.35];

/**
 * Computes a smooth escape direction away from the threat while steering clear of arena walls
 * so fleeing mobs run wherever space is open instead of getting pinned in corners.
 */
export function computeFleeEscapeDirection(
  mobX: number,
  mobZ: number,
  threatX: number,
  threatZ: number,
  jitterAngle: number,
  isInsideWalkableBounds: (x: number, z: number) => boolean,
  outDir: THREE.Vector2,
): THREE.Vector2 {
  const dx = mobX - threatX;
  const dz = mobZ - threatZ;
  const baseAngle = Math.hypot(dx, dz) > 0.001 ? Math.atan2(dz, dx) : Math.random() * Math.PI * 2;
  const preferredAngle = baseAngle + jitterAngle;

  let bestScore = -Infinity;
  let bestDirX = Math.cos(preferredAngle);
  let bestDirZ = Math.sin(preferredAngle);

  for (const offset of FLEE_CANDIDATE_OFFSETS) {
    const angle = preferredAngle + offset;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const testNearX = mobX + dirX * 2.2;
    const testNearZ = mobZ + dirZ * 2.2;
    const testFarX = mobX + dirX * 4.2;
    const testFarZ = mobZ + dirZ * 4.2;

    if (!isInsideWalkableBounds(testNearX, testNearZ)) continue;

    const farOk = isInsideWalkableBounds(testFarX, testFarZ) ? 1.0 : 0.35;
    const distFromThreat = Math.hypot(testFarX - threatX, testFarZ - threatZ);
    const anglePenalty = Math.abs(offset) * 1.15;
    const score = distFromThreat * farOk - anglePenalty;

    if (score > bestScore) {
      bestScore = score;
      bestDirX = dirX;
      bestDirZ = dirZ;
    }
  }

  return outDir.set(bestDirX, bestDirZ).normalize();
}
