import * as THREE from 'three';
import { sfx } from '../audio/soundEffects';
import { DungeonComplex, ROOM_CENTERS } from '../world/DungeonLayout';
import { PlayerRpgSystem } from '../inventory/PlayerRpgSystem';
import { SoulCrystalTriPanel } from '../ui/SoulCrystalTriPanel';

export type CrystalState = 'hidden' | 'popping' | 'floating' | 'absorbing' | 'summoned';

export interface VRHandPoseInput {
  pos: THREE.Vector3;
  palmUp: boolean;
  palmDownFist?: boolean;
  triggerPressed: boolean;
}

export interface SoulCrystalOptions {
  dungeon: DungeonComplex;
  rpg: PlayerRpgSystem;
  onClaimed?: () => void;
  onSummoned?: () => void;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();

export class SoulCrystalSystem {
  public readonly group = new THREE.Group();

  private dungeon: DungeonComplex;
  private onClaimed?: () => void;
  private onSummoned?: () => void;

  public owned = false;
  public state: CrystalState = 'hidden';

  // Crystal 3D visuals
  private crystalRoot = new THREE.Group();
  private crystalCoreMesh!: THREE.Mesh;
  private crystalInnerMesh!: THREE.Mesh;
  private crystalRingMesh!: THREE.Mesh;
  private crystalLight!: THREE.PointLight;
  private auraPoints!: THREE.Points;
  private auraTexture!: THREE.CanvasTexture;
  private auraPositions!: Float32Array;
  private auraBaseOffsets: { angle: number; radius: number; y: number; speed: number }[] = [];

  // 2-second palm-up charging ring & 5-second palm-down fist dismiss ring
  private chargeRingGroup = new THREE.Group();
  private chargeRingFill!: THREE.Mesh;
  private chargeRingTrack!: THREE.Mesh;
  private chargeTrackMat!: THREE.MeshBasicMaterial;
  private chargeFillMat!: THREE.MeshBasicMaterial;
  private chargeTimer = 0;
  private chargeSide: 'right' | null = null;
  private summonSide: 'right' | 'browser' = 'right';
  private summonGraceTimer = 0;
  private summonDismissTimer = 0;
  private awayFromPanelTimer = 0;
  private touchCooldown = 0;
  private playerName = '';
  private issuedToPlayers = new Set<string>();

  // Pop-out & absorption kinematics
  private crystalPos = new THREE.Vector3();
  private crystalVel = new THREE.Vector3();
  private targetHoverPos = new THREE.Vector3();
  private absorbElapsed = 0;
  private absorbStartPos = new THREE.Vector3();
  private hasBounced = false;
  private elapsed = 0;

  // 3-Window Floating RPG Interface (Stats+Skills | Equipment | 5x6 Inventory)
  public triPanel: SoulCrystalTriPanel;
  public statsCard: THREE.Group;

  private lastHp = 120;
  private lastMaxHp = 120;
  private lastHpRegen = 2;
  private lastAether = 10;
  private lastMaxAether = 10;
  private lastAetherRegen = 1;

  constructor(opts: SoulCrystalOptions) {
    this.dungeon = opts.dungeon;
    this.onClaimed = opts.onClaimed;
    this.onSummoned = opts.onSummoned;
    this.group.name = 'SoulCrystalSystem';

    this.buildCrystalMesh();
    this.buildChargeRing();
    this.triPanel = new SoulCrystalTriPanel(opts.rpg, () => this.closeStatsCard());
    this.statsCard = this.triPanel.group;
    this.group.add(this.triPanel.group);
    this.refreshLocalization();
  }

  private buildCrystalMesh() {
    // Elongated 4-sided faceted rhombic / diamond crystal
    const outerGeo = new THREE.OctahedronGeometry(0.115, 0);
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.55,
      roughness: 0.14,
      metalness: 0.55,
      transparent: true,
      opacity: 0.9,
    });
    this.crystalCoreMesh = new THREE.Mesh(outerGeo, outerMat);
    this.crystalCoreMesh.scale.set(0.64, 1.72, 0.64);

    // Bright inner diamond core
    const innerGeo = new THREE.OctahedronGeometry(0.068, 0);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.95,
    });
    this.crystalInnerMesh = new THREE.Mesh(innerGeo, innerMat);
    this.crystalInnerMesh.scale.set(0.55, 1.55, 0.55);

    // Delicate golden filigree halo ring around equator
    const ringGeo = new THREE.TorusGeometry(0.135, 0.007, 8, 28);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.85,
    });
    this.crystalRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.crystalRingMesh.rotation.x = Math.PI * 0.36;

    // Warm golden point light so the ejected crystal visibly illuminates the hall
    this.crystalLight = new THREE.PointLight(0xffcf56, 5.5, 6.5, 1.4);

    // Orbiting golden spark particles
    const count = 22;
    this.auraPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.auraBaseOffsets.push({
        angle: (i / count) * Math.PI * 2,
        radius: 0.12 + Math.random() * 0.14,
        y: (Math.random() - 0.5) * 0.36,
        speed: 1.6 + Math.random() * 1.8,
      });
    }
    this.auraTexture = this.createDustMoteTexture();
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.auraPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0xfef08a,
      map: this.auraTexture,
      size: 0.026,
      alphaTest: 0.01,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.auraPoints = new THREE.Points(pGeo, pMat);

    this.crystalRoot.add(
      this.crystalCoreMesh,
      this.crystalInnerMesh,
      this.crystalRingMesh,
      this.crystalLight,
      this.auraPoints,
    );
    this.crystalRoot.visible = false;
    this.crystalRoot.xb = { pointerEvents: 'none' };
    this.group.add(this.crystalRoot);
  }

  private createDustMoteTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 255, 245, 1)');
    grad.addColorStop(0.32, 'rgba(254, 240, 138, 0.88)');
    grad.addColorStop(0.68, 'rgba(251, 191, 36, 0.28)');
    grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildChargeRing() {
    const trackGeo = new THREE.RingGeometry(0.052, 0.064, 32);
    this.chargeTrackMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chargeRingTrack = new THREE.Mesh(trackGeo, this.chargeTrackMat);
    this.chargeRingTrack.rotation.x = -Math.PI / 2;

    const fillGeo = new THREE.RingGeometry(0.044, 0.07, 32);
    this.chargeFillMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.chargeRingFill = new THREE.Mesh(fillGeo, this.chargeFillMat);
    this.chargeRingFill.rotation.x = -Math.PI / 2;

    this.chargeRingGroup.add(this.chargeRingTrack, this.chargeRingFill);
    this.chargeRingGroup.visible = false;
    this.chargeRingGroup.xb = { pointerEvents: 'none' };
    this.group.add(this.chargeRingGroup);
  }

  public isHostHand(side: 'left' | 'right'): boolean {
    return this.state === 'summoned' && this.summonSide === 'right' && side === 'right';
  }

  public setPlayerName(name: string) {
    this.playerName = name.trim();
    this.refreshVitalsText();
  }

  public refreshLocalization() {
    this.triPanel.markDirty();
    this.refreshVitalsText();
  }

  public setVitals(
    hp: number,
    maxHp: number,
    hpRegen: number,
    aether: number,
    maxAether: number,
    aetherRegen: number,
  ) {
    this.lastHp = hp;
    this.lastMaxHp = maxHp;
    this.lastHpRegen = hpRegen;
    this.lastAether = aether;
    this.lastMaxAether = maxAether;
    this.lastAetherRegen = aetherRegen;

    if (this.triPanel.visible) {
      this.refreshVitalsText();
    }
  }

  private refreshVitalsText() {
    this.triPanel.setVitals({
      playerName: this.playerName,
      hp: this.lastHp,
      maxHp: this.lastMaxHp,
      hpRegen: this.lastHpRegen,
      aether: this.lastAether,
      maxAether: this.lastMaxAether,
      aetherRegen: this.lastAetherRegen,
    });
  }

  private getPlayerKey(): string {
    return (this.playerName || '__local__').trim().toLowerCase();
  }

  /**
   * Called whenever the player places a language cube on the green cube in Room 2.
   * Pops the golden rhombic crystal sideways from the green cube once per player.
   */
  public onLanguageSelected(greenCubePos: THREE.Vector3, playerPos: THREE.Vector3) {
    const playerKey = this.getPlayerKey();
    if (
      this.owned ||
      this.issuedToPlayers.has(playerKey) ||
      this.state !== 'hidden'
    ) {
      return;
    }

    this.state = 'popping';
    this.hasBounced = false;
    this.crystalPos.copy(greenCubePos);
    this.crystalPos.y += 0.14;

    // Pick a random sideways direction visible to the player (60°..120° left or right)
    const toPlayer = new THREE.Vector2(
      playerPos.x - greenCubePos.x,
      playerPos.z - greenCubePos.z,
    );
    const baseAngle = toPlayer.lengthSq() > 0.05 ? Math.atan2(toPlayer.y, toPlayer.x) : Math.PI / 2;
    const sideSign = Math.random() < 0.5 ? -1 : 1;

    let chosenX = greenCubePos.x + 2.4;
    let chosenZ = greenCubePos.z;
    for (let attempt = 0; attempt < 8; attempt++) {
      const offsetAngle = sideSign * (Math.PI * 0.34 + Math.random() * Math.PI * 0.36);
      const ang = baseAngle + offsetAngle + (attempt > 3 ? Math.PI : 0);
      const dist = 2.15 + Math.random() * 0.75;
      const candX = greenCubePos.x + Math.cos(ang) * dist;
      const candZ = greenCubePos.z + Math.sin(ang) * dist;
      if (this.dungeon.isPointWalkable(candX, candZ, 0.8)) {
        chosenX = candX;
        chosenZ = candZ;
        break;
      }
    }

    // Fallback check inside Room 2 center
    if (!this.dungeon.isPointWalkable(chosenX, chosenZ, 0.6)) {
      chosenX = ROOM_CENTERS.room2.x + sideSign * 2.2;
      chosenZ = ROOM_CENTERS.room2.z + 1.4;
    }

    this.targetHoverPos.set(chosenX, 1.12, chosenZ);

    const flightTime = 0.88;
    this.crystalVel.set(
      (chosenX - this.crystalPos.x) / flightTime,
      4.5,
      (chosenZ - this.crystalPos.z) / flightTime,
    );

    this.crystalRoot.visible = true;
    this.crystalRoot.scale.setScalar(1.0);
    this.crystalRoot.position.copy(this.crystalPos);
    sfx.playCrystalPop();
  }

  public isWorldPickupAvailable(): boolean {
    return !this.owned && (this.state === 'popping' || this.state === 'floating');
  }

  public getWorldCrystalPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.crystalRoot.position);
  }

  public startClaimAbsorption(playerHeadPos: THREE.Vector3) {
    if (this.owned || this.state === 'absorbing' || this.state === 'hidden') return;
    this.state = 'absorbing';
    this.absorbElapsed = 0;
    this.absorbStartPos.copy(this.crystalRoot.position);
    sfx.playCrystalClaim();
    void playerHeadPos;
  }

  public toggleBrowserSummon(camera: THREE.Camera) {
    if (!this.owned) return;
    if (this.state === 'summoned' || this.statsCard.visible) {
      this.dismissSummoned();
      this.closeStatsCard();
      return;
    }
    this.summonAboveHand('browser', camera);
    this.openStatsCardInFront(camera);
  }

  public interactBrowser(camera: THREE.Camera): boolean {
    const camPos = camera.position;
    const rayDir = _vecA.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

    // 1. Claim floating/popping crystal in Room 2
    if (this.isWorldPickupAvailable()) {
      const toCrys = _vecB.copy(this.crystalRoot.position).sub(camPos);
      const dist = toCrys.length();
      const along = toCrys.dot(rayDir);
      const perp = along > 0 ? _vecB.sub(rayDir.clone().multiplyScalar(along)).length() : dist;
      if (dist < 2.2 || (along > 0.2 && along < 3.6 && perp < 0.65)) {
        this.startClaimAbsorption(camPos);
        return true;
      }
    }

    // 2. Toggle stats panel if crystal is currently summoned
    if (this.owned && this.state === 'summoned') {
      const dist = this.crystalRoot.position.distanceTo(camPos);
      if (dist < 2.0) {
        this.toggleStatsCard(camera);
        return true;
      }
    }

    return false;
  }

  public canBrowserInteract(camera: THREE.Camera): boolean {
    const camPos = camera.position;
    const rayDir = _vecA.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();

    if (this.isWorldPickupAvailable()) {
      const toCrys = _vecB.copy(this.crystalRoot.position).sub(camPos);
      const dist = toCrys.length();
      const along = toCrys.dot(rayDir);
      const perp = along > 0 ? _vecB.sub(rayDir.clone().multiplyScalar(along)).length() : dist;
      if (dist < 2.2 || (along > 0.2 && along < 3.6 && perp < 0.65)) {
        return true;
      }
    }
    return false;
  }

  private summonAboveHand(side: 'right' | 'browser', camera: THREE.Camera) {
    this.state = 'summoned';
    this.summonSide = side;
    this.summonGraceTimer = 0.35;
    this.summonDismissTimer = 0;
    this.chargeTimer = 0;
    this.chargeSide = null;
    this.chargeRingGroup.visible = false;
    this.chargeTrackMat.color.setHex(0xfef08a);
    this.chargeFillMat.color.setHex(0xfbbf24);
    this.crystalRoot.visible = true;
    this.crystalRoot.scale.setScalar(0.46);
    sfx.playCrystalPop();
    this.onSummoned?.();

    if (side === 'browser') {
      const offset = _vecA.set(0.28, -0.14, -0.58).applyQuaternion(camera.quaternion);
      this.crystalRoot.position.copy(camera.position).add(offset);
    }
  }

  private dismissSummoned() {
    if (this.state === 'summoned') {
      this.state = 'hidden';
      this.crystalRoot.visible = false;
    }
    this.summonDismissTimer = 0;
    this.chargeTimer = 0;
    this.chargeSide = null;
    this.chargeRingGroup.visible = false;
    this.chargeTrackMat.color.setHex(0xfef08a);
    this.chargeFillMat.color.setHex(0xfbbf24);
    this.crystalRoot.scale.setScalar(0.46);
  }

  public toggleStatsCard(camera: THREE.Camera) {
    if (this.statsCard.visible) {
      this.closeStatsCard();
    } else {
      this.openStatsCardInFront(camera);
    }
  }

  public openStatsCardInFront(camera: THREE.Camera) {
    this.refreshVitalsText();
    this.triPanel.openInFrontOf(camera);
    this.awayFromPanelTimer = 0;
  }

  public closeStatsCard() {
    this.triPanel.close();
    this.awayFromPanelTimer = 0;
    if (this.summonSide === 'browser' && this.state === 'summoned') {
      this.dismissSummoned();
    }
  }

  public resetWorldState() {
    this.closeStatsCard();
    if (!this.owned) {
      this.state = 'hidden';
      this.crystalRoot.visible = false;
    } else {
      this.dismissSummoned();
    }
  }

  public update(
    dt: number,
    elapsed: number,
    inVR: boolean,
    inCity: boolean,
    camera: THREE.Camera,
    vrHands?: { left?: VRHandPoseInput; right?: VRHandPoseInput },
  ) {
    this.elapsed = elapsed;
    if (this.touchCooldown > 0) this.touchCooldown = Math.max(0, this.touchCooldown - dt);
    if (this.summonGraceTimer > 0) this.summonGraceTimer = Math.max(0, this.summonGraceTimer - dt);

    const headPos = camera.getWorldPosition(_vecB);

    // 1. Update 3-Window RPG Interface & auto-close if player stays > 10m away for 30s
    this.triPanel.update(
      dt,
      inVR && vrHands
        ? { left: vrHands.left?.pos, right: vrHands.right?.pos }
        : undefined,
    );
    if (this.triPanel.visible) {
      this.refreshVitalsText();
      if (this.triPanel.group.position.distanceTo(headPos) > 10.0) {
        this.awayFromPanelTimer += dt;
        if (this.awayFromPanelTimer >= 30.0) {
          this.closeStatsCard();
          this.dismissSummoned();
        }
      } else {
        this.awayFromPanelTimer = 0;
      }
    }

    // 2. Room 2 world crystal pop-out physics & hover
    if (this.state === 'popping') {
      this.crystalRoot.visible = !inCity;
      this.crystalVel.y -= 11.2 * dt;
      this.crystalPos.addScaledVector(this.crystalVel, dt);

      if (this.crystalPos.y <= 0.28) {
        this.crystalPos.y = 0.28;
        if (!this.hasBounced) {
          this.hasBounced = true;
          this.crystalVel.y = 3.1;
          this.crystalVel.x *= 0.25;
          this.crystalVel.z *= 0.25;
          sfx.playPropImpact(0.45, 'candlestick');
        } else {
          this.state = 'floating';
          this.crystalVel.set(0, 0, 0);
        }
      } else if (this.hasBounced && this.crystalVel.y <= 0 && this.crystalPos.y <= 1.15) {
        this.state = 'floating';
        this.crystalVel.set(0, 0, 0);
      }

      if (!this.dungeon.isPointWalkable(this.crystalPos.x, this.crystalPos.z, 0.35)) {
        this.crystalVel.x *= -0.45;
        this.crystalVel.z *= -0.45;
        this.crystalPos.addScaledVector(this.crystalVel, dt * 2);
      }
      this.crystalRoot.position.copy(this.crystalPos);
    } else if (this.state === 'floating') {
      this.crystalRoot.visible = !inCity;
      this.crystalPos.y = THREE.MathUtils.lerp(this.crystalPos.y, 1.12, Math.min(1, dt * 4));
      this.crystalRoot.position.set(
        this.crystalPos.x,
        this.crystalPos.y + Math.sin(elapsed * 2.6) * 0.08,
        this.crystalPos.z,
      );
    } else if (this.state === 'absorbing') {
      this.absorbElapsed += dt;
      const t = Math.min(1, this.absorbElapsed / 0.38);
      const ease = t * t * (3 - 2 * t);
      const chestPos = _vecA.copy(headPos).add(new THREE.Vector3(0, -0.25, 0));
      this.crystalRoot.position.lerpVectors(this.absorbStartPos, chestPos, ease);
      this.crystalRoot.scale.setScalar(1.0 - ease * 0.85);
      this.crystalCoreMesh.rotation.y += dt * 14;
      if (t >= 1) {
        this.owned = true;
        this.issuedToPlayers.add(this.getPlayerKey());
        this.state = 'hidden';
        this.crystalRoot.visible = false;
        this.onClaimed?.();
      }
    }

    // 3. Touch-to-claim check for Room 2 world crystal
    if (this.isWorldPickupAvailable() && !inCity) {
      let touched = false;
      if (inVR && vrHands) {
        for (const side of ['left', 'right'] as const) {
          const h = vrHands[side];
          if (!h) continue;
          const dist = h.pos.distanceTo(this.crystalRoot.position);
          if (dist < 0.36 || (h.triggerPressed && dist < 0.72)) {
            touched = true;
            break;
          }
        }
      } else {
        // Walking directly into the floating crystal in Browser mode absorbs it seamlessly
        const horizDist = Math.hypot(
          headPos.x - this.crystalRoot.position.x,
          headPos.z - this.crystalRoot.position.z,
        );
        if (horizDist < 1.05 && Math.abs(headPos.y - 0.35 - this.crystalRoot.position.y) < 1.35) {
          touched = true;
        }
      }
      if (touched) {
        this.startClaimAbsorption(headPos);
      }
    }

    // 4. Owned crystal: 2-second VR palm-up gesture detection & summoned interaction
    if (this.owned && this.state !== 'absorbing') {
      if (inVR && vrHands) {
        if (this.state === 'hidden') {
          // Golden Soul Crystal is strictly bound to the RIGHT hand (left hand is reserved for the Green Crystal).
          const rightHand = vrHands.right;
          const rightTracked = Boolean(rightHand && rightHand.pos.y > -100 && rightHand.palmUp);

          if (rightTracked && rightHand) {
            if (this.chargeSide !== 'right') {
              this.chargeSide = 'right';
              this.chargeTimer = 0;
            }
            this.chargeTimer += dt;
            const palm = rightHand.pos;
            this.chargeTrackMat.color.setHex(0xfef08a);
            this.chargeFillMat.color.setHex(0xfbbf24);
            this.chargeRingGroup.visible = true;
            this.chargeRingGroup.position.set(palm.x, palm.y + 0.11, palm.z);
            const prog = Math.min(1, this.chargeTimer / 2.0);
            this.chargeRingFill.scale.setScalar(0.35 + prog * 0.85);
            this.chargeRingGroup.rotation.y += dt * (2.5 + prog * 5);
            if (this.chargeTimer >= 2.0) {
              this.summonAboveHand('right', camera);
            }
          } else {
            this.chargeTimer = Math.max(0, this.chargeTimer - dt * 2.5);
            if (this.chargeTimer <= 0.01) {
              this.chargeSide = null;
              this.chargeRingGroup.visible = false;
            }
          }
        } else if (this.state === 'summoned') {
          if (this.summonSide !== 'right') {
            this.summonSide = 'right';
          }
          const hostHand = vrHands.right;
          const otherHand = vrHands.left;
          const hostTracked = Boolean(hostHand && hostHand.pos.y > -100);

          if (hostTracked && hostHand) {
            this.crystalRoot.visible = true;
            this.crystalRoot.position.set(
              hostHand.pos.x,
              hostHand.pos.y + 0.16 + Math.sin(elapsed * 3.0) * 0.014,
              hostHand.pos.z,
            );

            // Dismiss: turn the host hand palm-down + clench a fist and hold for 5.0 seconds
            if (hostHand.palmDownFist && this.summonGraceTimer <= 0) {
              this.summonDismissTimer += dt;
              const prog = Math.min(1, this.summonDismissTimer / 5.0);
              this.chargeTrackMat.color.setHex(0xfca5a5);
              this.chargeFillMat.color.setHex(0xf97316);
              this.chargeRingGroup.visible = true;
              this.chargeRingGroup.position.set(hostHand.pos.x, hostHand.pos.y + 0.09, hostHand.pos.z);
              this.chargeRingFill.scale.setScalar(1.2 - prog * 0.96);
              this.chargeRingGroup.rotation.y -= dt * (2.4 + prog * 6.5);
              this.crystalRoot.scale.setScalar(0.46 * (1 - prog * 0.58));

              if (this.summonDismissTimer >= 5.0) {
                this.dismissSummoned();
                this.touchCooldown = 0.6;
                sfx.playCrystalDismiss();
              }
            } else {
              this.summonDismissTimer = Math.max(0, this.summonDismissTimer - dt * 1.5);
              const prog = Math.min(1, this.summonDismissTimer / 5.0);
              this.crystalRoot.scale.setScalar(0.46 * (1 - prog * 0.58));
              if (this.summonDismissTimer > 0.01) {
                this.chargeTrackMat.color.setHex(0xfca5a5);
                this.chargeFillMat.color.setHex(0xf97316);
                this.chargeRingGroup.visible = true;
                this.chargeRingGroup.position.set(hostHand.pos.x, hostHand.pos.y + 0.09, hostHand.pos.z);
                this.chargeRingFill.scale.setScalar(1.2 - prog * 0.96);
              } else {
                this.chargeRingGroup.visible = false;
              }
            }
          } else {
            this.crystalRoot.visible = false;
            this.summonDismissTimer = Math.max(0, this.summonDismissTimer - dt * 1.5);
            this.chargeRingGroup.visible = false;
          }

          // Touch summoned crystal with the other hand -> open/toggle fixed stats card
          if (
            this.state === 'summoned' &&
            hostTracked &&
            this.summonGraceTimer <= 0 &&
            this.touchCooldown <= 0 &&
            otherHand &&
            otherHand.pos.y > -100
          ) {
            const distOther = otherHand.pos.distanceTo(this.crystalRoot.position);
            if (distOther < 0.26 || (otherHand.triggerPressed && distOther < 0.45)) {
              this.touchCooldown = 0.6;
              this.toggleStatsCard(camera);
            }
          }
        }
      } else if (!inVR && this.state === 'summoned') {
        // Browser mode: crystal gently hovers at front-right when summoned via [C]
        const offset = _vecA.set(0.3, -0.14, -0.62).applyQuaternion(camera.quaternion);
        this.crystalRoot.position
          .copy(camera.position)
          .add(offset)
          .add(new THREE.Vector3(0, Math.sin(elapsed * 3.0) * 0.015, 0));
      }
    }

    // 5. Animate crystal spin, ring & orbiting sparks when visible
    if (this.crystalRoot.visible && this.state !== 'absorbing') {
      this.crystalCoreMesh.rotation.y += dt * 1.45;
      this.crystalInnerMesh.rotation.y -= dt * 2.1;
      this.crystalRingMesh.rotation.z += dt * 1.8;
      this.crystalRingMesh.rotation.y += dt * 0.9;
      const dismissFade = this.state === 'summoned' ? 1 - Math.min(1, this.summonDismissTimer / 5.0) * 0.72 : 1;
      this.crystalLight.intensity = (4.6 + Math.sin(elapsed * 4.2) * 1.2) * dismissFade;

      for (let i = 0; i < this.auraBaseOffsets.length; i++) {
        const b = this.auraBaseOffsets[i];
        const a = b.angle + elapsed * b.speed;
        this.auraPositions[i * 3] = Math.cos(a) * b.radius;
        this.auraPositions[i * 3 + 1] = b.y + Math.sin(elapsed * 2.5 + i) * 0.04;
        this.auraPositions[i * 3 + 2] = Math.sin(a) * b.radius;
      }
      this.auraPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  public dispose() {
    this.triPanel.dispose();
    this.crystalCoreMesh.geometry.dispose();
    (this.crystalCoreMesh.material as THREE.Material).dispose();
    this.crystalInnerMesh.geometry.dispose();
    (this.crystalInnerMesh.material as THREE.Material).dispose();
    this.crystalRingMesh.geometry.dispose();
    (this.crystalRingMesh.material as THREE.Material).dispose();
    this.auraPoints.geometry.dispose();
    (this.auraPoints.material as THREE.Material).dispose();
    this.auraTexture.dispose();
    this.chargeRingTrack.geometry.dispose();
    (this.chargeRingTrack.material as THREE.Material).dispose();
    this.chargeRingFill.geometry.dispose();
    (this.chargeRingFill.material as THREE.Material).dispose();
  }
}
