import { Vector3 } from 'three';
import type { Proportions } from './pose';
import { bodice, CLAVICLE_ROOT, section, torsoFrame, type Torso } from './torso';
import { clamp, smoothstep } from './geometry';

const UP = new Vector3(0, 1, 0);

/** How level the joined hands are drawn in: 0 straight along her arm, 1 without dropping at all. */
const LEVEL = .4;

/** How far the shoulder hangs below level, and how much of that a raised arm takes up, in radians. */
const DROP = .07, LIFT = .052;
/** Share of the arm's forward turn taken by the clavicle, and the furthest it swings. */
const SWING = .2, SWING_LIMIT = .21;

export interface Palm {
  normal: Vector3;
  fingers: Vector3;
}

// Intersect the two spheres of possible elbow positions. On that circle
// choose the outward arc at the requested height in the moving frame.
function arm(shoulder: Vector3, wrist: Vector3, p: Proportions, up: Vector3, lift: number, pole: Vector3) {
  const axis = wrist.clone().sub(shoulder);
  const d = axis.length();
  axis.normalize();
  const along = (d * d + p.upperArm ** 2 - p.forearm ** 2) / (2 * d);
  const radius = Math.sqrt(Math.max(0, p.upperArm ** 2 - along ** 2));
  const vertical = up.clone().addScaledVector(axis, -axis.dot(up)).normalize();
  const outward = axis.clone().cross(vertical);
  if (outward.dot(pole) < 0) outward.negate();
  const height = clamp((lift - along * axis.dot(up)) / vertical.dot(up), -radius, radius);
  return shoulder.clone().addScaledVector(axis, along).addScaledVector(vertical, height)
    .addScaledVector(outward, Math.sqrt(Math.max(0, radius ** 2 - height ** 2)));
}

// Swing the clavicle toward the hand, keeping the shoulder down and broad.
function shoulder(s: Torso, side: 'l' | 'r', p: Proportions, hand: Vector3) {
  const root = s[`${side}Clavicle`];
  const left = s.lClavicle.clone().sub(s.rClavicle).normalize();
  const up = s.neck.clone().sub(s.chest).projectOnPlane(left).normalize();
  const front = left.clone().cross(up);
  const out = side === 'l' ? left : left.negate();
  const length = p.shoulderHalf - CLAVICLE_ROOT;
  const reach = hand.clone().sub(root).addScaledVector(out, -length);
  const x = reach.dot(out), y = reach.dot(up), z = reach.dot(front);
  const swing = SWING_LIMIT * Math.tanh(SWING * Math.atan2(z, x) / SWING_LIMIT);
  const pitch = LIFT * smoothstep(Math.atan2(y, Math.hypot(x, z))) - DROP;
  return root.clone()
    .addScaledVector(out, length * Math.cos(pitch) * Math.cos(swing))
    .addScaledVector(front, length * Math.cos(pitch) * Math.sin(swing))
    .addScaledVector(up, length * Math.sin(pitch));
}

function shoulderBlade(lady: Torso, height: number) {
  const frame = torsoFrame(lady, height);
  // Stay on the same material point just above the back neckline.
  const point = (row: number, column: number) => {
    const a = column * Math.PI / 32;
    const ring = section(bodice, row, a, true);
    frame.at(ring.height * height / .39);
    return frame.point(new Vector3(), Math.sin(a) * ring.width, ring.offset + Math.cos(a) * ring.depth).add(lady.pelvis);
  };
  const contact = point(10, 24);
  const fingers = point(10, 26).sub(point(10, 22)).normalize();
  const normal = point(9, 24).sub(point(11, 24)).cross(fingers).normalize();
  // Aim across the scapula. The thumb follows the upward tangent,
  // leaving the cuff below her upper arm.
  fingers.applyAxisAngle(normal, .58);
  const wrist = contact.clone().addScaledVector(normal, .023).addScaledVector(fingers, -.076);
  return { contact, wrist, palm: { normal, fingers } };
}

/** How far the joined hands rise as he sways to his right, and drop as he sways to his left, in metres. */
const STRETCH = { up: .26, down: .12 };

export function hold(m: Torso, l: Torso, man: Proportions, lady: Proportions, sway = 0) {
  const up = m.chest.clone().sub(m.pelvis).normalize();
  const left = m.lClavicle.clone().sub(m.rClavicle).normalize();
  const front = left.clone().cross(up).normalize();
  const local = (x: number, y: number, z: number) =>
    left.clone().multiplyScalar(x).addScaledVector(up, y).addScaledVector(front, z);

  const back = shoulderBlade(l, lady.torso);
  const rShoulder = shoulder(m, 'r', man, back.wrist);
  // Soften the elbow line slightly under a deep stretch.
  const drop = .035 + .32 * Math.max(0, rShoulder.clone().sub(back.wrist).dot(up) - .15);
  const support = arm(rShoulder, back.wrist, man, up, -drop, left.clone().negate());

  const sleeve = support.clone().sub(rShoulder).normalize();
  const top = up.clone().addScaledVector(sleeve, -sleeve.dot(up)).normalize();
  // A compressed sleeve measures about 6 cm at the deltoid in both outfits.
  const rest = rShoulder.clone().addScaledVector(sleeve, .05).addScaledVector(top, .062);
  const fingers = sleeve.clone().negate().applyAxisAngle(top, .03);
  const wrist = rest.clone().addScaledVector(top, .017).addScaledVector(fingers, -.058);
  const herLeft = shoulder(l, 'l', lady, wrist);
  const lift = support.clone().sub(herLeft).dot(up) + .1;
  const elbow = arm(herLeft, wrist, lady, up, lift, left.clone().negate());

  const clasp = m.chest.clone().add(local(.46, .244 - sway * (sway < 0 ? STRETCH.up : STRETCH.down), .33));
  // Keep the closed grip as a unit. The palms incline toward one
  // another and the fingers curl around opposite edges of the clasp.
  const normal = local(-.94, 0, .25).normalize();
  const palm = local(0, 1, 1.17).projectOnPlane(normal).normalize();
  // Let the grip roll together as his left shoulder rises, easing her wrist.
  const tilt = -.04 - Math.max(0, left.y);
  palm.applyAxisAngle(front, tilt);
  normal.applyAxisAngle(front, tilt);
  const rise = palm.clone().applyAxisAngle(normal, .81);
  const his = palm.clone().addScaledVector(normal, .08).normalize();
  const hers = rise.clone().addScaledVector(normal, -.48).normalize();
  const hisWrist = clasp.clone().addScaledVector(palm, -.058).addScaledVector(normal, -.036);
  const herWrist = clasp.clone().addScaledVector(rise, -.052).addScaledVector(normal, .036);
  const herRight = shoulder(l, 'r', lady, herWrist);
  // Yield the whole grip before her elbow locks at maximum extension. Draw it
  // in mostly across the frame, so it stays near eye level.
  const reach = herWrist.clone().sub(herRight);
  const pull = reach.clone().addScaledVector(up, -LEVEL * reach.dot(up)).normalize();
  const limit = lady.upperArm + lady.forearm - .045;
  const along = reach.dot(pull);
  const give = reach.length() > limit ? along - Math.sqrt(Math.max(0, along ** 2 - reach.lengthSq() + limit ** 2)) : 0;
  const correction = pull.multiplyScalar(-give);
  clasp.add(correction);
  hisWrist.add(correction);
  herWrist.add(correction);
  const lShoulder = shoulder(m, 'l', man, hisWrist);
  const hisElbow = arm(lShoulder, hisWrist, man, up, .018 - drop, left);
  const raised = Math.max(hisElbow.y + .05, Math.min(herRight.y + .095, herWrist.y - .09));
  const herElbow = arm(herRight, herWrist, lady, UP, raised - herRight.y, front);

  return {
    man: {
      lShoulder, rShoulder,
      lElbow: hisElbow, lWrist: hisWrist, lHand: clasp, lPalm: { normal, fingers: his },
      rElbow: support, rWrist: back.wrist, rHand: back.contact, rPalm: back.palm,
    },
    lady: {
      lShoulder: herLeft, rShoulder: herRight,
      lElbow: elbow, lWrist: wrist, lHand: rest, lPalm: { normal: top.negate(), fingers },
      rElbow: herElbow, rWrist: herWrist, rHand: clasp.clone(), rPalm: { normal, fingers: hers },
    },
  };
}
