import * as THREE from 'three';
import { LADY, MAN, type Skeleton } from '../motion/pose';
import { ContactShadows } from './ballroom';
import { Limb } from './limbs';
import { handModel, headModel } from './portrait';
import { Bodice, fabric, loft, orient, oval, Overskirt, Shoe } from './tailoring';

export const PRACTICE_SHIRT = { top: 0x396083, legs: 0x191f2f, shoes: 0x100f14, skin: 0xcd9173, build: 'man' };
export const PRACTICE_DRESS = { top: 0xab355a, legs: 0xb57b65, shoes: 0xc99062, skin: 0xeaac8e, build: 'lady' };

const up = new THREE.Vector3(0, 1, 0);

export class Humanoid extends THREE.Group {
  private readonly portrait: ReturnType<typeof headModel>;
  private readonly head: THREE.Group;
  private readonly hips = new THREE.Group();
  private readonly torso: Bodice;
  private readonly collar = new THREE.Group();
  private readonly hands: THREE.Mesh[];
  private readonly arms: Limb[] = [];
  private readonly legs: Limb[] = [];
  private readonly shoes: Shoe[];
  private readonly skirt?: Overskirt;
  private readonly man: boolean;
  private readonly shadows = new ContactShadows();

  constructor(outfit: typeof PRACTICE_SHIRT) {
    super();
    const man = this.man = outfit.build === 'man';
    const top = fabric(outfit.top, 0.81);
    const legs = fabric(outfit.legs, 0.73);
    const skin = fabric(outfit.skin, 0.68);
    const shoes = fabric(outfit.shoes, man ? 0.24 : 0.4);
    this.torso = new Bodice(man, top, skin);
    this.portrait = headModel(man);
    this.head = this.portrait.head;
    this.shoes = [new Shoe(man, shoes), new Shoe(man, shoes)];
    this.hands = [handModel(man, true), handModel(man, false)];
    this.add(this.torso, this.head, this.hips, this.collar, ...this.hands, ...this.shoes);
    if (man) oval(this.hips, legs, 0, 0, -0.003, 0.162, 0.104, 0.105);

    const neck = new THREE.Mesh(loft([
      [0,.101,.079],[.04,.078,.066],[.072,.061,.056],[.11,.051,.05],[.145,.05,.051],[.18,.054,.056,-.006],[.21,.056,.063,-.013],
    ]), skin);
    if (!man) neck.scale.set(.83,.96,.84);
    this.collar.add(neck);
    if (!man) {
      this.skirt = new Overskirt(outfit.top);
      this.add(this.skirt);
    }
    for (let i = 0; i < 2; i++) {
      this.arms.push(new Limb(man, false, skin, top));
      this.legs.push(new Limb(man, true, legs));
    }
    this.add(this.shadows, ...this.arms, ...this.legs);
    this.traverse(o => {
      if (o instanceof THREE.Mesh && !(o.material as THREE.Material).transparent) o.castShadow = true;
    });
  }

  update(s: Skeleton, partner: Skeleton, previous: Skeleton, beat = 0): void {
    this.portrait.animate(beat);
    this.torso.fit(s);
    this.hips.position.copy(s.pelvis);
    const left = s.lHip.clone().sub(s.rHip);
    orient(this.hips, left, up);
    this.collar.position.copy(s.chest);
    const across = s.lShoulder.clone().sub(s.rShoulder);
    orient(this.collar, across, s.neck.clone().sub(s.chest));
    this.head.position.copy(s.head);
    const face = s.headFront.clone().sub(s.head);
    const vertical = s.head.clone().sub(s.neck).normalize().lerp(up, this.man ? .4 : .18);
    const headLeft = vertical.clone().cross(face);
    orient(this.head, headLeft, face.clone().cross(headLeft));

    const leader = this.man ? s : partner;
    const verticalFrame = leader.chest.clone().sub(leader.pelvis).normalize();
    const forward = leader.lShoulder.clone().sub(leader.rShoulder).cross(verticalFrame).normalize();
    for (const [i, side] of (['l', 'r'] as const).entries()) {
      const grip = s[`${side}Hand`], elbow = s[`${side}Elbow`];
      const hand = this.hands[i]!;
      // Both palms use the same reference frame at the shared grip. At
      // the other contacts fingers follow the partner's back or sleeve.
      const joined = (i === 0) === this.man;
      if (joined) {
        // Anchor both hands to his wrist so the clasp stays closed as
        // the angle of his forearm changes.
        hand.position.copy(leader.lHand).add(leader.lElbow.clone().sub(leader.lHand).setLength(.081));
        if (this.man) {
          orient(hand, forward, verticalFrame.clone().addScaledVector(forward, .345));
        } else {
          // Her fingers lie across his palm. Her thumb points up between
          // his thumb and index finger, with her wrist at the inside edge.
          const across = leader.lShoulder.clone().sub(leader.rShoulder).normalize();
          hand.position.addScaledVector(across, -.063).addScaledVector(forward, .076).addScaledVector(verticalFrame, .068);
          orient(hand, forward, across);
        }
      } else if (this.man) {
        hand.position.copy(grip).addScaledVector(grip.clone().sub(elbow).normalize(), -.066);
        const fingers = partner.rShoulder.clone().sub(partner.lShoulder).addScaledVector(forward, .062);
        orient(hand, fingers.clone().cross(up), fingers);
      } else {
        const fingers = partner.rShoulder.clone().sub(grip).addScaledVector(verticalFrame, .074).normalize();
        orient(hand, up.clone().negate(), fingers);
        hand.position.copy(grip).addScaledVector(fingers, -.057);
      }
      this.arms[i]!.fit(s[`${side}Shoulder`], elbow, hand.position);
      this.legs[i]!.fit(s[`${side}Hip`], s[`${side}Knee`], s[`${side}Ankle`]);
      this.shadows.fit(s[`${side}Ankle`], s[`${side}Toe`], i, this.man ? MAN.ankle : LADY.ankle);
      this.shoes[i]!.fit(s[`${side}Ankle`], s[`${side}Toe`]);
    }
    this.skirt?.fit(s, previous, partner);
  }
}
