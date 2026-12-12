import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';

export interface ActiveMoonGrassBuff {
  elapsedSinceTick: number;
  ticksRemaining: number; // 4 ticks × 3s = 12s total
  healPerTick: number;    // 5 HP per 3s tick
}

interface HeartOrbParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  baseScale: number;
  baseOpacity: number;
  flutterPhase: number;
  mode?: 'outward' | 'inward' | 'vortex';
  targetPos?: THREE.Vector3;
  vortexAngle?: number;
  vortexRadius?: number;
  vortexSpeed?: number;
  vortexRise?: number;
}

const _scratchToTarget = new THREE.Vector3();

const GREEN_ORB_PALETTE = [
  0x22c55e,
  0x4ade80,
  0x86efac,
  0x10b981,
  0x34d399,
];

// Dominated by Gold + Purple/Violet with multicolor crystal accents
const SKILL_BOOK_PALETTE = [
  0xfbbf24,
  0xa855f7,
  0xfde047,
  0xd084ff,
  0xf59e0b,
  0xc084fc,
  0xfef08a,
  0x9333ea,
  0x38bdf8,
  0xf472b6,
  0x34d399,
];

const AETHER_GATHER_PALETTE = [
  0xfbbf24,
  0xd084ff,
  0xfde047,
  0xa855f7,
  0x60d6ff,
  0xc084fc,
];

const ACHIEVEMENT_VORTEX_PALETTE = [
  0xfbbf24,
  0xfde047,
  0xffffff,
  0x38bdf8,
  0x4ade80,
  0xf59e0b,
  0xa855f7,
];

/**
 * Tracks independent, stackable 12-second Moon Grass healing effects (+5 HP every 3s)
 * and spawns translucent glowing green sphere bursts radiating outward in all directions
 * from the player's heart/chest center.
 */
export class MoonGrassHealingSystem {
  public readonly group = new THREE.Group();

  private activeBuffs: ActiveMoonGrassBuff[] = [];
  private particles: HeartOrbParticle[] = [];
  private sharedSphereGeo: THREE.SphereGeometry;
  private sharedCoreGeo: THREE.SphereGeometry;

  constructor() {
    this.group.name = 'MoonGrassHealingSystem';
    this.sharedSphereGeo = new THREE.SphereGeometry(1, 14, 12);
    this.sharedCoreGeo = new THREE.SphereGeometry(1, 10, 8);
  }

  public get activeCount(): number {
    return this.activeBuffs.length;
  }

  /**
   * Starts a brand-new independent 12s Moon Grass healing timer (4 ticks × 3s, +5 HP each)
   * and emits an immediate translucent green sphere burst from the player's heart center.
   */
  public activateMoonGrass(heartWorldPos: THREE.Vector3) {
    this.activeBuffs.push({
      elapsedSinceTick: 0,
      ticksRemaining: 4,
      healPerTick: 5,
    });
    this.spawnHeartOrbBurst(heartWorldPos, 18);
    sfx.playChime(587.33);
  }

  /**
   * Spawns translucent glowing green 3D spheres bursting outward from the player's heart
   * in every 3D direction.
   */
  public spawnHeartOrbBurst(heartWorldPos: THREE.Vector3, count = 24) {
    for (let i = 0; i < count; i++) {
      // Uniform-ish 3D spherical distribution across all directions
      const theta = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
      const dirX = sinPhi * Math.cos(theta);
      const dirY = u * 0.85 + 0.18; // all directions with slight buoyant lift
      const dirZ = sinPhi * Math.sin(theta);

      const speed = 0.65 + Math.random() * 1.45;
      const baseScale = 0.022 + Math.random() * 0.036;
      const baseOpacity = 0.56 + Math.random() * 0.26;
      const colorHex = GREEN_ORB_PALETTE[i % GREEN_ORB_PALETTE.length];

      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(
        i % 3 === 0 ? this.sharedCoreGeo : this.sharedSphereGeo,
        mat,
      );
      mesh.position.set(
        heartWorldPos.x + dirX * 0.05,
        heartWorldPos.y + dirY * 0.04,
        heartWorldPos.z + dirZ * 0.05,
      );
      mesh.scale.setScalar(baseScale * 0.45);
      mesh.renderOrder = 14;
      mesh.xb = { pointerEvents: 'none' };
      this.group.add(mesh);

      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(dirX * speed, dirY * speed, dirZ * speed),
        age: 0,
        maxAge: 1.05 + Math.random() * 0.55,
        baseScale,
        baseOpacity,
        flutterPhase: Math.random() * Math.PI * 2,
      });
    }
  }

  /**
   * Multicolored dissolution burst dominated by Gold & Violet when a skill book card finishes
   * its 3-second study ritual and disappears.
   */
  public spawnSkillStudyBurst(centerWorldPos: THREE.Vector3, count = 56) {
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
      const dirX = sinPhi * Math.cos(theta);
      const dirY = u * 0.85 + 0.22;
      const dirZ = sinPhi * Math.sin(theta);

      const speed = 0.75 + Math.random() * 1.95;
      const baseScale = 0.02 + Math.random() * 0.044;
      const baseOpacity = 0.68 + Math.random() * 0.26;
      const colorHex = SKILL_BOOK_PALETTE[i % SKILL_BOOK_PALETTE.length];

      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(
        i % 2 === 0 ? this.sharedSphereGeo : this.sharedCoreGeo,
        mat,
      );
      mesh.position.set(
        centerWorldPos.x + (Math.random() - 0.5) * 0.24,
        centerWorldPos.y + (Math.random() - 0.5) * 0.34,
        centerWorldPos.z + (Math.random() - 0.5) * 0.16,
      );
      mesh.scale.setScalar(baseScale * 0.5);
      mesh.renderOrder = 18;
      mesh.xb = { pointerEvents: 'none' };
      this.group.add(mesh);

      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(dirX * speed, dirY * speed, dirZ * speed),
        age: 0,
        maxAge: 1.1 + Math.random() * 0.65,
        baseScale,
        baseOpacity,
        flutterPhase: Math.random() * Math.PI * 2,
        mode: 'outward',
      });
    }
  }

  /**
   * Ambient Aether Gathering siphon effect: spawns glowing golden & purple motes in the air
   * around the caster and pulls them inward into the caster's chest/core.
   */
  public spawnAetherGatherBurst(heartWorldPos: THREE.Vector3, count = 44) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 1.6 + Math.random() * 1.9;
      const startY = heartWorldPos.y + (Math.random() - 0.35) * 1.6;
      const startPos = new THREE.Vector3(
        heartWorldPos.x + Math.cos(ang) * rad,
        startY,
        heartWorldPos.z + Math.sin(ang) * rad,
      );

      const baseScale = 0.02 + Math.random() * 0.032;
      const baseOpacity = 0.72 + Math.random() * 0.22;
      const colorHex = AETHER_GATHER_PALETTE[i % AETHER_GATHER_PALETTE.length];

      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(
        i % 3 === 0 ? this.sharedCoreGeo : this.sharedSphereGeo,
        mat,
      );
      mesh.position.copy(startPos);
      mesh.scale.setScalar(baseScale * 0.45);
      mesh.renderOrder = 16;
      mesh.xb = { pointerEvents: 'none' };
      this.group.add(mesh);

      const tangential = new THREE.Vector3(-Math.sin(ang), 0.35, Math.cos(ang)).multiplyScalar(
        1.1 + Math.random() * 0.8,
      );

      this.particles.push({
        mesh,
        mat,
        vel: tangential,
        age: 0,
        maxAge: 0.95 + Math.random() * 0.45,
        baseScale,
        baseOpacity,
        flutterPhase: Math.random() * Math.PI * 2,
        mode: 'inward',
        targetPos: heartWorldPos.clone(),
      });
    }
  }

  /**
   * Spiraling upward celebratory particle vortex around the player on achievement unlock
   * or personal distance record beat. Uses zero PointLights for smooth VR performance.
   */
  public spawnAchievementVortex(playerPos: THREE.Vector3, count = 68) {
    for (let i = 0; i < count; i++) {
      const startAngle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const startRadius = 0.72 + Math.random() * 0.58;
      const startY = Math.max(0.05, playerPos.y - 1.15) + Math.random() * 0.65;

      const baseScale = 0.022 + Math.random() * 0.036;
      const baseOpacity = 0.74 + Math.random() * 0.24;
      const colorHex = ACHIEVEMENT_VORTEX_PALETTE[i % ACHIEVEMENT_VORTEX_PALETTE.length];

      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: baseOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });

      const mesh = new THREE.Mesh(
        i % 3 === 0 ? this.sharedCoreGeo : this.sharedSphereGeo,
        mat,
      );
      mesh.position.set(
        playerPos.x + Math.cos(startAngle) * startRadius,
        startY,
        playerPos.z + Math.sin(startAngle) * startRadius,
      );
      mesh.scale.setScalar(baseScale * 0.4);
      mesh.renderOrder = 18;
      mesh.xb = { pointerEvents: 'none' };
      this.group.add(mesh);

      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(playerPos.x, startY, playerPos.z),
        age: 0,
        maxAge: 1.85 + Math.random() * 0.65,
        baseScale,
        baseOpacity,
        flutterPhase: Math.random() * Math.PI * 2,
        mode: 'vortex',
        vortexAngle: startAngle,
        vortexRadius: startRadius,
        vortexSpeed: 4.2 + Math.random() * 2.4,
        vortexRise: 1.05 + Math.random() * 0.65,
      });
    }
  }

  /**
   * Advances all independent Moon Grass timers and translucent green orb bursts.
   * Returns total HP restored on this frame (summed across any buffs whose 3s tick fired).
   */
  public update(
    dt: number,
    heartWorldPos: THREE.Vector3,
    allowHealing = true,
  ): { healedAmount: number; tickedCount: number } {
    let healedAmount = 0;
    let tickedCount = 0;

    for (let i = this.activeBuffs.length - 1; i >= 0; i--) {
      const buff = this.activeBuffs[i];
      buff.elapsedSinceTick += dt;

      while (buff.elapsedSinceTick >= 3.0 && buff.ticksRemaining > 0) {
        buff.elapsedSinceTick -= 3.0;
        buff.ticksRemaining -= 1;
        if (allowHealing) {
          healedAmount += buff.healPerTick;
          tickedCount += 1;
        }
      }

      if (buff.ticksRemaining <= 0) {
        this.activeBuffs.splice(i, 1);
      }
    }

    if (tickedCount > 0) {
      // Spawn green translucent heart-burst spheres (scaled subtly if multiple buffs ticked)
      const orbCount = Math.min(48, 22 + (tickedCount - 1) * 10);
      this.spawnHeartOrbBurst(heartWorldPos, orbCount);
      sfx.playChime(783.99);
    }

    // Animate & clean up flying translucent green spheres
    const drag = Math.exp(-1.75 * dt);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.group.remove(p.mesh);
        p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }

      const lifeT = p.age / p.maxAge;
      const flutter = p.age * 5.2 + p.flutterPhase;

      if (p.mode === 'vortex') {
        const ang = (p.vortexAngle ?? 0) + p.age * (p.vortexSpeed ?? 4.8);
        const rad = (p.vortexRadius ?? 0.9) * (1 + lifeT * 0.55);
        const cx = p.vel.x;
        const cz = p.vel.z;
        const py = p.vel.y + p.age * (p.vortexRise ?? 1.25);
        p.mesh.position.set(cx + Math.cos(ang) * rad, py, cz + Math.sin(ang) * rad);
        const grow = lifeT < 0.16 ? 0.35 + (lifeT / 0.16) * 0.85 : 1.2 - lifeT * 0.55;
        p.mesh.scale.setScalar(Math.max(0.004, p.baseScale * grow));
        p.mat.opacity = p.baseOpacity * (lifeT < 0.65 ? 1.0 : Math.pow(Math.max(0, (1 - lifeT) / 0.35), 1.2));
      } else if (p.mode === 'inward' && p.targetPos) {
        _scratchToTarget.copy(p.targetPos).sub(p.mesh.position);
        const dist = _scratchToTarget.length();
        if (dist > 0.02) {
          _scratchToTarget.divideScalar(dist);
          const pullSpeed = 3.2 + lifeT * 5.5;
          p.vel.lerp(_scratchToTarget.multiplyScalar(pullSpeed), Math.min(1, dt * 6.5));
        }
        p.mesh.position.addScaledVector(p.vel, dt);
        const grow = lifeT < 0.2 ? 0.5 + (lifeT / 0.2) * 0.65 : 1.15 * (1 - lifeT * 0.72);
        p.mesh.scale.setScalar(Math.max(0.004, p.baseScale * grow));
        p.mat.opacity = p.baseOpacity * (lifeT < 0.75 ? 1.0 : Math.max(0, (1 - lifeT) / 0.25));
      } else {
        p.vel.x = p.vel.x * drag + Math.cos(flutter) * 0.14 * dt;
        p.vel.y = p.vel.y * drag + 0.24 * dt;
        p.vel.z = p.vel.z * drag + Math.sin(flutter) * 0.14 * dt;

        p.mesh.position.addScaledVector(p.vel, dt);

        // Gentle pop-in then soft shrink/fade out
        const grow = lifeT < 0.18 ? 0.45 + (lifeT / 0.18) * 0.68 : 1.13 - lifeT * 0.42;
        p.mesh.scale.setScalar(p.baseScale * grow);
        p.mat.opacity = p.baseOpacity * Math.pow(Math.max(0, 1 - lifeT), 1.35);
      }
    }

    return { healedAmount, tickedCount };
  }

  public clearBuffs() {
    this.activeBuffs.length = 0;
  }

  public dispose() {
    this.activeBuffs.length = 0;
    for (const p of this.particles) {
      this.group.remove(p.mesh);
      p.mat.dispose();
    }
    this.particles.length = 0;
    this.sharedSphereGeo.dispose();
    this.sharedCoreGeo.dispose();
  }
}
