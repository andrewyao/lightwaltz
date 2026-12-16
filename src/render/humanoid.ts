import * as THREE from 'three';
import type { Joint, Skeleton } from '../motion/pose';
import { Capsule, type Bulge } from './limbs';
import { Bodice, fabric, loft, orient, oval, Overskirt, Shoe } from './tailoring';

export const TAILSUIT = { top: 0x293450, legs: 0x24314a, shoes: 0x10131f, skin: 0xdba180, hair: 0x392322, build: 'man' };
export const PRACTICE_DRESS = { top: 0xd72e54, legs: 0x723055, shoes: 0xffdfb1, skin: 0xf1b396, hair: 0x652f1b, build: 'lady' };

const up = new THREE.Vector3(0, 1, 0);
// The hand joint is the grip; the forearm stops this far short of it at the wrist.
const PALM = 0.04;

// Built at the wrist, fingers along +Y, palm facing ±X and thumb towards +Z.
function handModel(man: boolean, skin: THREE.Material, cuff: THREE.Material) {
  const hand = new THREE.Group();
  oval(hand, skin, 0, 0.035, 0, 0.017, 0.042, 0.035);
  oval(hand, skin, 0, 0.083, -0.004, 0.014, 0.036, 0.032);
  oval(hand, skin, 0, 0.032, 0.03, 0.012, 0.028, 0.012).rotation.x = 0.55;
  if (man) oval(hand, cuff, 0, -0.008, 0, 0.037, 0.02, 0.037);
  else oval(hand, cuff, 0, 0.002, 0, 0.026, 0.008, 0.026);
  hand.scale.setScalar(man ? 1 : 0.86);
  return hand;
}

function headModel(man: boolean, skin: THREE.Material, hair: THREE.Material) {
  const head = new THREE.Group();
  const brow = fabric(0x351c21);
  const face = new THREE.Mesh(loft([
    [-0.112, 0.003, 0.003, 0.042], [-0.105, 0.035, 0.04, 0.04], [-0.085, 0.056, 0.06, 0.03],
    [-0.054, 0.074, 0.08, 0.016], [-0.022, 0.086, 0.093, 0.006],
    [0.014, 0.089, 0.096], [0.058, 0.086, 0.089], [0.1, 0.052, 0.061],
  ]), skin);
  face.castShadow = true;
  head.add(face);
  oval(head, skin, 0, -0.026, 0.096, 0.012, 0.02, 0.012).rotation.x = -0.32;
  oval(head, fabric(man ? 0x984f45 : 0xb53648), 0, -0.062, 0.095, 0.02, 0.0045, 0.004);
  for (const side of [-1, 1]) {
    oval(head, skin, side * 0.086, -0.015, -0.002, 0.012, 0.022, 0.013);
    oval(head, brow, side * 0.033, -0.004, 0.088, 0.006, 0.008, 0.006);
    oval(head, hair, side * 0.036, 0.015, 0.087, 0.018, 0.003, 0.005).rotation.z = -side * 0.12;
    if (!man) oval(head, fabric(0xffdf99), side * 0.09, -0.039, 0.003, 0.007, 0.012, 0.007);
  }
  oval(head, hair, 0, 0.024, -0.026, 0.098, 0.11, 0.094).rotation.x = 0.29;
  oval(head, hair, 0, 0.082, 0.009, 0.095, 0.061, 0.091).rotation.z = -0.14;
  if (!man) {
    oval(head, hair, 0, 0.065, -0.106, 0.069, 0.067, 0.069);
    oval(head, fabric(0xeeb461), 0, 0.061, -0.093, 0.071, 0.07, 0.019);
    head.scale.setScalar(0.93);
  }
  return head;
}

export class Humanoid extends THREE.Group {
  private readonly parts: { mesh: Capsule; a: Joint; b: Joint; trim: number }[] = [];
  private readonly head: THREE.Group;
  private readonly hips = new THREE.Group();
  private readonly torso: Bodice;
  private readonly collar = new THREE.Group();
  private readonly hands: [THREE.Group, THREE.Group];
  private readonly shoes: [Shoe, Shoe];
  private readonly skirt?: Overskirt;

  constructor(outfit: typeof TAILSUIT) {
    super();
    const top = fabric(outfit.top, 0.5);
    const legs = fabric(outfit.legs);
    const skin = fabric(outfit.skin, 0.78);
    const shoes = fabric(outfit.shoes, 0.32);
    const ivory = fabric(0xfff6e5);
    const gold = fabric(0xf6b65b, 0.32);
    const man = outfit.build === 'man';
    const part = (a: Joint, b: Joint, ra: number, rb: number, mat: THREE.Material, bulge?: Bulge, trim = 0) => {
      const mesh = new Capsule(ra, rb, mat, bulge);
      this.parts.push({ mesh, a, b, trim });
      this.add(mesh);
    };
    this.torso = new Bodice(man, top);
    this.head = headModel(man, skin, fabric(outfit.hair, 0.68));
    this.shoes = [new Shoe(man, shoes), new Shoe(man, shoes)];
    this.hands = [handModel(man, skin, man ? ivory : gold), handModel(man, skin, man ? ivory : gold)];
    this.add(this.torso, this.head, this.hips, this.collar, ...this.hands, ...this.shoes);
    oval(this.hips, legs, 0, 0.015, -0.009, 0.169, 0.115, 0.112);
    part('chest', 'neck', man ? 0.061 : 0.048, man ? 0.05 : 0.041, skin);
    part('neck', 'head', 0.042, 0.048, skin);
    if (man) {
      oval(this.collar, ivory, 0, 0.055, 0, 0.085, 0.032, 0.079);
      oval(this.collar, ivory, 0, -0.025, 0.111, 0.061, 0.113, 0.018).rotation.x = -0.35;
      for (const side of [-1, 1]) {
        oval(this.collar, top, 0.075 * side, -0.042, 0.111, 0.033, 0.137, 0.017).rotation.set(-0.28, 0, -side * 0.34);
        oval(this.collar, shoes, 0.025 * side, 0.037, 0.116, 0.029, 0.022, 0.016);
      }
    } else {
      oval(this.collar, gold, 0, 0.064, 0, 0.057, 0.009, 0.054);
      this.skirt = new Overskirt(0xff4973);
      this.add(this.skirt);
    }
    for (const side of ['l', 'r'] as const) {
      part(`${side}Shoulder`, `${side}Elbow`, man ? 0.061 : 0.044, man ? 0.042 : 0.03, man ? top : skin, { size: man ? 0.006 : 0.005, at: 0.3 });
      part(`${side}Elbow`, `${side}Hand`, man ? 0.044 : 0.031, man ? 0.033 : 0.02, man ? top : skin, { size: 0.006, at: 0.25 }, PALM);
      part(`${side}Hip`, `${side}Knee`, 0.081, man ? 0.058 : 0.046, legs, { size: man ? 0.008 : 0.007, at: 0.3 });
      part(`${side}Knee`, `${side}Ankle`, man ? 0.058 : 0.047, man ? 0.045 : 0.03, legs, { size: man ? 0.007 : 0.011, at: 0.3 });
    }
  }

  update(s: Skeleton): void {
    for (const p of this.parts) {
      const b = p.trim ? s[p.b].clone().sub(s[p.a]).setLength(-p.trim).add(s[p.b]) : s[p.b];
      p.mesh.set(s[p.a], b);
    }
    this.torso.fit(s);
    this.hips.position.copy(s.pelvis);
    orient(this.hips, s.lHip.clone().sub(s.rHip), up);
    this.collar.position.copy(s.chest);
    orient(this.collar, s.lShoulder.clone().sub(s.rShoulder), s.chest.clone().sub(s.pelvis));
    this.head.position.copy(s.head);
    const face = s.headFront.clone().sub(s.head);
    const vertical = s.head.clone().sub(s.neck).normalize().lerp(up, 0.4);
    orient(this.head, vertical.clone().cross(face), vertical);
    this.placeHand(this.hands[0], s.lShoulder, s.lElbow, s.lHand);
    this.placeHand(this.hands[1], s.rShoulder, s.rElbow, s.rHand);
    this.shoes[0].fit(s.lAnkle, s.lToe);
    this.shoes[1].fit(s.rAnkle, s.rToe);
    this.skirt?.fit(s);
  }

  // Turn the palm to face across the elbow's bend, so the thumb sits on the
  // upper arm's side of the forearm, as it does when the elbow flexes.
  private placeHand(hand: THREE.Group, shoulder: THREE.Vector3, elbow: THREE.Vector3, grip: THREE.Vector3) {
    const forearm = grip.clone().sub(elbow).normalize();
    const across = elbow.clone().sub(shoulder).cross(forearm);
    if (across.lengthSq() < 1e-6) across.crossVectors(up, forearm);
    hand.position.copy(grip).addScaledVector(forearm, -PALM);
    orient(hand, across, forearm);
  }
}
