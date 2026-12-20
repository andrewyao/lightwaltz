import { describe, expect, it } from 'vitest';
import { FIGURES, getFigure } from '../data/figures';
import { buildTimeline, manPath } from '../motion/choreography';
import { dist, EIGHTH, wrapAngle } from '../motion/geometry';
import { alignmentCompatible, stateCompatible, validate } from './graph';
import { appendFigure, candidates, DEFAULT_ROOM, defaultStart, generateRoutine, levelsUpTo, routineState, travelDirections, type Routine } from './routine';
import { LEVELS, type Figure } from './types';

describe('figure graph', () => {
  it('has no problems in the real data', () => {
    expect(validate()).toEqual([]);
  });

  it('catches an edge whose free foot does not match', () => {
    const broken: Figure[] = FIGURES.map((f) => (f.id === 'naturalTurn' ? { ...f, follows: [...f.follows, 'closedChangeLF'] } : f));
    expect(validate(broken).map((p) => p.kind)).toContain('foot');
  });

  it('allows a step without weight only where the ISTD chart has one', () => {
    const weightChanges = (figures: Figure[]) => validate(figures).filter((p) => p.kind === 'weight-change').map((p) => p.message);
    expect(weightChanges([...FIGURES])).toEqual([]);

    const wing = getFigure('wing');
    const close = { ...wing.steps[1]!, manHolds: false, weight: false, foot: 'L' as const, man: 'LF closes towards RF without weight' };
    const borrowed = FIGURES.map((f) => (f.id === 'wing' ? { ...f, steps: [wing.steps[0]!, close, wing.steps[2]!] } : f));
    expect(weightChanges(borrowed)).toEqual(['wing: the man steps on the LF without weight, which only an ISTD chart may do']);

    const hesitation = getFigure('hesitationChange');
    const held = { ...hesitation.steps[2]!, man: 'LF held beside RF' };
    const pseudo = FIGURES.map((f) => (f.id === 'hesitationChange' ? { ...f, steps: [...hesitation.steps, held] } : f));
    expect(weightChanges(pseudo)).toContain('hesitationChange: the man moves the LF twice without a change of weight');
  });

  it('catches an edge with an impossible alignment', () => {
    // Facing DC, even allowing for a corner, is too far from backing LOD.
    const cc = { ...getFigure('closedChangeRF'), start: { ...getFigure('closedChangeRF').start, alignments: [1] } };
    const rt46 = { ...getFigure('reverseTurn46'), start: { ...getFigure('reverseTurn46').start, alignments: [4] } };
    expect(alignmentCompatible(cc, rt46)).toBe(false);
    expect(validate(FIGURES.map((f) => (f.id === 'closedChangeRF' ? { ...cc, follows: [...cc.follows, 'reverseTurn46' as const] } : f.id === 'reverseTurn46' ? rt46 : f))).map((p) => p.kind)).toContain('alignment');
  });

  it('covers every syllabus figure', () => {
    expect(FIGURES.length).toBe(43);
    for (const level of LEVELS) expect(FIGURES.some((f) => f.level === level)).toBe(true);
  });
});

describe('turn amounts', () => {
  const turn = (id: Parameters<typeof getFigure>[0]) => getFigure(id).turn;
  it('matches the chart', () => {
    expect(turn('naturalTurn')).toBe(-6);
    expect(turn('reverseTurn')).toBe(6);
    expect(turn('closedChangeRF')).toBe(0);
    expect(turn('closedChangeLF')).toBe(0);
    // 3/8 + 1/2 pivot + 3/8 = 1 1/4 turns.
    expect(turn('naturalSpinTurn')).toBe(-10);
    expect(turn('closedTelemark')).toBe(6);
  });

  it('returns to the starting facing after a full natural and reverse amalgamation', () => {
    const start = { pos: { x: 0, y: 0 }, heading: EIGHTH };
    let body = start;
    for (const id of ['reverseTurn', 'closedChangeLF', 'naturalTurn', 'closedChangeRF'] as const) {
      body = manPath(getFigure(id), body).at(-1)!;
    }
    expect(body.heading).toBeCloseTo(start.heading);
  });
});

describe('routines', () => {
  it('only uses legal edges, over 100 seeds', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = generateRoutine({ seed, bars: 32, levels: LEVELS });
      expect(r.entries.length).toBeGreaterThan(5);
      for (let i = 1; i < r.entries.length; i++) {
        const from = getFigure(r.entries[i - 1]!.figureId);
        const to = getFigure(r.entries[i]!.figureId);
        expect(from.follows).toContain(to.id);
        expect(stateCompatible(from, to)).toBe(true);
        expect(Math.abs(r.entries[i]!.adjust)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('respects the level filter', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const r = generateRoutine({ seed, bars: 24, levels: levelsUpTo('newcomer') });
      for (const e of r.entries) expect(getFigure(e.figureId).level).toBe('newcomer');
    }
  });

  it('stays on the floor', () => {
    const { width, depth } = DEFAULT_ROOM;
    for (let seed = 1; seed <= 50; seed++) {
      const r = generateRoutine({ seed, bars: 64, levels: LEVELS });
      const tl = buildTimeline(r.entries, r.start);
      for (const e of tl.events) {
        expect(Math.abs(e.man.bodyTo.pos.x)).toBeLessThan(width / 2);
        expect(Math.abs(e.man.bodyTo.pos.y)).toBeLessThan(depth / 2);
      }
    }
  });

  it('plans the same path the couple dances', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = generateRoutine({ seed, bars: 64, levels: LEVELS });
      const planned = routineState(r).body.pos;
      const danced = buildTimeline(r.entries, r.start).events.at(-1)!.man.bodyTo.pos;
      expect(Math.hypot(planned.x - danced.x, planned.y - danced.y), `seed ${seed}`).toBeLessThan(1e-6);
    }
  });

  it('never doubles back from one step to the next', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = generateRoutine({ seed, bars: 64, levels: levelsUpTo('silver') });
      const steps = r.entries.flatMap((e, i) => {
        const { body, last } = routineState({ ...r, entries: r.entries.slice(0, i) });
        return travelDirections(getFigure(e.figureId), body, e.adjust, last?.end.position).map(angle => ({ angle, id: e.figureId }));
      });
      for (const [i, { angle, id }] of steps.entries()) {
        const before = steps[i - 1];
        if (!before) continue;
        const turn = Math.abs(wrapAngle(angle - before.angle)) * 180 / Math.PI;
        expect(turn, `seed ${seed}: ${before.id} -> ${id}`).toBeLessThan(115);
      }
    }
  });

  it('travels around the room', () => {
    const r = generateRoutine({ seed: 7, bars: 96, levels: LEVELS });
    expect(r.entries.filter((e) => e.corner).length).toBeGreaterThanOrEqual(2);
  });

  it('refuses an illegal append', () => {
    let r: Routine = { start: defaultStart(), entries: [] };
    r = appendFigure(r, 'naturalTurn');
    expect(() => appendFigure(r, 'reverseTurn')).toThrow();
    expect(candidates(r, LEVELS).map((c) => c.figure.id)).toEqual(['closedChangeRF']);
    expect(routineState(r).alignment).toBe(1);
  });
});

describe('couple', () => {
  it("keeps the partners' feet close together", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = generateRoutine({ seed, bars: 32, levels: LEVELS });
      const tl = buildTimeline(r.entries, r.start);
      for (const e of tl.events) {
        const gap = Math.min(dist(e.man.footTo, e.lady.before.L), dist(e.man.footTo, e.lady.before.R), dist(e.man.footTo, e.lady.footTo));
        expect(gap).toBeLessThan(1.0);
      }
    }
  });

  it('alternates feet when every step takes weight', () => {
    const tl = buildTimeline([{ figureId: 'naturalTurn', adjust: 0 }], defaultStart());
    expect(tl.events.map((e) => e.man.foot).join('')).toBe('RLRLRL');
    expect(tl.events.map((e) => e.lady.foot).join('')).toBe('LRLRLR');
    expect(tl.beats).toBe(6);
  });
});

describe('figure states', () => {
  it('lets the Tumble Turn close a fallaway but not a plain promenade figure', () => {
    expect(stateCompatible(getFigure('bounceFallaway'), getFigure('tumbleTurn'))).toBe(true);
    expect(stateCompatible(getFigure('whisk'), getFigure('naturalTurn'))).toBe(false);
  });
});
