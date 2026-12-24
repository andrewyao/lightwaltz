import { describe, expect, it } from 'vitest';
import { JOINTS, poseCouple } from '../motion/pose';
import { lapRoutine } from './lap';
import { generateRoutine, levelsUpTo, routineTimeline } from './routine';
import { readRoutine, saveRoutine } from './saved';

describe('saved routines', () => {
  it('dance exactly as they did in the app', () => {
    for (const routine of [lapRoutine(), generateRoutine({ seed: 7, bars: 12, levels: levelsUpTo('open') })]) {
      const before = routineTimeline(routine), after = routineTimeline(readRoutine(saveRoutine(routine)));
      expect(after.beats).toBe(before.beats);
      for (let t = 0; t < before.beats; t += 1.3) {
        const a = poseCouple(before, t)!, b = poseCouple(after, t)!;
        for (const who of ['man', 'lady'] as const) for (const k of JOINTS) expect(b[who][k].distanceTo(a[who][k])).toBe(0);
      }
    }
  });

  it('are refused when they are something else, empty or damaged', () => {
    const saved = JSON.parse(saveRoutine(lapRoutine()));
    const read = (change: object) => () => readRoutine(JSON.stringify({ ...saved, ...change }));
    expect(read({ lightwaltz: undefined })).toThrow('not a routine');
    expect(read({ entries: [] })).toThrow('no figures');
    expect(read({ entries: [{ figureId: 'moonwalk', adjust: 0, corner: false }] })).toThrow('moonwalk');
    expect(read({ entries: [{ figureId: 'whisk', adjust: null, corner: false }] })).toThrow('damaged');
  });
});
