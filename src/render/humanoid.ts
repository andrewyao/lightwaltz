import * as THREE from 'three';
import { joinedHands, LADY, MAN, type Skeleton } from '../motion/pose';
import { ContactShadows } from './ballroom';
import { placeBackHand, supportingArm } from './hold';
import { Limb } from './limbs';
import { handModel, headModel } from './portrait';
import { Bodice, fabric, loft, orient, oval, Overskirt, Shoe } from './tailoring';

export const PRACTICE_SHIRT = { top: 0x396083, legs: 0x191f2f, shoes: 0x100f14, skin: 0xcd9173, build: 'man' };
export const PRACTICE_DRESS = { top: 0xab355a, legs: 0xb57b65, shoes: 0xc99062, skin: 0xeaac8e, build: 'lady' };

export const DINNER_SUIT = { ...PRACTICE_SHIRT, top: 0x222332, legs: 0x1b1b27, shoes: 0x161421, competition: true };
export const BALL_GOWN = { ...PRACTICE_DRESS, top: 0xa51432, legs: 0x593019, shoes: 0xe4b982, competition: true };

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

  constructor(outfit: typeof PRACTICE_SHIRT & { competition?: boolean }) {
    super();
    const man = this.man = outfit.build === 'man';
    const formal = outfit.competition;
    const top = fabric(outfit.top, formal ? (man ? .71 : .49) : .81);
    const linen = formal && man ? fabric(0xfff8ef, .76) : undefined;
    const legs = fabric(outfit.legs, 0.73);
    const skin = fabric(outfit.skin, 0.68);
    const shoes = fabric(outfit.shoes, man ? .2 : .36);
    this.torso = new Bodice(man, top, skin, linen);
    this.portrait = headModel(man);
    this.head = this.portrait.head;
    this.shoes = [new Shoe(man, shoes), new Shoe(man, shoes)];
    this.hands = [handModel(man, true), handModel(man, false)];
    this.add(this.torso, this.head, this.hips, this.collar, ...this.hands, ...this.shoes);
    if (man) oval(this.hips, legs, 0, 0, -0.003, 0.162, 0.104, 0.105);

    const neck = new THREE.Mesh(loft([
      [0,.101,.079],[.04,.078,.066],[.072,.061,.056],[.11,.051,.05],[.145,.05,.051],[.18,.054,.056,-.006],[.21,.056,.063,-.013],
    ]), skin);
    if (!man) neck.scale.set(.81,.98,.82);
    if (linen) {
      this.collar.add(new THREE.Mesh(loft([
        [.032,.096,.092],[.055,.088,.087],[.086,.068,.068],[.087,.056,.055],
      ]), linen));
    }
    this.collar.add(neck);
    if (!man) {
      this.skirt = new Overskirt(outfit.top, formal);
      this.add(this.skirt);
    }
    for (let i = 0; i < 2; i++) {
      this.arms.push(new Limb(man, false, linen ?? skin, top, formal));
      this.legs.push(new Limb(man, true, !man && formal ? skin : legs, !man && formal ? legs : undefined, formal));
    }
    this.add(this.shadows, ...this.arms, ...this.legs);
    this.traverse(o => {
      if (o instanceof THREE.Mesh && !o.material.transparent) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  updateCouple(follower: Humanoid, pose: { man: Skeleton; lady: Skeleton }, past: { man: Skeleton; lady: Skeleton }, beat = 0) {
    // Fit the dress before sampling the leader's hand contact.
    follower.torso.fit(pose.lady);
    this.torso.fit(pose.man);
    const hand = this.hands[1]!;
    placeBackHand(hand, follower.torso);
    const { shoulder, elbow } = supportingArm(pose.man, hand.position);
    const shift = elbow.clone().sub(pose.man.rElbow).multiplyScalar(.425)
      .addScaledVector(shoulder.clone().sub(pose.man.rShoulder), .575);
    const lady = { ...pose.lady, lHand: pose.lady.lHand.clone().add(shift) };
    follower.update(lady, pose.man, past.lady, beat);
    this.update(pose.man, lady, past.man, beat, { shoulder, elbow });
  }

  private update(s: Skeleton, partner: Skeleton, previous: Skeleton, beat: number, support?: ReturnType<typeof supportingArm>): void {
    this.portrait.animate(beat);
    this.hips.position.copy(s.pelvis);
    const left = s.lHip.clone().sub(s.rHip);
    orient(this.hips, left, up);
    this.collar.position.copy(s.chest);
    const across = s.lShoulder.clone().sub(s.rShoulder);
    orient(this.collar, across, s.neck.clone().sub(s.chest));
    this.head.position.copy(s.head);
    const face = s.headFront.clone().sub(s.head);
    const vertical = s.head.clone().sub(s.neck).normalize();
    if (this.man) vertical.lerp(up, .4);
    const headLeft = vertical.clone().cross(face);
    orient(this.head, headLeft, face.clone().cross(headLeft));

    const leader = this.man ? s : partner;
    const clasp = joinedHands(leader);
    const verticalFrame = leader.chest.clone().sub(leader.pelvis).normalize();
    for (const [i, side] of (['l', 'r'] as const).entries()) {
      const grip = s[`${side}Hand`], elbow = s[`${side}Elbow`];
      const hand = this.hands[i]!;
      // Both palms use the same reference frame at the shared grip. At
      // the other contacts fingers follow the partner's back or sleeve.
      const joined = (i === 0) === this.man;
      if (joined) {
        hand.position.copy(this.man ? clasp.his : clasp.hers);
        orient(hand, clasp.front, this.man ? clasp.palm : clasp.rise);
      } else if (!this.man) {
        const fingers = partner.rShoulder.clone().sub(grip).addScaledVector(verticalFrame, .074).normalize();
        orient(hand, up.clone().negate(), fingers);
        hand.position.copy(grip).addScaledVector(fingers, -.057);
      }
      const fitted = side === 'r' ? support : undefined;
      this.arms[i]!.fit(fitted?.shoulder ?? s[`${side}Shoulder`], fitted?.elbow ?? elbow, hand.position);
      this.legs[i]!.fit(s[`${side}Hip`], s[`${side}Knee`], s[`${side}Ankle`]);
      this.shadows.fit(s[`${side}Ankle`], s[`${side}Toe`], i, this.man ? MAN.ankle : LADY.ankle);
      this.shoes[i]!.fit(s[`${side}Ankle`], s[`${side}Toe`]);
    }
    this.skirt?.fit(s, previous, partner);
  }
}
