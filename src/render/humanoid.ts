import * as THREE from 'three';
import { LADY, MAN, type Skeleton } from '../motion/pose';
import type { CompetitionRig } from './competition';
import { ContactShadows } from './ballroom';
import { fitArm } from './hold';
import { Panels } from './panels';
import { Limb } from './limbs';
import { handModel, headModel } from './portrait';
import { Bodice, fabric, loft, orient, oval, Overskirt, Shoe } from './tailoring';

export const PRACTICE_SHIRT = { top: 0x396083, legs: 0x191f2f, shoes: 0x100f14, skin: 0xcd9173, build: 'man' };
export const PRACTICE_DRESS = { top: 0xab355a, legs: 0xb57b65, shoes: 0xc99062, skin: 0xeaac8e, build: 'lady' };

export const DINNER_SUIT = { ...PRACTICE_SHIRT, top: 0x222332, legs: 0x1b1b27, shoes: 0x161421, competition: true };
export const BALL_GOWN = { ...PRACTICE_DRESS, top: 0xa51432, legs: 0x593019, shoes: 0xe4b982, competition: true };

const up = new THREE.Vector3(0, 1, 0);

/** Materials of the fitted models that stay solid when a dancer fades. */
const SHOES = new Set(['Patent leather', 'Patent and satin']);
/** What hangs right under the leader's eyes: his neck, shirt front and lapels. */
const UNDER_EYES = new Set(['Portrait paint', 'Skin', 'Piqué', 'Silk facings']);

export class Humanoid extends THREE.Group {
  private rig?: CompetitionRig;
  private panels?: Panels;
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

  wear(rig: CompetitionRig) {
    const { faded, inside } = this;
    this.fade();
    this.rig = rig;
    this.clear();
    this.head.position.setScalar(0);
    this.head.quaternion.identity();
    rig.head.add(this.head);
    this.panels = new Panels(this.man);
    this.add(rig.model, this.shadows, this.panels);
    if (this.skirt) this.add(this.skirt);
    this.fade(faded, inside);
  }

  private faded?: number;
  private inside = false;
  private readonly solid = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();

  /**
   * Makes the body translucent, all but the shoes, or solid again without an
   * opacity. Swaps in copies, as the two dancers share some materials.
   * `inside` also clears what would block the view from the dancer's own eyes.
   */
  fade(opacity?: number, inside = false) {
    for (const [mesh, material] of this.solid) {
      for (const copy of [mesh.material].flat()) if (![material].flat().includes(copy)) copy.dispose();
      mesh.material = material;
    }
    this.solid.clear();
    this.faded = opacity;
    this.inside = inside;
    this.head.visible = this.collar.visible = !inside;
    if (opacity === undefined) return;
    const copy = (material: THREE.Material) => {
      if (SHOES.has(material.name)) return material;
      const faded = material.clone();
      faded.transparent = true;
      faded.opacity *= opacity;
      faded.visible = !(inside && UNDER_EYES.has(material.name));
      return faded;
    };
    for (const part of this.children) {
      if (part === this.shadows || this.shoes.includes(part as Shoe)) continue;
      part.traverse(mesh => {
        if (!(mesh instanceof THREE.Mesh)) return;
        this.solid.set(mesh, mesh.material);
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
      });
    }
  }

  /** Draws with the body solid, then fades it again. */
  solidly(draw: () => void) {
    const faded = [...this.solid.keys()].map(mesh => [mesh, mesh.material] as const);
    for (const [mesh, material] of this.solid) mesh.material = material;
    this.head.visible = this.collar.visible = true;
    draw();
    for (const [mesh, material] of faded) mesh.material = material;
    this.head.visible = this.collar.visible = !this.inside;
  }

  updateCouple(follower: Humanoid, pose: { man: Skeleton; lady: Skeleton }, past: { man: Skeleton; lady: Skeleton }, beat = 0) {
    follower.update(pose.lady, pose.man, past.lady, beat);
    this.update(pose.man, pose.lady, past.man, beat);
  }

  private update(s: Skeleton, partner: Skeleton, previous: Skeleton, beat: number): void {
    this.portrait.animate(beat);
    this.rig?.fit(s);
    this.skirt?.fit(s, previous, partner, this.rig?.hips.matrixWorld);
    for (const [i, side] of (['l', 'r'] as const).entries()) {
      this.shadows.fit(s[`${side}Ankle`], s[`${side}Toe`], i, this.man ? MAN.ankle : LADY.ankle);
    }
    if (this.rig) {
      this.panels?.fit(s, previous, partner);
      return;
    }
    this.torso.fit(s);
    this.hips.position.copy(s.pelvis);
    const left = s.lHip.clone().sub(s.rHip);
    orient(this.hips, left, up);
    this.collar.position.copy(s.chest);
    const across = s.lClavicle.clone().sub(s.rClavicle);
    orient(this.collar, across, s.neck.clone().sub(s.chest));
    this.head.position.copy(s.head);
    const face = s.headFront.clone().sub(s.head);
    const vertical = s.head.clone().sub(s.neck).normalize();
    if (this.man) vertical.lerp(up, .4);
    const headLeft = vertical.clone().cross(face);
    orient(this.head, headLeft, face.clone().cross(headLeft));

    for (const [i, side] of (['l', 'r'] as const).entries()) {
      fitArm(this.arms[i]!, this.hands[i]!, s, side);
      this.legs[i]!.fit(s[`${side}Hip`], s[`${side}Knee`], s[`${side}Ankle`]);
      this.shoes[i]!.fit(s[`${side}Ankle`], s[`${side}Ball`], s[`${side}Toe`]);
    }
  }
}
