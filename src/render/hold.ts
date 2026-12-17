import * as THREE from 'three';
import type { Skeleton } from '../motion/pose';
import { orient, type Bodice } from './tailoring';

/** Lay the right palm below her left shoulder blade on the fitted dress. */
export function placeBackHand(hand: THREE.Object3D, dress: Bodice) {
  const vertices = dress.geometry.getAttribute('position');
  // Row seven sits just below the neckline. Follow the arc toward the centre
  // back (column 32) so the thumb stays up even in a deep sway.
  const index = 7 * 64 + 25;
  const point = (i: number) => new THREE.Vector3().fromBufferAttribute(vertices, i)
    .lerp(new THREE.Vector3().fromBufferAttribute(vertices, i + 64), .94);
  const normals = dress.geometry.getAttribute('normal');
  const normal = new THREE.Vector3().fromBufferAttribute(normals, index)
    .lerp(new THREE.Vector3().fromBufferAttribute(normals, index + 64), .94).normalize();
  const fingers = point(index + 2).sub(point(index - 2)).normalize();
  orient(hand, normal, fingers);
  // The inside surface of the mirrored hand is 23 mm from its axis.
  hand.position.copy(dress.position).add(point(index))
    .addScaledVector(normal, .023).addScaledVector(fingers, -.076);
}

// The palm follows the dress rather than the nominal hand joint. Open
// the sleeve at the cuff as well, keeping the elbow on its outward arc.
export function supportingArm(leader: Skeleton, wrist: THREE.Vector3) {
  const across = leader.lShoulder.clone().sub(leader.rShoulder).normalize();
  const forward = across.clone().cross(leader.chest.clone().sub(leader.pelvis)).normalize();
  const shoulder = leader.rShoulder.clone().addScaledVector(across, -.016).addScaledVector(forward, -.035);
  const chord = wrist.clone().sub(shoulder);
  const centre = shoulder.clone().addScaledVector(chord, .5);
  // The cuff and shoulder define a circle of possible elbow positions
  // at 98 degrees. Pick the outward point at the frame's elbow height.
  const radius = .5 * chord.length() / Math.tan(49 * Math.PI / 180);
  const axis = chord.normalize();
  const up = leader.chest.clone().sub(leader.pelvis).normalize();
  const vertical = up.clone().addScaledVector(axis, -axis.dot(up)).normalize();
  const outward = axis.clone().cross(vertical);
  if (outward.dot(across) > 0) outward.negate();
  const height = leader.rElbow.clone().sub(centre).dot(up);
  const lift = THREE.MathUtils.clamp(height / Math.max(.001, vertical.dot(up)), -radius, radius);
  const elbow = centre.addScaledVector(vertical, lift)
    .addScaledVector(outward, Math.sqrt(Math.max(0, radius ** 2 - lift ** 2)));
  return { shoulder, elbow };
}
