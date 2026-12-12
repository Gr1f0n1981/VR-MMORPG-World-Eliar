import * as THREE from 'three';
import {
  BodySetId,
  buildHeadMesh,
  getBodySetSpec,
  HeadRaceId,
} from './AvatarCatalog';

export interface AvatarCustomization {
  headRace: HeadRaceId;
  torsoSet: BodySetId;
  armsSet: BodySetId;
  legsSet: BodySetId;
  chestSet?: BodySetId;
  lumbarSet?: BodySetId;
  pelvisSet?: BodySetId;
  shouldersSet?: BodySetId;
  forearmsSet?: BodySetId;
  handsSet?: BodySetId;
  thighsSet?: BodySetId;
  shinsSet?: BodySetId;
}

interface FingerRig {
  proximal: THREE.Group;
  intermediate: THREE.Group;
  distal: THREE.Group;
  isThumb: boolean;
}

interface ArticulatedHand {
  root: THREE.Group;
  palm: THREE.Mesh;
  fingers: FingerRig[];
  sideSign: number;
  currentCurl: number;
  targetCurl: number;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

/**
 * 15-Part Anatomical Player Body with Analytical 2-Bone IK + Rectangular Articulated Fingers.
 * Parts:
 * 1. head, 2. chest, 3. lumbar, 4. pelvis,
 * 5/6. upperArm (L/R), 7/8. forearm (L/R), 9/10. hand (L/R) with 5 rectangular fingers,
 * 11/12. thigh (L/R), 13/14. shin (L/R), 15/16. foot (L/R).
 */
export class PlayerRigIK {
  public readonly group = new THREE.Group();
  public customization: AvatarCustomization;

  // Named 15+ anatomical parts
  public headContainer = new THREE.Group();
  public chest = new THREE.Group();
  public lumbar = new THREE.Group();
  public pelvis = new THREE.Group();

  public upperArmL = new THREE.Group();
  public forearmL = new THREE.Group();
  public handL!: ArticulatedHand;

  public upperArmR = new THREE.Group();
  public forearmR = new THREE.Group();
  public handR!: ArticulatedHand;

  public thighL = new THREE.Group();
  public shinL = new THREE.Group();
  public footL = new THREE.Group();

  public thighR = new THREE.Group();
  public shinR = new THREE.Group();
  public footR = new THREE.Group();

  private hideHead: boolean;
  private chestMat!: THREE.MeshStandardMaterial;
  private chestTrimMat!: THREE.MeshStandardMaterial;
  private lumbarMat!: THREE.MeshStandardMaterial;
  private lumbarTrimMat!: THREE.MeshStandardMaterial;
  private pelvisMat!: THREE.MeshStandardMaterial;
  private pelvisTrimMat!: THREE.MeshStandardMaterial;
  private shouldersMat!: THREE.MeshStandardMaterial;
  private shouldersTrimMat!: THREE.MeshStandardMaterial;
  private forearmsMat!: THREE.MeshStandardMaterial;
  private forearmsTrimMat!: THREE.MeshStandardMaterial;
  private handsMat!: THREE.MeshStandardMaterial;
  private handsTrimMat!: THREE.MeshStandardMaterial;
  private thighsMat!: THREE.MeshStandardMaterial;
  private thighsTrimMat!: THREE.MeshStandardMaterial;
  private shinsMat!: THREE.MeshStandardMaterial;
  private shinsTrimMat!: THREE.MeshStandardMaterial;

  private readonly upperArmLen = 0.31;
  private readonly forearmLen = 0.29;
  private readonly thighLen = 0.42;
  private readonly shinLen = 0.42;
  private walkPhase = 0;
  private seated = false;

  public setSeated(v: boolean) {
    this.seated = v;
  }

  constructor(
    initial: AvatarCustomization = {
      headRace: 'aurelian',
      torsoSet: 'paladin',
      armsSet: 'paladin',
      legsSet: 'paladin',
    },
    hideHead = false,
  ) {
    this.customization = { ...initial };
    this.hideHead = hideHead;
    this.group.name = 'PlayerRigIK';

    this.initMaterials();
    this.buildSkeletonParts();
    this.applyCustomization(this.customization);
  }

  private initMaterials() {
    this.chestMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.45 });
    this.chestTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.85 });
    this.lumbarMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.45 });
    this.lumbarTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.85 });
    this.pelvisMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.45 });
    this.pelvisTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.85 });
    this.shouldersMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.45 });
    this.shouldersTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.85 });
    this.forearmsMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.45 });
    this.forearmsTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.85 });
    this.handsMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.45 });
    this.handsTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.85 });
    this.thighsMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.4 });
    this.thighsTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.8 });
    this.shinsMat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.4 });
    this.shinsTrimMat = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.8 });
  }

  private buildSkeletonParts() {
    // 1. Head
    this.headContainer.name = 'head';
    this.group.add(this.headContainer);

    // 2. Chest (shoulder girdle)
    this.chest.name = 'chest';
    const chestCore = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 0.2), this.chestMat);
    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.22), this.chestTrimMat);
    chestPlate.position.y = 0.03;
    this.chest.add(chestCore, chestPlate);
    this.group.add(this.chest);

    // 3. Lumbar (waist)
    this.lumbar.name = 'lumbar';
    const lumbarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.18, 0.17), this.lumbarMat);
    const beltMesh = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.06, 0.19), this.lumbarTrimMat);
    beltMesh.position.y = -0.06;
    this.lumbar.add(lumbarMesh, beltMesh);
    this.group.add(this.lumbar);

    // 4. Pelvis
    this.pelvis.name = 'pelvis';
    const pelvisMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.19), this.pelvisMat);
    const pelvisTrim = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.05, 0.2), this.pelvisTrimMat);
    pelvisTrim.position.y = 0.05;
    this.pelvis.add(pelvisMesh, pelvisTrim);
    this.group.add(this.pelvis);

    // 5-8. Arms (UpperArm/Shoulders + Forearm aligned along +Y from origin 0 to length)
    this.upperArmL.name = 'leftShoulder';
    this.upperArmR.name = 'rightShoulder';
    this.forearmL.name = 'leftForearm';
    this.forearmR.name = 'rightForearm';

    this.populateLimb(this.upperArmL, this.upperArmLen, 0.08, this.shouldersMat, this.shouldersTrimMat, true);
    this.populateLimb(this.upperArmR, this.upperArmLen, 0.08, this.shouldersMat, this.shouldersTrimMat, true);
    this.populateLimb(this.forearmL, this.forearmLen, 0.068, this.forearmsMat, this.forearmsTrimMat, false);
    this.populateLimb(this.forearmR, this.forearmLen, 0.068, this.forearmsMat, this.forearmsTrimMat, false);

    this.group.add(this.upperArmL, this.upperArmR, this.forearmL, this.forearmR);

    // 9-10. Hands with 5 Rectangular Articulated Fingers
    this.handL = this.createArticulatedHand('left');
    this.handR = this.createArticulatedHand('right');
    this.group.add(this.handL.root, this.handR.root);

    // 11-16. Legs (Thigh, Shin, Foot)
    this.thighL.name = 'leftThigh';
    this.thighR.name = 'rightThigh';
    this.shinL.name = 'leftShin';
    this.shinR.name = 'rightShin';
    this.footL.name = 'leftFoot';
    this.footR.name = 'rightFoot';

    this.populateLimb(this.thighL, this.thighLen, 0.115, this.thighsMat, this.thighsTrimMat, false);
    this.populateLimb(this.thighR, this.thighLen, 0.115, this.thighsMat, this.thighsTrimMat, false);
    this.populateLimb(this.shinL, this.shinLen, 0.092, this.shinsMat, this.shinsTrimMat, false);
    this.populateLimb(this.shinR, this.shinLen, 0.092, this.shinsMat, this.shinsTrimMat, false);

    const footGeo = new THREE.BoxGeometry(0.1, 0.08, 0.22);
    const footMeshL = new THREE.Mesh(footGeo, this.shinsTrimMat);
    footMeshL.position.set(0, 0.04, -0.04);
    this.footL.add(footMeshL);

    const footMeshR = new THREE.Mesh(footGeo, this.shinsTrimMat);
    footMeshR.position.set(0, 0.04, -0.04);
    this.footR.add(footMeshR);

    this.group.add(this.thighL, this.thighR, this.shinL, this.shinR, this.footL, this.footR);
  }

  private populateLimb(
    group: THREE.Group,
    length: number,
    width: number,
    mainMat: THREE.Material,
    trimMat: THREE.Material,
    addPauldron: boolean,
  ) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(width, length * 0.92, width), mainMat);
    seg.position.y = length * 0.5;
    group.add(seg);

    const cuff = new THREE.Mesh(new THREE.BoxGeometry(width * 1.14, length * 0.18, width * 1.14), trimMat);
    cuff.position.y = length * 0.85;
    group.add(cuff);

    if (addPauldron) {
      const pauldron = new THREE.Mesh(new THREE.BoxGeometry(width * 1.45, width * 1.2, width * 1.45), trimMat);
      pauldron.position.y = width * 0.4;
      group.add(pauldron);
    }
  }

  /**
   * Builds a rectangular palm + 5 multi-segment rectangular-box fingers
   * that curl naturally when Quest 3 trigger/grip or browser grab is pressed.
   */
  private createArticulatedHand(side: 'left' | 'right'): ArticulatedHand {
    const root = new THREE.Group();
    root.name = side === 'left' ? 'leftHand' : 'rightHand';

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.026, 0.092), this.handsMat);
    palm.position.set(0, 0, -0.03);
    root.add(palm);

    const wristGuard = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.032, 0.04), this.handsTrimMat);
    wristGuard.position.set(0, 0, 0.02);
    root.add(wristGuard);

    const fingers: FingerRig[] = [];
    // Mesh local axes: fingers -Z, back of hand +Y, palm -Y.
    // Left hand (-1): thumb & index on inner +X side, pinky on outer -X side.
    // Right hand (+1): thumb & index on inner -X side, pinky on outer +X side.
    const sign = side === 'left' ? -1 : 1;

    // 4 main fingers along -Z front edge of palm
    const fingerSpecs = [
      { x: -0.029 * sign, len: 0.072, w: 0.014 }, // Index
      { x: -0.01 * sign, len: 0.08, w: 0.015 }, // Middle
      { x: 0.01 * sign, len: 0.074, w: 0.014 }, // Ring
      { x: 0.029 * sign, len: 0.058, w: 0.013 }, // Pinky
    ];

    for (const f of fingerSpecs) {
      const prox = new THREE.Group();
      prox.position.set(f.x, 0.002, -0.076);

      const s1 = f.len * 0.44;
      const s2 = f.len * 0.32;
      const s3 = f.len * 0.24;

      const m1 = new THREE.Mesh(new THREE.BoxGeometry(f.w, f.w * 0.9, s1), this.handsMat);
      m1.position.z = -s1 * 0.5;
      prox.add(m1);

      const inter = new THREE.Group();
      inter.position.z = -s1;
      const m2 = new THREE.Mesh(new THREE.BoxGeometry(f.w * 0.92, f.w * 0.85, s2), this.handsTrimMat);
      m2.position.z = -s2 * 0.5;
      inter.add(m2);
      prox.add(inter);

      const dist = new THREE.Group();
      dist.position.z = -s2;
      const m3 = new THREE.Mesh(new THREE.BoxGeometry(f.w * 0.84, f.w * 0.78, s3), this.handsMat);
      m3.position.z = -s3 * 0.5;
      dist.add(m3);
      inter.add(dist);

      root.add(prox);
      fingers.push({ proximal: prox, intermediate: inter, distal: dist, isThumb: false });
    }

    // Rectangular Thumb on inner side of palm
    const thumbProx = new THREE.Group();
    thumbProx.position.set(-0.044 * sign, -0.006, -0.024);
    thumbProx.rotation.y = 0.55 * sign;

    const tm1 = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.016, 0.032), this.handsMat);
    tm1.position.z = -0.016;
    thumbProx.add(tm1);

    const thumbInter = new THREE.Group();
    thumbInter.position.z = -0.032;
    const tm2 = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.015, 0.026), this.handsTrimMat);
    tm2.position.z = -0.013;
    thumbInter.add(tm2);
    thumbProx.add(thumbInter);

    const thumbDist = new THREE.Group();
    thumbDist.position.z = -0.026;
    const tm3 = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.02), this.handsMat);
    tm3.position.z = -0.01;
    thumbDist.add(tm3);
    thumbInter.add(thumbDist);

    root.add(thumbProx);
    fingers.push({ proximal: thumbProx, intermediate: thumbInter, distal: thumbDist, isThumb: true });

    return { root, palm, fingers, sideSign: sign, currentCurl: 0, targetCurl: 0 };
  }

  public setHandCurl(side: 'left' | 'right', curl01: number) {
    const hand = side === 'left' ? this.handL : this.handR;
    hand.targetCurl = THREE.MathUtils.clamp(curl01, 0, 1);
  }

  public setHeadTemporarilyVisible(visible: boolean): boolean {
    let prev = !this.hideHead;
    if (this.headContainer.children.length > 0) {
      prev = this.headContainer.children[0].visible;
      for (const child of this.headContainer.children) {
        child.visible = visible;
      }
    }
    return prev;
  }

  public applyCustomization(next: Partial<AvatarCustomization>) {
    this.customization = { ...this.customization, ...next };

    // Swap Head mesh
    while (this.headContainer.children.length > 0) {
      this.headContainer.remove(this.headContainer.children[0]);
    }
    const headMesh = buildHeadMesh(this.customization.headRace);
    headMesh.visible = !this.hideHead;
    this.headContainer.add(headMesh);

    const applyPair = (setId: BodySetId, mat: THREE.MeshStandardMaterial, trim: THREE.MeshStandardMaterial) => {
      const spec = getBodySetSpec(setId);
      mat.color.setHex(spec.primaryColor);
      trim.color.setHex(spec.trimColor);
    };

    applyPair(this.customization.chestSet ?? this.customization.torsoSet, this.chestMat, this.chestTrimMat);
    applyPair(this.customization.lumbarSet ?? this.customization.torsoSet, this.lumbarMat, this.lumbarTrimMat);
    applyPair(this.customization.pelvisSet ?? this.customization.torsoSet, this.pelvisMat, this.pelvisTrimMat);
    applyPair(this.customization.shouldersSet ?? this.customization.armsSet, this.shouldersMat, this.shouldersTrimMat);
    applyPair(this.customization.forearmsSet ?? this.customization.armsSet, this.forearmsMat, this.forearmsTrimMat);
    applyPair(this.customization.handsSet ?? this.customization.armsSet, this.handsMat, this.handsTrimMat);
    applyPair(this.customization.thighsSet ?? this.customization.legsSet, this.thighsMat, this.thighsTrimMat);
    applyPair(this.customization.shinsSet ?? this.customization.legsSet, this.shinsMat, this.shinsTrimMat);
  }

  /**
   * Full body kinematics update:
   * - Head position & orientation drive chest/shoulder girdle, lumbar & pelvis
   * - Left & Right hands drive analytical 2-bone IK (hand pulls forearm -> forearm pulls shoulder)
   * - Fingers curl smoothly toward targetCurl
   * - Legs animate procedurally with movement speed
   */
  public updateKinematics(
    headWorldPos: THREE.Vector3,
    headWorldQuat: THREE.Quaternion,
    leftHandPos: THREE.Vector3,
    leftHandQuat: THREE.Quaternion,
    rightHandPos: THREE.Vector3,
    rightHandQuat: THREE.Quaternion,
    moveSpeed: number,
    floorY: number,
    dt: number,
  ) {
    // 1. Head pose
    this.headContainer.position.copy(headWorldPos);
    this.headContainer.quaternion.copy(headWorldQuat);

    // Extract head yaw & lean so shoulder girdle follows head naturally
    _euler.setFromQuaternion(headWorldQuat, 'YXZ');
    const headYaw = _euler.y;
    const headPitch = THREE.MathUtils.clamp(_euler.x, -0.5, 0.5);
    const headRoll = THREE.MathUtils.clamp(_euler.z, -0.45, 0.45);

    const torsoYawQuat = _quat.setFromEuler(
      new THREE.Euler(headPitch * 0.22, headYaw, headRoll * 0.35, 'YXZ'),
    );

    // Chest sits ~0.27m below head, shifting slightly with head lean (lower when seated)
    const minChestY = this.seated ? floorY + 0.66 : floorY + 0.9;
    const minPelvisY = this.seated ? floorY + 0.46 : floorY + 0.72;
    const chestPos = _vA.set(
      headWorldPos.x,
      Math.max(minChestY, headWorldPos.y - 0.28),
      headWorldPos.z,
    );
    this.chest.position.copy(chestPos);
    this.chest.quaternion.slerp(torsoYawQuat, Math.min(1, dt * 12));

    // Lumbar below chest
    this.lumbar.position.set(chestPos.x, chestPos.y - (this.seated ? 0.16 : 0.22), chestPos.z);
    this.lumbar.quaternion.slerp(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(headPitch * 0.1, headYaw, 0, 'YXZ')),
      Math.min(1, dt * 9),
    );

    // Pelvis at bottom of spine
    const pelvisY = Math.max(minPelvisY, chestPos.y - (this.seated ? 0.3 : 0.38));
    this.pelvis.position.set(chestPos.x, pelvisY, chestPos.z);
    this.pelvis.rotation.set(0, headYaw, 0);

    // 2. Shoulder anchors in world space (left = -X, right = +X in chest local space)
    const shoulderOffsetL = new THREE.Vector3(-0.21, 0.08, 0).applyQuaternion(this.chest.quaternion).add(this.chest.position);
    const shoulderOffsetR = new THREE.Vector3(0.21, 0.08, 0).applyQuaternion(this.chest.quaternion).add(this.chest.position);

    // Elbow pole vectors (outward & slightly backward/downward)
    const poleL = new THREE.Vector3(-0.45, -0.35, 0.35).applyQuaternion(this.chest.quaternion).add(this.chest.position);
    const poleR = new THREE.Vector3(0.45, -0.35, 0.35).applyQuaternion(this.chest.quaternion).add(this.chest.position);

    // Solve Left & Right Arm 2-bone IK
    this.solveArmIK(shoulderOffsetL, leftHandPos, leftHandQuat, poleL, this.upperArmL, this.forearmL, this.handL);
    this.solveArmIK(shoulderOffsetR, rightHandPos, rightHandQuat, poleR, this.upperArmR, this.forearmR, this.handR);

    // 3. Smooth finger curl animation
    this.updateHandFingers(this.handL, dt);
    this.updateHandFingers(this.handR, dt);

    // 4. Procedural Legs & Feet under Pelvis
    if (moveSpeed > 0.05) {
      this.walkPhase += dt * Math.min(10, moveSpeed * 2.8);
    } else {
      this.walkPhase = THREE.MathUtils.lerp(this.walkPhase, Math.round(this.walkPhase / Math.PI) * Math.PI, Math.min(1, dt * 8));
    }
    const strideAmp = THREE.MathUtils.clamp(moveSpeed * 0.18, 0, 0.55);

    this.solveLegIK(-0.1, pelvisY - 0.06, headYaw, Math.sin(this.walkPhase) * strideAmp, floorY, this.thighL, this.shinL, this.footL);
    this.solveLegIK(0.1, pelvisY - 0.06, headYaw, -Math.sin(this.walkPhase) * strideAmp, floorY, this.thighR, this.shinR, this.footR);
  }

  private solveArmIK(
    shoulderPos: THREE.Vector3,
    handTargetPos: THREE.Vector3,
    handTargetQuat: THREE.Quaternion,
    polePos: THREE.Vector3,
    upperArm: THREE.Group,
    forearm: THREE.Group,
    hand: ArticulatedHand,
  ) {
    const L1 = this.upperArmLen;
    const L2 = this.forearmLen;

    const toTarget = _vB.copy(handTargetPos).sub(shoulderPos);
    let dist = toTarget.length();
    const maxReach = (L1 + L2) * 0.992;
    const minReach = 0.08;

    if (dist > maxReach) {
      toTarget.multiplyScalar(maxReach / dist);
      dist = maxReach;
    } else if (dist < minReach) {
      toTarget.set(0, -minReach, -0.02);
      dist = minReach;
    }

    // Hand snaps to reachable wrist position
    const wristPos = _vC.copy(shoulderPos).add(toTarget);
    hand.root.position.copy(wristPos);
    hand.root.quaternion.copy(handTargetQuat);

    // Law of cosines for elbow angle
    const cosAngle = THREE.MathUtils.clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
    const angle = Math.acos(cosAngle);

    const forwardDir = toTarget.clone().normalize();
    const poleDir = polePos.clone().sub(shoulderPos);
    // Project poleDir perpendicular to forwardDir
    poleDir.addScaledVector(forwardDir, -poleDir.dot(forwardDir));
    if (poleDir.lengthSq() < 1e-6) poleDir.set(0, -1, 0);
    poleDir.normalize();

    const elbowPos = shoulderPos
      .clone()
      .addScaledVector(forwardDir, Math.cos(angle) * L1)
      .addScaledVector(poleDir, Math.sin(angle) * L1);

    // Orient upperArm from shoulder -> elbow (+Y is bone axis)
    upperArm.position.copy(shoulderPos);
    _dir.copy(elbowPos).sub(shoulderPos).normalize();
    upperArm.quaternion.setFromUnitVectors(_up, _dir);

    // Orient forearm from elbow -> wrist (+Y is bone axis)
    forearm.position.copy(elbowPos);
    _dir.copy(wristPos).sub(elbowPos).normalize();
    forearm.quaternion.setFromUnitVectors(_up, _dir);
  }

  private solveLegIK(
    hipOffsetX: number,
    hipY: number,
    yaw: number,
    swingAngle: number,
    floorY: number,
    thigh: THREE.Group,
    shin: THREE.Group,
    foot: THREE.Group,
  ) {
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(_up, yaw);
    const hipPos = new THREE.Vector3(hipOffsetX, hipY, 0);
    hipPos.x = this.pelvis.position.x + Math.cos(yaw) * hipOffsetX;
    hipPos.z = this.pelvis.position.z - Math.sin(yaw) * hipOffsetX;

    const footLift = this.seated ? 0 : Math.max(0, -Math.sin(swingAngle) * 0.12);
    const footForward = this.seated ? 0.38 : Math.sin(swingAngle) * 0.34;
    const footPos = new THREE.Vector3(
      hipPos.x - Math.sin(yaw) * footForward,
      floorY + footLift,
      hipPos.z - Math.cos(yaw) * footForward,
    );

    const L1 = this.thighLen;
    const L2 = this.shinLen;
    const toFoot = footPos.clone().sub(hipPos);
    let dist = toFoot.length();
    const maxR = (L1 + L2) * 0.99;
    if (dist > maxR) dist = maxR;
    const forward = toFoot.clone().normalize();

    // Knee bends forward (-Z in local yaw frame)
    const kneePole = new THREE.Vector3(0, 0, -1).applyQuaternion(yawQuat);
    kneePole.addScaledVector(forward, -kneePole.dot(forward)).normalize();

    const cosA = THREE.MathUtils.clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
    const ang = Math.acos(cosA);
    const kneePos = hipPos
      .clone()
      .addScaledVector(forward, Math.cos(ang) * L1)
      .addScaledVector(kneePole, Math.sin(ang) * L1);

    thigh.position.copy(hipPos);
    thigh.quaternion.setFromUnitVectors(_up, kneePos.clone().sub(hipPos).normalize());

    shin.position.copy(kneePos);
    shin.quaternion.setFromUnitVectors(_up, footPos.clone().sub(kneePos).normalize());

    foot.position.copy(footPos);
    foot.quaternion.copy(yawQuat);
  }

  private updateHandFingers(hand: ArticulatedHand, dt: number) {
    hand.currentCurl = THREE.MathUtils.lerp(hand.currentCurl, hand.targetCurl, Math.min(1, dt * 18));
    const c = hand.currentCurl;
    for (const f of hand.fingers) {
      if (f.isThumb) {
        f.proximal.rotation.y = (0.55 - c * 0.72) * hand.sideSign;
        f.proximal.rotation.x = -c * 0.52;
        f.intermediate.rotation.x = -c * 0.65;
        f.distal.rotation.x = -c * 0.55;
      } else {
        // Curl downward/inward around X axis toward -Y palm
        f.proximal.rotation.x = -c * 1.15;
        f.intermediate.rotation.x = -c * 1.35;
        f.distal.rotation.x = -c * 1.05;
      }
    }
  }
}
