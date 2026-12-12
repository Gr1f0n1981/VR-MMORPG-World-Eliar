import * as THREE from 'three';
import { ProceduralTexturePack } from '../textures/proceduralTextures';
import { DungeonComplex, ROOM_CENTERS } from './DungeonLayout';

const PORTAL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PORTAL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uCharge;
  uniform float uResetPhase;
  uniform float uFlash;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float r = length(centered);
    float angle = atan(centered.y, centered.x);

    float speed = 1.0 + uCharge * 1.4 + uResetPhase * 1.1;
    float t = uTime * speed;

    // Swirl distortion around portal center + edge lightning tendrils
    float swirl = angle + 2.4 * (1.0 - smoothstep(0.0, 1.2, r)) - t * 0.55;
    vec2 swirlUv = vec2(cos(swirl), sin(swirl)) * r * 2.2;

    float q = fbm(swirlUv * 1.6 + vec2(t * 0.25, -t * 0.18));
    float f = fbm(centered * 3.1 + vec2(q * 1.8) + vec2(-t * 0.2, t * 0.3));

    // Electric filament ridges
    float ridge1 = 1.0 - abs(fbm(centered * 4.5 + q * 2.4 + vec2(0.0, t * 0.45)) * 2.0 - 1.0);
    float ridge2 = 1.0 - abs(fbm(swirlUv * 2.6 - vec2(t * 0.35, q)) * 2.0 - 1.0);
    float lightning = pow(clamp(ridge1, 0.0, 1.0), 4.5) * 0.9 + pow(clamp(ridge2, 0.0, 1.0), 6.0) * 1.25;

    // Border plasma frame glow & center vortex silhouette
    float edgeDist = max(abs(centered.x), abs(centered.y));
    float edgeGlow = smoothstep(0.55, 0.98, edgeDist);
    float centerCore = exp(-r * r * 14.0) * (0.45 + 0.25 * sin(t * 3.2));

    vec3 deepSapphire = vec3(0.02, 0.10, 0.34);
    vec3 electricBlue = vec3(0.08, 0.58, 0.98);
    vec3 brightCyan = vec3(0.58, 0.90, 1.00);
    vec3 resetGoldTint = vec3(0.88, 0.94, 1.00);

    vec3 col = mix(deepSapphire, electricBlue, clamp(f * 1.35 + edgeGlow * 0.55, 0.0, 1.0));
    col += brightCyan * (lightning * (0.85 + uCharge * 0.6) + centerCore + edgeGlow * 0.45);
    col = mix(col, resetGoldTint, clamp(uResetPhase * 0.45 + uFlash * 0.75, 0.0, 1.0));
    col += vec3(0.65, 0.92, 1.0) * uFlash * 1.4;

    float alpha = clamp(
      0.34 + edgeGlow * 0.44 + lightning * 0.38 + centerCore * 0.4 + uCharge * 0.12 + uFlash * 0.25,
      0.28,
      0.92
    );

    gl_FragColor = vec4(col, alpha);
  }
`;

export class Room4PortalCube {
  public readonly group = new THREE.Group();
  public readonly centerPos = new THREE.Vector3(ROOM_CENTERS.room4.x, 1.35, ROOM_CENTERS.room4.z);
  public readonly halfSpan = 1.32;
  public readonly portalHeight = 2.74;

  private plasmaMaterials: THREE.ShaderMaterial[] = [];
  private crystalMaterials: THREE.MeshStandardMaterial[] = [];
  private floorRingMesh!: THREE.Mesh;
  private floorRingMat!: THREE.MeshBasicMaterial;
  private floorProgressMat!: THREE.MeshBasicMaterial;
  private floorProgressMesh!: THREE.Mesh;
  private centerOrbMesh!: THREE.Mesh;
  private portalLight!: THREE.PointLight;
  private flashStrength = 0;

  private disposables: {
    geometries: THREE.BufferGeometry[];
    materials: THREE.Material[];
    textures: THREE.Texture[];
  } = {
    geometries: [],
    materials: [],
    textures: [],
  };

  constructor(textures: ProceduralTexturePack, dungeon: DungeonComplex) {
    this.group.name = 'Room4CustomizationPortalCube';
    const cx = ROOM_CENTERS.room4.x;
    const cz = ROOM_CENTERS.room4.z;
    this.group.position.set(cx, 0, cz);

    const hs = this.halfSpan; // 1.32m -> total outer span ~2.64m
    const h = this.portalHeight; // 2.74m tall

    // Materials matching the weathered stone + bronze/copper trim + electric cyan crystal aesthetic
    const matWeatheredStone = new THREE.MeshStandardMaterial({
      map: textures.magicStone,
      color: 0x7b8798,
      roughness: 0.72,
      metalness: 0.14,
    });
    const matDarkTrimStone = new THREE.MeshStandardMaterial({
      map: textures.darkMarble,
      color: 0x3b4d6b,
      roughness: 0.48,
      metalness: 0.32,
    });
    const matBronze = new THREE.MeshStandardMaterial({
      map: textures.goldTex,
      color: 0xffe4b5,
      roughness: 0.3,
      metalness: 0.78,
    });
    textures.bindMaterialTex(matBronze, 'goldTex', ['map']);
    const matCrystal = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.35,
      roughness: 0.14,
      metalness: 0.25,
    });
    this.crystalMaterials.push(matCrystal);
    this.disposables.materials.push(matWeatheredStone, matDarkTrimStone, matBronze, matCrystal);

    // Reusable geometries
    const plinthLowGeo = new THREE.BoxGeometry(0.46, 0.14, 0.46);
    const plinthMidGeo = new THREE.BoxGeometry(0.38, 0.14, 0.38);
    const pillarGeo = new THREE.BoxGeometry(0.24, h - 0.34, 0.24);
    const collarGeo = new THREE.BoxGeometry(0.31, 0.22, 0.31);
    const capGeo = new THREE.BoxGeometry(0.4, 0.22, 0.4);
    const capAccentGeo = new THREE.BoxGeometry(0.44, 0.09, 0.44);
    const gemGeo = new THREE.OctahedronGeometry(0.068, 0);
    const shardGeo = new THREE.ConeGeometry(0.04, 0.16, 5);
    this.disposables.geometries.push(
      plinthLowGeo,
      plinthMidGeo,
      pillarGeo,
      collarGeo,
      capGeo,
      capAccentGeo,
      gemGeo,
      shardGeo,
    );

    const corners: [number, number][] = [
      [-hs, -hs],
      [hs, -hs],
      [hs, hs],
      [-hs, hs],
    ];

    // 4 Corner Pillars + Stepped Bases + Bronze Clamps + Embedded Cyan Diamonds
    for (const [x, z] of corners) {
      const colGroup = new THREE.Group();
      colGroup.position.set(x, 0, z);

      const baseLow = new THREE.Mesh(plinthLowGeo, matWeatheredStone);
      baseLow.position.y = 0.07;
      const baseMid = new THREE.Mesh(plinthMidGeo, matDarkTrimStone);
      baseMid.position.y = 0.21;
      const baseCollar = new THREE.Mesh(collarGeo, matBronze);
      baseCollar.position.y = 0.32;

      const shaft = new THREE.Mesh(pillarGeo, matWeatheredStone);
      shaft.position.y = 0.28 + (h - 0.34) * 0.5;

      // Mid-height bronze clamp + diamond crystals
      const midClamp = new THREE.Mesh(collarGeo, matBronze);
      midClamp.position.y = h * 0.44;
      midClamp.rotation.y = Math.PI / 4;

      const midCrystal = new THREE.Mesh(gemGeo, matCrystal);
      midCrystal.scale.set(0.85, 1.3, 0.85);
      midCrystal.position.set(Math.sign(x) * 0.145, h * 0.44, Math.sign(z) * 0.145);

      // Upper corner cap + bronze clamp + diagonal corner gem
      const topCap = new THREE.Mesh(capGeo, matWeatheredStone);
      topCap.position.y = h - 0.11;
      const topBronze = new THREE.Mesh(capAccentGeo, matBronze);
      topBronze.position.y = h - 0.03;
      const upperClamp = new THREE.Mesh(collarGeo, matBronze);
      upperClamp.position.y = h - 0.32;

      const topCrystal = new THREE.Mesh(gemGeo, matCrystal);
      topCrystal.scale.set(0.9, 1.35, 0.9);
      topCrystal.position.set(Math.sign(x) * 0.16, h - 0.32, Math.sign(z) * 0.16);

      // Side jagged crystal protrusion on exterior corner edge
      const shardA = new THREE.Mesh(shardGeo, matCrystal);
      shardA.position.set(Math.sign(x) * 0.19, h * 0.56, Math.sign(z) * 0.08);
      shardA.rotation.z = -Math.sign(x) * 0.72;
      shardA.rotation.x = Math.sign(z) * 0.35;

      colGroup.add(
        baseLow,
        baseMid,
        baseCollar,
        shaft,
        midClamp,
        midCrystal,
        topCap,
        topBronze,
        upperClamp,
        topCrystal,
        shardA,
      );
      this.group.add(colGroup);

      // Register small obstacle ONLY on each corner stone pillar so players walk freely through all 4 faces
      dungeon.obstacles.push({
        cx: cx + x,
        cz: cz + z,
        radius: 0.22,
      });
    }

    // Horizontal top lintel beams & low threshold floor curbs on all 4 sides
    const spanLen = hs * 2 - 0.24;
    const topBeamStoneGeo = new THREE.BoxGeometry(spanLen, 0.22, 0.26);
    const topBeamTrimGeo = new THREE.BoxGeometry(spanLen, 0.08, 0.3);
    const botCurbGeo = new THREE.BoxGeometry(spanLen, 0.06, 0.2);
    const centerBracketGeo = new THREE.BoxGeometry(0.28, 0.26, 0.32);
    this.disposables.geometries.push(topBeamStoneGeo, topBeamTrimGeo, botCurbGeo, centerBracketGeo);

    const sides: { x: number; z: number; rotY: number }[] = [
      { x: 0, z: -hs, rotY: 0 },
      { x: 0, z: hs, rotY: Math.PI },
      { x: -hs, z: 0, rotY: Math.PI / 2 },
      { x: hs, z: 0, rotY: -Math.PI / 2 },
    ];

    for (const s of sides) {
      const beamGroup = new THREE.Group();
      beamGroup.position.set(s.x, 0, s.z);
      beamGroup.rotation.y = s.rotY;

      const topBeam = new THREE.Mesh(topBeamStoneGeo, matDarkTrimStone);
      topBeam.position.y = h - 0.11;
      const topTrim = new THREE.Mesh(topBeamTrimGeo, matBronze);
      topTrim.position.y = h - 0.02;

      const centerBracket = new THREE.Mesh(centerBracketGeo, matBronze);
      centerBracket.position.y = h - 0.11;
      const topCenterGem = new THREE.Mesh(gemGeo, matCrystal);
      topCenterGem.scale.set(0.9, 1.3, 0.55);
      topCenterGem.position.set(0, h - 0.11, 0.165);
      const topCenterGemIn = topCenterGem.clone();
      topCenterGemIn.position.z = -0.165;

      // Low flush bottom sill so players step seamlessly inside
      const botCurb = new THREE.Mesh(botCurbGeo, matDarkTrimStone);
      botCurb.position.y = 0.03;

      beamGroup.add(topBeam, topTrim, centerBracket, topCenterGem, topCenterGemIn, botCurb);
      this.group.add(beamGroup);
    }

    // 5 Glowing Electric-Blue Portal Faces (4 vertical walk-through walls + 1 roof panel)
    const sidePlasmaGeo = new THREE.PlaneGeometry(hs * 2 - 0.18, h - 0.22);
    const topPlasmaGeo = new THREE.PlaneGeometry(hs * 2 - 0.18, hs * 2 - 0.18);
    this.disposables.geometries.push(sidePlasmaGeo, topPlasmaGeo);

    const makePlasmaMat = (seedOffset: number) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: seedOffset },
          uCharge: { value: 0 },
          uResetPhase: { value: 0 },
          uFlash: { value: 0 },
        },
        vertexShader: PORTAL_VERTEX_SHADER,
        fragmentShader: PORTAL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.plasmaMaterials.push(mat);
      this.disposables.materials.push(mat);
      return mat;
    };

    sides.forEach((s, idx) => {
      const face = new THREE.Mesh(sidePlasmaGeo, makePlasmaMat(idx * 3.7));
      face.position.set(s.x, h * 0.5 + 0.02, s.z);
      face.rotation.y = s.rotY;
      face.renderOrder = 2;
      this.group.add(face);
    });

    const topFace = new THREE.Mesh(topPlasmaGeo, makePlasmaMat(14.5));
    topFace.position.set(0, h - 0.08, 0);
    topFace.rotation.x = Math.PI / 2;
    topFace.renderOrder = 2;
    this.group.add(topFace);

    // Subtle glowing floor energy circle + animated dwell-charge progress ring
    const floorRingGeo = new THREE.RingGeometry(0.84, 0.96, 48);
    this.floorRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.floorRingMesh = new THREE.Mesh(floorRingGeo, this.floorRingMat);
    this.floorRingMesh.rotation.x = -Math.PI / 2;
    this.floorRingMesh.position.y = 0.025;
    this.group.add(this.floorRingMesh);

    const floorProgGeo = new THREE.RingGeometry(0.62, 0.78, 48);
    this.floorProgressMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.floorProgressMesh = new THREE.Mesh(floorProgGeo, this.floorProgressMat);
    this.floorProgressMesh.rotation.x = -Math.PI / 2;
    this.floorProgressMesh.position.y = 0.028;
    this.group.add(this.floorProgressMesh);
    this.disposables.geometries.push(floorRingGeo, floorProgGeo);
    this.disposables.materials.push(this.floorRingMat, this.floorProgressMat);

    // Subtle floating etheric silhouette core high above center (clear of head height)
    const orbGeo = new THREE.OctahedronGeometry(0.14, 1);
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x38bdf8,
      emissiveIntensity: 2.2,
      transparent: true,
      opacity: 0.72,
      roughness: 0.1,
    });
    this.centerOrbMesh = new THREE.Mesh(orbGeo, orbMat);
    this.centerOrbMesh.position.set(0, h - 0.52, 0);
    this.group.add(this.centerOrbMesh);
    this.disposables.geometries.push(orbGeo);
    this.disposables.materials.push(orbMat);

    // Portal interior electric-blue light
    this.portalLight = new THREE.PointLight(0x38bdf8, 28, 14, 1.35);
    this.portalLight.position.set(0, 1.55, 0);
    this.group.add(this.portalLight);
  }

  public isPointTouching(worldPos: THREE.Vector3, margin = 0.18): boolean {
    const dx = Math.abs(worldPos.x - this.centerPos.x);
    const dz = Math.abs(worldPos.z - this.centerPos.z);
    return (
      dx <= this.halfSpan + margin &&
      dz <= this.halfSpan + margin &&
      worldPos.y >= 0.02 &&
      worldPos.y <= this.portalHeight + 0.15
    );
  }

  public isPlayerInside(worldX: number, worldZ: number, margin = 0): boolean {
    const limit = this.halfSpan - 0.14 + margin;
    return (
      Math.abs(worldX - this.centerPos.x) <= limit &&
      Math.abs(worldZ - this.centerPos.z) <= limit
    );
  }

  public triggerFlash(strength = 1.0) {
    this.flashStrength = Math.max(this.flashStrength, strength);
  }

  public update(
    elapsed: number,
    dt: number,
    dwellTime: number,
    randomizedThisVisit: boolean,
    resetThisVisit: boolean,
  ) {
    if (this.flashStrength > 0) {
      this.flashStrength = Math.max(0, this.flashStrength - dt * 2.2);
    }

    const charge01 = dwellTime > 0 ? THREE.MathUtils.clamp(dwellTime / 3.0, 0, 1) : 0;
    const resetPhase01 =
      randomizedThisVisit && !resetThisVisit && dwellTime >= 3.0
        ? THREE.MathUtils.clamp((dwellTime - 3.0) / 7.0, 0, 1)
        : resetThisVisit
          ? 1
          : 0;

    for (let i = 0; i < this.plasmaMaterials.length; i++) {
      const m = this.plasmaMaterials[i];
      m.uniforms.uTime.value = elapsed + i * 3.7;
      m.uniforms.uCharge.value = charge01;
      m.uniforms.uResetPhase.value = resetPhase01;
      m.uniforms.uFlash.value = this.flashStrength;
    }

    const crystalPulse = 2.1 + Math.sin(elapsed * 3.2) * 0.35 + charge01 * 1.4 + this.flashStrength * 2.5;
    for (const cMat of this.crystalMaterials) {
      cMat.emissiveIntensity = crystalPulse;
    }

    this.centerOrbMesh.rotation.y += dt * (1.2 + charge01 * 3.0);
    this.centerOrbMesh.rotation.x = Math.sin(elapsed * 1.5) * 0.25;
    this.centerOrbMesh.position.y = this.portalHeight - 0.52 + Math.sin(elapsed * 2.1) * 0.05;

    this.floorRingMesh.rotation.z -= dt * (0.6 + charge01 * 1.8);
    this.floorRingMat.opacity = 0.35 + 0.25 * Math.sin(elapsed * 2.4) + charge01 * 0.3;

    if (dwellTime > 0.05) {
      const progress = !randomizedThisVisit
        ? THREE.MathUtils.clamp(dwellTime / 3.0, 0, 1)
        : !resetThisVisit
          ? THREE.MathUtils.clamp((dwellTime - 3.0) / 7.0, 0, 1)
          : 1;
      this.floorProgressMat.opacity = 0.85;
      this.floorProgressMat.color.setHex(
        resetThisVisit ? 0xffffff : randomizedThisVisit ? 0xc084fc : 0x38bdf8,
      );
      this.floorProgressMesh.scale.setScalar(0.45 + 0.55 * progress);
      this.floorProgressMesh.rotation.z += dt * 2.2;
    } else {
      this.floorProgressMat.opacity = 0;
    }

    this.portalLight.intensity = 26 + charge01 * 14 + this.flashStrength * 28;
  }

  public dispose() {
    for (const g of this.disposables.geometries) g.dispose();
    for (const m of this.disposables.materials) m.dispose();
    for (const t of this.disposables.textures) t.dispose();
  }
}
