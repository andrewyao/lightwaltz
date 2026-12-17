import { expect, test } from 'vitest';
import { Mesh, Object3D, Raycaster, Vector3 } from 'three';
import { placeBackHand, supportingArm } from './hold';
import { generateRoutine, levelsUpTo, routineTimeline } from '../model/routine';
import { poseCouple } from '../motion/pose';
import { Bodice, fabric, Overskirt } from './tailoring';

const timeline = routineTimeline(generateRoutine({ seed: 6, bars: 32, levels: levelsUpTo('silver') }));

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

test('the open right arm places the palm against the fitted dress below the shoulder blade', () => {
  const dress = new Bodice(false, fabric(0xa51432), fabric(0xeaac8e));
  const hand = new Object3D();
  for (const beat of [0, .7, 1.4, 2.4, 4.4, 5.4, 22.35, 88.35]) {
    const { lady, man } = poseCouple(timeline, beat)!;
    dress.fit(lady);
    dress.updateMatrixWorld();
    dress.geometry.computeBoundingSphere();
    placeBackHand(hand, dress);
    const palm = new Vector3(0, .076, 0).applyQuaternion(hand.quaternion).add(hand.position);
    const inward = new Vector3(-1, 0, 0).applyQuaternion(hand.quaternion);
    const hit = new Raycaster(palm, inward).intersectObject(dress)[0]!;
    expect(hit.distance).toBeCloseTo(.023, 3);
    expect(hit.face!.normal.dot(inward)).toBeLessThan(-.95);
    const down = lady.waist.clone().sub(lady.chest).normalize();
    const offset = hit.point.clone().sub(lady.lShoulder);
    expect(offset.dot(down)).toBeGreaterThan(.05);
    expect(offset.dot(down)).toBeLessThan(.19);
    expect(hit.point.distanceTo(lady.lShoulder)).toBeLessThan(hit.point.distanceTo(lady.rShoulder));
    const { shoulder, elbow } = supportingArm(man, hand.position);
    const up = man.chest.clone().sub(man.pelvis).normalize();
    expect(elbow.clone().sub(man.rShoulder).dot(up)).toBeCloseTo(man.lElbow.clone().sub(man.lShoulder).dot(up), 5);
    expect(shoulder.sub(elbow).angleTo(hand.position.clone().sub(elbow))).toBeGreaterThan(Math.PI / 2);
  }
});
