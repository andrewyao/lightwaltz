import { expect, it } from 'vitest';
import { buildTimeline } from '../motion/choreography';
import { EIGHTH } from '../motion/geometry';
import { dancerView, poseCouple } from '../motion/pose';
import { alignmentOf, alignmentWords } from './alignment';
import { generateRoutine, routineTimeline, wallAt } from './routine';
import { LEVELS, type FigureId, type Role } from './types';

function ends(id: FigureId, startEighths: number, role: Role): string[] {
  const tl = buildTimeline([{ figureId: id, adjust: 0 }], { pos: { x: 0, y: 0 }, heading: startEighths * EIGHTH });
  return [0, tl.beats - 1e-6].map((beat) => alignmentWords(alignmentOf(dancerView(poseCouple(tl, beat)!, role).heading, 0)));
}

it('names each partner\'s own alignment through the natural and reverse turns', () => {
  expect(ends('naturalTurn', -1, 'leader')).toEqual(['Facing diagonal to wall', 'Facing diagonal to centre']);
  expect(ends('naturalTurn', -1, 'follower')).toEqual(['Backing diagonal to wall', 'Backing diagonal to centre']);
  expect(ends('naturalTurn13', -1, 'leader')[1]).toBe('Backing line of dance');
  expect(ends('naturalTurn13', -1, 'follower')[1]).toBe('Facing line of dance');
  expect(ends('reverseTurn', 1, 'leader')).toEqual(['Facing diagonal to centre', 'Facing diagonal to wall']);
  expect(ends('reverseTurn', 1, 'follower')).toEqual(['Backing diagonal to centre', 'Backing diagonal to wall']);
});

it('uses the nearest named alignment part way through a turn', () => {
  expect(alignmentWords(alignmentOf(-0.6 * EIGHTH, 0))).toBe('Facing diagonal to wall');
  expect(alignmentWords(alignmentOf(-0.4 * EIGHTH, 0))).toBe('Facing line of dance');
  expect(alignmentWords(alignmentOf(2 * EIGHTH, 0))).toBe('Facing the centre');
  expect(alignmentWords(alignmentOf(-2 * EIGHTH, 0))).toBe('Facing the wall');
});

it('measures from the new wall as soon as a corner figure starts', () => {
  const routine = generateRoutine({ seed: 1, bars: 32, levels: LEVELS });
  const corner = routine.entries.findIndex((e) => e.corner);
  expect(corner).toBeGreaterThan(0);
  expect(wallAt(routine, corner - 1)).toBe(0);
  expect(wallAt(routine, corner)).toBe(1);

  const tl = routineTimeline(routine);
  const first = tl.events.find((e) => e.entryIndex === corner)!;
  const start = dancerView(poseCouple(tl, first.t0)!, 'leader').heading;
  expect(alignmentOf(start, 0)).not.toBe(alignmentOf(start, 1));
  // Facing up the room (+y) is the line of dance on the second wall.
  expect(alignmentWords(alignmentOf(Math.PI / 2, wallAt(routine, corner)))).toBe('Facing line of dance');
});
