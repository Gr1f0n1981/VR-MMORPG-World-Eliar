import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';

interface FlyingCoin {
  mesh: THREE.Mesh;
  isGold: boolean;
  startPos: THREE.Vector3;
  arcOffset: THREE.Vector3;
  spinSpeedY: number;
  spinSpeedX: number;
  age: number;
  duration: number;
}

const _lerpPos = new THREE.Vector3();

/**
 * Manages 3D octagonal coins (3 Gold + 3 Silver per burst) that fan outward
 * along slightly varied lateral arcs and home directly into the player even while running.
 */
export class CoinFlightManager {
  public readonly group = new THREE.Group();

  private coinGeo: THREE.CylinderGeometry;
  private goldMat: THREE.MeshStandardMaterial;
  private silverMat: THREE.MeshStandardMaterial;
  private activeCoins: FlyingCoin[] = [];

  constructor() {
    this.group.name = 'CoinFlightManager';
    // Rough octagonal coin cylinder (8 radial segments)
    this.coinGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.024, 8);
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      metalness: 0.86,
      roughness: 0.24,
    });
    this.silverMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x64748b,
      emissiveIntensity: 0.32,
      metalness: 0.9,
      roughness: 0.22,
    });
  }

  public spawnCoinBurst(origin: THREE.Vector3, goldCount = 3, silverCount = 3) {
    const types: boolean[] = [];
    const maxLen = Math.max(goldCount, silverCount);
    for (let i = 0; i < maxLen; i++) {
      if (i < goldCount) types.push(true);
      if (i < silverCount) types.push(false);
    }

    const total = types.length;
    for (let i = 0; i < total; i++) {
      const isGold = types[i];
      const mesh = new THREE.Mesh(this.coinGeo, isGold ? this.goldMat : this.silverMat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;

      const angle = (i / Math.max(1, total)) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const spread = 0.35 + Math.random() * 0.45;

      const startPos = new THREE.Vector3(
        origin.x + Math.cos(angle) * 0.18,
        Math.max(0.45, origin.y + 0.55 + Math.random() * 0.22),
        origin.z + Math.sin(angle) * 0.18,
      );

      const arcOffset = new THREE.Vector3(
        Math.cos(angle) * spread * 1.6,
        0.55 + Math.random() * 0.55,
        Math.sin(angle) * spread * 1.6,
      );

      mesh.position.copy(startPos);
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.PI * 0.5);
      mesh.visible = i === 0;
      this.group.add(mesh);

      this.activeCoins.push({
        mesh,
        isGold,
        startPos,
        arcOffset,
        spinSpeedY: 9 + Math.random() * 6,
        spinSpeedX: 4 + Math.random() * 4,
        age: -i * 0.045,
        duration: 0.64 + Math.random() * 0.16,
      });
    }
  }

  public update(dt: number, playerChestPos: THREE.Vector3) {
    for (let i = this.activeCoins.length - 1; i >= 0; i--) {
      const c = this.activeCoins[i];
      c.age += dt;
      if (c.age < 0) continue;
      if (!c.mesh.visible) c.mesh.visible = true;

      const t = Math.min(1, c.age / c.duration);
      // Ease-in quadratic so coins linger in an arc then whip quickly into the player
      const moveEase = t * t * (0.45 + 0.55 * t);
      const arcBell = Math.sin(t * Math.PI);

      _lerpPos.lerpVectors(c.startPos, playerChestPos, moveEase);
      _lerpPos.addScaledVector(c.arcOffset, arcBell);

      c.mesh.position.copy(_lerpPos);
      c.mesh.rotation.y += c.spinSpeedY * dt;
      c.mesh.rotation.x += c.spinSpeedX * dt;

      if (t >= 1 || (t > 0.62 && c.mesh.position.distanceTo(playerChestPos) < 0.26)) {
        sfx.playCoinPickup(c.isGold);
        this.group.remove(c.mesh);
        this.activeCoins.splice(i, 1);
      }
    }
  }

  public clear() {
    for (const c of this.activeCoins) {
      this.group.remove(c.mesh);
    }
    this.activeCoins.length = 0;
  }

  public dispose() {
    this.clear();
    this.coinGeo.dispose();
    this.goldMat.dispose();
    this.silverMat.dispose();
  }
}
