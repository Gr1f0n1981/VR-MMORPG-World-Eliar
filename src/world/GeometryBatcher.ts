import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface BatchBucket {
  prefix: string;
  material: THREE.Material;
  geometries: THREE.BufferGeometry[];
  receiveShadow: boolean;
}

/**
 * Merges static meshes sharing the same zone prefix and material into single draw calls,
 * normalizing BufferGeometry attributes (position, normal, uv) and disposing temporary geometries.
 */
export class GeometryBatcher {
  private buckets = new Map<string, BatchBucket>();
  private tempGeometries: THREE.BufferGeometry[] = [];
  private sourceGeometries = new Set<THREE.BufferGeometry>();

  public addMesh(mesh: THREE.Mesh, bucketPrefix = ''): boolean {
    if (Array.isArray(mesh.material)) return false;
    mesh.updateMatrixWorld(true);
    const geom = this.prepareGeometry(mesh.geometry, mesh.matrixWorld);
    if (!geom) return false;
    this.sourceGeometries.add(mesh.geometry);

    const mat = mesh.material;
    const key = `${bucketPrefix}|${mat.uuid}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = {
        prefix: bucketPrefix,
        material: mat,
        geometries: [],
        receiveShadow: mesh.receiveShadow,
      };
      this.buckets.set(key, bucket);
    } else if (mesh.receiveShadow) {
      bucket.receiveShadow = true;
    }
    bucket.geometries.push(geom);
    this.tempGeometries.push(geom);
    return true;
  }

  public addObjectMeshes(
    root: THREE.Object3D,
    bucketPrefix = '',
    fallbackParent?: THREE.Object3D,
  ) {
    root.updateMatrixWorld(true);
    const standalone: THREE.Mesh[] = [];
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (!this.addMesh(mesh, bucketPrefix)) {
          standalone.push(mesh);
        }
      }
    });
    if (fallbackParent) {
      for (const m of standalone) {
        const clone = m.clone();
        m.matrixWorld.decompose(clone.position, clone.quaternion, clone.scale);
        fallbackParent.add(clone);
      }
    }
  }

  private prepareGeometry(
    src: THREE.BufferGeometry,
    worldMatrix: THREE.Matrix4,
  ): THREE.BufferGeometry | null {
    const geom = src.index ? src.toNonIndexed() : src.clone();
    for (const attrName of Object.keys(geom.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        geom.deleteAttribute(attrName);
      }
    }
    if (!geom.attributes.position) {
      geom.dispose();
      return null;
    }
    geom.applyMatrix4(worldMatrix);
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }
    if (!geom.attributes.uv) {
      const count = geom.attributes.position.count;
      geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return geom;
  }

  public flushInto(
    targetForPrefix: (prefix: string) => THREE.Object3D,
    disposeSources = true,
  ): THREE.Mesh[] {
    const created: THREE.Mesh[] = [];
    for (const bucket of this.buckets.values()) {
      if (bucket.geometries.length === 0) continue;
      const merged =
        bucket.geometries.length === 1
          ? bucket.geometries[0].clone()
          : mergeGeometries(bucket.geometries, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.receiveShadow = bucket.receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      targetForPrefix(bucket.prefix).add(mesh);
      created.push(mesh);
    }

    for (const g of this.tempGeometries) g.dispose();
    this.tempGeometries.length = 0;
    if (disposeSources) {
      for (const sg of this.sourceGeometries) sg.dispose();
    }
    this.sourceGeometries.clear();
    this.buckets.clear();
    return created;
  }
}
