import { expect, it } from 'vitest';
import { candidates, DEFAULT_ROOM, routineTimeline } from '../model/routine';
import type { Figure, Role } from '../model/types';
import { FIGURES, getFigure } from './figures';
import { cueAt, lessonRoutine, LESSONS, plainStep } from './lessons';

const ROLES: Role[] = ['leader', 'follower'];
const step = (id: Figure['id'], i: number) => getFigure(id).steps[i]!;

it('every lesson builds from Newcomer figures at their normal alignment, inside the room margin', () => {
  for (const lesson of LESSONS) {
    lesson.sequences.forEach((ids, part) => {
      const routine = lessonRoutine(lesson, part);
      expect(routine.entries.map((e) => e.figureId)).toEqual(ids);
      routine.entries.forEach((entry, i) => {
        expect(getFigure(entry.figureId).level).toBe('newcomer');
        expect(entry, `${lesson.id}: ${entry.figureId}`).toMatchObject({ adjust: 0, corner: false });
        const before = { ...routine, entries: routine.entries.slice(0, i) };
        const danced = candidates(before, ['newcomer'], DEFAULT_ROOM, 'lenient').find((c) => c.figure.id === entry.figureId && !c.corner)!;
        expect(danced.overshoot, `${lesson.id}: ${entry.figureId}`).toBe(0);
      });
    });
  }
});

it('every Newcomer step has plain words for both roles', () => {
  for (const figure of FIGURES.filter((f) => f.level === 'newcomer')) {
    for (const s of figure.steps) {
      for (const role of ROLES) {
        const { action, turn, footwork } = plainStep(s, role);
        const text = [action, turn, footwork].join(' ');
        expect(text, `${figure.id} ${role}`).not.toMatch(/\b(LF|RF|PP|fwd|diag|HT|TH|R|L|T)\b/);
        // The chart's own foot for this dancer starts the sentence.
        const chart = role === 'leader' ? s.man : s.lady;
        expect(action).toMatch(chart.startsWith('LF') ? /^Left foot / : /^Right foot /);
        expect(!!footwork, 'footwork is charted for the leader only').toBe(role === 'leader');
        expect(!!turn).toBe(s.turn !== 0);
      }
    }
  }
});

it('says what each partner does on the same step', () => {
  expect(plainStep(step('naturalTurn', 3), 'leader').action).toBe('Left foot back');
  expect(plainStep(step('naturalTurn', 3), 'follower').action).toBe('Right foot forward');
  expect(plainStep(step('closedChangeLF', 1), 'leader').action).toBe('Right foot to the side and slightly forward');
  expect(plainStep(step('naturalTurn', 1), 'follower').turn).toBe('Turn a quarter to the right.');
  expect(plainStep(step('reverseTurn', 2), 'leader').turn).toBe('Turn an eighth to the left.');
  // Promenade opens on the leader's left, which is the follower's right.
  expect(plainStep(step('whisk', 2), 'leader').action).toContain('open to your left');
  expect(plainStep(step('whisk', 2), 'follower').action).toContain('open to your right');
});

it('cues the step about to be danced when stopped between steps, and nothing at the end', () => {
  const tl = routineTimeline(lessonRoutine(LESSONS.find((l) => l.id === 'whiskChasse')!, 0));
  tl.events.forEach((e, i) => {
    expect(cueAt(tl, e.t0)?.index).toBe(i);
    expect(cueAt(tl, (e.t0 + e.t1) / 2)?.index).toBe(i);
    expect(cueAt(tl, e.t1)?.index).toBe(i + 1 < tl.events.length ? i + 1 : undefined);
  });
});
