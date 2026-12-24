import { expect, it } from 'vitest';
import { getFigure } from '../data/figures';
import { lerp2, wrapAngle } from '../motion/geometry';
import { poseStep as poseCouple } from '../motion/pose';
import { transferBeat } from '../motion/swing';
import { LAP, lapRoutine } from './lap';
import { candidates, cornersBy, DEFAULT_ROOM, routineState, routineTimeline, travelDirections, wallDistance, wallName } from './routine';
import { normEighths } from './types';

const lap = lapRoutine();
const timeline = routineTimeline(lap);
const before = (i: number) => routineState({ ...lap, entries: lap.entries.slice(0, i) });

it('dances a preparation and walls of 8, 5, 10 and 5 bars', () => {
  const bars = LAP.map((wall) => wall.flatMap((f) => getFigure(f.id).steps).reduce((sum, s) => sum + s.beats, 0) / 3);
  expect(bars).toEqual([1 + 8, 5, 10, 5]);
});

it('joins every figure on a legal edge and a charted start alignment', () => {
  lap.entries.forEach((e, i) => {
    const { last, alignment } = before(i);
    const figure = getFigure(e.figureId);
    if (last) expect(last.follows, `entry ${i}`).toContain(figure.id);
    expect(Math.abs(e.adjust), figure.id).toBeLessThanOrEqual(1.01);
    const starts = figure.start.alignments.map(normEighths);
    const start = normEighths(Math.round(alignment + e.adjust));
    expect(starts.includes(start) || (e.corner && starts.includes(normEighths(start - 2))), figure.id).toBe(true);
  });
});

it('steps on alternate feet, except after the hesitations', () => {
  timeline.events.slice(1).forEach((e, i) => {
    const prev = timeline.events[i]!;
    if (prev.step.weight) expect(e.man.foot, `${prev.figureId} -> ${e.figureId}`).not.toBe(prev.man.foot);
  });
});

it('keeps both dancers on the floor', () => {
  for (const e of timeline.events) {
    for (const p of [e.man.bodyTo.pos, e.lady.bodyTo.pos]) {
      expect(Math.abs(p.x)).toBeLessThan(DEFAULT_ROOM.width / 2);
      expect(Math.abs(p.y)).toBeLessThan(DEFAULT_ROOM.depth / 2);
    }
  }
});

it('follows each wall closely', () => {
  const gaps = timeline.events.map((e) => {
    const wall = cornersBy(lap.entries, e.entryIndex);
    const centre = lerp2(e.man.bodyTo.pos, e.lady.bodyTo.pos, 0.5);
    const gap = wallDistance(centre, wall, DEFAULT_ROOM);
    // A corner figure leaves one wall for the next.
    return lap.entries[e.entryIndex]!.corner ? Math.min(gap, wallDistance(centre, wall - 1, DEFAULT_ROOM)) : gap;
  });
  expect(Math.max(...gaps)).toBeLessThan(3.5);
  expect(gaps.reduce((a, b) => a + b) / gaps.length).toBeLessThan(2.3);
});

it('travels further along the first and third walls than the second and fourth', () => {
  const along = [0, 1, 2, 3].map((wall) => {
    const on = timeline.events.filter((e) => cornersBy(lap.entries, e.entryIndex) === wall);
    const from = on[0]!.man.bodyFrom.pos, to = on.at(-1)!.man.bodyTo.pos;
    return (to.x - from.x) * Math.cos((wall * Math.PI) / 2) + (to.y - from.y) * Math.sin((wall * Math.PI) / 2);
  });
  expect(Math.min(along[0]!, along[2]!)).toBeGreaterThan(1.5 * Math.max(along[1]!, along[3]!));
});

it('starts in a corner facing diagonal wall', () => {
  const { pos, heading } = lap.start;
  expect(wallDistance(pos, 0, DEFAULT_ROOM)).toBeLessThan(3);
  expect(wallDistance(pos, 3, DEFAULT_ROOM)).toBeLessThan(2);
  expect(heading).toBeCloseTo(-Math.PI / 4);
});

it('keeps each standing shoe in place', () => {
  timeline.events.slice(0, -1).forEach((e, i) => {
    const from = transferBeat(e) + 1e-3, to = transferBeat(timeline.events[i + 1]!) - 1e-3;
    for (const who of ['man', 'lady'] as const) {
      if (e[who].hold || !e[who].weight) continue;
      const toe = (t: number) => poseCouple(timeline, t)![who][e[who].foot === 'L' ? 'lToe' : 'rToe'].clone().setY(0);
      const landed = toe(from);
      for (let k = 1; k <= 8; k++) expect(toe(from + ((to - from) * k) / 8).distanceTo(landed), `${who} ${e.figureId} ${e.stepIndex + 1}`).toBeLessThan(.05);
    }
  });
});

it('offers figures to add after the lap', () => {
  expect(candidates(lap, ['newcomer'])).not.toEqual([]);
});

it('names each wall, starting again after a lap', () => {
  expect([0, 1, 2, 3, 4].map(wallName)).toEqual([
    'First wall · long', 'Second wall · short', 'Third wall · long', 'Fourth wall · short', 'First wall · long']);
});

it('never doubles back', () => {
  const dirs = lap.entries.flatMap((e, i) => {
    // The preparation goes out and back on purpose.
    if (e.figureId === 'preparationStep') return [];
    const { body, last } = before(i);
    return travelDirections(getFigure(e.figureId), body, e.adjust, last?.end.position, e.veer);
  });
  dirs.slice(1).forEach((d, i) => expect((Math.abs(wrapAngle(d - dirs[i]!)) * 180) / Math.PI, `step ${i}`).toBeLessThan(115));
});
