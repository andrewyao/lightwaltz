import { expect, test } from 'vitest';
import { Box3, Mesh, Object3D, Raycaster, Vector3 } from 'three';
import { fitArm } from './hold';
import { Limb } from './limbs';
import { FIGURES } from '../data/figures';
import { buildTimeline } from '../motion/choreography';
import { generateRoutine, levelsUpTo, routineTimeline } from '../model/routine';
import { LADY, MAN, poseCouple } from '../motion/pose';
import { Bodice, fabric, Overskirt, Shoe } from './tailoring';

const timeline = routineTimeline(generateRoutine({ seed: 6, bars: 32, levels: levelsUpTo('silver') }));

test('both shoes brush the floor throughout the syllabus, including heel leads and crossings', () => {
  const shoes = { man: new Shoe(true, fabric(0)), lady: new Shoe(false, fabric(0)) };
  const bounds = new Box3();
  for (const { id } of FIGURES) {
    const tl = buildTimeline([{ figureId: id, adjust: 0 }], timeline.startMan);
    let low = Infinity, high = -Infinity;
    for (let i = 0; i <= tl.beats * 40; i++) {
      const pose = poseCouple(tl, i / 40)!;
      for (const who of ['man', 'lady'] as const) {
        for (const side of ['l', 'r'] as const) {
          const shoe = shoes[who];
          shoe.fit(pose[who][`${side}Ankle`], pose[who][`${side}Ball`], pose[who][`${side}Toe`]);
          // Measure the actual heel and curved sole, including their rotation.
          const y = bounds.setFromObject(shoe, true).min.y;
          low = Math.min(low, y);
          high = Math.max(high, y);
        }
      }
    }
    expect(low, id).toBeGreaterThan(-1e-6);
    expect(high, id).toBeLessThan(.003);
  }
});

test.each([false, true])('skirt layers match after seeking (competition %s)', competition => {
  const skirt = new Overskirt(0xa51432, competition);
  function sample(beat: number) {
    const { lady, man } = poseCouple(timeline, beat)!;
    const past = poseCouple(timeline, Math.max(0, beat - .24))!;
    skirt.fit(lady, past.lady, man);
    const layers: Float32Array[] = [];
    skirt.traverse(mesh => {
      if (mesh instanceof Mesh) layers.push(mesh.geometry.getAttribute('position').array.slice());
    });
    return layers;
  }
  const original = sample(1.35);
  expect(original).toHaveLength(competition ? 2 : 1);
  sample(0);
  sample(22.35);
  expect(sample(1.35)).toEqual(original);
});

test.each([false, true])('the waist stays fitted and the hem clears the floor through long steps (competition %s)', competition => {
  const steps = routineTimeline(generateRoutine({ seed: 1, bars: 32, levels: levelsUpTo('silver') }));
  const skirt = new Overskirt(0xa51432, competition);
  const surface = skirt.geometry.getAttribute('position');
  // The last material group is one strip of hem, two triangles per panel.
  const panels = skirt.geometry.groups.at(-1)!.count / 6;
  for (const beat of [0, .7, 1.4, 3.8, 6, 7, 10.425, 12.7]) {
    const { lady, man } = poseCouple(steps, beat)!;
    const previous = poseCouple(steps, Math.max(0, beat - .24))!;
    skirt.fit(lady, previous.lady, man);
    expect(surface.array.every(Number.isFinite)).toBe(true);
    let waist = 0, clearance = Infinity;
    for (let i = 0; i < panels; i++) {
      const next = (i + 1) % panels;
      waist += Math.hypot(surface.getX(i) - surface.getX(next), surface.getZ(i) - surface.getZ(next));
      clearance = Math.min(clearance, lady.pelvis.y + surface.getY(surface.count - panels + i));
    }
    expect(waist).toBeCloseTo(.72, 2);
    expect(clearance).toBeGreaterThan(.1);
  }
});

test('jacket panels cover the index buffer and stay finite during sway', () => {
  const jacket = new Bodice(true, fabric(0x222332), fabric(0xcd9173), fabric(0xfff8ef));
  const geometry = jacket.geometry;
  expect(geometry.groups.map(group => group.materialIndex)).toEqual([0, 1, 2, 3]);
  expect(geometry.groups.reduce((n, group) => n + group.count, 0)).toBe(geometry.index!.count);
  for (const beat of [0, 1.35, 22.35, 88.35]) {
    jacket.fit(poseCouple(timeline, beat)!.man);
    for (const name of ['position', 'normal']) {
      expect(geometry.getAttribute(name).array.every(Number.isFinite)).toBe(true);
    }
  }
});

test('the supporting palm tracks the shoulder blade with the thumb uppermost', () => {
  const dress = new Bodice(false, fabric(0xa51432), fabric(0xeaac8e));
  const arm = new Limb(true, false, fabric(0xffffff), fabric(0x222332), true);
  const hand = new Object3D();
  for (const beat of [0, .7, 1.4, 2.4, 4.4, 5.4, 22.35, 88.35]) {
    const { lady, man } = poseCouple(timeline, beat)!;
    dress.fit(lady);
    dress.updateMatrixWorld();
    dress.geometry.computeBoundingSphere();
    fitArm(arm, hand, man, 'r');
    const palm = new Vector3(0, .076, 0).applyQuaternion(hand.quaternion).add(hand.position);
    const inward = new Vector3(-1, 0, 0).applyQuaternion(hand.quaternion);
    const hit = new Raycaster(palm, inward).intersectObject(dress)[0]!;
    expect(hit.distance).toBeCloseTo(.023, 3);
    expect(hit.face!.normal.dot(inward)).toBeLessThan(-.925);
    const down = lady.waist.clone().sub(lady.chest).normalize();
    const offset = hit.point.clone().sub(lady.lShoulder);
    expect(offset.dot(down)).toBeGreaterThan(.04);
    expect(offset.dot(down)).toBeLessThan(.15);
    expect(hit.point.distanceTo(lady.lShoulder)).toBeLessThan(hit.point.distanceTo(lady.rShoulder));
    expect(new Vector3(0, 0, 1).applyQuaternion(hand.quaternion).dot(down)).toBeLessThan(-.4);
    expect(man.rPalm.fingers.dot(lady.rShoulder.clone().sub(lady.lShoulder))).toBeGreaterThan(.18);
  }
});

test.each([false, true])('rendered sleeves and hands follow the solved arms across the syllabus (competition %s)', formal => {
  const dress = new Bodice(false, fabric(0xa51432), fabric(0xeaac8e));
  const material = fabric(0xffffff);
  const his = new Limb(true, false, material, material, formal);
  const hers = new Limb(false, false, material, material, formal);
  const hand = new Object3D();
  for (const figure of FIGURES) {
    const tl = buildTimeline([{ figureId: figure.id, adjust: 0 }], { pos: { x: 0, y: 0 }, heading: 0 });
    for (let t = 0; t <= tl.beats; t += .125) {
      const { man, lady } = poseCouple(tl, t)!;
      const where = `${figure.id} at ${t}`;
      dress.fit(lady);
      const surface = dress.geometry.getAttribute('position');
      const blade = new Vector3().fromBufferAttribute(surface, 10 * 64 + 24).add(dress.position);
      expect(blade.distanceTo(man.rHand), where).toBeLessThan(1e-6);
      for (const [s, p, arm] of [[man, MAN, his], [lady, LADY, hers]] as const) {
        for (const side of ['l', 'r'] as const) {
          fitArm(arm, hand, s, side);
          // Opposite vertices of the sleeve's elbow ring give its centre.
          const row = arm === hers ? 9 : formal ? 8 : 12;
          const vertices = arm.geometry.getAttribute('position');
          const elbow = new Vector3().fromBufferAttribute(vertices, row * 24)
            .lerp(new Vector3().fromBufferAttribute(vertices, row * 24 + 12), .5).add(arm.position);
          expect(arm.position.distanceTo(s[`${side}Shoulder`]), where).toBeLessThan(1e-6);
          expect(elbow.distanceTo(arm.position), where).toBeCloseTo(p.upperArm, 6);
          expect(elbow.distanceTo(hand.position), where).toBeCloseTo(p.forearm, 6);
          const fingers = new Vector3(0, 1, 0).applyQuaternion(hand.quaternion);
          const bend = fingers.angleTo(hand.position.clone().sub(elbow));
          expect(bend, where).toBeLessThan(s === lady && side === 'l' ? .35 : .8);
        }
      }
    }
  }
});

test.each([false, true])('the resting palm follows the sleeve near the shoulder (competition %s)', formal => {
  const cloth = fabric(0x222332);
  const sleeve = new Limb(true, false, cloth, cloth, formal);
  const hand = new Object3D();
  for (const beat of [0, 1.5, 2.5, 4, 5.5, 14.25, 30, 55]) {
    const { man, lady } = poseCouple(timeline, beat)!;
    fitArm(sleeve, hand, man, 'r');
    sleeve.updateMatrixWorld();
    sleeve.geometry.computeBoundingSphere();
    const palm = lady.lWrist.clone().addScaledVector(lady.lPalm.fingers, .058);
    const hit = new Raycaster(palm, lady.lPalm.normal).intersectObject(sleeve)[0]!;
    expect(hit.distance).toBeGreaterThan(.009);
    expect(hit.distance).toBeLessThan(.024);
    expect(hit.point.distanceTo(lady.lHand)).toBeLessThan(.007);
    const arm = man.rElbow.clone().sub(man.rShoulder).normalize();
    expect(hit.point.clone().sub(man.rShoulder).dot(arm)).toBeCloseTo(.05, 3);
  }
});
