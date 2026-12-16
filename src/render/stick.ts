import * as THREE from 'three';
import { BONES, JOINTS, type Skeleton } from '../motion/pose';
import { span } from './limbs';

const boneGeo = new THREE.CylinderGeometry(0.014, 0.014, 1, 6, 1);
const jointGeo = new THREE.SphereGeometry(0.026, 10, 8);
const headGeo = new THREE.SphereGeometry(0.1, 16, 12);

/** A stick figure: a rod per bone, a dot per joint and a ring head. */
export class StickFigure extends THREE.Group {
  private readonly bones: THREE.Mesh[];
  private readonly joints: THREE.Mesh[];
  private readonly headMesh: THREE.Mesh;

  constructor(color: number) {
    super();
    const mat = new THREE.MeshBasicMaterial({ color });
    const jointMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.bones = BONES.map(() => new THREE.Mesh(boneGeo, mat));
    this.joints = JOINTS.map(() => new THREE.Mesh(jointGeo, jointMat));
    this.headMesh = new THREE.Mesh(headGeo, new THREE.MeshBasicMaterial({ color, wireframe: true }));
    this.add(...this.bones, ...this.joints, this.headMesh);
  }

  update(s: Skeleton): void {
    BONES.forEach(([a, b], i) => span(this.bones[i]!, s[a], s[b]));
    JOINTS.forEach((j, i) => this.joints[i]!.position.copy(s[j]));
    this.headMesh.position.copy(s.head);
  }
}
