import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LADY, MAN, TOE_HEIGHT, type Skeleton } from '../motion/pose';
import leaderUrl from './assets/leader.glb?url';
import followerUrl from './assets/follower.glb?url';

const up = new THREE.Vector3(0, 1, 0);
const sides = ['l', 'r'] as const;

// Match build.py transforms() in Three's Y-up coordinates. The glTF exporter
// converts the rest frames and inverse binds, so the bone-local axes stay
// +Y along the bone, +Z normal to the plane defined by X and Y.
export class CompetitionRig {
  readonly head: THREE.Bone;
  readonly hips: THREE.Bone;
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly x = new THREE.Vector3();
  private readonly y = new THREE.Vector3();
  private readonly z = new THREE.Vector3();

  constructor(readonly model: THREE.Group, private readonly man: boolean) {
    let skins = 0;
    model.traverse(node => {
      if (node instanceof THREE.Bone) {
        node.matrixAutoUpdate = false;
        this.bones.set(node.name, node);
      } else if (node instanceof THREE.SkinnedMesh) {
        node.castShadow = node.receiveShadow = true;
        // Bind-space bounds stay at the film's opening position.
        node.frustumCulled = false;
        skins++;
      }
    });
    // GLTFLoader sanitizes the dots in Blender's IK.lWrist etc.
    const names = ['Hips', 'Spine', 'Neck', 'Head'];
    for (const side of sides) {
      names.push(...['Shoulder', 'Elbow', 'Hand', 'Hip', 'Knee', 'Shoe'].map(k => side + k),
        'IK' + side + 'Wrist', 'IK' + side + 'Ankle');
    }
    if (!skins || names.some(k => !this.bones.has(k))) throw new Error('Incomplete competition rig');
    this.head = this.bones.get('Head')!;
    this.hips = this.bones.get('Hips')!;
  }

  // Solve parents first, then convert absolute targets to local transforms.
  private place(key: string, origin: THREE.Vector3, across?: THREE.Vector3, along?: THREE.Vector3) {
    const bone = this.bones.get(key)!;
    const world = bone.matrixWorld;
    if (across && along) {
      this.y.copy(along).normalize();
      this.z.crossVectors(across, this.y).normalize();
      this.x.crossVectors(this.y, this.z);
      world.makeBasis(this.x, this.y, this.z).setPosition(origin);
    } else {
      // Blender translation-only IK targets retain Blender world axes.
      world.makeRotationX(-Math.PI / 2).setPosition(origin);
    }
    if (bone.parent instanceof THREE.Bone) {
      bone.matrix.copy(bone.parent.matrixWorld).invert().multiply(world);
    } else bone.matrix.copy(world);
    bone.matrixWorldNeedsUpdate = true;
  }

  fit(s: Skeleton) {
    const hips = s.lHip.clone().sub(s.rHip);
    const across = s.lShoulder.clone().sub(s.rShoulder);
    const upper = s.neck.clone().sub(s.chest);
    const face = s.headFront.clone().sub(s.head);
    this.place('Hips', s.pelvis, hips, s.waist.clone().sub(s.pelvis));
    this.place('Spine', s.waist, across, s.chest.clone().sub(s.waist));
    this.place('Neck', s.chest, across, upper);
    const left = upper.normalize().lerp(up, this.man ? .4 : 0).cross(face);
    this.place('Head', s.head, left, face.cross(left));

    const { ankle, foot } = this.man ? MAN : LADY;
    for (const side of sides) {
      for (const [a, b, c] of [['Shoulder', 'Elbow', 'Wrist'], ['Hip', 'Knee', 'Ankle']] as const) {
        const root = s[`${side}${a}`], mid = s[`${side}${b}`], end = s[`${side}${c}`];
        const first = mid.clone().sub(root), last = end.clone().sub(mid);
        const axis = new THREE.Vector3().crossVectors(first, last);
        this.place(side + a, root, axis, first);
        this.place(side + b, mid, axis, last);
        this.place('IK' + side + c, end);
      }
      const palm = s[`${side}Palm`];
      this.place(side + 'Hand', s[`${side}Wrist`], palm.normal, palm.fingers);
      const pivot = s[`${side}Ankle`];
      const v = s[`${side}Toe`].clone().sub(pivot);
      const axis = up.clone().cross(v).normalize();
      const pitch = Math.atan2(-v.y, Math.hypot(v.x, v.z)) - Math.atan2(ankle - TOE_HEIGHT, foot);
      this.place(side + 'Shoe', pivot, axis, up.clone().applyAxisAngle(axis, pitch));
    }
  }
}

export async function loadCompetitionPair() {
  // GLTFLoader preserves the film's PBR materials, vertex paint and
  // crystal emission, including the clearcoat and sheen extensions.
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [leader, follower] = await Promise.all([loader.loadAsync(leaderUrl), loader.loadAsync(followerUrl)]);
  return [new CompetitionRig(leader.scene, true), new CompetitionRig(follower.scene, false)] as const;
}
