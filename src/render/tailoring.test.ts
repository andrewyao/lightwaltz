import { expect, test } from 'vitest';
import { Mesh } from 'three';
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
