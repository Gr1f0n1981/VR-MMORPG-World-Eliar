import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { ProceduralTexturePack } from '../textures/proceduralTextures';
import { DungeonComplex, ROOM_CENTERS } from './DungeonLayout';

interface MirrorEntry {
  reflector: Reflector;
  dormantGlass: THREE.Mesh;
  worldPos: THREE.Vector3;
  normal: THREE.Vector3;
}

const _camPos = new THREE.Vector3();
const _camQuat = new THREE.Quaternion();
const _camFwd = new THREE.Vector3();
const _toPlayer = new THREE.Vector3();
const _toMirror = new THREE.Vector3();

/**
 * Builds 3 full-height real mirrors along the Room 4 perimeter walls (at 45°, 180°, 315°),
 * alternating cleanly with the 3 advertising billboards (at 0°, 135°, 225°) between the 8 consoles.
 * Renders a high-resolution (1024x1408) reflection ONLY on the mirror the character is actively looking into.
 */
export class Room4Mirrors {
  public readonly group = new THREE.Group();
  private mirrors: MirrorEntry[] = [];
  private isRenderingReflection = false;
  private disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] } = {
    geometries: [],
    materials: [],
  };

  constructor(
    textures: ProceduralTexturePack,
    dungeon: DungeonComplex,
    onBeforeMirrorPass: () => boolean,
    onAfterMirrorPass: (prevHeadVis: boolean) => void,
  ) {
    this.group.name = 'Room4FullHeightMirrors';

    const matWhiteMarble = new THREE.MeshStandardMaterial({
      map: textures.whiteMarble,
      roughness: 0.3,
      metalness: 0.1,
    });
    const matDarkMarble = new THREE.MeshStandardMaterial({
      map: textures.darkMarble,
      roughness: 0.26,
      metalness: 0.2,
    });
    const matGold = new THREE.MeshStandardMaterial({
      map: textures.goldTex,
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.78,
    });
    textures.bindMaterialTex(matGold, 'goldTex', ['map']);
    const matCyanGlow = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.85,
      roughness: 0.15,
    });
    const matDormantGlass = new THREE.MeshStandardMaterial({
      color: 0x1e2c44,
      emissive: 0x0a1c38,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.92,
    });
    this.disposables.materials.push(
      matWhiteMarble,
      matDarkMarble,
      matGold,
      matCyanGlow,
      matDormantGlass,
    );

    const cx = ROOM_CENTERS.room4.x;
    const cz = ROOM_CENTERS.room4.z;
    const mirrorAngles = [Math.PI / 4, Math.PI, (7 * Math.PI) / 4]; // 45°, 180°, 315°
    const radius = 12.15;

    const mirrorW = 1.92;
    const mirrorH = 2.74;
    const mirrorCenterY = 1.48; // Bottom ~0.11m off floor -> full head-to-boot reflection

    // Shared frame geometries across all 3 mirrors
    const mirrorGeo = new THREE.PlaneGeometry(mirrorW, mirrorH);
    const baseGeo = new THREE.BoxGeometry(mirrorW + 0.5, 0.12, 0.56);
    const baseTrimGeo = new THREE.BoxGeometry(mirrorW + 0.54, 0.04, 0.6);
    const pillarGeo = new THREE.BoxGeometry(0.18, mirrorH + 0.16, 0.24);
    const glowGeo = new THREE.BoxGeometry(0.035, mirrorH - 0.1, 0.26);
    const crownGeo = new THREE.BoxGeometry(mirrorW + 0.44, 0.22, 0.28);
    const crestGeo = new THREE.OctahedronGeometry(0.14, 0);
    const backingGeo = new THREE.BoxGeometry(mirrorW + 0.06, mirrorH + 0.06, 0.1);
    this.disposables.geometries.push(
      mirrorGeo,
      baseGeo,
      baseTrimGeo,
      pillarGeo,
      glowGeo,
      crownGeo,
      crestGeo,
      backingGeo,
    );

    for (let i = 0; i < mirrorAngles.length; i++) {
      const a = mirrorAngles[i];
      const mx = cx + Math.cos(a) * radius;
      const mz = cz + Math.sin(a) * radius;
      const rotY = Math.atan2(cx - mx, cz - mz);

      const holder = new THREE.Group();
      holder.name = `full_mirror_${i}`;
      holder.position.set(mx, 0, mz);
      holder.rotation.y = rotY;

      const base = new THREE.Mesh(baseGeo, matDarkMarble);
      base.position.y = 0.06;
      const baseTrim = new THREE.Mesh(baseTrimGeo, matGold);
      baseTrim.position.y = 0.13;

      const pillarL = new THREE.Mesh(pillarGeo, matWhiteMarble);
      pillarL.position.set(-(mirrorW * 0.5 + 0.1), mirrorCenterY, 0);
      const pillarR = pillarL.clone();
      pillarR.position.x = mirrorW * 0.5 + 0.1;

      const glowL = new THREE.Mesh(glowGeo, matCyanGlow);
      glowL.position.set(-(mirrorW * 0.5 + 0.01), mirrorCenterY, 0.01);
      const glowR = glowL.clone();
      glowR.position.x = mirrorW * 0.5 + 0.01;

      const crown = new THREE.Mesh(crownGeo, matGold);
      crown.position.y = mirrorCenterY + mirrorH * 0.5 + 0.11;
      const crest = new THREE.Mesh(crestGeo, matCyanGlow);
      crest.scale.set(0.75, 1.35, 0.5);
      crest.position.set(0, mirrorCenterY + mirrorH * 0.5 + 0.26, 0.08);

      const backing = new THREE.Mesh(backingGeo, matDarkMarble);
      backing.position.set(0, mirrorCenterY, -0.04);

      const dormantGlass = new THREE.Mesh(mirrorGeo, matDormantGlass);
      dormantGlass.position.set(0, mirrorCenterY, 0.022);

      // High-resolution planar Reflector (active ONLY when character is looking into this mirror)
      const reflector = new Reflector(mirrorGeo, {
        clipBias: 0.003,
        textureWidth: 1024,
        textureHeight: 1408,
        color: 0xd8e4f0,
        multisample: 0,
      });
      reflector.position.set(0, mirrorCenterY, 0.025);
      reflector.visible = false;

      const mirrorWorldPos = new THREE.Vector3(mx, mirrorCenterY, mz);
      const mirrorNormal = new THREE.Vector3(cx - mx, 0, cz - mz).normalize();

      const origBeforeRender = reflector.onBeforeRender;
      reflector.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
        if (this.isRenderingReflection || !reflector.visible) return;
        this.isRenderingReflection = true;
        const prevHead = onBeforeMirrorPass();
        try {
          origBeforeRender.call(reflector, renderer, scene, camera, geometry, material, group);
        } catch {
          // Ignore transient WebXR stereo render-target edge cases
        } finally {
          onAfterMirrorPass(prevHead);
          this.isRenderingReflection = false;
        }
      };

      this.mirrors.push({
        reflector,
        dormantGlass,
        worldPos: mirrorWorldPos,
        normal: mirrorNormal,
      });

      holder.add(
        base,
        baseTrim,
        pillarL,
        pillarR,
        glowL,
        glowR,
        crown,
        crest,
        backing,
        dormantGlass,
        reflector,
      );
      this.group.add(holder);

      dungeon.obstacles.push({ cx: mx, cz: mz, radius: 0.78 });
    }
  }

  /**
   * Activates high-quality reflection ONLY on the single mirror the player is looking into.
   */
  public update(camera: THREE.Camera) {
    if (!this.group.visible) {
      for (const m of this.mirrors) {
        m.reflector.visible = false;
        m.dormantGlass.visible = true;
      }
      return;
    }

    camera.getWorldPosition(_camPos);
    const roomDist = Math.hypot(_camPos.x - ROOM_CENTERS.room4.x, _camPos.z - ROOM_CENTERS.room4.z);
    if (roomDist > 17.5) {
      for (const m of this.mirrors) {
        m.reflector.visible = false;
        m.dormantGlass.visible = true;
      }
      return;
    }

    camera.getWorldQuaternion(_camQuat);
    _camFwd.set(0, 0, -1).applyQuaternion(_camQuat).normalize();

    let bestIndex = -1;
    let bestScore = -1;

    for (let i = 0; i < this.mirrors.length; i++) {
      const m = this.mirrors[i];
      _toPlayer.copy(_camPos).sub(m.worldPos);
      // Must stand in front of mirror face
      if (_toPlayer.x * m.normal.x + _toPlayer.z * m.normal.z <= 0.15) continue;

      const dist = _toPlayer.length();
      if (dist > 16.5) continue;

      _toMirror.copy(m.worldPos).sub(_camPos).normalize();
      // Compare horizontal + slight vertical gaze alignment
      const gazeDot = _camFwd.dot(_toMirror);
      const minGazeDot = dist < 4.5 ? 0.34 : 0.48;
      if (gazeDot < minGazeDot) continue;

      const score = gazeDot + (dist < 4.5 ? 0.14 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    for (let i = 0; i < this.mirrors.length; i++) {
      const m = this.mirrors[i];
      const active = i === bestIndex;
      m.reflector.visible = active;
      m.dormantGlass.visible = !active;
    }
  }

  public dispose() {
    for (const m of this.mirrors) m.reflector.dispose();
    for (const g of this.disposables.geometries) g.dispose();
    for (const m of this.disposables.materials) m.dispose();
  }
}
