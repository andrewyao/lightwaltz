import type { Object3D } from 'three';
import type { Skeleton } from '../motion/pose';
import type { Limb } from './limbs';
import { orient } from './tailoring';

export function fitArm(arm: Limb, hand: Object3D, pose: Skeleton, side: 'l' | 'r') {
  const wrist = pose[`${side}Wrist`];
  const { normal, fingers } = pose[`${side}Palm`];
  hand.position.copy(wrist);
  orient(hand, normal, fingers);
  arm.fit(pose[`${side}Shoulder`], pose[`${side}Elbow`], wrist);
}
